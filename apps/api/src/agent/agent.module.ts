import { Module } from '@nestjs/common';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { AgentFeedbackController } from './agent-feedback.controller';
import { AgentFeedbackAdminController } from './agent-feedback-admin.controller';
import { AgentFeedbackService } from './agent-feedback.service';
import { TutorAvailabilityController } from './tutor-availability.controller';
import { TutorOpsController } from './tutor-ops.controller';
import { OfficialSitesController } from './official-sites.controller';
import { OfficialSitesService } from './official-sites.service';
import { SyllabusPhotoController } from './syllabus-photo.controller';
import { SyllabusPhotoService } from './syllabus-photo.service';
import { SyllabusDraftController } from './syllabus-draft.controller';
import { SyllabusDraftService } from './syllabus-draft.service';
import { AskedExamsController } from './asked-exams.controller';
import { AskedExamsService } from './asked-exams.service';
import { MyExamController } from './my-exam.controller';
import { MyExamService } from './my-exam.service';
import { SyllabusLibraryController } from './syllabus-library.controller';
import { TutorPhotosController } from './tutor-photos.controller';
import { TutorPhotosService } from './tutor-photos.service';
import { TopicSessionController } from './topic-session.controller';
import { TopicSessionService } from './topic-session.service';
import { ToolRegistryService } from './tools/tool-registry.service';
import { TutorOpsModule } from './tutor-ops.module';
import { AiTestsController } from './ai-tests.controller';
import { AiTestsService } from './ai-tests.service';
import { SharedTopicContentController } from './shared-topic-content.controller';
import { SharedTopicContentService } from './shared-topic-content.service';
import { PaperReaderController } from './paper-reader.controller';
import { PaperReaderService } from './paper-reader.service';
import { WrittenAnswerMarkingController } from './written-answer-marking.controller';
import { WrittenAnswerMarkingService } from './written-answer-marking.service';
import { RevisionSheetController, RevisionSheetListController } from './revision-sheet.controller';
import { RevisionSheetService } from './revision-sheet.service';
import { CurrentAffairsDraftController } from './current-affairs-draft.controller';
import { CurrentAffairsDraftService } from './current-affairs-draft.service';
import { ExamNoticeDraftController } from './exam-notice-draft.controller';
import { ExamNoticeDraftService } from './exam-notice-draft.service';
import { StudentModule } from '../student/student.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { PaymentsModule } from '../payments/payments.module';
import { DoubtsModule } from '../doubts/doubts.module';
import { SupportModule } from '../support/support.module';
import { QuestionBankModule } from '../question-bank/question-bank.module';
import { StudentTestsModule } from '../student-tests/student-tests.module';
import { BillingModule } from '../billing/billing.module';
import { BatchesModule } from '../batches/batches.module';

// Each import below is here solely to re-export the one service
// ToolRegistryService reuses for a tool — see that file's own header
// comment for which tool maps to which service. BillingModule is imported
// for StudentSubscriptionsService (the student tutor's plan-aware daily
// cap) and AiCreditsService (the institute staff-assistant credit gate) —
// see both call sites in AgentService.chat. BatchesModule is imported for
// AttendanceService (AT-06's get_my_batch tool).
// AuthorizationService/PrismaService/AuditService/RedisService are all
// @Global() modules already — no explicit import needed for those.
@Module({
  imports: [StudentModule, AnalyticsModule, PaymentsModule, DoubtsModule, SupportModule, QuestionBankModule, StudentTestsModule, BillingModule, BatchesModule, TutorOpsModule],
  controllers: [AgentController, AgentFeedbackController, AgentFeedbackAdminController, TutorOpsController, OfficialSitesController, TutorAvailabilityController, SyllabusPhotoController, SyllabusDraftController, SyllabusLibraryController, TutorPhotosController, TopicSessionController, MyExamController, AskedExamsController, AiTestsController, SharedTopicContentController, PaperReaderController, WrittenAnswerMarkingController, RevisionSheetController, RevisionSheetListController, CurrentAffairsDraftController, ExamNoticeDraftController],
  providers: [AgentService, AgentFeedbackService, OfficialSitesService, ToolRegistryService, SyllabusPhotoService, SyllabusDraftService, TutorPhotosService, TopicSessionService, MyExamService, AskedExamsService, AiTestsService, SharedTopicContentService, PaperReaderService, WrittenAnswerMarkingService, RevisionSheetService, CurrentAffairsDraftService, ExamNoticeDraftService],
})
export class AgentModule {}
