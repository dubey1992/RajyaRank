import { Module } from '@nestjs/common';
import { TutorOpsService } from './tutor-ops.service';
import { AnswerCheckService } from './answer-check.service';
import { AccuracySetService } from './accuracy-set.service';

/**
 * The three agent services that have no dependency back on StudentModule
 * (unlike most of the agent folder), pulled into their own module so
 * StudentModule can import AnswerCheckService (AU-05's own paper marking,
 * student-papers.service.ts) without a cycle — AgentModule already imports
 * StudentModule for MySubjectsService/PersonalQuizzesService/StudyPlanService,
 * so StudentModule can never import AgentModule back.
 */
@Module({
  providers: [TutorOpsService, AnswerCheckService, AccuracySetService],
  exports: [TutorOpsService, AnswerCheckService, AccuracySetService],
})
export class TutorOpsModule {}
