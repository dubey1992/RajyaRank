import { Inject, Injectable } from '@nestjs/common';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { NotifierService } from '../notifications/notifier.service';
import { otpCodeEmail } from '../notifications/email-templates/auth';
import { numericOtp, safeEqualHex, sha256 } from '../common/crypto.util';
import { AppError } from '../common/errors/app-error';
import { SmsLimitsService } from './sms-limits.service';

type Purpose = 'STUDENT_LOGIN' | 'STAFF_LOGIN' | 'EMAIL_VERIFY' | 'PASSWORD_RESET' | 'STEP_UP' | 'PHONE_CHANGE' | 'PARENT_CONSENT' | 'PARENT_PROGRESS' | 'FAMILY_PLAN';

@Injectable()
export class OtpService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly notifier: NotifierService,
    private readonly smsLimits: SmsLimitsService,
  ) {}

  /** Create + dispatch an OTP. Rate-limited per destination and per IP. `email`
   *  replaces the standard email's wording, and can give the code longer. */
  async request(
    destination: string,
    channel: 'SMS' | 'EMAIL',
    purpose: Purpose,
    ip?: string,
    email?: { ttlSeconds: number; locale: 'hi' | 'en'; build: (code: string, ttlMinutes: number) => { subject: string; html: string } },
  ): Promise<void> {
    // TESTING ONLY: see AUTH_DEV_SKIP_RATE_LIMIT's definition in env.ts —
    // every e2e spec's sign-ins share one address (the test runner).
    const skipRateLimit = this.env.APP_ENV === 'local' && this.env.AUTH_DEV_SKIP_RATE_LIMIT;
    const okDest = skipRateLimit || (await this.redis.allow(`otp:req:${purpose}:${destination}`, 5, 15 * 60));
    const okIp = skipRateLimit || !ip || (await this.redis.allow(`otp:ip:${ip}`, 20, 15 * 60));
    if (!okDest || !okIp) throw AppError.otpTooManyAttempts();
    if (channel === 'SMS') await this.smsLimits.take(destination);

    const code = numericOtp();
    const ttl = email?.ttlSeconds ?? this.env.OTP_TTL;
    const expiresAt = new Date(Date.now() + ttl * 1000);
    await this.prisma.otpChallenge.create({
      data: {
        channel,
        purpose,
        destination,
        codeHash: sha256(code),
        maxAttempts: this.env.OTP_MAX_ATTEMPTS,
        expiresAt,
        ip: ip ?? null,
      },
    });
    if (channel === 'SMS') await this.notifier.sendOtpSms(destination, code);
    else {
      const minutes = Math.round(ttl / 60);
      const { subject, html } = email ? email.build(code, minutes) : otpCodeEmail('en', code, minutes);
      await this.notifier.sendEmail({ to: destination, subject, html, locale: email?.locale ?? 'en' });
    }
  }

  /** Verify + consume the latest live OTP for a destination/purpose. */
  async verify(destination: string, purpose: Purpose, code: string): Promise<void> {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { destination, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!challenge) throw AppError.otpInvalid();
    if (challenge.expiresAt.getTime() < Date.now()) throw AppError.otpExpired();
    // One step in the database, before looking at the code: guesses sent at the
    // same moment must not all pass a check made first and counted later.
    const counted = await this.prisma.otpChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, attempts: { lt: challenge.maxAttempts } },
      data: { attempts: { increment: 1 } },
    });
    if (!counted.count) throw AppError.otpTooManyAttempts();

    // TESTING ONLY: a fixed bypass code accepted on local dev only, so a
    // developer doesn't need to read the dev SMS log. Staging is a real,
    // internet-reachable deployment — this must never be reachable there
    // (or in preproduction/production).
    const devBypass = this.env.APP_ENV === 'local' && code === '555555';

    if (!devBypass && !safeEqualHex(challenge.codeHash, sha256(code))) throw AppError.otpInvalid();
    // A code works once, even when it arrives twice together.
    const used = await this.prisma.otpChallenge.updateMany({ where: { id: challenge.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (!used.count) throw AppError.otpInvalid();
  }
}
