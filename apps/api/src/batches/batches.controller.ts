import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import {
  addBatchCourseSchema,
  addMembersSchema,
  addScheduleSchema,
  applyMatchRuleSchema,
  batchMatchRuleSchema,
  clashCheckSchema,
  createBatchWizardSchema,
  createLeaveRequestSchema,
  createMatchRuleTemplateSchema,
  joinByCodeSchema,
  moveMemberSchema,
  reviewLeaveRequestSchema,
  updateBatchSchema,
  updateScheduleSchema,
  type AddBatchCourseInput,
  type AddMembersInput,
  type AddScheduleInput,
  type ApplyMatchRuleInput,
  type BatchMatchRuleInput,
  type ClashCheckInput,
  type CreateBatchWizardInput,
  type CreateLeaveRequestInput,
  type CreateMatchRuleTemplateInput,
  type JoinByCodeInput,
  type MoveMemberInput,
  type ReviewLeaveRequestInput,
  type UpdateBatchInput,
  type UpdateScheduleInput,
} from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { BatchesService } from './batches.service';

/** Staff administration — same scope-enforcement model as CoursesController/
 *  LiveClassesController: `batch.manage` gates the route, the service
 *  re-checks the batch's real course scope. */
@Controller('admin/batches')
export class AdminBatchesController {
  constructor(private readonly batches: BatchesService) {}

  @Post()
  @RequirePermission('batch.manage')
  create(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(createBatchWizardSchema)) dto: CreateBatchWizardInput) {
    return this.batches.create(principal, dto);
  }

  @Get()
  @RequirePermission('batch.manage')
  list(@CurrentPrincipal() principal: Principal, @Query('courseId') courseId?: string, @Query('status') status?: string, @Query('search') search?: string) {
    return this.batches.list(principal, { courseId, status, search });
  }

  @Get(':id')
  @RequirePermission('batch.manage')
  detail(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.batches.detail(principal, id);
  }

  @Patch(':id')
  @RequirePermission('batch.manage')
  update(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(updateBatchSchema)) dto: UpdateBatchInput) {
    return this.batches.update(principal, id, dto);
  }

  @Post(':id/courses')
  @RequirePermission('batch.manage')
  addCourse(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(addBatchCourseSchema)) dto: AddBatchCourseInput) {
    return this.batches.addCourse(principal, id, dto.courseId);
  }

  @Delete(':id/courses/:courseId')
  @RequirePermission('batch.manage')
  removeCourse(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Param('courseId') courseId: string) {
    return this.batches.removeCourse(principal, id, courseId);
  }

  @Post(':id/schedules')
  @RequirePermission('batch.manage')
  addSchedule(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(addScheduleSchema)) dto: AddScheduleInput) {
    return this.batches.addSchedule(principal, id, dto);
  }

  @Patch(':id/schedules/:scheduleId')
  @RequirePermission('batch.manage')
  updateSchedule(
    @CurrentPrincipal() principal: Principal,
    @Param('id') id: string,
    @Param('scheduleId') scheduleId: string,
    @Body(new ZodValidationPipe(updateScheduleSchema)) dto: UpdateScheduleInput,
  ) {
    return this.batches.updateSchedule(principal, id, scheduleId, dto);
  }

  @Delete(':id/schedules/:scheduleId')
  @RequirePermission('batch.manage')
  removeSchedule(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Param('scheduleId') scheduleId: string) {
    return this.batches.removeSchedule(principal, id, scheduleId);
  }

  @Post(':id/schedules/clash-check')
  @RequirePermission('batch.manage')
  clashCheck(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(clashCheckSchema)) dto: ClashCheckInput) {
    return this.batches.clashCheck(principal, id, dto);
  }

  @Get(':id/members')
  @RequirePermission('batch.manage')
  listMembers(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.batches.listMembers(principal, id);
  }

  @Post(':id/members')
  @RequirePermission('batch.manage')
  addMembers(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(addMembersSchema)) dto: AddMembersInput) {
    return this.batches.addMembers(principal, id, dto);
  }

  @Patch(':id/members/:membershipId/move')
  @RequirePermission('batch.manage')
  moveMember(
    @CurrentPrincipal() principal: Principal,
    @Param('id') id: string,
    @Param('membershipId') membershipId: string,
    @Body(new ZodValidationPipe(moveMemberSchema)) dto: MoveMemberInput,
  ) {
    return this.batches.moveMember(principal, id, membershipId, dto);
  }

  @Delete(':id/members/:membershipId')
  @RequirePermission('batch.manage')
  removeMember(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Param('membershipId') membershipId: string) {
    return this.batches.removeMember(principal, id, membershipId);
  }

  @Post(':id/smart-rule/preview')
  @RequirePermission('batch.manage')
  previewMatch(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(batchMatchRuleSchema)) dto: BatchMatchRuleInput) {
    return this.batches.previewMatch(principal, id, dto);
  }

  @Post(':id/smart-rule/apply')
  @RequirePermission('batch.manage')
  applyMatchRule(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(applyMatchRuleSchema)) dto: ApplyMatchRuleInput) {
    return this.batches.applyMatchRule(principal, id, dto);
  }
}

/** Saved smart-rule presets — not nested under a batch (reusable across
 *  batches), so a separate controller with its own path, same convention as
 *  StudentBatchesController below sharing this file for a different prefix. */
@Controller('admin/batch-match-templates')
export class AdminBatchMatchTemplatesController {
  constructor(private readonly batches: BatchesService) {}

  @Get()
  @RequirePermission('batch.manage')
  list(@CurrentPrincipal() principal: Principal) {
    return this.batches.listTemplates(principal);
  }

  @Post()
  @RequirePermission('batch.manage')
  create(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(createMatchRuleTemplateSchema)) dto: CreateMatchRuleTemplateInput) {
    return this.batches.createTemplate(principal, dto);
  }

  @Delete(':id')
  @RequirePermission('batch.manage')
  remove(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.batches.deleteTemplate(principal, id);
  }
}

/** Student-facing — "My batch" (Student.dc.html): own active batches + join
 *  by code. No permission decorator — gated by account kind inline, same
 *  pattern as StudentLiveClassesController. */
@Controller('student/batches')
export class StudentBatchesController {
  constructor(private readonly batches: BatchesService) {}

  @Get('mine')
  mine(@CurrentPrincipal() principal: Principal) {
    return this.batches.myBatches(principal);
  }

  @Post('join')
  join(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(joinByCodeSchema)) dto: JoinByCodeInput) {
    return this.batches.joinByCode(principal, dto.joinCode);
  }
}

/** Teacher self-service leave/swap requests (Phase 2) — always the caller's
 *  own data, so gated on attendance.view (every Teacher already holds it),
 *  no further scope check needed, same reasoning as TeacherController#today
 *  in attendance.controller.ts. */
@Controller('teacher/leave-requests')
export class TeacherLeaveRequestsController {
  constructor(private readonly batches: BatchesService) {}

  @Get()
  @RequirePermission('attendance.view')
  mine(@CurrentPrincipal() principal: Principal) {
    return this.batches.myLeaveRequests(principal);
  }

  @Post()
  @RequirePermission('attendance.view')
  create(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(createLeaveRequestSchema)) dto: CreateLeaveRequestInput) {
    return this.batches.createLeaveRequests(principal, dto);
  }

  @Post(':id/cancel')
  @RequirePermission('attendance.view')
  cancel(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.batches.cancelLeaveRequest(principal, id);
  }
}

/** Academic Head/Content Admin review queue (Phase 2) — same `batch.manage`
 *  gate as AdminBatchesController, not nested under a specific batch id
 *  (lists across every batch in the org), same top-level-sibling-controller
 *  convention as AdminBatchMatchTemplatesController above. */
@Controller('admin/leave-requests')
export class AdminLeaveRequestsController {
  constructor(private readonly batches: BatchesService) {}

  @Get()
  @RequirePermission('batch.manage')
  list(@CurrentPrincipal() principal: Principal, @Query('status') status?: string) {
    return this.batches.listLeaveRequests(principal, status);
  }

  @Post(':id/approve')
  @RequirePermission('batch.manage')
  approve(@CurrentPrincipal() principal: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(reviewLeaveRequestSchema)) dto: ReviewLeaveRequestInput) {
    return this.batches.approveLeaveRequest(principal, id, dto);
  }

  @Post(':id/reject')
  @RequirePermission('batch.manage')
  reject(@CurrentPrincipal() principal: Principal, @Param('id') id: string) {
    return this.batches.rejectLeaveRequest(principal, id);
  }
}
