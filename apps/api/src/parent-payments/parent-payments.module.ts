import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { PaymentsModule } from '../payments/payments.module';
import { ParentPaymentsController, StudentParentPaymentsController } from './parent-payments.controller';
import { ParentPaymentsService } from './parent-payments.service';

@Module({
  imports: [PaymentsModule, BillingModule],
  controllers: [StudentParentPaymentsController, ParentPaymentsController],
  providers: [ParentPaymentsService],
  exports: [ParentPaymentsService],
})
export class ParentPaymentsModule {}
