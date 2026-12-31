import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import {
  answerCourseChangeSchema, courseChangesQuerySchema, suggestCourseChangeSchema,
  type AnswerCourseChange, type CourseChangesQuery, type SuggestCourseChange,
} from '@rajyarank/contracts';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireFeature } from '../feature-flags/feature.guard';
import { CourseChangesService } from './course-changes.service';

/** An institute suggests a change to a shared course; RajyaRank decides. */
@Controller('admin')
@RequirePermission('course.manage')
@RequireFeature('shared_course_changes')
export class CourseChangesController {
  constructor(private readonly changes: CourseChangesService) {}

  @Post('courses/:id/suggestions')
  suggest(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(suggestCourseChangeSchema as never)) body: SuggestCourseChange) {
    return this.changes.suggest(p, id, body);
  }

  @Get('course-suggestions')
  list(@CurrentPrincipal() p: Principal, @Query(new ZodValidationPipe(courseChangesQuerySchema)) query: CourseChangesQuery) {
    return this.changes.list(p, query);
  }

  @Post('course-suggestions/:id/approve')
  approve(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(answerCourseChangeSchema as never)) body: AnswerCourseChange) {
    return this.changes.answer(p, id, 'APPROVED', body.reply);
  }

  @Post('course-suggestions/:id/decline')
  decline(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(answerCourseChangeSchema as never)) body: AnswerCourseChange) {
    return this.changes.answer(p, id, 'DECLINED', body.reply);
  }
}
