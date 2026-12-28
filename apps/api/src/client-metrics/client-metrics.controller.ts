import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { recordClientMetricSchema, type RecordClientMetric } from '@rajyarank/contracts';
import { Public } from '../common/decorators/public.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { ClientMetricsService } from './client-metrics.service';

@Controller()
export class ClientMetricsController {
  constructor(private readonly metrics: ClientMetricsService) {}

  // Public: sign-up timing has to arrive before any session exists. Kept
  // lenient (30/min/IP, same shape as /contact's throttle) since several of
  // these can legitimately fire close together from one shared IP (a
  // school's network, a cyber-café).
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('client-metrics')
  record(@Body(new ZodValidationPipe(recordClientMetricSchema)) dto: RecordClientMetric) {
    return this.metrics.record(dto);
  }

  @Get('admin/analytics/client-performance')
  @RequirePermission('audit.view')
  overview(@Query('days') days?: string) {
    const parsed = days ? Number(days) : NaN;
    return this.metrics.overview(Number.isFinite(parsed) ? parsed : undefined);
  }
}
