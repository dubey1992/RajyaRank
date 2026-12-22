import { Module } from '@nestjs/common';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { AgentQuotaService } from './agent-quota.service';
import { ToolRegistryService } from './tools/tool-registry.service';
import { StudentModule } from '../student/student.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { PaymentsModule } from '../payments/payments.module';
import { DoubtsModule } from '../doubts/doubts.module';
import { SupportModule } from '../support/support.module';
import { QuestionBankModule } from '../question-bank/question-bank.module';
import { StudentTestsModule } from '../student-tests/student-tests.module';

// Each import below is here solely to re-export the one service
// ToolRegistryService reuses for a tool — see that file's own header
// comment for which tool maps to which service.
// AuthorizationService/PrismaService/AuditService/RedisService are all
// @Global() modules already — no explicit import needed for those.
@Module({
  imports: [StudentModule, AnalyticsModule, PaymentsModule, DoubtsModule, SupportModule, QuestionBankModule, StudentTestsModule],
  controllers: [AgentController],
  providers: [AgentService, AgentQuotaService, ToolRegistryService],
})
export class AgentModule {}
