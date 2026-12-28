import { Module } from '@nestjs/common';
import { ClientMetricsController } from './client-metrics.controller';
import { ClientMetricsService } from './client-metrics.service';

@Module({
  controllers: [ClientMetricsController],
  providers: [ClientMetricsService],
})
export class ClientMetricsModule {}
