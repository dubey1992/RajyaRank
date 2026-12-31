import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { ParentPaymentsModule } from '../parent-payments/parent-payments.module';
import { FamilyPageService } from './family-page.service';
import { MyFamilyController, StudentFamilyController } from './family-plan.controller';

/** The Family plan (SS-03). Who is on it lives in BillingModule, because buying
 *  one makes the family. */
@Module({
  imports: [BillingModule, ParentPaymentsModule, AuthModule],
  controllers: [StudentFamilyController, MyFamilyController],
  providers: [FamilyPageService],
})
export class FamilyPlanModule {}
