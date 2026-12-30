import { Controller, Delete, Get, Param } from '@nestjs/common';
import type { SharedTopicLesson, SharedTopicQuestionSet } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { AgeMode, SharedTopicLessonView, SharedTopicQuestionSetView } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { SharedTopicContentService } from './shared-topic-content.service';

/** RajyaRank's own staff only: these are shared by students everywhere,
 *  never institute-scoped — same reasoning as SyllabusLibraryController's
 *  own assertOurs. */
function assertOurs(p: Principal): void {
  if (p.orgId) throw AppError.permissionDenied();
}

/** Learn/Examples content and checked Practice/Check question sets a topic
 *  session reuses across students (OL shared-content reuse). Staff can
 *  remove a wrong one; students never wait for a review. */
@Controller('admin/shared-topic-content')
export class SharedTopicContentController {
  constructor(private readonly shared: SharedTopicContentService) {}

  @Get('lessons')
  @RequirePermission('shared_content.moderate')
  async listLessons(@CurrentPrincipal() p: Principal): Promise<SharedTopicLessonView[]> {
    assertOurs(p);
    return (await this.shared.listLessons()).map(viewLesson);
  }

  @Delete('lessons/:id')
  @RequirePermission('shared_content.moderate')
  async removeLesson(@CurrentPrincipal() p: Principal, @Param('id') id: string): Promise<{ removed: true }> {
    assertOurs(p);
    await this.shared.removeLesson(p, id);
    return { removed: true };
  }

  @Get('question-sets')
  @RequirePermission('shared_content.moderate')
  async listQuestionSets(@CurrentPrincipal() p: Principal): Promise<SharedTopicQuestionSetView[]> {
    assertOurs(p);
    return (await this.shared.listQuestionSets()).map(viewQuestionSet);
  }

  @Delete('question-sets/:id')
  @RequirePermission('shared_content.moderate')
  async removeQuestionSet(@CurrentPrincipal() p: Principal, @Param('id') id: string): Promise<{ removed: true }> {
    assertOurs(p);
    await this.shared.removeQuestionSet(p, id);
    return { removed: true };
  }
}

const viewLesson = (r: SharedTopicLesson): SharedTopicLessonView => ({
  id: r.id,
  topicId: r.topicId,
  locale: r.locale === 'hi' ? 'hi' : 'en',
  ageMode: r.ageMode as AgeMode,
  level: r.level,
  timesUsed: r.timesUsed,
  createdAt: r.createdAt.toISOString(),
  content: r.content as unknown as SharedTopicLessonView['content'],
});

const viewQuestionSet = (r: SharedTopicQuestionSet): SharedTopicQuestionSetView => ({
  id: r.id,
  topicId: r.topicId,
  locale: r.locale === 'hi' ? 'hi' : 'en',
  ageMode: r.ageMode as AgeMode,
  level: r.level,
  kind: r.kind === 'practice' ? 'practice' : 'check',
  timesUsed: r.timesUsed,
  createdAt: r.createdAt.toISOString(),
  questions: r.questions as unknown as SharedTopicQuestionSetView['questions'],
});
