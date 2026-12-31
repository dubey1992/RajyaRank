import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import {
  STUDENT_MENU_ITEM_KEYS,
  STUDENT_MENU_STARTING_GRID,
  studentMenuGroupsWithoutLearning,
  studentMenuVisibleKeys,
  type StudentAgeGroup,
  type StudentMenuGridView,
  type StudentMenuItemKey,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';

type StudentMenuGridShape = Record<StudentMenuItemKey, readonly StudentAgeGroup[]>;

const ROW_ID = 'default';

/** RV-09: the Super Admin's saved grid of which age group sees which menu
 *  item. One row, same cache pattern as FeatureFlagsService so every API
 *  copy picks up a change within 15 seconds. */
export const STUDENT_MENU_GRID_CACHE_MS = 15_000;

@Injectable()
export class StudentMenuGridService {
  private readonly logger = new Logger('StudentMenuGrid');
  private grid: StudentMenuGridShape = STUDENT_MENU_STARTING_GRID;
  private updatedAt: string | null = null;
  private updatedByUserId: string | null = null;
  private loadedAt = 0;
  private loading: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async refresh(): Promise<void> {
    if (Date.now() - this.loadedAt < STUDENT_MENU_GRID_CACHE_MS) return;
    this.loading ??= this.load().finally(() => {
      this.loading = null;
    });
    await this.loading;
  }

  private async load(): Promise<void> {
    try {
      const row = await this.prisma.studentMenuGrid.findUnique({ where: { id: ROW_ID } });
      if (row) {
        // An item added to the menu after this grid was saved keeps its starting setting.
        this.grid = { ...STUDENT_MENU_STARTING_GRID, ...(row.grid as unknown as StudentMenuGridShape) };
        this.updatedAt = row.updatedAt.toISOString();
        this.updatedByUserId = row.updatedByUserId;
      }
    } catch (err) {
      // Keep the last known grid: a database blip must not loosen or tighten
      // what a student sees mid-session.
      this.logger.error(`Could not read the student menu grid: ${(err as Error).message}`);
    }
    this.loadedAt = Date.now();
  }

  /** This student's visible item keys under the current grid. */
  async visibleKeysFor(group: StudentAgeGroup): Promise<StudentMenuItemKey[]> {
    await this.refresh();
    return studentMenuVisibleKeys(this.grid, group);
  }

  /** The current grid plus who last saved it, for the admin page's editor
   *  and live preview. */
  async view(): Promise<StudentMenuGridView> {
    await this.refresh();
    const editor = this.updatedByUserId
      ? await this.prisma.user.findUnique({ where: { id: this.updatedByUserId }, select: { displayName: true } })
      : null;
    return { grid: this.grid as Record<StudentMenuItemKey, StudentAgeGroup[]>, updatedAt: this.updatedAt, updatedByName: editor?.displayName ?? null };
  }

  async update(actor: Principal, next: StudentMenuGridShape): Promise<StudentMenuGridView> {
    for (const key of STUDENT_MENU_ITEM_KEYS) {
      if (!Array.isArray(next[key]) || next[key].some((g) => ![1, 2, 3, 4].includes(g))) {
        throw AppError.conflict('That grid is not shaped right. Reload and try again.');
      }
    }
    if (studentMenuGroupsWithoutLearning(next).length) {
      throw AppError.conflict('Every group must keep at least one item to learn from: My subjects, Study plan, My courses or Live classes.');
    }

    const before = (await this.view()).grid;
    await this.prisma.studentMenuGrid.upsert({
      where: { id: ROW_ID },
      create: { id: ROW_ID, grid: next, updatedByUserId: actor.userId },
      update: { grid: next, updatedByUserId: actor.userId },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'student_menu_grid.updated',
      targetType: 'StudentMenuGrid',
      targetId: ROW_ID,
      result: 'SUCCESS',
      before,
      after: next,
    });
    this.loadedAt = 0;
    return this.view();
  }

  async reset(actor: Principal): Promise<StudentMenuGridView> {
    return this.update(actor, STUDENT_MENU_STARTING_GRID);
  }
}
