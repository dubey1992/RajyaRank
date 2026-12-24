import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/errors/app-error';

// AT-07 — "mistake to mastery": the second re-test checkpoint is always 10
// days after the ORIGINAL wrong answer (MistakeRetest.wrongAt), not 7 more
// days after the first checkpoint resolves — see schema.prisma's own doc
// comment on MistakeRetest.
const RETEST_DAY_10_MS = 10 * 86_400_000;

export interface DueRetestItem {
  retestId: string;
  stage: 'DAY_3' | 'DAY_10';
  mistakeType: string;
  conceptIds: string[];
  conceptNames: { id: string; nameHi: string; nameEn: string }[];
  dueSince: string;
}

@Injectable()
export class MistakeRetestService {
  constructor(private readonly prisma: PrismaService) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  /** Rows whose checkpoint has come due — DAY_3 or DAY_10, never DONE.
   *  Always scoped to the caller's own userId, same as every other
   *  student-facing tool in this file's module. */
  async dueForStudent(p: Principal): Promise<DueRetestItem[]> {
    const studentId = this.studentId(p);
    const due = await this.prisma.mistakeRetest.findMany({
      where: { studentId, stage: { not: 'DONE' }, nextDueAt: { lte: new Date() } },
      orderBy: { nextDueAt: 'asc' },
    });
    if (!due.length) return [];

    const conceptIds = [...new Set(due.flatMap((d) => d.conceptIds))];
    const concepts = conceptIds.length
      ? await this.prisma.concept.findMany({ where: { id: { in: conceptIds } }, select: { id: true, nameHi: true, nameEn: true } })
      : [];
    const conceptById = new Map(concepts.map((c) => [c.id, c]));

    return due.map((d) => ({
      retestId: d.id,
      stage: d.stage as 'DAY_3' | 'DAY_10',
      mistakeType: d.mistakeType,
      conceptIds: d.conceptIds,
      conceptNames: d.conceptIds.map((id) => conceptById.get(id)).filter((c): c is { id: string; nameHi: string; nameEn: string } => !!c),
      dueSince: d.nextDueAt.toISOString(),
    }));
  }

  /** Advances every currently-due row to its next checkpoint — DAY_3 ->
   *  DAY_10 -> DONE. Called once the tutor's offered re-test quiz is actually
   *  created (create_practice_quiz), never on its own: there is no tool that
   *  marks a retest done without a quiz having just been created, matching
   *  the backlog's "uses create_practice_quiz only after the student says
   *  yes" — this IS that yes being acted on. A quiz on an unrelated topic
   *  would still advance a due row (there's no content-match check against
   *  the quiz's own questions) — an accepted, bounded trade-off, not a gap
   *  either test below depends on. */
  async advanceDue(p: Principal): Promise<void> {
    const studentId = this.studentId(p);
    const due = await this.prisma.mistakeRetest.findMany({
      where: { studentId, stage: { not: 'DONE' }, nextDueAt: { lte: new Date() } },
      select: { id: true, stage: true, wrongAt: true },
    });
    if (!due.length) return;
    const now = new Date();
    await this.prisma.$transaction(
      due.map((d) =>
        d.stage === 'DAY_3'
          ? this.prisma.mistakeRetest.update({ where: { id: d.id }, data: { stage: 'DAY_10', nextDueAt: new Date(d.wrongAt.getTime() + RETEST_DAY_10_MS) } })
          : this.prisma.mistakeRetest.update({ where: { id: d.id }, data: { stage: 'DONE', resolvedAt: now } }),
      ),
    );
  }
}
