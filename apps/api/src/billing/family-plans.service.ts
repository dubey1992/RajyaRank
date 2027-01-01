import { randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { FAMILY_CODE_DAYS, FAMILY_CODE_LENGTH, FAMILY_CODE_LETTERS, type FamilyChildView, type FamilyJoinPreview, type FamilyNewCode } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { sha256 } from '../common/crypto.util';
import { AppError } from '../common/errors/app-error';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { FamilyMailService } from './family-mail.service';
import { familyPlaces, familyStanding, isFamily, managerEmailOf, type FamilyStanding } from './family-plan.util';
import { istDate } from './plan-reminder.util';
import { hasTimeLeft, lockStudent, readOwnPlan, refreshStudyPlan, startPurchase } from './student-plan.util';
import { StudentSubscriptionsService } from './student-subscriptions.service';

const DAY_MS = 86_400_000;
const HOUR_SECONDS = 3600;
const TRIES_PER_HOUR = 10;
const ASKS_PER_DAY = 5;

type Lang = 'hi' | 'en';
const say = (lang: Lang) => (hi: string, en: string) => (lang === 'hi' ? hi : en);
type RemovedBy = 'PARENT' | 'STAFF';

/** Who is on a Family plan (SS-03): joining with a code, asking to join, and
 *  leaving. The plan itself stays the holder's, so paying, renewing and
 *  refunds need nothing here. */
@Injectable()
export class FamilyPlansService {
  private readonly logger = new Logger(FamilyPlansService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly subscriptions: StudentSubscriptionsService,
    private readonly mail: FamilyMailService,
  ) {}

  // ── The child's side ───────────────────────────────────────────────────

  async mine(actor: Principal): Promise<FamilyChildView> {
    this.assertStudent(actor);
    const [place, request] = await Promise.all([
      this.prisma.studentFamilyMember.findFirst({ where: { userId: actor.userId, removedAt: null }, select: { family: { select: { holderId: true } } } }),
      this.prisma.studentFamilyRequest.findFirst({ where: { userId: actor.userId, answeredAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } }),
    ]);
    const inFamily = Boolean(place && running(await this.standing(place.family.holderId)));
    return { inFamily, request: request && !inFamily ? { sentTo: request.parentEmail, expiresAt: request.expiresAt.toISOString() } : null };
  }

  /** What joining would mean, before the child says yes. The code stays unused. */
  async preview(actor: Principal, code: string): Promise<FamilyJoinPreview> {
    const lang = await this.langOf(actor);
    await this.countTry(actor.userId);
    const invite = await this.openInvite(code, lang);
    const standing = await this.standing(invite.family.holderId);
    await this.prisma.$transaction((tx) => this.assertCanJoin(tx, actor.userId, invite.familyId, lang));
    const own = await readOwnPlan(this.prisma, actor.userId);
    const live = own?.currentPeriodEnd && own.plan.priceMonthlyMinor > 0 && hasTimeLeft(own) ? own : null;
    return { startsAt: standing.startsAt?.toISOString() ?? null, endsAt: standing.endsAt!.toISOString(), ownPlanUntil: live?.currentPeriodEnd?.toISOString() ?? null, stopsAutopay: Boolean(live?.razorpaySubscriptionId) };
  }

  async join(actor: Principal, code: string): Promise<{ joined: true }> {
    const lang = await this.langOf(actor);
    await this.countTry(actor.userId);
    const invite = await this.openInvite(code, lang);
    await this.standing(invite.family.holderId); // a plan that was waiting starts first
    await this.add(actor.userId, invite.familyId, lang, 'CODE', async (tx) => {
      const used = await tx.studentFamilyInvite.updateMany({ where: { id: invite.id, usedAt: null, cancelledAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (!used.count) throw badCode(lang);
    });
    return { joined: true };
  }

  /** The answer is the same whether or not that person has a Family plan. */
  async ask(actor: Principal, parentEmail: string): Promise<FamilyChildView> {
    const lang = await this.langOf(actor);
    const t = say(lang);
    if ((await this.mine(actor)).inFamily) throw AppError.conflict(t('आप पहले से एक परिवार प्लान पर हैं।', 'You’re already on a Family plan.'));
    if (!(await this.redis.allow(`family-ask:${actor.userId}`, ASKS_PER_DAY, 86_400))) throw AppError.conflict(t('आज के लिए इतने ही अनुरोध भेजे जा सकते हैं। कल फिर कोशिश करें।', 'You’ve sent the most requests allowed in a day. Try again tomorrow.'));
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.studentFamilyRequest.updateMany({ where: { userId: actor.userId, answeredAt: null }, data: { answeredAt: now } }),
      this.prisma.studentFamilyRequest.create({ data: { userId: actor.userId, parentEmail, expiresAt: new Date(now.getTime() + FAMILY_CODE_DAYS * DAY_MS) } }),
    ]);
    // Later, so the time the answer takes gives nothing away either.
    void this.tellParent(actor.userId, parentEmail).catch((e: Error) => this.logger.error(`Family request not sent: ${e.message}`));
    return this.mine(actor);
  }

  private async tellParent(userId: string, parentEmail: string) {
    const families = await this.prisma.studentFamily.findMany({ where: managedBy(parentEmail), select: { id: true, holderId: true } });
    const open: string[] = [];
    for (const f of families) if (running(await this.standing(f.holderId))) open.push(f.id);
    if (!open.length || !(await this.redis.allow(`family-asked:${parentEmail}`, ASKS_PER_DAY, 86_400))) return;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    await this.mail.asked(open.slice(0, 1), user?.displayName ?? null);
  }

  // ── The parent's side, called once their emailed code has been checked ──

  /** Makes a code for one more child. An earlier one stops working, so a
   *  family never has two that could both be used. */
  async newCode(familyId: string, lang: Lang): Promise<FamilyNewCode> {
    const code = Array.from({ length: FAMILY_CODE_LENGTH }, () => FAMILY_CODE_LETTERS[randomInt(FAMILY_CODE_LETTERS.length)]).join('');
    const expiresAt = new Date(Date.now() + FAMILY_CODE_DAYS * DAY_MS);
    const { holderId } = await this.prisma.studentFamily.findUniqueOrThrow({ where: { id: familyId }, select: { holderId: true } });
    await this.standing(holderId);
    await this.prisma.$transaction(async (tx) => {
      await this.assertRoom(tx, familyId, lang);
      await tx.studentFamilyInvite.updateMany({ where: { familyId, usedAt: null, cancelledAt: null }, data: { cancelledAt: new Date() } });
      await tx.studentFamilyInvite.create({ data: { familyId, codeHash: sha256(code), expiresAt } });
    });
    await this.record(null, 'student_plan.family_code_made', holderId, { familyId, endsAt: expiresAt, byParent: true });
    return { code, expiresAt: expiresAt.toISOString() };
  }

  async approve(familyId: string, requestId: string, parentEmail: string, lang: Lang): Promise<void> {
    const open = { id: requestId, parentEmail, answeredAt: null, expiresAt: { gt: new Date() } };
    const request = await this.prisma.studentFamilyRequest.findFirst({ where: open, select: { userId: true } });
    const gone = () => AppError.notFound(say(lang)('यह अनुरोध अब खुला नहीं है।', 'This request is no longer open.'));
    if (!request) throw gone();
    const { holderId } = await this.prisma.studentFamily.findUniqueOrThrow({ where: { id: familyId }, select: { holderId: true } });
    await this.standing(holderId);
    await this.add(request.userId, familyId, lang, 'REQUEST', async (tx) => {
      if (!(await tx.studentFamilyRequest.updateMany({ where: open, data: { answeredAt: new Date() } })).count) throw gone();
    });
  }

  async decline(requestId: string, parentEmail: string): Promise<void> {
    await this.prisma.studentFamilyRequest.updateMany({ where: { id: requestId, parentEmail, answeredAt: null }, data: { answeredAt: new Date() } });
  }

  /** Takes a child off the plan. Their place stays taken for 30 days. The plan
   *  is on the first child's account, so only a Super Admin can remove them:
   *  see removeFirst. */
  async remove(familyId: string, memberId: string, by: { as: RemovedBy; actor?: Principal; reason?: string }, lang: Lang): Promise<void> {
    const t = say(lang);
    const member = await this.prisma.studentFamilyMember.findFirst({ where: { id: memberId, familyId, removedAt: null }, select: { userId: true, family: { select: { holderId: true } } } });
    if (!member) throw AppError.notFound(t('यह बच्चा अब इस प्लान पर नहीं है।', 'This child is no longer on the plan.'));
    if (member.userId === member.family.holderId && by.as === 'STAFF') return this.removeFirst(familyId, memberId, member.userId, by, t);
    if (member.userId === member.family.holderId) throw AppError.conflict(t('प्लान इसी बच्चे के खाते पर लिया गया है, इसलिए इन्हें हटाया नहीं जा सकता।', 'The plan was bought on this child’s account, so they can’t be removed.'));
    const removed = await this.prisma.studentFamilyMember.updateMany({ where: { id: memberId, removedAt: null }, data: { removedAt: new Date(), removedBy: by.as } });
    if (!removed.count) return;
    await this.record(by.actor ?? null, 'student_plan.family_removed', member.userId, { familyId, ...(by.as === 'PARENT' ? { byParent: true } : {}), ...(by.reason ? { reason: by.reason } : {}) });
    await this.tellRemoved(member.userId);
  }

  private tellRemoved(userId: string) {
    return this.tell(userId, {
      titleHi: 'आप अब परिवार प्लान पर नहीं हैं', titleEn: 'You’re no longer on the Family plan',
      bodyHi: 'आपका स्टडी प्लान और पुराना काम सुरक्षित है। आगे पढ़ने के लिए आप अपना प्लान ले सकते हैं।', bodyEn: 'Your study plan and earlier work are safe. To carry on, you can choose a plan of your own.',
    });
  }

  /** Takes the first child off by moving the plan, with its end date and any
   *  Family time already paid for, to the child who joined next. Autopay stops:
   *  it may be the removed student's own card. Orders stay where they were
   *  paid, and refunding one still shortens the plan it bought. */
  private async removeFirst(familyId: string, memberId: string, oldId: string, by: { actor?: Principal; reason?: string }, t: ReturnType<typeof say>): Promise<void> {
    const others = await this.prisma.studentFamilyMember.findMany({ where: { familyId, removedAt: null, userId: { not: oldId } }, orderBy: { joinedAt: 'asc' }, select: { userId: true } });
    for (const id of [oldId, ...others.map((o) => o.userId)]) await readOwnPlan(this.prisma, id); // plans that were waiting start first
    let nextId: string | undefined;
    for (const o of others) if (!nextId && (await this.canHold(this.prisma, familyId, o.userId))) nextId = o.userId;
    if (!nextId) {
      throw AppError.conflict(t('इस प्लान को लेने के लिए परिवार में कोई और बच्चा नहीं है, या उनका अपना प्लान चल रहा है। प्लान खत्म करने के लिए भुगतान वापस करें।', 'No other child on this plan can take it over: there is none, or they have a plan of their own. To end the plan, refund its payment.'));
    }
    const newId = nextId;
    const moved = await this.prisma.$transaction(async (tx) => {
      for (const id of [oldId, newId].sort()) await lockStudent(tx, id);
      await tx.$queryRaw`SELECT id FROM student_families WHERE id = ${familyId} FOR UPDATE`;
      const family = await tx.studentFamily.findUniqueOrThrow({ where: { id: familyId }, include: { holder: { select: { email: true } } } });
      const now = new Date();
      if (family.holderId !== oldId || !(await this.canHold(tx, familyId, newId))) throw AppError.conflict(t('परिवार अभी-अभी बदला है। पेज को फिर से लोड करें।', 'The family has just changed. Reload the page.'));
      const removed = await tx.studentFamilyMember.updateMany({ where: { id: memberId, removedAt: null }, data: { removedAt: now, removedBy: 'STAFF' } });
      if (!removed.count) throw AppError.conflict(t('परिवार अभी-अभी बदला है। पेज को फिर से लोड करें।', 'The family has just changed. Reload the page.'));

      // An adult student ran their own family. They no longer may.
      const ownFamily = !family.managerEmail || family.managerEmail === family.holder.email?.trim().toLowerCase();
      const managerEmail = ownFamily ? await managerEmailOf(tx, newId) : family.managerEmail;
      if (!managerEmail) throw AppError.conflict(t('जिस बच्चे को प्लान मिलेगा, पहले उनके अभिभावक का ईमेल पक्का होना चाहिए, या बालिग होने पर उनका अपना।', 'The child who would get the plan needs a parent’s confirmed email first, or their own if they are an adult.'));
      await tx.studentFamily.update({ where: { id: familyId }, data: { holderId: newId, managerEmail } });
      if (ownFamily) await tx.studentFamilyInvite.updateMany({ where: { familyId, usedAt: null, cancelledAt: null }, data: { cancelledAt: now } });

      const sub = await tx.studentSubscription.findUnique({ where: { userId: oldId }, include: { plan: true } });
      const stale = await tx.studentSubscription.findUnique({ where: { userId: newId } }); // ended, or it couldn't hold the plan
      const autopay: Array<{ userId: string; id: string }> = [];
      if (sub && isFamily(sub.plan)) {
        const { planId, billingCycle, months, examAccess, examId, subject, trialEndsAt, currentPeriodStart, currentPeriodEnd } = sub;
        const data = { planId, billingCycle, months, examAccess, examId, subject, trialEndsAt, currentPeriodStart, currentPeriodEnd, status: sub.status === 'PAST_DUE' ? ('ACTIVE' as const) : sub.status, razorpaySubscriptionId: null };
        await tx.studentSubscription.update({ where: { userId: oldId }, data: { status: 'CANCELED', razorpaySubscriptionId: null, currentPeriodEnd: currentPeriodEnd && currentPeriodEnd < now ? currentPeriodEnd : now } });
        await tx.studentSubscription.upsert({ where: { userId: newId }, update: data, create: { userId: newId, ...data } });
        for (const s of [sub, stale]) if (s?.razorpaySubscriptionId && s.status !== 'CANCELED') autopay.push({ userId: s.userId, id: s.razorpaySubscriptionId });
      }
      const ofFamily = { userId: oldId, plan: { maxChildren: { not: null } } };
      await tx.studentPlanPurchase.updateMany({ where: { ...ofFamily, refundedAt: null, OR: [{ appliedAt: { not: null } }, { queuedAt: { not: null } }] }, data: { userId: newId } });
      if (!sub || !isFamily(sub.plan)) {
        // Still waiting for the first child's own plan to end. There is nothing to wait for now.
        const next = await tx.studentPlanPurchase.findFirst({ where: { userId: newId, queuedAt: { not: null }, appliedAt: null, refundedAt: null }, orderBy: { queuedAt: 'asc' } });
        if (next) await startPurchase(tx, next, now).then(() => refreshStudyPlan(tx, next));
      }
      await tx.parentPaymentLink.updateMany({ where: { ...ofFamily, cancelledAt: null }, data: { cancelledAt: now } });
      return { autopay, newManager: ownFamily };
    });
    await this.record(by.actor ?? null, 'student_plan.family_removed', oldId, { familyId, movedTo: newId, reason: by.reason });
    await this.record(by.actor ?? null, 'student_plan.family_moved', newId, { familyId, movedFrom: oldId, reason: by.reason });
    for (const a of moved.autopay) await this.subscriptions.cancelAtRazorpay(a.userId, a.id);
    await this.tellRemoved(oldId);
    await this.tell(newId, {
      titleHi: 'परिवार प्लान अब आपके खाते पर है', titleEn: 'The Family plan is now on your account',
      bodyHi: `आपकी सीमाएँ वही हैं। आखिरी तारीख़ मेरा प्लान में देखें।${moved.autopay.length ? ' ऑटोपे बंद कर दिया गया है।' : ''}`, bodyEn: `Your limits are the same. See the end date in My plan.${moved.autopay.length ? ' Autopay is off.' : ''}`,
    });
    if (moved.newManager) await this.tellManager(newId);
  }

  /** Can this child's account take a plan over? Not if that would lose a plan
   *  of their own, or another family's. */
  private async canHold(db: Pick<Prisma.TransactionClient, 'studentFamilyMember' | 'studentPlanPurchase' | 'studentSubscription' | 'studentFamily'>, familyId: string, userId: string): Promise<boolean> {
    const [place, waiting, sub, holds] = await Promise.all([
      db.studentFamilyMember.count({ where: { familyId, userId, removedAt: null, user: { status: 'ACTIVE', deletedAt: null } } }),
      db.studentPlanPurchase.count({ where: { userId, queuedAt: { not: null }, appliedAt: null, refundedAt: null } }),
      db.studentSubscription.findUnique({ where: { userId }, include: { plan: true } }),
      db.studentFamily.count({ where: { holderId: userId } }),
    ]);
    const ownPlan = sub && sub.plan.priceMonthlyMinor > 0 && hasTimeLeft(sub);
    return place > 0 && !waiting && !ownPlan && !holds;
  }

  /** The parent gets the link to their page. */
  tellManager(holderId: string): Promise<void> {
    return this.mail.paid(holderId);
  }

  /** Where a family's plan stands today. Starts one that was waiting. */
  async standing(holderId: string): Promise<FamilyStanding> {
    await readOwnPlan(this.prisma, holderId);
    return familyStanding(this.prisma, holderId);
  }

  // ── Shared ─────────────────────────────────────────────────────────────

  /** The one way onto a plan. The lock on the family's row makes two children
   *  joining at the same moment wait for each other. */
  private async add(userId: string, familyId: string, lang: Lang, via: 'CODE' | 'REQUEST', claim: (tx: Prisma.TransactionClient) => Promise<void>) {
    await readOwnPlan(this.prisma, userId);
    const standing = await this.prisma.$transaction(async (tx) => {
      await lockStudent(tx, userId);
      const { standing, oldPlace } = await this.assertCanJoin(tx, userId, familyId, lang);
      await claim(tx);
      if (oldPlace) await tx.studentFamilyMember.update({ where: { id: oldPlace }, data: { removedAt: new Date(), removedBy: 'MOVED' } });
      await tx.studentFamilyMember.create({ data: { familyId, userId } });
      await tx.studentFamilyRequest.updateMany({ where: { userId, answeredAt: null }, data: { answeredAt: new Date() } });
      return standing;
    });
    await this.record(null, 'student_plan.family_joined', userId, { familyId, via, endsAt: standing.endsAt, ...(via === 'REQUEST' ? { byParent: true } : {}) }, via === 'CODE' ? userId : null);
    // From here the child is on the plan. Nothing below may undo that.
    try {
      const own = await this.prisma.studentSubscription.findUnique({ where: { userId } });
      if (own?.razorpaySubscriptionId && own.status !== 'CANCELED') await this.subscriptions.turnAutopayOff(own);
      await refreshStudyPlan(this.prisma, { userId, examAccess: standing.examAccess });
      await this.tell(userId, {
        titleHi: 'आप परिवार प्लान पर हैं', titleEn: 'You’re on a Family plan',
        bodyHi: `यह प्लान ${istDate(standing.endsAt!, 'hi')} तक चलेगा। आपका खाता और आपकी सीमा आपकी अपनी है।`, bodyEn: `It runs until ${istDate(standing.endsAt!, 'en')}. Your account and your limits are your own.`,
      });
    } catch (e) {
      this.logger.error(`After ${userId} joined a family: ${(e as Error).message}`);
    }
  }

  /** Locks the family's row until the transaction ends. */
  private async assertRoom(tx: Prisma.TransactionClient, familyId: string, lang: Lang): Promise<FamilyStanding> {
    const t = say(lang);
    await tx.$queryRaw`SELECT id FROM student_families WHERE id = ${familyId} FOR UPDATE`;
    const family = await tx.studentFamily.findUniqueOrThrow({ where: { id: familyId }, include: { members: { select: { removedAt: true } } } });
    const standing = await familyStanding(tx, family.holderId);
    if (!running(standing)) throw AppError.conflict(t('यह परिवार प्लान खत्म हो चुका है। बच्चा जोड़ने से पहले इसे फिर से लें।', 'This Family plan has ended. Renew it before adding a child.'));
    const places = familyPlaces(family, standing.plan!, family.members);
    if (places.left > 0) return standing;
    throw AppError.conflict(places.nextPlaceAt
      ? t(`इस प्लान पर अभी जगह नहीं है। हटाए गए बच्चे की जगह ${istDate(places.nextPlaceAt, 'hi')} को खुलेगी।`, `There’s no place on this plan now. A removed child’s place opens on ${istDate(places.nextPlaceAt, 'en')}.`)
      : t(`इस प्लान पर ${places.max} बच्चे ही हो सकते हैं, और सभी जगहें भर गई हैं।`, `This plan is for up to ${places.max} children, and every place is taken.`));
  }

  private async assertCanJoin(tx: Prisma.TransactionClient, userId: string, familyId: string, lang: Lang): Promise<{ standing: FamilyStanding; oldPlace: string | null }> {
    const t = say(lang);
    const student = await tx.user.findFirst({ where: { id: userId, kind: 'STUDENT', status: 'ACTIVE', deletedAt: null }, select: { id: true } });
    if (!student) throw AppError.notFound(t('यह छात्र खाता अब चालू नहीं है।', 'This student account is no longer active.'));
    const place = await tx.studentFamilyMember.findFirst({ where: { userId, removedAt: null }, select: { id: true, familyId: true, family: { select: { holderId: true } } } });
    if (place?.familyId === familyId) throw AppError.conflict(t('यह बच्चा पहले से इस प्लान पर है।', 'This child is already on this plan.'));
    if (place && (await familyStanding(tx, place.family.holderId)).state !== 'ENDED') throw AppError.conflict(t('एक बच्चा एक समय में एक ही परिवार प्लान पर हो सकता है।', 'A child can be on one Family plan at a time.'));
    return { standing: await this.assertRoom(tx, familyId, lang), oldPlace: place?.id ?? null };
  }

  private async openInvite(code: string, lang: Lang) {
    const invite = await this.prisma.studentFamilyInvite.findUnique({ where: { codeHash: sha256(code) }, include: { family: { select: { holderId: true } } } });
    if (!invite || invite.usedAt || invite.cancelledAt || invite.expiresAt <= new Date()) throw badCode(lang);
    return invite;
  }

  private async countTry(userId: string) {
    if (!(await this.redis.allow(`family-code:${userId}`, TRIES_PER_HOUR, HOUR_SECONDS))) throw AppError.otpTooManyAttempts();
  }

  private assertStudent(actor: Principal) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
  }

  private async langOf(actor: Principal): Promise<Lang> {
    this.assertStudent(actor);
    return (await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { locale: true } }))?.locale === 'hi' ? 'hi' : 'en';
  }

  private record(actor: Principal | null, action: string, targetId: string, after: object, actorUserId: string | null = actor?.userId ?? null) {
    return this.audit.record({ actorUserId, ...(actor ? { actorRole: actor.roleKeys.join(',') } : {}), action, targetType: 'User', targetId, result: 'SUCCESS', after });
  }

  private tell(userId: string, text: { titleHi: string; titleEn: string; bodyHi: string; bodyEn: string }) {
    return this.notifications.emit({ userId, category: 'COURSE_ACCESS', ...text });
  }
}

/** Paid time is left, or paid for and about to start. */
export const running = (s: FamilyStanding) => s.state === 'ACTIVE' || s.state === 'WAITING';

/** Used, expired, replaced and made-up codes all get the same answer. */
const badCode = (lang: Lang) => AppError.notFound(say(lang)('यह कोड काम नहीं करता। शायद इसका इस्तेमाल हो चुका है या यह पुराना है। अपने अभिभावक से नया कोड माँगें।', 'This code doesn’t work. It may be used or too old. Ask your parent for a new one.'));

/** Families this email runs: a parent's, or an adult student's own. */
export const managedBy = (email: string): Prisma.StudentFamilyWhereInput => ({
  OR: [{ managerEmail: email }, { holder: { email, emailVerified: true, studentProfile: { isMinor: false } } }],
});
