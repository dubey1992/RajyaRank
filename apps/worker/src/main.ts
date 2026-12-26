/**
 * RajyaRank background worker.
 *
 * Consumes the API's outbound queues (Redis lists) and runs scheduled
 * maintenance. Kept dependency-light for Phase 1; can be migrated to BullMQ
 * when per-job scheduling, priorities or cross-worker visibility are needed at
 * scale — retry/backoff/dead-lettering are handled inline below.
 *
 * Queues:
 *   rr:queue:email → deliver via SMTP (mailhog in dev)
 *   rr:queue:sms   → deliver via SMS gateway (logged in dev)
 *   <queue>:dead   → jobs that exhausted every delivery attempt
 * Scheduled:
 *   expire stale staff invitations; purge expired login sessions;
 *   institute risk-signal sweep (Institute Intervention Radar, Phase 3);
 *   institution trial reminders + expiration (free-trial onboarding).
 */
import Redis from 'ioredis';
import nodemailer from 'nodemailer';
import { PrismaClient, RiskLevel, MistakeType, AttendanceStatus } from '@prisma/client';
import { countSms, SMS_DOWN_KEY, SMS_DOWN_SECONDS, smsRecipient } from './sms.js';

// The worker is a separate process; it reads only the few vars it needs
// directly from the environment (no cross-package source coupling).
const env = {
  REDIS_URL: process.env.REDIS_URL ?? 'redis://localhost:6379',
  SMTP_HOST: process.env.SMTP_HOST ?? 'localhost',
  SMTP_PORT: Number(process.env.SMTP_PORT ?? 1025),
  SMTP_USER: process.env.SMTP_USER ?? '',
  SMTP_PASS: process.env.SMTP_PASS ?? '',
  EMAIL_FROM: process.env.EMAIL_FROM ?? 'RajyaRank <no-reply@rajyarank.dev>',
  // Second mailbox used only for demo-request replies, so they send as (and
  // thread in) rajyarank@gmail.com's own Sent folder rather than the
  // no-reply transactional sender. SALES_SMTP_PASS is a Gmail app password
  // (needs 2-step verification enabled on that account first) — until it's
  // set, 'sales'-sender jobs fail delivery and dead-letter like any other
  // misconfigured transport.
  SALES_SMTP_HOST: process.env.SALES_SMTP_HOST ?? 'smtp.gmail.com',
  SALES_SMTP_PORT: Number(process.env.SALES_SMTP_PORT ?? 587),
  SALES_SMTP_USER: process.env.SALES_SMTP_USER ?? '',
  SALES_SMTP_PASS: process.env.SALES_SMTP_PASS ?? '',
  SALES_EMAIL_FROM: process.env.SALES_EMAIL_FROM ?? 'RajyaRank <rajyarank@gmail.com>',
  APP_ENV: process.env.APP_ENV ?? (process.env.NODE_ENV === 'production' ? 'production' : 'local'),
  SMS_PROVIDER: process.env.SMS_PROVIDER ?? 'log',
  SMS_API_KEY: process.env.SMS_API_KEY ?? '',
  MSG91_TEMPLATE_ID: process.env.MSG91_TEMPLATE_ID ?? '',
  MSG91_SENDER_ID: process.env.MSG91_SENDER_ID ?? '',
  ADMIN_PUBLIC_URL: process.env.ADMIN_PUBLIC_URL ?? 'http://localhost:3001',
  // AT-04 — inbox for the "RajyaRank experts" queue's lead, alerted when an
  // independent student's doubt (orgId: null) goes >24h without a reply.
  // Same optional pattern as CONTACT_NOTIFY_EMAIL/DEMO_NOTIFY_EMAIL — unset
  // means the sweep is a no-op, doubts are still just as answerable from the
  // admin queue, nobody is just silently paged.
  EXPERT_DOUBTS_LEAD_EMAIL: process.env.EXPERT_DOUBTS_LEAD_EMAIL ?? '',
};
const redis = new Redis(env.REDIS_URL);
const prisma = new PrismaClient();

const mailer = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: false,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
});

const salesMailer = nodemailer.createTransport({
  host: env.SALES_SMTP_HOST,
  port: env.SALES_SMTP_PORT,
  secure: false, // STARTTLS on 587, same as Gmail's own setup guide
  auth: env.SALES_SMTP_USER ? { user: env.SALES_SMTP_USER, pass: env.SALES_SMTP_PASS } : undefined,
});

const mailers = { default: mailer, sales: salesMailer } as const;

const EMAIL_QUEUE = 'rr:queue:email';
const SMS_QUEUE = 'rr:queue:sms';

/** Delivery attempts per job, and the waits between them. BRPOP removes a job
 *  from the queue before delivery is attempted, so without this a single SMTP
 *  hiccup silently destroyed the message — a student saw "code sent" and no
 *  code ever arrived. Total backoff is kept under ECS's 30s SIGTERM grace so a
 *  deployment mid-retry can drain rather than kill the job (see shutdown()). */
const MAX_ATTEMPTS = 4;
const RETRY_BACKOFF_MS = [1_000, 4_000, 10_000];
/** Dead-lettered jobs are capped so a sustained outage can't exhaust Redis. */
const DEAD_LETTER_MAX = 500;

let running = true;
/** The delivery in progress, so shutdown can wait for it instead of killing it. */
let inFlight: Promise<void> | null = null;

async function consumeLoop() {
  const blocking = new Redis(env.REDIS_URL); // dedicated connection for BRPOP
  while (running) {
    try {
      const popped = await blocking.brpop(EMAIL_QUEUE, SMS_QUEUE, 5);
      if (!popped) continue;
      const [queue, payload] = popped;
      inFlight = deliver(queue, payload);
      await inFlight;
      inFlight = null;
    } catch (err) {
      // deliver() never throws, so this is a Redis/connection fault only.
      console.error('[worker] consume error', err);
      await sleep(1000);
    }
  }
  await blocking.quit();
}

/**
 * Delivers one job, retrying transient failures in-process and dead-lettering
 * anything that exhausts its attempts. Never throws — a poisoned payload must
 * not be able to stop the consume loop.
 *
 * Residual gap: a job is held in memory while it retries, so a hard crash (or
 * SIGKILL after the stop grace) still loses it. Closing that needs a
 * BLMOVE-to-processing-list plus a reaper, which is only safe once we decide
 * how it should behave with more than one worker task running; until then the
 * dead-letter list is the recovery path.
 */
async function deliver(queue: string, payload: string): Promise<void> {
  const handle = queue === EMAIL_QUEUE ? handleEmail : handleSms;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await handle(payload);
      if (attempt > 1) console.log(`[worker] ${queue} delivered on attempt ${attempt}`);
      return;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(`[worker] ${queue} attempt ${attempt}/${MAX_ATTEMPTS} failed: ${reason}`);
      if (queue === SMS_QUEUE) await redis.set(SMS_DOWN_KEY, '1', 'EX', SMS_DOWN_SECONDS).catch(() => undefined);
      if (attempt === MAX_ATTEMPTS) {
        await deadLetter(queue, payload, reason);
        return;
      }
      await sleep(RETRY_BACKOFF_MS[attempt - 1]!);
    }
  }
}

/** Parks an undeliverable job on `<queue>:dead` with enough context to
 *  diagnose it. Replay is a manual `RPOPLPUSH <queue>:dead <queue>` after
 *  stripping the wrapper — deliberately not automatic, since everything here
 *  has already failed every attempt. */
async function deadLetter(queue: string, payload: string, reason: string): Promise<void> {
  const key = `${queue}:dead`;
  try {
    await redis.lpush(key, JSON.stringify({ failedAt: new Date().toISOString(), reason, payload }));
    await redis.ltrim(key, 0, DEAD_LETTER_MAX - 1);
    const depth = await redis.llen(key);
    console.error(`[worker] job dead-lettered → ${key} (${depth} held): ${reason}`);
  } catch (err) {
    // Redis itself is unhealthy; the payload is lost, so make that explicit.
    console.error(`[worker] DEAD-LETTER WRITE FAILED, job lost from ${queue}:`, err);
  }
  if (queue === EMAIL_QUEUE) {
    await markReplyFailed(payload, reason);
    await recordPlanReminder(payload, reason);
  }
}

/** A tracked email job (currently only demo-request replies) carries its own
 *  DB row id so the admin UI can show Sent/Failed without polling the queue. */
async function markReplyFailed(payload: string, reason: string): Promise<void> {
  try {
    const job = JSON.parse(payload) as { track?: { demoRequestReplyId?: string } };
    const replyId = job.track?.demoRequestReplyId;
    if (!replyId) return;
    await prisma.demoRequestReply.update({ where: { id: replyId }, data: { status: 'FAILED', error: reason } });
  } catch (err) {
    console.error('[worker] failed to mark demo request reply FAILED:', err);
  }
}

/** Writes down whether a student plan reminder left us. The address isn't
 *  kept: audit rows are read by staff. Never throws, so a database hiccup
 *  can't make an email that was sent go out again. */
async function recordPlanReminder(payload: string, failure: string | null): Promise<void> {
  try {
    const reminder = (JSON.parse(payload) as { track?: { planReminder?: { userId: string; kind: string } } }).track?.planReminder;
    if (!reminder) return;
    await prisma.auditLog.create({
      data: { action: 'student_plan.reminder_email', targetType: 'User', targetId: reminder.userId, result: failure ? 'FAILED' : 'SUCCESS', after: { kind: reminder.kind, channel: 'EMAIL' } },
    });
  } catch (err) {
    console.error('[worker] could not record a plan reminder:', err);
  }
}

async function handleEmail(raw: string) {
  const job = JSON.parse(raw) as {
    to: string;
    subject: string;
    html: string;
    cc?: string[];
    replyTo?: string;
    sender?: keyof typeof mailers;
    track?: { demoRequestReplyId?: string };
    attachments?: { filename: string; contentBase64: string; contentType?: string }[];
  };
  const transport = mailers[job.sender ?? 'default'];
  const from = job.sender === 'sales' ? env.SALES_EMAIL_FROM : env.EMAIL_FROM;
  const info = await transport.sendMail({
    from,
    to: job.to,
    cc: job.cc?.length ? job.cc : undefined,
    replyTo: job.replyTo,
    subject: job.subject,
    html: job.html,
    attachments: job.attachments?.map((a) => ({ filename: a.filename, content: a.contentBase64, encoding: 'base64' as const, contentType: a.contentType })),
  });
  console.log(`[worker] email sent → ${job.to}`);
  await recordPlanReminder(raw, null);
  const replyId = job.track?.demoRequestReplyId;
  if (replyId) {
    await prisma.demoRequestReply.update({ where: { id: replyId }, data: { status: 'SENT', providerMessageId: info.messageId, sentAt: new Date() } });
  }
}

// Real gateway: MSG91 v5 flow API (India DLT). The referenced template must
// define a `body` variable that carries the message/OTP text — already
// reused for any free-text SMS today (notification.service.ts's generic
// sendSms, not just OTP), so a weekly-digest sweep needs no new DLT
// template. Falls back to logging when not configured (dev / SMS_PROVIDER=log).
// Failures throw so a queue-driven caller's deliver() retries and ultimately
// dead-letters them; a direct sweep caller should catch per-recipient so one
// bad number doesn't abort the whole sweep.
async function sendSmsDirect(phone: string, text: string): Promise<void> {
  const mobile = smsRecipient(phone);
  if (env.SMS_PROVIDER === 'msg91' && env.SMS_API_KEY && env.MSG91_TEMPLATE_ID) {
    const res = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: { authkey: env.SMS_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        template_id: env.MSG91_TEMPLATE_ID,
        ...(env.MSG91_SENDER_ID ? { sender: env.MSG91_SENDER_ID } : {}),
        recipients: [{ mobiles: mobile, body: text }],
      }),
    });
    if (!res.ok) throw new Error(`MSG91 send failed: HTTP ${res.status}`);
    await redis.del(SMS_DOWN_KEY);
    console.log(`[worker] sms sent via MSG91 → ••••${mobile.slice(-4)}`);
    return;
  }
  if (env.APP_ENV !== 'local') {
    // Nothing was sent, so say so, and never write a sign-in code to the logs.
    await redis.set(SMS_DOWN_KEY, '1', 'EX', SMS_DOWN_SECONDS);
    console.error(`[worker] sms not sent (no gateway set up) → ••••${mobile.slice(-4)}`);
    return;
  }
  console.log(`[worker] sms (log) → ••••${mobile.slice(-4)}: ${text}`);
}

async function handleSms(raw: string) {
  const job = JSON.parse(raw) as { phone: string; text: string };
  // Delivery is therefore at-least-once: a send that succeeded at the gateway
  // but answered non-2xx will be retried, so a duplicate SMS is possible.
  await sendSmsDirect(job.phone, job.text);
}

async function scheduledSweeps() {
  const now = new Date();
  const expired = await prisma.staffInvitation.updateMany({
    where: { status: 'PENDING', expiresAt: { lt: now } },
    data: { status: 'EXPIRED' },
  });
  const sessions = await prisma.loginSession.updateMany({
    where: { status: 'ACTIVE', expiresAt: { lt: now } },
    data: { status: 'EXPIRED' },
  });
  if (expired.count || sessions.count) {
    console.log(`[worker] swept ${expired.count} invitations, ${sessions.count} sessions`);
  }
}

/** Minimal branded shell duplicated from the API's renderEmailLayout — the
 *  worker is a standalone process with no dependency on apps/api's source,
 *  so this one template is kept small rather than pulling in a shared
 *  package for a single engagement email. Keep in sync with
 *  apps/api/src/notifications/email-templates/layout.ts if the brand changes. */
function entitlementExpiringHtml(locale: 'hi' | 'en', productTitleHi: string, productTitleEn: string, daysLeft: number): { subject: string; html: string } {
  const hi = locale === 'hi';
  const product = hi ? productTitleHi : productTitleEn;
  const heading = hi ? 'आपकी पहुंच जल्द समाप्त हो रही है' : 'Your access is expiring soon';
  const subject = hi ? 'RajyaRank — पहुंच जल्द समाप्त हो रही है' : 'RajyaRank — your access is expiring soon';
  const body = hi
    ? `<strong>${product}</strong> तक आपकी पहुंच ${daysLeft} दिनों में समाप्त हो जाएगी। बिना रुकावट के जारी रखने के लिए अभी नवीनीकरण करें।`
    : `Your access to <strong>${product}</strong> expires in ${daysLeft} day(s). Renew now to keep learning without interruption.`;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Students whose entitlement expires within 3 days, notified at most once
 *  per entitlement (Redis SETNX dedupe survives worker restarts, unlike an
 *  in-memory set). No current-affairs digest sweep exists — that would need a
 *  per-student "already sent today" content selection this platform doesn't
 *  have a subscription model for yet. */
async function sweepEntitlementExpiry() {
  const now = new Date();
  const soon = new Date(now.getTime() + 3 * 86_400_000);
  const expiring = await prisma.entitlement.findMany({
    where: { status: 'ACTIVE', endsAt: { gt: now, lte: soon } },
    include: { user: { select: { id: true, email: true, locale: true } }, product: { select: { titleHi: true, titleEn: true } } },
  });
  let notified = 0;
  for (const e of expiring) {
    if (!e.user.email || !e.endsAt) continue;
    const claimed = await redis.set(`rr:notified:expiry:${e.id}`, '1', 'EX', 4 * 86_400, 'NX');
    if (!claimed) continue;
    const pref = await prisma.notificationPreference.findUnique({ where: { userId: e.user.id } });
    if (pref?.mutedCategories?.includes('EXPIRY') || pref?.emailEnabled === false) continue;
    const locale: 'hi' | 'en' = e.user.locale === 'hi' ? 'hi' : 'en';
    const daysLeft = Math.max(1, Math.round((e.endsAt.getTime() - now.getTime()) / 86_400_000));
    const { subject, html } = entitlementExpiringHtml(locale, e.product.titleHi, e.product.titleEn, daysLeft);
    await mailer.sendMail({ from: env.EMAIL_FROM, to: e.user.email, subject, html });
    await prisma.notification.create({
      data: {
        userId: e.user.id,
        category: 'EXPIRY',
        titleHi: 'आपकी पहुंच जल्द समाप्त हो रही है',
        titleEn: 'Your access is expiring soon',
        bodyHi: `${e.product.titleHi} जल्द समाप्त होगी।`,
        bodyEn: `${e.product.titleEn} is expiring soon.`,
      },
    });
    notified++;
  }
  if (notified) console.log(`[worker] entitlement-expiry notified ${notified} student(s)`);
}

/** Same duplicated-shell convention as entitlementExpiringHtml above. */
function subscriptionNearingExpiryHtml(locale: 'hi' | 'en', orgName: string, planNameHi: string, planNameEn: string, daysLeft: number): { subject: string; html: string } {
  const hi = locale === 'hi';
  const planName = hi ? planNameHi : planNameEn;
  const heading = hi ? 'आपकी सदस्यता जल्द समाप्त होगी' : 'Your subscription renews soon';
  const subject = hi ? `RajyaRank — सदस्यता ${daysLeft} दिनों में समाप्त` : `RajyaRank — subscription renews in ${daysLeft} day(s)`;
  const body = hi
    ? `${orgName} के लिए <strong>${planName}</strong> योजना ${daysLeft} दिनों में समाप्त हो रही है। निर्बाध सेवा के लिए सुनिश्चित करें कि आपका भुगतान माध्यम अद्यतित है।`
    : `The <strong>${planName}</strong> plan for ${orgName} renews in ${daysLeft} day(s). Make sure your payment method is up to date for uninterrupted service.`;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Institutions whose subscription renews within 3 days, notified at most
 *  once per period (Redis SETNX dedupe keyed by subscription id + period end,
 *  so the *next* renewal still gets its own reminder rather than being
 *  permanently suppressed by an old key). Only ACTIVE subscriptions —
 *  TRIALING/PAST_DUE institutions already see a "complete/renew payment"
 *  banner on every visit, so a reminder email would be redundant there. */
async function sweepSubscriptionExpiry() {
  const now = new Date();
  const soon = new Date(now.getTime() + 3 * 86_400_000);
  const expiring = await prisma.organizationSubscription.findMany({
    where: { status: 'ACTIVE', currentPeriodEnd: { gt: now, lte: soon } },
    include: { plan: { select: { nameHi: true, nameEn: true } }, organization: { select: { name: true, headUserId: true } } },
  });
  let notified = 0;
  for (const sub of expiring) {
    if (!sub.organization.headUserId || !sub.currentPeriodEnd) continue;
    const claimed = await redis.set(`rr:notified:sub-expiry:${sub.id}:${sub.currentPeriodEnd.toISOString()}`, '1', 'EX', 4 * 86_400, 'NX');
    if (!claimed) continue;
    const head = await prisma.user.findUnique({ where: { id: sub.organization.headUserId }, select: { email: true, locale: true } });
    if (!head?.email) continue;
    const pref = await prisma.notificationPreference.findUnique({ where: { userId: sub.organization.headUserId } });
    if (pref?.mutedCategories?.includes('EXPIRY') || pref?.emailEnabled === false) continue;
    const locale: 'hi' | 'en' = head.locale === 'hi' ? 'hi' : 'en';
    const daysLeft = Math.max(1, Math.round((sub.currentPeriodEnd.getTime() - now.getTime()) / 86_400_000));
    const { subject, html } = subscriptionNearingExpiryHtml(locale, sub.organization.name, sub.plan.nameHi, sub.plan.nameEn, daysLeft);
    await mailer.sendMail({ from: env.EMAIL_FROM, to: head.email, subject, html });
    await prisma.notification.create({
      data: {
        userId: sub.organization.headUserId,
        category: 'EXPIRY',
        titleHi: 'आपकी सदस्यता जल्द समाप्त होगी',
        titleEn: 'Your subscription renews soon',
        bodyHi: `${sub.plan.nameHi} योजना जल्द समाप्त होगी।`,
        bodyEn: `${sub.plan.nameEn} plan is renewing soon.`,
      },
    });
    notified++;
  }
  if (notified) console.log(`[worker] subscription-expiry notified ${notified} institution(s)`);
}

/** Same duplicated-shell convention as entitlementExpiringHtml above. */
function trialReminderHtml(locale: 'hi' | 'en', orgName: string, daysLeft: number): { subject: string; html: string } {
  const hi = locale === 'hi';
  const heading = hi ? 'आपका निःशुल्क ट्रायल जल्द समाप्त हो रहा है' : 'Your free trial is ending soon';
  const subject = hi ? `RajyaRank — ट्रायल ${daysLeft} दिनों में समाप्त` : `RajyaRank — trial ends in ${daysLeft} day(s)`;
  const body = hi
    ? `${orgName} के लिए RajyaRank का निःशुल्क ट्रायल ${daysLeft} दिनों में समाप्त हो रहा है। बिना रुकावट के जारी रखने के लिए अभी एक योजना चुनें।`
    : `${orgName}'s RajyaRank free trial ends in ${daysLeft} day(s). Pick a plan now to keep student enrollment, staff invites, and content authoring working without interruption.`;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Same duplicated-shell convention as entitlementExpiringHtml above. Names no
 *  trial length: a Super Admin can change any institute's end date. */
function trialExpiredHtml(locale: 'hi' | 'en', orgName: string): { subject: string; html: string } {
  const hi = locale === 'hi';
  const heading = hi ? 'आपका निःशुल्क ट्रायल समाप्त हो गया' : 'Your free trial has ended';
  const subject = hi ? 'RajyaRank — ट्रायल समाप्त हो गया' : 'RajyaRank — your trial has ended';
  const body = hi
    ? `${orgName} के लिए RajyaRank का निःशुल्क ट्रायल समाप्त हो गया है। छात्र जोड़ने, स्टाफ़ आमंत्रित करने व अन्य सुविधाओं तक पहुँच फिर से शुरू करने के लिए एक योजना चुनें।`
    : `${orgName}'s RajyaRank free trial has ended. Pick a plan to restore access to adding students, inviting staff, and other institution features.`;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Institutions on a TRIAL subscription with 7, 3, or 1 day(s) left — each
 *  threshold notified at most once per trial period (Redis SETNX dedupe keyed
 *  by subscription id + threshold, so a manually-extended trial with a new
 *  currentPeriodEnd naturally gets fresh reminders since it re-crosses each
 *  threshold from further out). */
async function sweepTrialReminders() {
  const now = new Date();
  const soon = new Date(now.getTime() + 7 * 86_400_000);
  const trials = await prisma.organizationSubscription.findMany({
    where: { status: 'TRIAL', currentPeriodEnd: { gt: now, lte: soon } },
    include: { organization: { select: { name: true, headUserId: true } } },
  });
  let notified = 0;
  for (const sub of trials) {
    if (!sub.organization.headUserId || !sub.currentPeriodEnd) continue;
    const daysLeft = Math.ceil((sub.currentPeriodEnd.getTime() - now.getTime()) / 86_400_000);
    const threshold = [7, 3, 1].find((t) => daysLeft <= t);
    if (!threshold) continue;
    const claimed = await redis.set(`rr:trial:reminder:${sub.id}:${sub.currentPeriodEnd.toISOString()}:${threshold}`, '1', 'EX', 32 * 86_400, 'NX');
    if (!claimed) continue;
    const head = await prisma.user.findUnique({ where: { id: sub.organization.headUserId }, select: { email: true, locale: true } });
    if (!head?.email) continue;
    const pref = await prisma.notificationPreference.findUnique({ where: { userId: sub.organization.headUserId } });
    if (pref?.mutedCategories?.includes('EXPIRY') || pref?.emailEnabled === false) continue;
    const locale: 'hi' | 'en' = head.locale === 'hi' ? 'hi' : 'en';
    const { subject, html } = trialReminderHtml(locale, sub.organization.name, daysLeft);
    await mailer.sendMail({ from: env.EMAIL_FROM, to: head.email, subject, html });
    await prisma.notification.create({
      data: {
        userId: sub.organization.headUserId,
        category: 'EXPIRY',
        titleHi: 'आपका निःशुल्क ट्रायल जल्द समाप्त हो रहा है',
        titleEn: 'Your free trial is ending soon',
        bodyHi: `ट्रायल ${daysLeft} दिनों में समाप्त हो रहा है।`,
        bodyEn: `Trial ends in ${daysLeft} day(s).`,
      },
    });
    notified++;
  }
  if (notified) console.log(`[worker] trial-reminder notified ${notified} institution(s)`);
}

/** Institutions whose TRIAL ran past currentPeriodEnd without converting —
 *  flips the subscription to EXPIRED (the policy-engine gate then blocks
 *  institution-staff actions the same way an inactive paid subscription
 *  already does), bumps every org member's permVersion so the block takes
 *  effect immediately rather than waiting out the up-to-5-minute Principal
 *  cache TTL, and notifies the Head once. */
async function sweepTrialExpiration() {
  const now = new Date();
  const expired = await prisma.organizationSubscription.findMany({
    where: { status: 'TRIAL', currentPeriodEnd: { lte: now } },
    include: { organization: { select: { id: true, name: true, headUserId: true } } },
  });
  for (const sub of expired) {
    await prisma.organizationSubscription.update({ where: { orgId: sub.orgId }, data: { status: 'EXPIRED' } });
    await prisma.user.updateMany({ where: { orgId: sub.organization.id }, data: { permVersion: { increment: 1 } } });
    if (!sub.organization.headUserId) continue;
    const head = await prisma.user.findUnique({ where: { id: sub.organization.headUserId }, select: { email: true, locale: true } });
    if (!head?.email) continue;
    const pref = await prisma.notificationPreference.findUnique({ where: { userId: sub.organization.headUserId } });
    const locale: 'hi' | 'en' = head.locale === 'hi' ? 'hi' : 'en';
    if (!(pref?.mutedCategories?.includes('EXPIRY') || pref?.emailEnabled === false)) {
      const { subject, html } = trialExpiredHtml(locale, sub.organization.name);
      await mailer.sendMail({ from: env.EMAIL_FROM, to: head.email, subject, html });
    }
    await prisma.notification.create({
      data: {
        userId: sub.organization.headUserId,
        category: 'EXPIRY',
        titleHi: 'आपका निःशुल्क ट्रायल समाप्त हो गया',
        titleEn: 'Your free trial has ended',
        bodyHi: 'जारी रखने के लिए एक योजना चुनें।',
        bodyEn: 'Pick a plan to keep going.',
      },
    });
  }
  if (expired.length) console.log(`[worker] expired ${expired.length} institution trial(s)`);
}

/** Same duplicated-shell convention as entitlementExpiringHtml above. Closes
 *  with a direct support contact since this is the final, most serious notice
 *  in the trial lifecycle — the in-app SuspendedBanner's "Contact support"
 *  opens a ticket form, which isn't available from an email, so a mailto:
 *  link to the same address is the substitute here. */
function trialAutoDeactivatedHtml(locale: 'hi' | 'en', orgName: string): { subject: string; html: string } {
  const hi = locale === 'hi';
  const heading = hi ? 'आपका खाता निष्क्रिय कर दिया गया है' : 'Your account has been deactivated';
  const subject = hi ? 'RajyaRank — खाता निष्क्रिय कर दिया गया' : 'RajyaRank — your account has been deactivated';
  const body = hi
    ? `${orgName} का निःशुल्क ट्रायल समाप्त होने के बाद ${TRIAL_AUTO_DEACTIVATE_GRACE_DAYS} दिनों तक कोई योजना नहीं चुनी गई, इसलिए खाता अब पूरी तरह निष्क्रिय कर दिया गया है — आपके स्टाफ और विद्यार्थी अभी साइन इन नहीं कर सकते। कोई भी योजना चुनते ही पहुंच तुरंत बहाल हो जाएगी। अगर यह गलती लगती है या योजना चुनने में मदद चाहिए, तो <a href="mailto:support@rajyarank.com" style="color:#0B2F4F;font-weight:700;">support@rajyarank.com</a> पर हमसे सीधे संपर्क करें।`
    : `${orgName}'s free trial ended and no plan was chosen within the ${TRIAL_AUTO_DEACTIVATE_GRACE_DAYS}-day grace period, so the account has now been fully deactivated — your staff and students can't sign in right now. Picking any plan restores access immediately. If this looks wrong, or you'd like help choosing a plan, reach us directly at <a href="mailto:support@rajyarank.com" style="color:#0B2F4F;font-weight:700;">support@rajyarank.com</a>.`;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Institutions whose TRIAL subscription has sat EXPIRED for longer than the
 *  grace period with no plan chosen — fully suspends the institution
 *  (Organization.status, the same state Super Admin's manual suspend action
 *  produces: blocks every staff/student login, hides its courses from the
 *  public catalogue), bumps every org member's permVersion for immediate
 *  effect, records it in the audit trail, and notifies the Head once.
 *  Skips organizations already SUSPENDED (idempotent across runs and safe
 *  alongside a manual Super Admin suspend for an unrelated reason). Picking a
 *  plan afterward reactivates the organization automatically — see
 *  activateChargedSubscription in apps/api/src/billing/billing.service.ts. */
const TRIAL_AUTO_DEACTIVATE_GRACE_DAYS = 7;

async function sweepTrialAutoDeactivation() {
  const now = new Date();
  const graceDeadline = new Date(now.getTime() - TRIAL_AUTO_DEACTIVATE_GRACE_DAYS * 86_400_000);
  const overdue = await prisma.organizationSubscription.findMany({
    where: { status: 'EXPIRED', currentPeriodEnd: { lte: graceDeadline } },
    include: { organization: { select: { id: true, name: true, status: true, headUserId: true } } },
  });
  let deactivated = 0;
  for (const sub of overdue) {
    if (sub.organization.status === 'SUSPENDED' || !sub.currentPeriodEnd) continue;
    const claimed = await redis.set(
      `rr:trial:autodeactivate:${sub.id}:${sub.currentPeriodEnd.toISOString()}`,
      '1',
      'EX',
      60 * 86_400,
      'NX',
    );
    if (!claimed) continue;
    await prisma.organization.update({ where: { id: sub.organization.id }, data: { status: 'SUSPENDED' } });
    await prisma.user.updateMany({ where: { orgId: sub.organization.id }, data: { permVersion: { increment: 1 } } });
    await prisma.auditLog.create({
      data: {
        actorRole: 'SYSTEM',
        action: 'org.status_change',
        targetType: 'Organization',
        targetId: sub.organization.id,
        result: 'SUCCESS',
        reasonCode: 'TRIAL_GRACE_EXPIRED',
        after: { status: 'SUSPENDED' },
      },
    });
    deactivated++;
    if (!sub.organization.headUserId) continue;
    const head = await prisma.user.findUnique({ where: { id: sub.organization.headUserId }, select: { email: true, locale: true } });
    if (!head?.email) continue;
    const pref = await prisma.notificationPreference.findUnique({ where: { userId: sub.organization.headUserId } });
    const locale: 'hi' | 'en' = head.locale === 'hi' ? 'hi' : 'en';
    if (!(pref?.mutedCategories?.includes('EXPIRY') || pref?.emailEnabled === false)) {
      const { subject, html } = trialAutoDeactivatedHtml(locale, sub.organization.name);
      await mailer.sendMail({ from: env.EMAIL_FROM, to: head.email, subject, html });
    }
    await prisma.notification.create({
      data: {
        userId: sub.organization.headUserId,
        category: 'EXPIRY',
        titleHi: 'आपका खाता निष्क्रिय कर दिया गया है',
        titleEn: 'Your account has been deactivated',
        bodyHi: 'पहुंच बहाल करने के लिए एक योजना चुनें।',
        bodyEn: 'Pick a plan to restore access.',
      },
    });
  }
  if (deactivated) console.log(`[worker] auto-deactivated ${deactivated} institution(s) past trial grace period`);
}

/** Same duplicated-shell convention as entitlementExpiringHtml above. */
function planBehindHtml(locale: 'hi' | 'en', missedCount: number): { subject: string; html: string } {
  const hi = locale === 'hi';
  const heading = hi ? 'आपकी स्टडी प्लान अपडेट हुई' : 'Your study plan was refreshed';
  const subject = hi ? 'RajyaRank — स्टडी प्लान अपडेट' : 'RajyaRank — study plan refreshed';
  const body = hi
    ? `आप हाल के दिनों में अपनी योजना से पीछे रह गए (${missedCount} आइटम छूटे), इसलिए हमने आपकी योजना को नए सिरे से तैयार किया है। ऐप खोलकर देखें।`
    : `You fell behind your recent plan (${missedCount} item(s) missed), so we've refreshed it for you. Open the app to see your updated plan.`;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Duplicates the plain course-sequence bin-packing from
 *  StudyPlanService.generate() (apps/api/src/student/study-plan.service.ts) —
 *  deliberately WITHOUT weak-topic interleaving, matching this worker's
 *  established "small duplicated logic, no api-src import" convention. A
 *  student's manual "Regenerate plan" button (API-side) still gets the full
 *  weak-topic-aware version; this is only the automatic nightly catch-up. */
async function regenerateSimplePlan(studentId: string) {
  const DEFAULT_HORIZON_DAYS = 14;
  const DEFAULT_LESSON_MINUTES = 20;
  const profile = await prisma.studentProfile.findUnique({ where: { userId: studentId } });
  const dailyMinutesGoal = profile?.dailyStudyMinutes ?? 120;
  const targetExamId = profile?.targetExamId ?? null;
  const targetDate = profile?.targetDate ?? null;

  let horizonDays = DEFAULT_HORIZON_DAYS;
  if (targetDate) {
    const daysUntilTarget = Math.max(1, Math.ceil((targetDate.getTime() - Date.now()) / 86_400_000));
    horizonDays = Math.min(horizonDays, daysUntilTarget);
  }

  await prisma.studyPlan.updateMany({ where: { studentId, status: 'ACTIVE' }, data: { status: 'ABANDONED' } });
  const plan = await prisma.studyPlan.create({ data: { studentId, targetExamId, dailyMinutesGoal, targetDate, status: 'ACTIVE' } });

  const lessons = targetExamId
    ? await prisma.lesson.findMany({
        where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' }, topic: { chapter: { subject: { course: { examId: targetExamId } } } } },
        orderBy: { sequence: 'asc' },
        include: { currentVersion: { select: { estimatedMinutes: true } } },
        take: 300,
      })
    : [];
  const completed = await prisma.lessonProgress.findMany({ where: { studentId, status: 'COMPLETED' }, select: { lessonId: true } });
  const completedIds = new Set(completed.map((c) => c.lessonId));
  const remaining = lessons.filter((l) => !completedIds.has(l.id));

  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows: { planId: string; scheduledFor: Date; sequence: number; lessonId: string; kind: 'LESSON'; estimatedMinutes: number }[] = [];
  let dayIndex = 0;
  let minutesUsedToday = 0;
  let sequence = 0;
  for (const lesson of remaining) {
    const estimatedMinutes = lesson.currentVersion?.estimatedMinutes ?? DEFAULT_LESSON_MINUTES;
    if (minutesUsedToday > 0 && minutesUsedToday + estimatedMinutes > dailyMinutesGoal) {
      dayIndex += 1;
      minutesUsedToday = 0;
      sequence = 0;
      if (dayIndex >= horizonDays) break;
    }
    const scheduledFor = new Date(today);
    scheduledFor.setUTCDate(scheduledFor.getUTCDate() + dayIndex);
    rows.push({ planId: plan.id, scheduledFor, sequence: sequence++, lessonId: lesson.id, kind: 'LESSON', estimatedMinutes });
    minutesUsedToday += estimatedMinutes;
  }
  if (rows.length) await prisma.planItem.createMany({ data: rows });
}

/** Marks stale PENDING items MISSED, and — when a student has fallen
 *  meaningfully behind (>50% of the last 3 days' items missed) — auto-
 *  regenerates their plan + sends a DAILY_PLAN reminder. Redis SETNX-per-
 *  plan-per-day dedupe means this only actually acts once per calendar day
 *  even though the interval ticks hourly, and survives worker restarts. */
async function sweepStudyPlans() {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayKey = today.toISOString().slice(0, 10);

  const activePlans = await prisma.studyPlan.findMany({ where: { status: 'ACTIVE' } });
  let regenerated = 0;
  for (const plan of activePlans) {
    const claimed = await redis.set(`rr:planswept:${plan.id}:${todayKey}`, '1', 'EX', 2 * 86_400, 'NX');
    if (!claimed) continue;

    await prisma.planItem.updateMany({
      where: { planId: plan.id, status: 'PENDING', scheduledFor: { lt: today } },
      data: { status: 'MISSED' },
    });

    const windowStart = new Date(today.getTime() - 3 * 86_400_000);
    const recent = await prisma.planItem.findMany({ where: { planId: plan.id, scheduledFor: { gte: windowStart, lt: today } }, select: { status: true } });
    if (!recent.length) continue;
    const missedCount = recent.filter((i) => i.status === 'MISSED').length;
    if (missedCount / recent.length <= 0.5) continue;

    // The simple rebuild below leaves out the student's own topics. With "My
    // subjects" on, only retire the plan: the API builds a full one when the
    // student next opens it, as it does after a purchase. The same goes for a
    // plan agreed in the tutor (OL-12), which runs to its own date.
    const mySubjects = await prisma.featureFlag.findUnique({ where: { key: 'my_subjects' }, select: { enabled: true } });
    if (plan.builtUntil || (mySubjects?.enabled && (await prisma.customTopic.count({ where: { studentId: plan.studentId, deletedAt: null } })))) {
      await prisma.studyPlan.update({ where: { id: plan.id }, data: { status: 'ABANDONED' } });
    } else {
      await regenerateSimplePlan(plan.studentId);
    }
    regenerated++;

    const student = await prisma.user.findUnique({ where: { id: plan.studentId }, select: { email: true, locale: true } });
    if (!student?.email) continue;
    const pref = await prisma.notificationPreference.findUnique({ where: { userId: plan.studentId } });
    if (pref?.mutedCategories?.includes('DAILY_PLAN') || pref?.emailEnabled === false) continue;
    const locale: 'hi' | 'en' = student.locale === 'hi' ? 'hi' : 'en';
    const { subject, html } = planBehindHtml(locale, missedCount);
    await mailer.sendMail({ from: env.EMAIL_FROM, to: student.email, subject, html });
    await prisma.notification.create({
      data: {
        userId: plan.studentId,
        category: 'DAILY_PLAN',
        titleHi: 'आपकी स्टडी प्लान अपडेट हुई',
        titleEn: 'Your study plan was updated',
        bodyHi: 'आप पीछे थे, इसलिए हमने आपकी योजना अपडेट कर दी है।',
        bodyEn: "You'd fallen behind, so we've refreshed your plan.",
      },
    });
  }
  if (regenerated) console.log(`[worker] auto-replanned ${regenerated} study plan(s)`);
}

/** Same duplicated-shell convention as entitlementExpiringHtml/planBehindHtml above. */
function atRiskAlertHtml(locale: 'hi' | 'en', studentName: string): { subject: string; html: string } {
  const hi = locale === 'hi';
  const heading = hi ? 'एक छात्र को ध्यान देने की ज़रूरत है' : 'A student needs attention';
  const subject = hi ? 'RajyaRank — छात्र जोखिम में है' : 'RajyaRank — student at risk';
  const body = hi
    ? `<strong>${studentName}</strong> निष्क्रियता, स्टडी प्लान में पिछड़ने, स्कोर में गिरावट या दोहराई जा रही ग़लतियों के कारण अभी उच्च जोखिम में है। इंटरवेंशन रडार में विवरण देखें।`
    : `<strong>${studentName}</strong> is currently flagged HIGH risk — inactivity, falling behind their study plan, a score decline, or a concentrated mistake pattern. See the Intervention Radar for details.`;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Computes one student's explainable risk flags — four independent,
 *  plain-threshold signals (no opaque composite score), reusing data the
 *  API's own services already maintain (PlanItem, Attempt, AttemptAnswer.
 *  mistakeType from Phase 2) rather than introducing new tracking. */
async function computeStudentRisk(studentId: string) {
  const MISTAKE_LOOKBACK_DAYS = 14;
  const now = new Date();
  const flags: ('INACTIVE' | 'PLAN_BEHIND' | 'SCORE_DECLINE' | 'MISTAKE_CONCENTRATION' | 'LOW_ATTENDANCE')[] = [];

  const user = await prisma.user.findUnique({ where: { id: studentId }, select: { createdAt: true } });
  const [lastProgress, lastAttempt] = await Promise.all([
    prisma.lessonProgress.findFirst({ where: { studentId }, orderBy: { lastAccessedAt: 'desc' }, select: { lastAccessedAt: true } }),
    prisma.attempt.findFirst({ where: { studentId }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
  ]);
  const lastActive = [lastProgress?.lastAccessedAt, lastAttempt?.startedAt]
    .filter((d): d is Date => !!d)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  // No activity ever recorded: fall back to "days since enrolled" — more
  // meaningful than a magic sentinel for a student who never engaged at all.
  const referenceDate = lastActive ?? user!.createdAt;
  const inactiveDays = Math.floor((now.getTime() - referenceDate.getTime()) / 86_400_000);
  if (inactiveDays > 7) flags.push('INACTIVE');

  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const recentPlanItems = await prisma.planItem.findMany({
    where: { plan: { studentId, status: 'ACTIVE' }, scheduledFor: { gte: weekAgo, lt: now } },
    select: { status: true },
  });
  let planAdherencePercent: number | null = null;
  if (recentPlanItems.length) {
    const done = recentPlanItems.filter((i) => i.status === 'DONE').length;
    planAdherencePercent = Math.round((done / recentPlanItems.length) * 100);
    if (planAdherencePercent < 50) flags.push('PLAN_BEHIND');
  }

  const recentAttempts = await prisma.attempt.findMany({
    where: { studentId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] }, maxScore: { gt: 0 } },
    orderBy: { submittedAt: 'desc' },
    take: 10,
    select: { score: true, maxScore: true },
  });
  let avgScoreRecentPercent: number | null = null;
  let avgScorePriorPercent: number | null = null;
  const recentHalf = recentAttempts.slice(0, 5);
  const priorHalf = recentAttempts.slice(5, 10);
  if (recentHalf.length >= 2 && priorHalf.length >= 2) {
    avgScoreRecentPercent = Math.round((recentHalf.reduce((s, a) => s + ((a.score ?? 0) / a.maxScore) * 100, 0) / recentHalf.length));
    avgScorePriorPercent = Math.round((priorHalf.reduce((s, a) => s + ((a.score ?? 0) / a.maxScore) * 100, 0) / priorHalf.length));
    if (avgScorePriorPercent - avgScoreRecentPercent >= 15) flags.push('SCORE_DECLINE');
  }

  const mistakeCutoff = new Date(now.getTime() - MISTAKE_LOOKBACK_DAYS * 86_400_000);
  const wrongAnswers = await prisma.attemptAnswer.findMany({
    where: { attempt: { studentId, submittedAt: { gte: mistakeCutoff } }, mistakeType: { not: null } },
    select: { mistakeType: true },
  });
  let dominantMistakeType: MistakeType | null = null;
  if (wrongAnswers.length >= 3) {
    const counts = new Map<MistakeType, number>();
    for (const w of wrongAnswers) counts.set(w.mistakeType!, (counts.get(w.mistakeType!) ?? 0) + 1);
    const [topType, topCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!;
    if (topCount / wrongAnswers.length >= 0.5) {
      flags.push('MISTAKE_CONCENTRATION');
      dominantMistakeType = topType;
    }
  }

  // Attendance across all of this student's ACTIVE batch memberships, trailing
  // 30 days — same percentPresent math as apps/api/src/batches/attendance.
  // service.ts#report (duplicated, not imported: the worker never shares code
  // across the api/worker process boundary, see sweepBatchSessionGeneration's
  // own comment below). Only computed with >=3 ended sessions in the window
  // (same "enough data" gating as planAdherencePercent/dominantMistakeType
  // above) — a student in zero batches, or too new to have 3 sessions, gets
  // null, not a flag.
  const attendanceWindowStart = new Date(now.getTime() - 30 * 86_400_000);
  const activeBatchIds = (await prisma.batchMembership.findMany({ where: { studentId, status: 'ACTIVE' }, select: { batchId: true } })).map((m) => m.batchId);
  let attendancePercent: number | null = null;
  if (activeBatchIds.length) {
    const endedSessions = await prisma.batchSession.findMany({
      where: { batchId: { in: activeBatchIds }, cancelled: false, startsAt: { gte: attendanceWindowStart }, endsAt: { lt: now } },
      select: { id: true },
    });
    if (endedSessions.length >= 3) {
      const endedSessionIds = endedSessions.map((s) => s.id);
      const [presentOrLateCount, leaveCount] = await Promise.all([
        prisma.attendanceRecord.count({ where: { sessionId: { in: endedSessionIds }, studentId, status: { in: ['PRESENT', 'LATE'] } } }),
        prisma.attendanceRecord.count({ where: { sessionId: { in: endedSessionIds }, studentId, status: 'LEAVE' } }),
      ]);
      const denominator = endedSessions.length - leaveCount;
      if (denominator > 0) {
        attendancePercent = Math.round((presentOrLateCount / denominator) * 100);
        if (attendancePercent < 50) flags.push('LOW_ATTENDANCE');
      }
    }
  }

  const riskLevel: RiskLevel = flags.length >= 3 ? 'HIGH' : flags.length === 2 ? 'MEDIUM' : 'LOW';
  return { flags, riskLevel, inactiveDays, planAdherencePercent, avgScoreRecentPercent, avgScorePriorPercent, dominantMistakeType, attendancePercent };
}

/** Institute Intervention Radar (Phase 3) — for every ACTIVE (non-SUSPENDED)
 *  organization's roster, upserts a pre-aggregated StudentRiskSignal row read
 *  cheaply by the admin dashboard. Computed every hourly tick (risk should
 *  stay reasonably fresh — unlike sweepStudyPlans, this is NOT deduped to
 *  once/day); only the "student just crossed into HIGH" NOTIFICATION is
 *  deduped to once/day via the same Redis SETNX idiom as the other sweeps. */
async function sweepInstituteRisk() {
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  const orgs = await prisma.organization.findMany({ where: { status: 'ACTIVE' }, select: { id: true, headUserId: true } });

  let newlyHigh = 0;
  for (const org of orgs) {
    const students = await prisma.user.findMany({
      where: { kind: 'STUDENT', orgId: org.id, deletedAt: null, studentProfile: { targetExamId: { not: null } } },
      select: { id: true, displayName: true },
    });
    for (const student of students) {
      const existing = await prisma.studentRiskSignal.findUnique({ where: { studentId: student.id } });
      const risk = await computeStudentRisk(student.id);
      await prisma.studentRiskSignal.upsert({
        where: { studentId: student.id },
        create: { studentId: student.id, orgId: org.id, ...risk },
        update: { orgId: org.id, ...risk },
      });

      if (risk.riskLevel !== 'HIGH' || existing?.riskLevel === 'HIGH' || !org.headUserId) continue;
      const claimed = await redis.set(`rr:riskalert:${student.id}:${todayKey}`, '1', 'EX', 2 * 86_400, 'NX');
      if (!claimed) continue;
      const head = await prisma.user.findUnique({ where: { id: org.headUserId }, select: { email: true, locale: true } });
      if (!head?.email) continue;
      const pref = await prisma.notificationPreference.findUnique({ where: { userId: org.headUserId } });
      if (pref?.mutedCategories?.includes('AT_RISK_ALERT') || pref?.emailEnabled === false) continue;
      const locale: 'hi' | 'en' = head.locale === 'hi' ? 'hi' : 'en';
      const { subject, html } = atRiskAlertHtml(locale, student.displayName ?? 'Student');
      await mailer.sendMail({ from: env.EMAIL_FROM, to: head.email, subject, html });
      await prisma.notification.create({
        data: {
          userId: org.headUserId,
          category: 'AT_RISK_ALERT',
          titleHi: 'एक छात्र को ध्यान देने की ज़रूरत है',
          titleEn: 'A student needs attention',
          bodyHi: `${student.displayName ?? 'छात्र'} अभी उच्च जोखिम में है।`,
          bodyEn: `${student.displayName ?? 'A student'} is currently HIGH risk.`,
        },
      });
      newlyHigh++;
    }
  }
  if (newlyHigh) console.log(`[worker] institute-risk: ${newlyHigh} student(s) newly flagged HIGH`);
}

/** English-only, internal-ops template — same convention as
 *  contactMessageNotifyEmail/demo-request's own notify email: the reader is
 *  RajyaRank's own staff, not a bilingual student. */
function staleDoubtAlertHtml(bodyText: string, createdAt: Date, adminUrl: string): { subject: string; html: string } {
  const subject = 'RajyaRank — an independent student\u2019s doubt has gone unanswered for 24h';
  const preview = bodyText.length > 160 ? `${bodyText.slice(0, 160)}\u2026` : bodyText;
  const body = `A doubt from an independent student (no institute) has had no reply since it was asked on ${createdAt.toUTCString()} — over 24 hours ago now. It's in the RajyaRank-experts queue, not any institute's: <br/><br/><em>\u201C${preview}\u201D</em><br/><br/>Open the <a href="${adminUrl}">doubts queue</a> to answer it.`;
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">A doubt is waiting on a reply</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** AT-04 — alerts the RajyaRank-experts queue's lead when an independent
 *  student's doubt (orgId: null) has gone >24h with no reply — the doc's
 *  "no independent student's doubt sits in a queue that only Super Admin
 *  can see" guarantee needs someone to actually be watching it. Institute
 *  doubts aren't included: that's the matching institute's own staff
 *  responsibility already (Intervention Radar-style alerts are an institute
 *  concern, not this one). One alert per doubt ever (Redis SETNX, same idiom
 *  as sweepInstituteRisk's dedup), not a repeat every hour it stays open. */
async function sweepExpertDoubtsSla() {
  if (!env.EXPERT_DOUBTS_LEAD_EMAIL) return;
  const cutoff = new Date(Date.now() - 24 * 3_600_000);
  const stale = await prisma.doubt.findMany({
    where: { orgId: null, status: { in: ['OPEN', 'ASSIGNED', 'REOPENED'] }, createdAt: { lt: cutoff } },
    select: { id: true, bodyText: true, createdAt: true },
  });
  let alerted = 0;
  for (const doubt of stale) {
    const claimed = await redis.set(`rr:doubtsla:${doubt.id}`, '1', 'EX', 30 * 86_400, 'NX');
    if (!claimed) continue;
    const { subject, html } = staleDoubtAlertHtml(doubt.bodyText, doubt.createdAt, `${env.ADMIN_PUBLIC_URL}/en/admin/doubts`);
    await mailer.sendMail({ from: env.EMAIL_FROM, to: env.EXPERT_DOUBTS_LEAD_EMAIL, subject, html });
    alerted++;
  }
  if (alerted) console.log(`[worker] expert-doubts-sla: ${alerted} doubt(s) past 24h, lead alerted`);
}

/** Ensures BatchSession rows exist 14 days out for every active weekly
 *  BatchSchedule slot. Check-then-create (no unique constraint spans
 *  batchId+scheduleId+startsAt) keeps this idempotent, so no Redis dedup is
 *  needed — same reasoning as sweepStudyPlans running safely every hour.
 *  Deliberately duplicates apps/api/src/batches/batches.service.ts's own
 *  generateUpcomingSessions rather than sharing it — this repo doesn't share
 *  code across the api/worker process boundary (see e.g. the duplicated
 *  MSG91 env vars above). */
const SESSION_GENERATION_DAYS = 14;
async function sweepBatchSessionGeneration() {
  const schedules = await prisma.batchSchedule.findMany({
    where: { deletedAt: null, batch: { deletedAt: null, status: { not: 'ARCHIVED' } } },
    select: { id: true, batchId: true, dayOfWeek: true, startMinute: true, endMinute: true, subjectId: true, teacherId: true },
  });

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let created = 0;
  for (const schedule of schedules) {
    for (let d = 0; d < SESSION_GENERATION_DAYS; d++) {
      const day = new Date(today);
      day.setDate(day.getDate() + d);
      if (day.getDay() !== schedule.dayOfWeek) continue;

      const startsAt = new Date(day);
      startsAt.setHours(Math.floor(schedule.startMinute / 60), schedule.startMinute % 60, 0, 0);
      const endsAt = new Date(day);
      endsAt.setHours(Math.floor(schedule.endMinute / 60), schedule.endMinute % 60, 0, 0);

      const existing = await prisma.batchSession.findFirst({ where: { scheduleId: schedule.id, startsAt } });
      if (existing) continue;

      await prisma.batchSession.create({
        data: { batchId: schedule.batchId, scheduleId: schedule.id, subjectId: schedule.subjectId, teacherId: schedule.teacherId, startsAt, endsAt },
      });
      created++;
    }
  }
  if (created) console.log(`[worker] batch-session-generation: ${created} session(s) created`);
}

/** Auto-marks AttendanceRecord (source=LIVE_CLASS) for every roster student
 *  once a teacher-linked live class (Teacher Today's "Go live" button,
 *  apps/api/src/live-classes/live-classes.service.ts#goLive) has ended.
 *  PRESENT if their LiveClassAttendance watch time (lastSeenAt - joinedAt)
 *  covers at least this fraction of the class's durationMinutes, else
 *  ABSENT. Never overwrites a student who already has ANY AttendanceRecord
 *  for the session (e.g. a parallel in-person roll call) — the teacher's
 *  own "Take roll call" screen, unchanged, is always free to correct these
 *  afterward via the normal MANUAL upsert. attendanceSyncedAt is the
 *  idempotency marker so a class is only ever synced once. Deliberately
 *  duplicates apps/api/src/live-classes/live-classes.service.ts's own
 *  phase math rather than sharing it — same api/worker boundary reasoning
 *  as sweepBatchSessionGeneration above. */
const LIVE_CLASS_PRESENT_THRESHOLD = 0.5;
async function sweepLiveClassAttendance() {
  const candidates = await prisma.liveClass.findMany({
    where: { sessionId: { not: null }, status: 'SCHEDULED', attendanceSyncedAt: null },
    select: { id: true, sessionId: true, batchId: true, startsAt: true, durationMinutes: true },
  });
  const now = Date.now();
  const ended = candidates.filter((c) => now >= c.startsAt.getTime() + c.durationMinutes * 60_000);

  let synced = 0;
  for (const lc of ended) {
    const sessionId = lc.sessionId!;
    const [roster, existing, attendance] = await Promise.all([
      prisma.batchMembership.findMany({ where: { batchId: lc.batchId!, status: 'ACTIVE' }, select: { studentId: true } }),
      prisma.attendanceRecord.findMany({ where: { sessionId }, select: { studentId: true } }),
      prisma.liveClassAttendance.findMany({ where: { liveClassId: lc.id }, select: { studentId: true, joinedAt: true, lastSeenAt: true } }),
    ]);
    const alreadyMarked = new Set(existing.map((e) => e.studentId));
    const watchedMinutesByStudent = new Map(attendance.map((a) => [a.studentId, (a.lastSeenAt.getTime() - a.joinedAt.getTime()) / 60_000]));
    const thresholdMinutes = lc.durationMinutes * LIVE_CLASS_PRESENT_THRESHOLD;

    const rows = roster
      .filter((m) => !alreadyMarked.has(m.studentId))
      .map((m) => ({
        sessionId,
        studentId: m.studentId,
        status: (watchedMinutesByStudent.get(m.studentId) ?? 0) >= thresholdMinutes ? AttendanceStatus.PRESENT : AttendanceStatus.ABSENT,
        source: 'LIVE_CLASS' as const,
      }));

    if (rows.length) await prisma.attendanceRecord.createMany({ data: rows, skipDuplicates: true });
    await prisma.liveClass.update({ where: { id: lc.id }, data: { attendanceSyncedAt: new Date() } });
    synced++;
  }
  if (synced) console.log(`[worker] live-class-attendance: ${synced} class(es) synced`);
}

/** Same duplicated-shell convention as atRiskAlertHtml above. */
function unmarkedAttendanceAlertHtml(locale: 'hi' | 'en', batchName: string, teacherName: string, startsAt: Date): { subject: string; html: string } {
  const hi = locale === 'hi';
  const heading = hi ? 'उपस्थिति दर्ज नहीं हुई' : 'Attendance not marked';
  const subject = hi ? 'RajyaRank — उपस्थिति दर्ज नहीं हुई' : 'RajyaRank — attendance not marked';
  const time = startsAt.toLocaleTimeString(hi ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' });
  const body = hi
    ? `<strong>${batchName}</strong> की कक्षा (${time}, शिक्षक: ${teacherName}) 2 घंटे से अधिक पहले समाप्त हुई, लेकिन अभी तक उपस्थिति दर्ज नहीं की गई है।`
    : `<strong>${batchName}</strong>'s class (${time}, teacher: ${teacherName}) ended more than 2 hours ago with attendance still not marked.`;
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${body}</p></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

const UNMARKED_ALERT_AFTER_MS = 2 * 3600_000;

/** 2-hours-unmarked attendance alert to the Head (fix-note item 7d). Runs
 *  hourly; the Redis SETNX key is per-session with a 30-day TTL (not
 *  day-keyed like sweepInstituteRisk's alert) so this stays safe even if a
 *  sweep tick is missed — each session is alerted on exactly once, whenever
 *  the worker next notices it's gone 2+ hours unmarked. Platform-wide
 *  courses (no orgId, so no Head) are skipped. */
async function sweepUnmarkedAttendanceAlert() {
  const cutoff = new Date(Date.now() - UNMARKED_ALERT_AFTER_MS);
  const candidates = await prisma.batchSession.findMany({
    where: { cancelled: false, endsAt: { lt: cutoff }, teacherId: { not: null } },
    select: {
      id: true,
      startsAt: true,
      batch: { select: { nameHi: true, nameEn: true, course: { select: { orgId: true } } } },
      teacher: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
    },
  });
  if (!candidates.length) return;

  let alerted = 0;
  for (const s of candidates) {
    const orgId = s.batch.course.orgId;
    if (!orgId) continue;
    const recorded = await prisma.attendanceRecord.count({ where: { sessionId: s.id } });
    if (recorded > 0) continue;
    const claimed = await redis.set(`rr:unmarkedalert:${s.id}`, '1', 'EX', 30 * 86_400, 'NX');
    if (!claimed) continue;

    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { headUserId: true } });
    if (!org?.headUserId) continue;
    const head = await prisma.user.findUnique({ where: { id: org.headUserId }, select: { email: true, locale: true } });
    if (!head?.email) continue;
    const pref = await prisma.notificationPreference.findUnique({ where: { userId: org.headUserId } });
    if (pref?.mutedCategories?.includes('UNMARKED_ATTENDANCE_ALERT') || pref?.emailEnabled === false) continue;

    const locale: 'hi' | 'en' = head.locale === 'hi' ? 'hi' : 'en';
    const batchName = locale === 'hi' ? s.batch.nameHi : s.batch.nameEn;
    const teacherName = s.teacher ? (s.teacher.staffProfile?.fullName ?? s.teacher.displayName ?? '—') : '—';

    const { subject, html } = unmarkedAttendanceAlertHtml(locale, batchName, teacherName, s.startsAt);
    await mailer.sendMail({ from: env.EMAIL_FROM, to: head.email, subject, html });
    await prisma.notification.create({
      data: {
        userId: org.headUserId,
        category: 'UNMARKED_ATTENDANCE_ALERT',
        titleHi: 'उपस्थिति दर्ज नहीं हुई',
        titleEn: 'Attendance not marked',
        bodyHi: `${s.batch.nameHi} की कक्षा 2 घंटे पहले समाप्त हुई लेकिन उपस्थिति दर्ज नहीं हुई।`,
        bodyEn: `${s.batch.nameEn}'s class ended 2 hours ago with no attendance marked.`,
      },
    });
    alerted++;
  }
  if (alerted) console.log(`[worker] unmarked-attendance-alert: ${alerted} Head(s) notified`);
}

/** Same duplicated-shell convention as entitlementExpiringHtml above. */
function parentWeeklySummaryHtml(
  locale: 'hi' | 'en',
  studentName: string,
  topicsCompleted: number,
  activeDays: number,
  dailyGoalMinutes: number,
  needsPractice: { nameHi: string; nameEn: string } | null,
  sampleQuestion: { textHi: string | null; textEn: string | null } | null,
): { subject: string; html: string; smsText: string } {
  const hi = locale === 'hi';
  const heading = hi ? `${studentName} की इस हफ़्ते की प्रगति` : `${studentName}'s week in learning`;
  const subject = hi ? `RajyaRank — साप्ताहिक सारांश: ${studentName}` : `RajyaRank — weekly summary for ${studentName}`;
  const statsLine = hi
    ? `इस हफ़्ते <strong>${topicsCompleted}</strong> टॉपिक पूरे किए, <strong>${activeDays}</strong> दिन सीखा। रोज़ाना लक्ष्य: ${dailyGoalMinutes} मिनट।`
    : `Completed <strong>${topicsCompleted}</strong> topic(s) this week, active on <strong>${activeDays}</strong> day(s). Daily goal: ${dailyGoalMinutes} minutes.`;
  const practiceLine = needsPractice
    ? hi
      ? `<p style="margin:16px 0 0;font-size:14px;line-height:1.6;color:#334155;">अभी अभ्यास ज़रूरत है: <strong>${needsPractice.nameHi}</strong></p>`
      : `<p style="margin:16px 0 0;font-size:14px;line-height:1.6;color:#334155;">Needs more practice right now: <strong>${needsPractice.nameEn}</strong></p>`
    : '';
  const questionText = sampleQuestion ? (hi ? sampleQuestion.textHi : sampleQuestion.textEn) : null;
  const askLine = questionText
    ? hi
      ? `<p style="margin:16px 0 0;font-size:14px;line-height:1.6;color:#334155;">आज रात पूछने के लिए एक सवाल: <em>${questionText}</em></p>`
      : `<p style="margin:16px 0 0;font-size:14px;line-height:1.6;color:#334155;">One to ask tonight: <em>${questionText}</em></p>`
    : '';
  const html = `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background:#F4F6F8;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6F8;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td style="background:#0B2F4F;padding:20px 28px;"><span style="font-size:20px;font-weight:900;color:#ffffff;">Rajya<span style="color:#F97316;">Rank</span></span></td></tr>
<tr><td style="padding:32px 28px;"><h1 style="margin:0 0 16px;font-size:19px;font-weight:900;color:#0B2F4F;">${heading}</h1><p style="margin:0;font-size:14px;line-height:1.6;color:#334155;">${statsLine}</p>${practiceLine}${askLine}</td></tr>
</table></td></tr></table></body></html>`;
  const smsText = hi
    ? `RajyaRank: ${studentName} ने इस हफ़्ते ${topicsCompleted} टॉपिक पूरे किए (${activeDays} दिन)।${needsPractice ? ` अभ्यास ज़रूरत: ${needsPractice.nameHi}.` : ''}`
    : `RajyaRank: ${studentName} completed ${topicsCompleted} topic(s) this week (${activeDays} day(s) active).${needsPractice ? ` Needs practice: ${needsPractice.nameEn}.` : ''}`;
  return { subject, html, smsText };
}

const PARENT_SUMMARY_LOOKBACK_DAYS = 7;

/** Weekly progress digest to a verified parent contact (Phase 10, App-5) —
 *  SMS + email only for now; the WhatsApp leg is deferred pending a WhatsApp
 *  Business account decision (see the approved phasewise plan's open
 *  decisions). Runs on the hourly sweep timer like everything else here, but
 *  only does anything on its own designated day — Sunday, UTC day-of-week,
 *  consistent with this file's existing date math being UTC-based — and
 *  dedupes per consent row per calendar date via the same Redis SETNX idiom
 *  the other sweeps use, so a restart mid-sweep can't double-send.
 *  Self-learning only: a job-exam student's parent has no personal path to
 *  summarize (see StudentProfile.learningGoal's own doc comment). */
async function sweepParentWeeklySummary() {
  const now = new Date();
  if (now.getUTCDay() !== 0) return;
  // Super Admin switch (UF-03). No saved row means on.
  if ((await prisma.featureFlag.findUnique({ where: { key: 'parent_summary' } }))?.enabled === false) return;
  const dateKey = now.toISOString().slice(0, 10);
  const weekAgo = new Date(now.getTime() - PARENT_SUMMARY_LOOKBACK_DAYS * 86_400_000);

  const consents = await prisma.parentConsent.findMany({
    where: { otpVerifiedAt: { not: null }, revokedAt: null },
    include: { student: { select: { id: true, userId: true, fullName: true, dailyStudyMinutes: true, learningGoal: true, user: { select: { locale: true } } } } },
  });

  let sent = 0;
  for (const consent of consents) {
    if (consent.student.learningGoal !== 'SELF_LEARNING') continue;
    const claimed = await redis.set(`rr:parent-summary:${consent.id}:${dateKey}`, '1', 'EX', 10 * 86_400, 'NX');
    if (!claimed) continue;

    const userId = consent.student.userId;
    const doneThisWeek = await prisma.planItem.findMany({
      where: { kind: 'WEAK_TOPIC_DRILL', status: 'DONE', completedAt: { gte: weekAgo }, plan: { studentId: userId } },
      select: { completedAt: true },
    });
    const topicsCompleted = doneThisWeek.length;
    const activeDays = new Set(doneThisWeek.map((i) => i.completedAt!.toISOString().slice(0, 10))).size;

    const pending = await prisma.learningPathTopic.findFirst({
      where: { studentId: userId, status: { not: 'COMPLETED' } },
      orderBy: { sequence: 'asc' },
      include: { topic: { select: { nameHi: true, nameEn: true } } },
    });
    let sampleQuestion: { textHi: string | null; textEn: string | null } | null = null;
    if (pending) {
      const q = await prisma.question.findFirst({
        where: { topicId: pending.topicId, deletedAt: null, currentVersion: { status: 'PUBLISHED' } },
        include: { currentVersion: { select: { textHi: true, textEn: true } } },
      });
      if (q?.currentVersion) sampleQuestion = { textHi: q.currentVersion.textHi, textEn: q.currentVersion.textEn };
    }

    // Nothing happened and nothing's pending — not worth a notification.
    if (topicsCompleted === 0 && !pending) continue;

    const locale: 'hi' | 'en' = consent.student.user.locale === 'hi' ? 'hi' : 'en';
    const studentName = consent.student.fullName || (locale === 'hi' ? 'आपका बच्चा' : 'your child');
    const { subject, html, smsText } = parentWeeklySummaryHtml(
      locale,
      studentName,
      topicsCompleted,
      activeDays,
      consent.student.dailyStudyMinutes ?? 15,
      pending ? pending.topic : null,
      sampleQuestion,
    );

    if (consent.parentEmail) {
      await mailer.sendMail({ from: env.EMAIL_FROM, to: consent.parentEmail, subject, html });
    }
    try {
      // Consent given by email doesn't prove the phone, and the text names the
      // child, so it only goes to phones proven by an older SMS code.
      if (consent.verifiedBy !== 'EMAIL' && consent.parentPhone) {
        if (await countSms(redis)) await sendSmsDirect(consent.parentPhone, smsText);
        else console.warn("[worker] parent-summary SMS not sent: today's limit is nearly used up");
      }
    } catch (err) {
      console.error(`[worker] parent-summary SMS failed for consent ${consent.id}:`, err);
    }
    sent++;
  }
  if (sent) console.log(`[worker] parent-weekly-summary sent ${sent} digest(s)`);
}

/** Phase 11 — grants every active-subscription institute its plan's monthly
 *  AI-credit allotment on the 1st of each UTC calendar month (Starter's is
 *  0, so this is a no-op for it; credits there only come from a top-up
 *  pack). Idempotent per org per calendar month via the same "does this
 *  month's grant transaction already exist" check AiCreditsService.
 *  grantMonthlyAllotment uses from the API side — duplicated inline here
 *  (not imported) since the worker talks to Postgres directly rather than
 *  through the Nest DI container, same as every other sweep in this file. */
async function sweepMonthlyAiCreditGrant() {
  const now = new Date();
  if (now.getUTCDate() !== 1) return;

  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const subscriptions = await prisma.organizationSubscription.findMany({
    where: { status: { in: ['ACTIVE', 'TRIAL'] }, plan: { aiCreditsMonthly: { gt: 0 } } },
    select: { orgId: true, plan: { select: { aiCreditsMonthly: true } } },
  });

  let granted = 0;
  for (const sub of subscriptions) {
    const ledger = await prisma.orgAiCreditLedger.upsert({ where: { orgId: sub.orgId }, update: {}, create: { orgId: sub.orgId } });
    const already = await prisma.aiCreditTransaction.findFirst({
      where: { ledgerId: ledger.id, reason: 'monthly_allotment', createdAt: { gte: monthStart } },
    });
    if (already) continue;
    await prisma.$transaction([
      prisma.orgAiCreditLedger.update({ where: { id: ledger.id }, data: { balance: { increment: sub.plan.aiCreditsMonthly } } }),
      prisma.aiCreditTransaction.create({ data: { ledgerId: ledger.id, kind: 'CREDIT', amount: sub.plan.aiCreditsMonthly, reason: 'monthly_allotment' } }),
    ]);
    granted++;
  }
  if (granted) console.log(`[worker] monthly-ai-credit-grant granted ${granted} institute(s)`);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('[worker] started');
  const sweepTimer = setInterval(() => void scheduledSweeps(), 60_000);
  const expiryTimer = setInterval(() => void sweepEntitlementExpiry(), 3_600_000);
  const subExpiryTimer = setInterval(() => void sweepSubscriptionExpiry(), 3_600_000);
  const trialReminderTimer = setInterval(() => void sweepTrialReminders(), 3_600_000);
  const trialExpiryTimer = setInterval(() => void sweepTrialExpiration(), 3_600_000);
  const trialDeactivateTimer = setInterval(() => void sweepTrialAutoDeactivation(), 3_600_000);
  const planTimer = setInterval(() => void sweepStudyPlans(), 3_600_000);
  const riskTimer = setInterval(() => void sweepInstituteRisk(), 3_600_000);
  const batchSessionTimer = setInterval(() => void sweepBatchSessionGeneration(), 3_600_000);
  const liveClassAttendanceTimer = setInterval(() => void sweepLiveClassAttendance(), 3_600_000);
  const unmarkedAttendanceTimer = setInterval(() => void sweepUnmarkedAttendanceAlert(), 3_600_000);
  const parentSummaryTimer = setInterval(() => void sweepParentWeeklySummary(), 3_600_000);
  const aiCreditGrantTimer = setInterval(() => void sweepMonthlyAiCreditGrant(), 3_600_000);
  const expertDoubtsSlaTimer = setInterval(() => void sweepExpertDoubtsSla(), 3_600_000);
  void sweepEntitlementExpiry();
  void sweepSubscriptionExpiry();
  void sweepTrialReminders();
  void sweepTrialExpiration();
  void sweepTrialAutoDeactivation();
  void sweepStudyPlans();
  void sweepInstituteRisk();
  void sweepBatchSessionGeneration();
  void sweepLiveClassAttendance();
  void sweepUnmarkedAttendanceAlert();
  void sweepParentWeeklySummary();
  void sweepMonthlyAiCreditGrant();
  void sweepExpertDoubtsSla();
  const shutdown = async () => {
    running = false;
    clearInterval(sweepTimer);
    clearInterval(expiryTimer);
    clearInterval(subExpiryTimer);
    clearInterval(trialReminderTimer);
    clearInterval(trialExpiryTimer);
    clearInterval(trialDeactivateTimer);
    clearInterval(planTimer);
    clearInterval(riskTimer);
    clearInterval(batchSessionTimer);
    clearInterval(liveClassAttendanceTimer);
    clearInterval(unmarkedAttendanceTimer);
    clearInterval(parentSummaryTimer);
    clearInterval(aiCreditGrantTimer);
    clearInterval(expertDoubtsSlaTimer);
    // Let an in-progress delivery (including its retry backoff) finish rather
    // than losing the job to the deploy. Bounded well inside ECS's 30s grace.
    if (inFlight) {
      console.log('[worker] shutdown: waiting for in-flight delivery');
      await Promise.race([inFlight, sleep(20_000)]);
    }
    await Promise.allSettled([redis.quit(), prisma.$disconnect()]);
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  await consumeLoop();
}

void main();
