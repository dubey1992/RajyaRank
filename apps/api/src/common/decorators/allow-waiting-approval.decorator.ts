import { SetMetadata } from '@nestjs/common';

export const ALLOW_WAITING_APPROVAL_KEY = 'rr:allowWaitingApproval';
/** Narrow exception to AccessGuard's lockout of a student whose sign-up isn't
 *  approved. Only for what the waiting screen itself needs: knowing where they
 *  stand, leaving a number, notifications, language, signing out and asking for
 *  the account to be deleted. Everything else stays closed. */
export const AllowWaitingApproval = () => SetMetadata(ALLOW_WAITING_APPROVAL_KEY, true);
