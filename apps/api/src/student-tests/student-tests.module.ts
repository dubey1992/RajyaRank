import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { StudentTestsController } from './student-tests.controller';
import { StudentTestsService } from './student-tests.service';
import { MistakeRetestService } from './mistake-retest.service';

// StudentTestsService and MistakeRetestService (AT-07) are exported for the
// agent's get_test_attempt/get_due_retests tools (apps/api/src/agent).
@Module({
  imports: [PaymentsModule],
  controllers: [StudentTestsController],
  providers: [StudentTestsService, MistakeRetestService],
  exports: [StudentTestsService, MistakeRetestService],
})
export class StudentTestsModule {}
