import { Module } from '@nestjs/common';
import { SettlementsAdminController, SettlementsAcademicController } from './settlements.controller';
import { SettlementsService } from './settlements.service';
import { RazorpayModule } from '../payments/razorpay.module';
import { AssetsModule } from '../assets/assets.module';

@Module({
  imports: [RazorpayModule, AssetsModule],
  controllers: [SettlementsAdminController, SettlementsAcademicController],
  providers: [SettlementsService],
  exports: [SettlementsService],
})
export class SettlementsModule {}
