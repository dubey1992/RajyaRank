import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { BatchesModule } from '../batches/batches.module';
import { LiveClassesController, StudentLiveClassesController, TeacherLiveClassesController } from './live-classes.controller';
import { LiveClassesService } from './live-classes.service';
import { LiveClassReminderScheduler } from './live-class-reminder.scheduler';

@Module({
  // BatchesModule is one-directional here (it never imports this module back)
  // — for BatchesService's scope-check helpers, used by goLive().
  imports: [PaymentsModule, BatchesModule], // PaymentsModule for EntitlementService
  controllers: [LiveClassesController, StudentLiveClassesController, TeacherLiveClassesController],
  providers: [LiveClassesService, LiveClassReminderScheduler],
})
export class LiveClassesModule {}
