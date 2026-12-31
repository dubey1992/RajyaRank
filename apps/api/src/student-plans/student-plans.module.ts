import { Module } from '@nestjs/common';
import { StudentPlansController } from './student-plans.controller';
import { StudentPlansService } from './student-plans.service';
import { BillingModule } from '../billing/billing.module';
import { PaymentsModule } from '../payments/payments.module';
import { PlanStudentsController } from './plan-students.controller';
import { PlanStudentActionsService } from './plan-student-actions.service';
import { PlanStudentsService } from './plan-students.service';

@Module({
  imports: [BillingModule, PaymentsModule],
  controllers: [StudentPlansController, PlanStudentsController],
  providers: [StudentPlansService, PlanStudentsService, PlanStudentActionsService],
  exports: [PlanStudentsService],
})
export class StudentPlansModule {}
