import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { StudentTestsController } from './student-tests.controller';
import { StudentTestsService } from './student-tests.service';

// StudentTestsService exported for the agent's get_test_attempt tool (apps/api/src/agent).
@Module({ imports: [PaymentsModule], controllers: [StudentTestsController], providers: [StudentTestsService], exports: [StudentTestsService] })
export class StudentTestsModule {}
