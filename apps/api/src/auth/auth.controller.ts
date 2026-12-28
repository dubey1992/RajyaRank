import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import {
  changePasswordSchema,
  passwordForgotSchema,
  passwordResetSchema,
  staffLoginSchema,
  staffMfaVerifySchema,
  studentLoginSchema,
  studentOtpRequestSchema,
  studentOtpVerifySchema,
  studentPasswordForgotSchema,
  emailCodeRequestSchema,
  emailCodeVerifySchema,
  childSignUpRequestSchema,
  childSignUpVerifySchema,
  chooseAccountSchema,
  studentPasswordResetSchema,
  studentSignupRequestSchema,
  studentSignupVerifySchema,
  updateLocaleSchema,
  updateProfileSchema,
  requestPhoneChangeSchema,
  confirmPhoneChangeSchema,
  type ChangePassword,
  type UpdateProfile,
  type RequestPhoneChange,
  type ConfirmPhoneChange,
  type EmailCodeRequest,
  type EmailCodeVerify,
  type ChildSignUpRequest,
  type ChildSignUpVerify,
  type ChooseAccount,
} from '@rajyarank/contracts';
import { ENV } from '../config/config.module';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { AllowSuspendedOrg } from '../common/decorators/allow-suspended-org.decorator';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AuthService } from './auth.service';
import { StudentSignInService } from './student-sign-in.service';
import { SessionService } from './session.service';
import { TrustedDeviceService } from './trusted-device.service';
import { MfaService } from './mfa.service';
import { TRUSTED_DEVICE_COOKIE } from './cookies';
import { sha256 } from '../common/crypto.util';
import type { AccessClaims } from './token.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly signIn: StudentSignInService,
    private readonly sessions: SessionService,
    private readonly trustedDevices: TrustedDeviceService,
    private readonly mfa: MfaService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  // ── MFA enrollment (authenticated; used after invitation accept) ──
  @Post('mfa/enroll')
  async enrollMfa(@CurrentPrincipal() principal: Principal) {
    return this.mfa.enroll(principal.userId, `staff:${principal.userId}`);
  }

  @Post('mfa/confirm')
  async confirmMfa(
    @CurrentPrincipal() principal: Principal,
    @Body() body: { code: string },
  ) {
    const ok = await this.mfa.confirmEnrollment(principal.userId, body.code ?? '');
    return { confirmed: ok };
  }

  // ── Student ──
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('student/otp/request')
  async studentOtpRequest(
    @Body(new ZodValidationPipe(studentOtpRequestSchema)) body: { phone: string },
    @Req() req: Request,
  ) {
    const { expiresInSeconds } = await this.auth.studentOtpRequest(body.phone, req.ip);
    return { requested: true, expiresInSeconds };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('student/otp/verify')
  async studentOtpVerify(
    @Body(new ZodValidationPipe(studentOtpVerifySchema)) body: { phone: string; code: string; referralCode?: string; name?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.studentOtpVerify(body.phone, body.code, res, req.ip, req.header('user-agent') ?? undefined, body.referralCode, body.name);
  }

  // ── Student email code, and a child on a parent's email (OL-01) ──
  @Public()
  @PublicPage()
  @Get('student/methods')
  methods() {
    return this.signIn.methods();
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('student/email-code/request')
  async emailCodeRequest(@Body(new ZodValidationPipe(emailCodeRequestSchema)) body: EmailCodeRequest, @Req() req: Request) {
    return { requested: true, ...(await this.signIn.requestEmailCode(body.email, body.locale, req.ip)) };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('student/email-code/verify')
  emailCodeVerify(@Body(new ZodValidationPipe(emailCodeVerifySchema)) body: EmailCodeVerify, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.signIn.verifyEmailCode(body, { res, ip: req.ip, userAgent: req.header('user-agent') });
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('student/email-code/choose')
  chooseAccount(@Body(new ZodValidationPipe(chooseAccountSchema)) body: ChooseAccount, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.signIn.chooseAccount(body.pickToken, body.userId, { res, ip: req.ip, userAgent: req.header('user-agent') });
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('student/child/request')
  async childRequest(@Body(new ZodValidationPipe(childSignUpRequestSchema)) body: ChildSignUpRequest, @Req() req: Request) {
    return { requested: true, ...(await this.signIn.requestChildSignUp(body, req.ip)) };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('student/child/verify')
  childVerify(@Body(new ZodValidationPipe(childSignUpVerifySchema)) body: ChildSignUpVerify, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.signIn.verifyChildSignUp(body, { res, ip: req.ip, userAgent: req.header('user-agent') });
  }

  // ── Student email + password ──
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('student/signup/request')
  async studentSignupRequest(
    @Body(new ZodValidationPipe(studentSignupRequestSchema)) body: { email: string },
    @Req() req: Request,
  ) {
    await this.auth.studentSignupRequest(body.email, req.ip);
    return { requested: true };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('student/signup/verify')
  async studentSignupVerify(
    @Body(new ZodValidationPipe(studentSignupVerifySchema)) body: { email: string; code: string; password: string; referralCode?: string; name?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.studentSignupVerify(body.email, body.code, body.password, res, req.ip, req.header('user-agent') ?? undefined, body.referralCode, body.name);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('student/login')
  async studentLogin(
    @Body(new ZodValidationPipe(studentLoginSchema)) body: { email: string; password: string; remember?: boolean },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.studentLogin(body.email, body.password, res, req.ip, req.header('user-agent') ?? undefined, body.remember ?? false);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('student/password/forgot')
  async studentPasswordForgot(
    @Body(new ZodValidationPipe(studentPasswordForgotSchema)) body: { email: string },
    @Req() req: Request,
  ) {
    await this.auth.studentPasswordForgot(body.email, req.ip);
    return { requested: true };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('student/password/reset')
  async studentPasswordReset(
    @Body(new ZodValidationPipe(studentPasswordResetSchema)) body: { email: string; code: string; password: string },
    @Req() req: Request,
  ) {
    await this.auth.studentPasswordReset(body.email, body.code, body.password, req.ip, req.header('user-agent') ?? undefined);
    return { reset: true };
  }

  // ── Student Google sign-in ──
  @Public()
  @Get('student/google/start')
  googleStart(@Query('ref') ref: string | undefined, @Res() res: Response) {
    if (!this.auth.googleConfigured()) {
      return res.redirect(`${this.env.WEB_PUBLIC_URL}/hi/login?error=google_unavailable`);
    }
    const state = randomUUID();
    res.cookie('rr_oauth_state', state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.env.COOKIE_SECURE,
      maxAge: 600_000,
      path: '/',
    });
    // The web app's own rr_ref cookie (set by middleware.ts) is scoped to its
    // own domain and never reaches api.* on this cross-origin navigation —
    // carried here as a query param instead (see login/page.tsx's Google
    // link) and round-tripped through the same short-lived cookie mechanism
    // rr_oauth_state already uses, so it survives the redirect to Google
    // and back.
    if (ref && ref.length <= 40) {
      res.cookie('rr_oauth_ref', ref, {
        httpOnly: true,
        sameSite: 'lax',
        secure: this.env.COOKIE_SECURE,
        maxAge: 600_000,
        path: '/',
      });
    }
    return res.redirect(this.auth.googleAuthUrl(state));
  }

  @Public()
  @Get('student/google/callback')
  async googleCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const webBase = this.env.WEB_PUBLIC_URL;
    const cookies = req.cookies as Record<string, string> | undefined;
    const cookieState = cookies?.['rr_oauth_state'];
    if (!code || !state || !cookieState || state !== cookieState) {
      return res.redirect(`${webBase}/hi/login?error=google_failed`);
    }
    res.clearCookie('rr_oauth_state', { path: '/' });
    const referralCode = cookies?.['rr_oauth_ref'];
    if (referralCode) res.clearCookie('rr_oauth_ref', { path: '/' });
    try {
      const home = await this.auth.googleCallback(code, res, req.ip, req.header('user-agent') ?? undefined, referralCode);
      return res.redirect(`${webBase}/hi${home}`);
    } catch {
      return res.redirect(`${webBase}/hi/login?error=google_failed`);
    }
  }

  // ── Staff password reset ──
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('staff/password/forgot')
  async passwordForgot(
    @Body(new ZodValidationPipe(passwordForgotSchema)) body: { workEmail: string },
    @Req() req: Request,
  ) {
    await this.auth.passwordForgot(body.workEmail, req.ip);
    return { requested: true };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('staff/password/reset')
  async passwordReset(
    @Body(new ZodValidationPipe(passwordResetSchema)) body: { workEmail: string; code: string; password: string },
    @Req() req: Request,
  ) {
    await this.auth.passwordReset(body.workEmail, body.code, body.password, req.ip, req.header('user-agent') ?? undefined);
    return { reset: true };
  }

  // ── Staff ──
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('staff/login')
  async staffLogin(
    @Body(new ZodValidationPipe(staffLoginSchema)) body: { workEmail: string; password: string; remember?: boolean },
    @Req() req: Request & { cookies?: Record<string, string> },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.staffLogin(
      body.workEmail,
      body.password,
      res,
      req.ip,
      req.header('user-agent') ?? undefined,
      body.remember ?? false,
      req.cookies?.[TRUSTED_DEVICE_COOKIE],
    );
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('staff/mfa/verify')
  async staffMfaVerify(
    @Body(new ZodValidationPipe(staffMfaVerifySchema)) body: { mfaToken: string; totp: string; trustDevice?: boolean },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.staffMfaVerify(
      body.mfaToken,
      body.totp,
      res,
      req.ip,
      req.header('user-agent') ?? undefined,
      body.trustDevice ?? false,
    );
  }

  /** Completes the mandatory MFA_SETUP_REQUIRED step from staff/login — same
   *  request shape as staff/mfa/verify (mfaToken + totp + trustDevice), just
   *  routed to confirmEnrollment instead of an already-ACTIVE factor. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('staff/mfa/setup/confirm')
  async staffMfaSetupConfirm(
    @Body(new ZodValidationPipe(staffMfaVerifySchema)) body: { mfaToken: string; totp: string; trustDevice?: boolean },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.staffMfaSetupConfirm(
      body.mfaToken,
      body.totp,
      res,
      req.ip,
      req.header('user-agent') ?? undefined,
      body.trustDevice ?? false,
    );
  }

  // ── Session lifecycle ──
  @Public()
  // Higher than the other auth limits: the website's server refreshes sessions
  // for all its visitors from a few shared addresses. The token is a long
  // random value, so this is not a guessing risk.
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.refresh(req, res);
  }

  @AllowSuspendedOrg()
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(req as Request & { auth?: AccessClaims }, res);
  }

  @AllowSuspendedOrg()
  @Post('logout-all')
  async logoutAll(
    @CurrentPrincipal() principal: Principal,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.logoutAll(principal.userId, principal.kind, res);
  }

  @AllowSuspendedOrg()
  @PublicPage()
  @Get('me')
  async me(@CurrentPrincipal() principal: Principal, @Req() req: Request & { auth?: AccessClaims }) {
    return this.auth.me(
      principal.userId,
      principal.roleKeys,
      [...principal.permissionCodes],
      req.auth?.assurance ?? 'AAL1',
      principal.orgId ? (principal.orgSubscriptionActive ?? false) : null,
      principal.suspendedOrgId ? true : principal.orgId ? principal.orgActive === false : false,
      !!principal.suspendedOrgId,
    );
  }

  @Get('sessions')
  async listSessions(@CurrentPrincipal() principal: Principal, @Req() req: Request & { auth?: AccessClaims }) {
    return this.sessions.list(principal.userId, req.auth?.sid);
  }

  @Delete('sessions/:id')
  async revokeSession(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    await this.sessions.revoke(id, principal.userId);
    return { revoked: true };
  }

  @Get('trusted-devices')
  async listTrustedDevices(@CurrentPrincipal() principal: Principal, @Req() req: Request & { cookies?: Record<string, string> }) {
    const raw = req.cookies?.[TRUSTED_DEVICE_COOKIE];
    return this.trustedDevices.list(principal.userId, raw ? sha256(raw) : undefined);
  }

  @Delete('trusted-devices/:id')
  async revokeTrustedDevice(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    await this.trustedDevices.revoke(id, principal.userId);
    return { revoked: true };
  }

  @Post('locale')
  async setLocale(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(updateLocaleSchema)) body: { locale: 'hi' | 'en' },
  ) {
    await this.auth.updateLocale(principal.userId, body.locale);
    return { locale: body.locale };
  }

  @Get('me/profile')
  getProfile(@CurrentPrincipal() principal: Principal) {
    return this.auth.getProfile(principal.userId);
  }

  @Patch('me/profile')
  updateProfile(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfile,
  ) {
    return this.auth.updateProfile(principal.userId, body);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('me/phone/request-otp')
  requestPhoneChange(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(requestPhoneChangeSchema)) body: RequestPhoneChange,
    @Req() req: Request,
  ) {
    return this.auth.requestPhoneChange(principal.userId, body.phone, req.ip);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('me/phone/confirm')
  confirmPhoneChange(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(confirmPhoneChangeSchema)) body: ConfirmPhoneChange,
  ) {
    return this.auth.confirmPhoneChange(principal.userId, body.phone, body.code);
  }

  @Patch('me/password')
  async changePassword(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePassword,
    @Req() req: Request,
  ) {
    await this.auth.changePassword(principal.userId, body.currentPassword, body.newPassword, req.ip, req.header('user-agent') ?? undefined);
    return { changed: true };
  }
}
