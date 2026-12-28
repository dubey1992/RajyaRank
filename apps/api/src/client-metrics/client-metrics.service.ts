import { Injectable } from '@nestjs/common';
import type { ClientLatencyKind } from '@prisma/client';
import type { ClientPerformanceOverview, RecordClientMetric } from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { spendDay } from '../agent/tutor-ops.service';

const DEFAULT_WINDOW_DAYS = 7;
const MAX_WINDOW_DAYS = 90;

/** Records and summarises OL-10 part 4's three measures: sign-up time, time
 *  to the tutor's first reply, and errors per screen. Day-bucketed averages
 *  only (same shape as AiSpendDay) — never one row per event, never any
 *  per-student detail. */
@Injectable()
export class ClientMetricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureFlagsService,
  ) {}

  /** Silently drops the event while the switch is off — a client that still
   *  tries to send (it doesn't check the switch itself; see the PR notes)
   *  changes nothing either way, same as the switch being on but kept. */
  async record(dto: RecordClientMetric): Promise<void> {
    if (!(await this.features.isOn('perf_metrics'))) return;
    const day = spendDay();
    if (dto.kind === 'SCREEN_ERROR') {
      await this.prisma.clientErrorDay.upsert({
        where: { day_screen: { day, screen: dto.screen } },
        create: { day, screen: dto.screen, count: 1 },
        update: { count: { increment: 1 } },
      });
      return;
    }
    const kind: ClientLatencyKind = dto.kind;
    await this.prisma.clientLatencyDay.upsert({
      where: { day_kind: { day, kind } },
      create: { day, kind, count: 1, totalMs: BigInt(dto.durationMs) },
      update: { count: { increment: 1 }, totalMs: { increment: dto.durationMs } },
    });
  }

  async overview(days = DEFAULT_WINDOW_DAYS): Promise<ClientPerformanceOverview> {
    const window = Math.min(MAX_WINDOW_DAYS, Math.max(1, days));
    const since = spendDay(new Date(Date.now() - window * 86_400_000));
    const [latency, errors] = await Promise.all([
      this.prisma.clientLatencyDay.findMany({ where: { day: { gte: since } } }),
      this.prisma.clientErrorDay.findMany({ where: { day: { gte: since } } }),
    ]);

    const avgFor = (kind: ClientLatencyKind) => {
      const rows = latency.filter((r) => r.kind === kind);
      const count = rows.reduce((sum, r) => sum + r.count, 0);
      const totalMs = rows.reduce((sum, r) => sum + Number(r.totalMs), 0);
      return { avgMs: count ? Math.round(totalMs / count) : null, count };
    };

    const byScreen = new Map<string, number>();
    for (const row of errors) byScreen.set(row.screen, (byScreen.get(row.screen) ?? 0) + row.count);
    const errorsByScreen = [...byScreen.entries()]
      .map(([screen, count]) => ({ screen, count }))
      .sort((a, b) => b.count - a.count);

    return { signup: avgFor('SIGNUP'), tutorFirstAnswer: avgFor('TUTOR_FIRST_ANSWER'), errorsByScreen, days: window };
  }
}
