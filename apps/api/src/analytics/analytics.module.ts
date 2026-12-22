import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

// AnalyticsService exported for the agent's get_radar_alerts tool (apps/api/src/agent).
@Module({ imports: [PaymentsModule], controllers: [AnalyticsController], providers: [AnalyticsService], exports: [AnalyticsService] }) // PaymentsModule for EntitlementService (liveClassEngagement)
export class AnalyticsModule {}
