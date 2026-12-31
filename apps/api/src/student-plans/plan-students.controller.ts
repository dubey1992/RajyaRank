import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@rajyarank/auth';
import { addFreeDaysSchema, changeStudentPlanSchema, planStudentsQuerySchema, refundStudentPlanSchema, removeFamilyChildSchema, resendPlanReminderSchema, type AddFreeDays, type ChangeStudentPlan, type PlanStudentsQuery, type RefundStudentPlan, type RemoveFamilyChild, type ResendPlanReminder } from '@rajyarank/contracts';
import { RequirePermission } from '../authz/decorators';
import { StudentPlanPurchasesService } from '../billing/student-plan-purchases.service';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PlanStudentActionsService } from './plan-student-actions.service';
import { PlanStudentsService } from './plan-students.service';

const SUPER_ADMIN = { roles: ['SUPER_ADMIN' as const] };
/** Same strength of sign-in as Refund Management. */
const TO_CHANGE = { ...SUPER_ADMIN, assurance: 'AAL2' as const };
const QUERY = new ZodValidationPipe<PlanStudentsQuery>(planStudentsQuerySchema as never);

/** The Student plans page: students without an institute. Super Admin only. */
@Controller('admin/plan-students')
export class PlanStudentsController {
  constructor(
    private readonly students: PlanStudentsService,
    private readonly actions: PlanStudentActionsService,
    private readonly purchases: StudentPlanPurchasesService,
  ) {}

  @Get('overview')
  @RequirePermission('payment.manage', SUPER_ADMIN)
  overview() {
    return this.students.overview();
  }

  @Get()
  @RequirePermission('payment.manage', SUPER_ADMIN)
  list(@Query(QUERY) query: PlanStudentsQuery) {
    return this.students.list(query);
  }

  // @Res skips the response envelope. Sent in parts, so the whole list never
  // sits in memory at once.
  @Get('export')
  @RequirePermission('payment.manage', SUPER_ADMIN)
  async export(@CurrentPrincipal() p: Principal, @Query(QUERY) query: PlanStudentsQuery, @Res() res: Response) {
    const parts = await this.students.csv(p, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="student-plans.csv"');
    try {
      for await (const part of parts) {
        if (res.destroyed) return;
        if (!res.write(part)) await new Promise<void>((go) => { res.once('drain', go); res.once('close', go); });
      }
      res.end();
    } catch (err) {
      res.destroy(err as Error); // a cut-off download must not look complete
    }
  }

  /** What a one-exam plan can be given for. */
  @Get('exams')
  @RequirePermission('payment.manage', SUPER_ADMIN)
  exams() {
    return this.purchases.choices();
  }

  @Get(':userId')
  @RequirePermission('payment.manage', SUPER_ADMIN)
  detail(@Param('userId') userId: string) {
    return this.students.detail(userId);
  }

  @Post(':userId/free-days')
  @HttpCode(200)
  @RequirePermission('payment.manage', TO_CHANGE)
  freeDays(@CurrentPrincipal() p: Principal, @Param('userId') userId: string, @Body(new ZodValidationPipe(addFreeDaysSchema)) body: AddFreeDays) {
    return this.actions.addFreeDays(p, userId, body);
  }

  @Post(':userId/plan')
  @HttpCode(200)
  @RequirePermission('payment.manage', TO_CHANGE)
  plan(@CurrentPrincipal() p: Principal, @Param('userId') userId: string, @Body(new ZodValidationPipe(changeStudentPlanSchema)) body: ChangeStudentPlan) {
    return this.actions.changePlan(p, userId, body);
  }

  @Post(':userId/family/remove')
  @HttpCode(200)
  @RequirePermission('payment.manage', TO_CHANGE)
  removeChild(@CurrentPrincipal() p: Principal, @Param('userId') userId: string, @Body(new ZodValidationPipe(removeFamilyChildSchema)) body: RemoveFamilyChild) {
    return this.actions.removeFamilyChild(p, userId, body);
  }

  @Post(':userId/reminder')
  @HttpCode(200)
  @RequirePermission('payment.manage', TO_CHANGE)
  reminder(@CurrentPrincipal() p: Principal, @Param('userId') userId: string, @Body(new ZodValidationPipe(resendPlanReminderSchema)) body: ResendPlanReminder) {
    return this.actions.resendReminder(p, userId, body);
  }

  @Post(':userId/refund')
  @HttpCode(200)
  @RequirePermission('payment.manage', TO_CHANGE)
  refund(@CurrentPrincipal() p: Principal, @Param('userId') userId: string, @Body(new ZodValidationPipe(refundStudentPlanSchema)) body: RefundStudentPlan) {
    return this.actions.refund(p, userId, body);
  }
}
