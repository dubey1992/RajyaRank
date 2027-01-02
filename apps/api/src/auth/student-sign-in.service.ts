import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { Prisma } from '@prisma/client';
import type { ApiEnv } from '@rajyarank/config/env';
import type { ChildSignUpRequest, ChildSignUpVerify, EmailCodeResult, EmailCodeVerify, SignInMethods } from '@rajyarank/contracts';
import { ENV } from '../config/config.module';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { otpCodeEmail, parentConsentEmail } from '../notifications/email-templates/auth';
import { AppError } from '../common/errors/app-error';
import { isUnder18 } from '../student/parent-consent.util';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';

/** Written by the worker while SMS can't be delivered (apps/worker/src/sms.ts). */
export const SMS_DOWN_KEY = 'rr:sms:down';
/** Longer than a login code: the parent may not be next to the child. */
const PARENT_CODE_TTL_SECONDS = 30 * 60;
const PICK_TTL_SECONDS = 10 * 60;
const MAX_CHILDREN_PER_EMAIL = 10;

type Where = { res: Response; ip?: string; userAgent?: string };

/** The ways in that don't depend on SMS (OL-01). See docs/sign-in.md. */
@Injectable()
export class StudentSignInService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    private readonly auth: AuthService,
    private readonly otp: OtpService,
  ) {}

  async methods(): Promise<SignInMethods> {
    if (!(await this.features.isOn('sign_in_options'))) return { emailCode: false, phone: false, google: false, smsDown: false };
    return { emailCode: true, phone: true, google: this.auth.googleConfigured(), smsDown: await this.smsDown() };
  }

  private async smsDown(): Promise<boolean> {
    if (this.env.SMS_PROVIDER === 'log' && this.env.APP_ENV !== 'local') return true;
    if (!(await this.features.isOn('phone_codes'))) return true;
    // Redis trouble must not hide the sign-in screen's other choices.
    return !!(await this.redis.client.get(SMS_DOWN_KEY).catch(() => null));
  }

  /** The answer is the same whether or not the address has an account. */
  async requestEmailCode(email: string, locale: 'hi' | 'en', ip?: string): Promise<{ expiresInSeconds: number }> {
    await this.features.assertOn('sign_in_options', {}, locale === 'hi');
    const ttlSeconds = this.env.OTP_TTL;
    await this.otp.request(email, 'EMAIL', 'STUDENT_LOGIN', ip, { ttlSeconds, locale, build: (code, minutes) => otpCodeEmail(locale, code, minutes) });
    return { expiresInSeconds: ttlSeconds };
  }

  async verifyEmailCode(dto: EmailCodeVerify, at: Where): Promise<EmailCodeResult> {
    await this.features.assertOn('sign_in_options', {}, dto.locale === 'hi');
    await this.otp.verify(dto.email, 'STUDENT_LOGIN', dto.code);

    const found = await this.prisma.user.findMany({
      where: { kind: 'STUDENT', deletedAt: null, OR: [{ email: dto.email }, { studentProfile: { signInEmail: dto.email } }] },
      select: { id: true, email: true, displayName: true, status: true },
      orderBy: { createdAt: 'asc' },
    });
    const open = found.filter((u) => u.status === 'ACTIVE' || u.status === 'PENDING_SETUP');
    if (found.length && !open.length) throw AppError.accountDisabled();

    if (open.length > 1) {
      const pickToken = randomBytes(24).toString('hex');
      await this.redis.client.set(pickKey(pickToken), JSON.stringify(open.map((u) => u.id)), 'EX', PICK_TTL_SECONDS);
      return { status: 'CHOOSE', pickToken, accounts: open.map((u) => ({ id: u.id, name: u.displayName })) };
    }
    const user = open[0] ?? (await this.createOwnAccount(dto));
    // The code proves the mailbox, but only for the account it belongs to.
    if (user.email === dto.email) await this.prisma.user.update({ where: { id: user.id }, data: { emailVerified: true, status: 'ACTIVE' } });
    return this.signIn(user.id, at, 'auth.login.email_code');
  }

  async chooseAccount(pickToken: string, userId: string, at: Where): Promise<EmailCodeResult> {
    // Read and delete together, so one token opens one account.
    const [[, raw]] = (await this.redis.client.multi().get(pickKey(pickToken)).del(pickKey(pickToken)).exec()) as [[unknown, string | null], unknown];
    const allowed = raw ? (JSON.parse(raw) as string[]) : [];
    if (!allowed.includes(userId)) throw AppError.otpExpired();
    const user = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null, status: { in: ['ACTIVE', 'PENDING_SETUP'] } }, select: { id: true } });
    if (!user) throw AppError.accountDisabled();
    await this.prisma.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } });
    return this.signIn(userId, at, 'auth.login.email_code');
  }

  /** The parent's email carries the same consent wording as SS-01, so the code
   *  also counts as their consent. */
  async requestChildSignUp(dto: ChildSignUpRequest, ip?: string): Promise<{ expiresInSeconds: number }> {
    await this.features.assertOn('sign_in_options', {}, dto.locale === 'hi');
    this.assertChild(dto);
    await this.otp.request(dto.parentEmail, 'EMAIL', 'PARENT_CONSENT', ip, {
      ttlSeconds: PARENT_CODE_TTL_SECONDS,
      locale: dto.locale,
      build: (code, minutes) => parentConsentEmail(dto.locale, code, minutes, { signIn: true }),
    });
    return { expiresInSeconds: PARENT_CODE_TTL_SECONDS };
  }

  async verifyChildSignUp(dto: ChildSignUpVerify, at: Where): Promise<EmailCodeResult> {
    await this.features.assertOn('sign_in_options', {}, dto.locale === 'hi');
    this.assertChild(dto);
    await this.otp.verify(dto.parentEmail, 'PARENT_CONSENT', dto.code);

    const children = await this.prisma.user.findMany({
      where: { kind: 'STUDENT', deletedAt: null, studentProfile: { signInEmail: dto.parentEmail } },
      select: { id: true, displayName: true, status: true, studentProfile: { select: { dateOfBirth: true } } },
    });
    // Signing up twice opens the account that already exists.
    const same = children.find(
      (c) => c.displayName?.toLowerCase() === dto.childName.toLowerCase() && c.studentProfile?.dateOfBirth?.toISOString().slice(0, 10) === dto.dateOfBirth,
    );
    if (same) {
      if (same.status !== 'ACTIVE') throw AppError.accountDisabled();
      return this.signIn(same.id, at, 'auth.login.email_code');
    }
    if (children.length >= MAX_CHILDREN_PER_EMAIL) {
      throw AppError.conflict(dto.locale === 'hi' ? 'इस ईमेल से बहुत सारे खाते जुड़े हैं। दूसरा ईमेल इस्तेमाल करें।' : 'Too many accounts use this email. Use a different one.');
    }

    const now = new Date();
    const user = await this.auth.createStudent({ displayName: dto.childName, locale: dto.locale }, dto.referralCode, {
      fullName: dto.childName,
      dateOfBirth: new Date(dto.dateOfBirth),
      isMinor: true,
      signInEmail: dto.parentEmail,
      parentConsent: { create: { parentEmail: dto.parentEmail, parentPhone: dto.parentPhone, otpSentAt: now, otpVerifiedAt: now, verifiedBy: 'EMAIL' } },
    }, dto.parentPhone);
    await this.audit.record({ actorUserId: user.id, action: 'parent_consent.verified', targetType: 'User', targetId: user.id, result: 'SUCCESS', after: { verifiedBy: 'EMAIL', at: 'sign_up' } });
    return this.signIn(user.id, at, 'auth.signup');
  }

  private assertChild(dto: ChildSignUpRequest): void {
    if (isUnder18(new Date(dto.dateOfBirth))) return;
    const message = dto.locale === 'hi' ? 'यह तरीका 18 साल से कम उम्र के लिए है। अपने ईमेल से साइन इन करें।' : 'This is for under-18s. Sign in with your own email instead.';
    throw new AppError('VALIDATION_FAILED', HttpStatus.UNPROCESSABLE_ENTITY, message, [{ path: 'dateOfBirth', message }]);
  }

  private async createOwnAccount(dto: EmailCodeVerify): Promise<{ id: string; email: string | null }> {
    try {
      return await this.auth.createStudent({ email: dto.email, emailVerified: true, locale: dto.locale, displayName: dto.name?.trim() || undefined }, dto.referralCode);
    } catch (err) {
      // Two tabs can verify at once; the second one joins the first's account.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      return this.prisma.user.findFirstOrThrow({ where: { kind: 'STUDENT', email: dto.email, deletedAt: null } });
    }
  }

  private async signIn(userId: string, at: Where, action: string): Promise<EmailCodeResult> {
    return { status: 'SIGNED_IN', ...(await this.auth.signInStudent(userId, at.res, at.ip, at.userAgent, action)) };
  }
}

const pickKey = (token: string) => `signin-pick:${token}`;
