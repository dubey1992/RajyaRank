import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import {
  FEATURE_KEYS,
  FEATURES,
  isFeatureOn,
  type FeatureFlagView,
  type FeatureKey,
  type FeatureSetting,
  type FeatureViewer,
  type UpdateFeatureFlag,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { holdFreeDays } from '../billing/student-plan-access';
import { applyLaunchPrices } from '../billing/student-plan-launch';
import { openEveryoneWaiting } from '../sign-up-approval/sign-up-approval.util';

/** Each API copy re-reads the switches this often, so a change reaches every
 *  copy within 15 seconds without a query on every request. */
export const FLAG_CACHE_MS = 15_000;

const PAUSED_HI = 'यह सुविधा अभी रुकी हुई है। कृपया थोड़ी देर बाद कोशिश करें।';

@Injectable()
export class FeatureFlagsService {
  private readonly logger = new Logger('FeatureFlags');
  private settings = new Map<string, FeatureSetting>();
  private loadedAt = 0;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async refresh(): Promise<void> {
    if (Date.now() - this.loadedAt < FLAG_CACHE_MS) return;
    this.loading ??= this.load().finally(() => {
      this.loading = null;
    });
    await this.loading;
  }

  private async load(): Promise<void> {
    try {
      const rows = await this.prisma.featureFlag.findMany();
      this.settings = new Map(rows.map((r) => [r.key, { enabled: r.enabled, orgIds: r.orgIds, percent: r.percent }]));
    } catch (err) {
      // Keep the last known switches: a database blip must not turn a paused
      // feature back on, or fail requests that need nothing else from here.
      this.logger.error(`Could not read feature switches: ${(err as Error).message}`);
    }
    this.loadedAt = Date.now();
  }

  async isOn(key: FeatureKey, viewer: FeatureViewer = {}): Promise<boolean> {
    await this.refresh();
    return isFeatureOn(key, this.settings.get(key), viewer);
  }

  /** Throws FEATURE_PAUSED. Give `hi` when the language is already known (a
   *  chat message); otherwise the person's saved language is used. */
  async assertOn(key: FeatureKey, viewer: FeatureViewer = {}, hi?: boolean): Promise<void> {
    if (await this.isOn(key, viewer)) return;
    let useHindi = hi;
    if (useHindi === undefined && viewer.userId) {
      const user = await this.prisma.user.findUnique({ where: { id: viewer.userId }, select: { locale: true } });
      useHindi = user?.locale === 'hi';
    }
    throw AppError.featurePaused(useHindi ? PAUSED_HI : undefined);
  }

  async pausedFor(viewer: FeatureViewer = {}): Promise<FeatureKey[]> {
    await this.refresh();
    return FEATURE_KEYS.filter((k) => !isFeatureOn(k, this.settings.get(k), viewer));
  }

  async list(): Promise<FeatureFlagView[]> {
    const rows = await this.prisma.featureFlag.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const editorIds = [...new Set(rows.map((r) => r.updatedByUserId).filter((id): id is string => !!id))];
    const editors = editorIds.length ? await this.prisma.user.findMany({ where: { id: { in: editorIds } }, select: { id: true, displayName: true } }) : [];
    const nameById = new Map(editors.map((u) => [u.id, u.displayName]));
    return FEATURE_KEYS.map((key) => {
      const row = byKey.get(key);
      return {
        key,
        enabled: row?.enabled ?? FEATURES[key].defaultOn,
        orgIds: row?.orgIds ?? [],
        percent: row?.percent ?? null,
        updatedAt: row?.updatedAt.toISOString() ?? null,
        updatedByName: (row?.updatedByUserId && nameById.get(row.updatedByUserId)) || null,
      };
    });
  }

  async update(actor: Principal, key: FeatureKey, dto: UpdateFeatureFlag): Promise<FeatureFlagView> {
    const def = FEATURES[key];
    if (dto.orgIds.length && !def.orgs) throw AppError.conflict('This feature can’t be limited to chosen institutes.');
    if (dto.percent !== null && !def.percent) throw AppError.conflict('This feature can’t be limited to a percent of students.');
    const orgIds = [...new Set(dto.orgIds)];
    if (orgIds.length && (await this.prisma.organization.count({ where: { id: { in: orgIds } } })) !== orgIds.length) {
      throw AppError.conflict('One of the chosen institutes no longer exists. Reload and try again.');
    }

    const before = (await this.list()).find((f) => f.key === key)!;
    const data = { enabled: dto.enabled, orgIds, percent: dto.percent, updatedByUserId: actor.userId };
    // Turning it off is a safe way out: everyone waiting gets in, and turning it
    // on again can't lock them out. Before it goes on, this clears anyone left
    // from an API copy that saw the last change a few seconds late.
    const approvals = key === 'student_sign_up_approval' && dto.enabled !== before.enabled;
    let letIn = approvals && dto.enabled ? await openEveryoneWaiting(this.prisma, actor.userId) : 0;
    await this.prisma.featureFlag.upsert({ where: { key }, create: { key, ...data }, update: data });
    if (approvals && !dto.enabled) letIn = await openEveryoneWaiting(this.prisma, actor.userId);
    if (key === 'one_student_plan' && dto.enabled !== before.enabled) {
      if (dto.enabled) await applyLaunchPrices(this.prisma, this.audit, actor);
      await holdFreeDays(this.prisma, dto.enabled);
    }
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'feature_flag.updated',
      targetType: 'FeatureFlag',
      targetId: key,
      result: 'SUCCESS',
      before: { enabled: before.enabled, orgIds: before.orgIds, percent: before.percent },
      after: { enabled: dto.enabled, orgIds, percent: dto.percent, ...(letIn ? { studentsLetIn: letIn } : {}) },
    });
    this.loadedAt = 0;
    return (await this.list()).find((f) => f.key === key)!;
  }
}
