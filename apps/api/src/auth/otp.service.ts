import { Inject, Injectable } from '@nestjs/common';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { NotifierService } from '../notifications/notifier.service';
import { otpCodeEmail } from '../notifications/email-templates/auth';
import { numericOtp, safeEqualHex, sha256 } from '../common/crypto.util';
import { AppError } from '../common/errors/app-error';

type Purpose = 'STUDENT_LOGIN' | 'STAFF_LOGIN' | 'EMAIL_VERIFY' | 'PASSWORD_RESET' | 'STEP_UP' | 'PHONE_CHANGE' | 'PARENT_CONSENT';

@Injectable()
export class OtpService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly notifier: NotifierService,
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
    const okDest = await this.redis.allow(`otp:req:${purpose}:${destination}`, 5, 15 * 60);
    const okIp = ip ? await this.redis.allow(`otp:ip:${ip}`, 20, 15 * 60) : true;
    if (!okDest || !okIp) throw AppError.otpTooManyAttempts();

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
    if (challenge.attempts >= challenge.maxAttempts) throw AppError.otpTooManyAttempts();

    // TESTING ONLY: a fixed bypass code accepted on local dev only, so a
    // developer doesn't need to read the dev SMS log. Staging is a real,
    // internet-reachable deployment — this must never be reachable there
    // (or in preproduction/production).
    const devBypass = this.env.APP_ENV === 'local' && code === '555555';

    if (!devBypass && !safeEqualHex(challenge.codeHash, sha256(code))) {
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
      });
      throw AppError.otpInvalid();
    }
    await this.prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: new Date() },
    });
  }
}
