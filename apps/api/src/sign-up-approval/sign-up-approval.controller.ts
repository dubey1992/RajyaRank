import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Principal } from '@rajyarank/auth';
import { approvalContactSchema, rejectSignUpSchema, signUpApprovalsQuerySchema, testNotificationSchema, type ApprovalContact, type RejectSignUp, type SignUpApprovalsQuery, type TestNotification } from '@rajyarank/contracts';
import { RequirePermission } from '../authz/decorators';
import { AllowWaitingApproval } from '../common/decorators/allow-waiting-approval.decorator';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SignUpApprovalService } from './sign-up-approval.service';

const SUPER_ADMIN = { roles: ['SUPER_ADMIN' as const] };
const TO_CHANGE = { ...SUPER_ADMIN, assurance: 'AAL2' as const };
const QUERY = new ZodValidationPipe<SignUpApprovalsQuery>(signUpApprovalsQuerySchema as never);

@Controller()
export class SignUpApprovalController {
  constructor(private readonly approvals: SignUpApprovalService) {}

  @AllowWaitingApproval()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Put('auth/me/approval-contact')
  saveContact(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(approvalContactSchema as never)) body: ApprovalContact) {
    return this.approvals.saveContact(p.userId, body.phone);
  }

  @Get('admin/sign-up-approvals')
  @RequirePermission('org.manage', SUPER_ADMIN)
  list(@Query(QUERY) query: SignUpApprovalsQuery) {
    return this.approvals.list(query);
  }

  @Get('admin/sign-up-approvals/count')
  @RequirePermission('org.manage', SUPER_ADMIN)
  counts() {
    return this.approvals.counts();
  }

  @Get('admin/sign-up-approvals/links')
  @RequirePermission('org.manage', SUPER_ADMIN)
  links() {
    return this.approvals.links();
  }

  /** Goes to the signed-in Super Admin's own phone and nobody else's. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('admin/sign-up-approvals/test-notification')
  @HttpCode(200)
  @RequirePermission('org.manage', SUPER_ADMIN)
  test(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(testNotificationSchema)) body: TestNotification) {
    return this.approvals.sendTest(p.userId, body.endpoint);
  }

  @Post('admin/sign-up-approvals/:userId/approve')
  @HttpCode(200)
  @RequirePermission('org.manage', TO_CHANGE)
  approve(@CurrentPrincipal() p: Principal, @Param('userId') userId: string) {
    return this.approvals.approve(p, userId);
  }

  @Post('admin/sign-up-approvals/:userId/reject')
  @HttpCode(200)
  @RequirePermission('org.manage', TO_CHANGE)
  reject(@CurrentPrincipal() p: Principal, @Param('userId') userId: string, @Body(new ZodValidationPipe(rejectSignUpSchema)) body: RejectSignUp) {
    return this.approvals.reject(p, userId, body.note);
  }
}
