import { Injectable } from '@nestjs/common';
import type { MistakeRetestStage, Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { PrismaService } from '../prisma/prisma.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AppError } from '../common/errors/app-error';

// AT-07/AU-04 — "mistake to mastery": every checkpoint is always counted
// from the ORIGINAL wrong answer (MistakeRetest.wrongAt), never from when an
// earlier checkpoint resolves — see schema.prisma's own doc comment on
// MistakeRetest. With `adaptive_mastery` off, the schedule is the original
// AT-07 pair (3, then 10 days). On, it is AU-04's graduated ladder (1, 3, 7,
// 14, 30 days) — exported so student-tests.service.ts's own first-checkpoint
// write can share the exact same constants instead of keeping its own copy.
export const LEGACY_RETEST_STAGES: MistakeRetestStage[] = ['DAY_3', 'DAY_10'];
export const LEGACY_RETEST_GAPS_MS = [3, 10].map((d) => d * 86_400_000);
export const RETEST_STAGES: MistakeRetestStage[] = ['DAY_1', 'DAY_3', 'DAY_7', 'DAY_14', 'DAY_30'];
export const RETEST_GAPS_MS = [1, 3, 7, 14, 30].map((d) => d * 86_400_000);

/** How far a stage has climbed its ladder, 0 (just failed) to 5 (DONE, or
 *  never failed at all). DAY_10 (deprecated — see schema.prisma) maps
 *  alongside DAY_30, the stage it was data-migrated to. Used both as the
 *  "mastery score per topic" AU-04 asks for, and to steer practice-question
 *  difficulty (see masteryLevel below). */
const STAGE_MASTERY: Record<MistakeRetestStage, number> = { DAY_1: 0, DAY_3: 1, DAY_7: 2, DAY_14: 3, DAY_30: 4, DAY_10: 4, DONE: 5 };

export interface DueRetestItem {
  retestId: string;
  stage: Exclude<MistakeRetestStage, 'DONE'>;
  mistakeType: string;
  conceptIds: string[];
  conceptNames: { id: string; nameHi: string; nameEn: string }[];
  dueSince: string;
  /** Set when this is a topic to check again in its session (OL-05). */
  topic?: { customTopicId: string | null; topicId: string | null };
}

@Injectable()
export class MistakeRetestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureFlagsService,
  ) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  /** AU-04 — how far a topic session's own retest row has climbed the
   *  ladder: 0 (just got it wrong) to 5 (never wrong, or fully recovered).
   *  Derived at read time from MistakeRetest, never stored — same pattern as
   *  StudentConceptMastery/ReadinessService. `hasRow` lets a caller tell "has
   *  never been wrong yet" apart from "proven mastered," since both share
   *  level 5. */
  async masteryLevel(topicSessionId: string): Promise<{ level: number; hasRow: boolean }> {
    const row = await this.prisma.mistakeRetest.findUnique({ where: { topicSessionId }, select: { stage: true } });
    return row ? { level: STAGE_MASTERY[row.stage], hasRow: true } : { level: STAGE_MASTERY.DONE, hasRow: false };
  }

  /** Rows whose checkpoint has come due, never DONE. Always scoped to the
   *  caller's own userId, same as every other student-facing tool in this
   *  file's module. Topics to check again are left out unless asked for:
   *  they are done in their own session, not in a quiz the tutor makes. */
  async dueForStudent(p: Principal, withTopics = false): Promise<DueRetestItem[]> {
    const studentId = this.studentId(p);
    const due = await this.prisma.mistakeRetest.findMany({
      where: { studentId, stage: { not: 'DONE' }, nextDueAt: { lte: new Date() }, ...(withTopics ? { OR: [{ topicSessionId: null }, { topicSession: { OR: [{ customTopicId: null }, { customTopic: { deletedAt: null } }] } }] } : { topicSessionId: null }) },
      orderBy: { nextDueAt: 'asc' },
      include: { topicSession: { select: { customTopicId: true, topicId: true, customTopic: { select: { id: true, name: true } }, topic: { select: { id: true, nameHi: true, nameEn: true } } } } },
    });
    if (!due.length) return [];

    const conceptIds = [...new Set(due.flatMap((d) => d.conceptIds))];
    const concepts = conceptIds.length
      ? await this.prisma.concept.findMany({ where: { id: { in: conceptIds } }, select: { id: true, nameHi: true, nameEn: true } })
      : [];
    const conceptById = new Map(concepts.map((c) => [c.id, c]));

    const topicName = ({ topic, customTopic }: NonNullable<(typeof due)[number]['topicSession']>) => topic ?? { id: customTopic!.id, nameHi: customTopic!.name, nameEn: customTopic!.name };

    return due.map((d) => ({
      retestId: d.id,
      stage: d.stage as Exclude<MistakeRetestStage, 'DONE'>,
      mistakeType: d.mistakeType,
      conceptIds: d.conceptIds,
      conceptNames: d.topicSession ? [topicName(d.topicSession)] : d.conceptIds.map((id) => conceptById.get(id)).filter((c): c is { id: string; nameHi: string; nameEn: string } => !!c),
      dueSince: d.nextDueAt.toISOString(),
      ...(d.topicSession ? { topic: { customTopicId: d.topicSession.customTopicId, topicId: d.topicSession.topicId } } : {}),
    }));
  }

  /** Advances every currently-due row to its next checkpoint, per
   *  `adaptive_mastery`'s ladder for the caller. Called once the tutor's
   *  offered re-test quiz is actually created (create_practice_quiz), never
   *  on its own: there is no tool that marks a retest done without a quiz
   *  having just been created, matching the backlog's "uses
   *  create_practice_quiz only after the student says yes" — this IS that
   *  yes being acted on. A quiz on an unrelated topic would still advance a
   *  due row (there's no content-match check against the quiz's own
   *  questions) — an accepted, bounded trade-off, not a gap either test below
   *  depends on. */
  async advanceDue(p: Principal): Promise<void> {
    const studentId = this.studentId(p);
    const due = await this.prisma.mistakeRetest.findMany({
      where: { studentId, stage: { not: 'DONE' }, nextDueAt: { lte: new Date() }, topicSessionId: null },
      select: { id: true, stage: true, wrongAt: true },
    });
    if (!due.length) return;
    const adaptive = await this.features.isOn('adaptive_mastery', p);
    const updates = due
      .map((d) => ({ id: d.id, data: nextStage(d, adaptive) }))
      .filter((u): u is { id: string; data: Prisma.MistakeRetestUpdateInput } => u.data !== null);
    if (!updates.length) return;
    await this.prisma.$transaction(updates.map((u) => this.prisma.mistakeRetest.update({ where: { id: u.id }, data: u.data })));
  }

  /** A topic session's check was answered (OL-05). Wrong: the topic comes
   *  back at the ladder's first checkpoint. Right: a re-test that was due
   *  moves on; one that isn't due yet stays, because the student got it
   *  wrong once. */
  async topicChecked(p: Principal, topicSessionId: string, passed: boolean): Promise<void> {
    const studentId = this.studentId(p);
    const adaptive = await this.features.isOn('adaptive_mastery', p);
    const now = new Date();
    if (!passed) {
      const stage = adaptive ? RETEST_STAGES[0]! : LEGACY_RETEST_STAGES[0]!;
      const gapMs = adaptive ? RETEST_GAPS_MS[0]! : LEGACY_RETEST_GAPS_MS[0]!;
      const again = { wrongAt: now, stage, nextDueAt: new Date(now.getTime() + gapMs), resolvedAt: null };
      await this.prisma.mistakeRetest.upsert({ where: { topicSessionId }, create: { studentId, topicSessionId, conceptIds: [], mistakeType: 'CONCEPT_GAP', ...again }, update: again });
      return;
    }
    const due = await this.prisma.mistakeRetest.findFirst({ where: { topicSessionId, stage: { not: 'DONE' }, nextDueAt: { lte: now } } });
    if (due) {
      const data = nextStage(due, adaptive);
      if (data) await this.prisma.mistakeRetest.update({ where: { id: due.id }, data });
    }
  }
}

/** `adaptive` picks the active ladder (AU-04's 5-stage one, or the original
 *  AT-07 pair). A leftover DAY_10 row is remapped here to DAY_30's position
 *  when adaptive, since that's the stage the schema migration data-migrated
 *  it to. A stage not found on the active ladder for any other reason — the
 *  row last advanced while on the other ladder (adaptive_mastery paused, an
 *  org/rollout change, ...) and sits on a stage the now-active ladder
 *  doesn't have — returns null rather than treating "not on this ladder" as
 *  "ladder complete": that would wrongly fast-track the row to DONE on a
 *  flag flip instead of leaving it for the next check under whichever
 *  ladder is active then. */
function nextStage(d: { stage: MistakeRetestStage; wrongAt: Date }, adaptive: boolean): Prisma.MistakeRetestUpdateInput | null {
  const stages = adaptive ? RETEST_STAGES : LEGACY_RETEST_STAGES;
  const gaps = adaptive ? RETEST_GAPS_MS : LEGACY_RETEST_GAPS_MS;
  const effectiveStage = d.stage === 'DAY_10' && adaptive ? 'DAY_30' : d.stage;
  const i = stages.indexOf(effectiveStage);
  if (i === -1) return null;
  const next = i + 1;
  if (next >= stages.length) return { stage: 'DONE', resolvedAt: new Date() };
  return { stage: stages[next]!, nextDueAt: new Date(d.wrongAt.getTime() + gaps[next]!) };
}
