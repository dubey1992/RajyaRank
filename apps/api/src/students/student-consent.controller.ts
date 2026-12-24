import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { correctDateOfBirthSchema, type CorrectDateOfBirth } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { RequireFeature } from '../feature-flags/feature.guard';
import { StudentConsentService } from './student-consent.service';

/** Recording needs user.manage, which only an Academic Head holds. The support
 *  actions need support.manage and, for institute staff, their own student.
 *  They have no switch: a parent must always be able to withdraw. */
@Controller('admin')
export class StudentConsentController {
  constructor(private readonly consent: StudentConsentService) {}

  @Get('students/:id/parent-consent')
  @RequirePermission('support.manage')
  view(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.consent.view(principal, id);
  }

  @Post('students/:id/parent-consent')
  @RequirePermission('user.manage')
  @RequireFeature('institute_parent_consent')
  record(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.consent.recordForStudent(principal, id);
  }

  @Post('students/:id/parent-consent/withdraw')
  @RequirePermission('support.manage')
  withdraw(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.consent.withdraw(principal, id);
  }

  @Patch('students/:id/date-of-birth')
  @RequirePermission('support.manage')
  correctDateOfBirth(
    @CurrentPrincipal() principal: Principal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(correctDateOfBirthSchema)) body: CorrectDateOfBirth,
  ) {
    return this.consent.correctDateOfBirth(principal, id, body);
  }

  @Get('batches/:id/parent-consent')
  @RequirePermission('user.manage')
  @RequireFeature('institute_parent_consent')
  previewBatch(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.consent.previewBatch(principal, id);
  }

  @Post('batches/:id/parent-consent')
  @RequirePermission('user.manage')
  @RequireFeature('institute_parent_consent')
  recordBatch(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.consent.recordForBatch(principal, id);
  }
}
