import { Module } from '@nestjs/common';
import { StudentController } from './student.controller';
import { StudentService } from './student.service';
import { StudyPlanService } from './study-plan.service';
import { ReadinessService } from './readiness.service';
import { MistakeDnaService } from './mistake-dna.service';
import { PersonalQuizzesService } from './personal-quizzes.service';
import { StudentPapersService } from './student-papers.service';
import { ParentConsentService } from './parent-consent.service';
import { ParentConsentController } from './parent-consent.controller';
import { ParentLinksController, ParentLinksStudentController } from './parent-links.controller';
import { ParentLinksService } from './parent-links.service';
import { ParentProgressService } from './parent-progress.service';
import { MySubjectsService } from './my-subjects.service';
import { MySubjectsController } from './my-subjects.controller';
import { DailyCoachScheduler } from './daily-coach.scheduler';
import { PaymentsModule } from '../payments/payments.module';
import { AssetsModule } from '../assets/assets.module';
import { AuthModule } from '../auth/auth.module';
import { StudentTestsModule } from '../student-tests/student-tests.module';
import { TutorOpsModule } from '../agent/tutor-ops.module';

@Module({
  imports: [PaymentsModule, AssetsModule, AuthModule, StudentTestsModule, TutorOpsModule], // PaymentsModule: EntitlementService; AssetsModule: reused upload-intent/complete flow; AuthModule: OtpService (ParentConsentService); StudentTestsModule: MistakeRetestService (AT-07's due-retests on the revision page); TutorOpsModule: AnswerCheckService (AU-05's own paper marking, student-papers.service.ts)
  controllers: [StudentController, ParentConsentController, ParentLinksStudentController, ParentLinksController, MySubjectsController],
  providers: [StudentService, StudyPlanService, ReadinessService, MistakeDnaService, PersonalQuizzesService, StudentPapersService, ParentConsentService, ParentLinksService, ParentProgressService, MySubjectsService, DailyCoachScheduler],
  // Reused as-is by the agent's get_readiness/get_study_plan/change_study_plan/
  // create_practice_quiz tools (apps/api/src/agent). StudentService itself is
  // reused by AT-05's get_exam_notices/check_eligibility/
  // save_eligibility_profile_field tools (checkNoticeEligibility/updateGoals).
  exports: [MySubjectsService, ReadinessService, StudyPlanService, PersonalQuizzesService, StudentService],
})
export class StudentModule {}
