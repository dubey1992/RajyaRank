import { HttpException, HttpStatus } from '@nestjs/common';
import { NOT_APPROVED_MESSAGE, WAITING_APPROVAL_MESSAGE, type ErrorCode } from '@rajyarank/contracts';

/**
 * Domain error carrying a stable machine-readable code. The exception filter
 * renders it into the standard error envelope. Human-facing text is a safe
 * default; clients localize by `code`.
 */
export class AppError extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    status: HttpStatus,
    message: string,
    public readonly fieldErrors?: { path: string; message: string }[],
  ) {
    super({ code, message, fieldErrors }, status);
  }

  static permissionDenied(message = 'You do not have permission to perform this action.') {
    return new AppError('PERMISSION_DENIED', HttpStatus.FORBIDDEN, message);
  }
  static invalidCredentials() {
    return new AppError('AUTH_INVALID_CREDENTIALS', HttpStatus.UNAUTHORIZED, 'Incorrect credentials.');
  }
  static accountLocked() {
    return new AppError('ACCOUNT_LOCKED', HttpStatus.TOO_MANY_REQUESTS, 'Account temporarily locked.');
  }
  static accountDisabled() {
    return new AppError('ACCOUNT_DISABLED', HttpStatus.FORBIDDEN, 'This account is not active.');
  }
  /** 403, never 401: a 401 would sign the app out. */
  static waitingApproval() {
    return new AppError('ACCOUNT_WAITING_APPROVAL', HttpStatus.FORBIDDEN, WAITING_APPROVAL_MESSAGE);
  }
  static notApproved() {
    return new AppError('ACCOUNT_NOT_APPROVED', HttpStatus.FORBIDDEN, NOT_APPROVED_MESSAGE);
  }
  static institutionSuspended() {
    return new AppError(
      'INSTITUTION_SUSPENDED',
      HttpStatus.FORBIDDEN,
      'This institution is currently suspended. Contact RajyaRank support to reactivate access.',
    );
  }
  static mfaRequired() {
    return new AppError('AUTH_MFA_REQUIRED', HttpStatus.UNAUTHORIZED, 'Two-factor authentication required.');
  }
  static mfaInvalid() {
    return new AppError('AUTH_MFA_INVALID', HttpStatus.UNAUTHORIZED, 'Invalid authenticator code.');
  }
  static sessionExpired() {
    return new AppError('AUTH_INVALID_CREDENTIALS', HttpStatus.UNAUTHORIZED, 'Session expired. Please sign in again.');
  }
  static otpInvalid() {
    return new AppError('AUTH_OTP_INVALID', HttpStatus.BAD_REQUEST, 'Invalid verification code.');
  }
  static otpExpired() {
    return new AppError('AUTH_OTP_EXPIRED', HttpStatus.BAD_REQUEST, 'Verification code expired.');
  }
  static otpTooManyAttempts() {
    return new AppError('AUTH_OTP_TOO_MANY_ATTEMPTS', HttpStatus.TOO_MANY_REQUESTS, 'Too many attempts.');
  }
  static invitationInvalid() {
    return new AppError('INVITATION_INVALID', HttpStatus.BAD_REQUEST, 'Invalid invitation.');
  }
  static invitationExpired() {
    return new AppError('INVITATION_EXPIRED', HttpStatus.GONE, 'This invitation has expired.');
  }
  static notFound(message = 'Not found.') {
    return new AppError('NOT_FOUND', HttpStatus.NOT_FOUND, message);
  }
  static contentStateInvalid(message = 'This action is not allowed in the current content state.') {
    return new AppError('CONTENT_STATE_INVALID', HttpStatus.CONFLICT, message);
  }
  static versionConflict(message = 'The content changed since you loaded it. Reload and retry.') {
    return new AppError('CONTENT_VERSION_CONFLICT', HttpStatus.CONFLICT, message);
  }
  static assetNotReady(message = 'The linked asset is not ready.') {
    return new AppError('ASSET_NOT_READY', HttpStatus.CONFLICT, message);
  }
  static entitlementRequired(message = 'You need to enrol in this course to access it.') {
    return new AppError('ENTITLEMENT_REQUIRED', HttpStatus.PAYMENT_REQUIRED, message);
  }
  static paymentSignatureInvalid(message = 'Payment could not be verified.') {
    return new AppError('PAYMENT_SIGNATURE_INVALID', HttpStatus.BAD_REQUEST, message);
  }
  static couponInvalid(message = 'This coupon cannot be applied.') {
    return new AppError('COUPON_INVALID', HttpStatus.CONFLICT, message);
  }
  /** Distinct from the generic conflict() so clients can reliably branch on
   *  `code` (e.g. offer a "go buy a plan" prompt) instead of matching text. */
  static subscriptionRequired(message = 'An active Subscription Plan is required for this.') {
    return new AppError('SUBSCRIPTION_REQUIRED', HttpStatus.CONFLICT, message);
  }
  static conflict(message = 'Conflict.') {
    return new AppError('CONFLICT', HttpStatus.CONFLICT, message);
  }
  /** 409, not 503: a pause is deliberate, and a 5xx would set off outage alarms
   *  and make the web server retry. Clients branch on the code. */
  static featurePaused(message = 'This feature is paused. Please try again later.') {
    return new AppError('FEATURE_PAUSED', HttpStatus.CONFLICT, message);
  }
  /** Tutor problems are 409 for the same reason as featurePaused. */
  static tutor(code: 'TUTOR_BUSY' | 'TUTOR_OFF' | 'TUTOR_RESTING' | 'TUTOR_LIMIT', message: string) {
    return new AppError(code, HttpStatus.CONFLICT, message);
  }
  static parentConsentRequired(hi = false) {
    return new AppError(
      'PARENT_CONSENT_REQUIRED',
      HttpStatus.CONFLICT,
      hi
        ? 'पहले अपने अभिभावक से सहमति लें। rajyarank.com पर RajyaRank AI ट्यूटर खोलें और अभिभावक का ईमेल भरें।'
        : 'A parent needs to agree first. Open RajyaRank AI Tutor on rajyarank.com and enter your parent’s email.',
    );
  }
  /** The message is for apps with no "Ask my parent" button; the website shows
   *  its own screen for this code. */
  static parentPaymentRequired(hi = false) {
    return new AppError(
      'PARENT_PAYMENT_REQUIRED',
      HttpStatus.CONFLICT,
      hi
        ? 'आपकी उम्र 18 साल से कम है, इसलिए भुगतान अभिभावक करेंगे। rajyarank.com पर यही चीज़ खोलें और उन्हें भुगतान का लिंक भेजें।'
        : 'You’re under 18, so a parent needs to pay. Open this on rajyarank.com and send them a payment link.',
    );
  }
  /** The free days or a plan ended ("one student plan"). The website shows its
   *  own screen for this code; the message is for the app. */
  static planEnded(wasPaid: boolean, hi = false) {
    return new AppError(
      'PLAN_ENDED',
      HttpStatus.CONFLICT,
      hi
        ? `${wasPaid ? 'आपका प्लान खत्म हो गया है।' : 'आपके मुफ़्त दिन पूरे हो गए हैं।'} आगे पढ़ने के लिए rajyarank.com पर प्लान चुनें। आपका पुराना काम सुरक्षित है।`
        : `Your ${wasPaid ? 'plan has' : 'free days have'} ended. Choose a plan on rajyarank.com to carry on. Your earlier work is safe.`,
    );
  }
  /** Not 401: the website answers a 401 by trying to renew a sign-in. */
  static demoToken(status: 'invalid' | 'expired') {
    return status === 'expired'
      ? new AppError('DEMO_TOKEN_EXPIRED', HttpStatus.GONE, 'The time to add details has passed. We already have your request.')
      : new AppError('DEMO_TOKEN_INVALID', HttpStatus.FORBIDDEN, 'This request can’t be changed from here.');
  }
  static lessonEngagementInsufficient(message = 'Spend a bit more time on this lesson before marking it complete.') {
    return new AppError('LESSON_ENGAGEMENT_INSUFFICIENT', HttpStatus.CONFLICT, message);
  }
}
