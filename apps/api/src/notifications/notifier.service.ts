import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { RedisService } from '../redis/redis.service';

export const EMAIL_QUEUE = 'rr:queue:email';
export const SMS_QUEUE = 'rr:queue:sms';

/** Counts every text message of the day. The worker writes the same key
 *  (apps/worker/src/sms.ts). */
export const smsDayKey = () => `rr:sms:day:${new Date().toISOString().slice(0, 10)}`;
export const SMS_DAY_SECONDS = 2 * 86_400;
/** Super Admins are told here, and from here on only sign-in codes go out. */
export const SMS_WARN_AT = 0.8;

export interface EmailAttachment {
  filename: string;
  /** Base64-encoded content — Buffers don't survive JSON.stringify onto the
   *  Redis queue, so the binary is base64'd here and passed straight through
   *  to nodemailer's `encoding: 'base64'` attachment option on delivery. */
  contentBase64: string;
  contentType?: string;
}

export interface EmailJob {
  to: string;
  subject: string;
  html: string;
  locale: 'hi' | 'en';
  attachments?: EmailAttachment[];
  cc?: string[];
  replyTo?: string;
  /** Which SMTP transport the worker delivers through — 'default' is the
   *  existing transactional sender; 'sales' is the rajyarank@gmail.com
   *  mailbox used for demo-request replies (see apps/worker's mailers map). */
  sender?: 'default' | 'sales';
  /** Lets the worker write the delivery outcome (SENT/FAILED) back once the
   *  job finishes, instead of the usual fire-and-forget: onto the reply's row,
   *  or as an audit row for a student plan reminder. */
  track?: { demoRequestReplyId: string } | { planReminder: { userId: string; kind: string } };
}

/**
 * Provider-agnostic outbound notifier. The API never sends directly; it
 * enqueues jobs (Redis list) that apps/worker consumes and delivers via SMTP /
 * SMS gateway. In dev, SMS_PROVIDER=log also prints the code for convenience.
 */
@Injectable()
export class NotifierService {
  private readonly logger = new Logger('Notifier');

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly redis: RedisService,
  ) {}

  async sendOtpSms(phone: string, code: string): Promise<void> {
    // Gated on APP_ENV, not just SMS_PROVIDER — matches otp.service.ts's own
    // dev-bypass gate (`APP_ENV === 'local'`). SMS_PROVIDER=log left set by
    // mistake in a real environment must never put a live OTP in plaintext
    // into CloudWatch.
    if (this.env.SMS_PROVIDER === 'log' && this.env.APP_ENV === 'local') {
      this.logger.log(`[dev SMS] OTP for ${maskPhone(phone)} → ${code}`);
    }
    await this.redis.client.lpush(
      SMS_QUEUE,
      JSON.stringify({ phone, text: `${code} is your RajyaRank verification code.` }),
    );
  }

  async sendEmail(job: EmailJob): Promise<void> {
    await this.redis.client.lpush(EMAIL_QUEUE, JSON.stringify(job));
    if (this.env.NODE_ENV !== 'production') {
      this.logger.log(`[dev email] queued → ${job.to} :: ${job.subject}`);
    }
  }

  /** For anything but codes, which SmsLimitsService counts. */
  async sendSms(phone: string, text: string): Promise<void> {
    if (!(await this.redis.allow(smsDayKey(), this.env.SMS_DAILY_BUDGET * SMS_WARN_AT, SMS_DAY_SECONDS))) {
      this.logger.warn(`SMS to ${maskPhone(phone)} not sent: today's limit is nearly used up`);
      return;
    }
    if (this.env.SMS_PROVIDER === 'log') this.logger.log(`[dev SMS] ${maskPhone(phone)} → ${text}`);
    await this.redis.client.lpush(SMS_QUEUE, JSON.stringify({ phone, text }));
  }
}

function maskPhone(p: string): string {
  return p.length >= 4 ? `••••••${p.slice(-4)}` : '••••';
}
