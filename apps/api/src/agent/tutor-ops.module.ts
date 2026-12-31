import { Module } from '@nestjs/common';
import { TutorOpsService } from './tutor-ops.service';
import { AnswerCheckService } from './answer-check.service';
import { AccuracySetService } from './accuracy-set.service';
import { AgentQuotaService } from './agent-quota.service';

/**
 * The agent services that have no dependency back on StudentModule (unlike
 * most of the agent folder), pulled into their own module so StudentModule
 * can import them (AnswerCheckService for AU-05's own paper marking,
 * AgentQuotaService for AU-05/AU-06's own daily paper-mark/written-answer
 * caps — both in student-papers.service.ts / written-answer-marking.service.ts
 * via StudentModule) without a cycle — AgentModule already imports
 * StudentModule for MySubjectsService/PersonalQuizzesService/StudyPlanService,
 * so StudentModule can never import AgentModule back. AgentQuotaService only
 * depends on the @Global() RedisService, same freedom as the other three.
 */
@Module({
  providers: [TutorOpsService, AnswerCheckService, AccuracySetService, AgentQuotaService],
  exports: [TutorOpsService, AnswerCheckService, AccuracySetService, AgentQuotaService],
})
export class TutorOpsModule {}
