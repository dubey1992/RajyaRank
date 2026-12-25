import { Injectable } from '@nestjs/common';
import type { MistakeRetestStage, Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/errors/app-error';

// AT-07 — "mistake to mastery": the second re-test checkpoint is always 10
// days after the ORIGINAL wrong answer (MistakeRetest.wrongAt), not 7 more
// days after the first checkpoint resolves — see schema.prisma's own doc
// comment on MistakeRetest.
const RETEST_DAY_3_MS = 3 * 86_400_000;
const RETEST_DAY_10_MS = 10 * 86_400_000;

export interface DueRetestItem {
  retestId: string;
  stage: 'DAY_3' | 'DAY_10';
  mistakeType: string;
  conceptIds: string[];
  conceptNames: { id: string; nameHi: string; nameEn: string }[];
  dueSince: string;
  /** Set when this is a topic to check again in its session (OL-05). */
  topic?: { customTopicId: string | null; topicId: string | null };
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
   *  student-facing tool in this file's module. Topics to check again are
   *  left out unless asked for: they are done in their own session, not in a
   *  quiz the tutor makes. */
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
      stage: d.stage as 'DAY_3' | 'DAY_10',
      mistakeType: d.mistakeType,
      conceptIds: d.conceptIds,
      conceptNames: d.topicSession ? [topicName(d.topicSession)] : d.conceptIds.map((id) => conceptById.get(id)).filter((c): c is { id: string; nameHi: string; nameEn: string } => !!c),
      dueSince: d.nextDueAt.toISOString(),
      ...(d.topicSession ? { topic: { customTopicId: d.topicSession.customTopicId, topicId: d.topicSession.topicId } } : {}),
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
      where: { studentId, stage: { not: 'DONE' }, nextDueAt: { lte: new Date() }, topicSessionId: null },
      select: { id: true, stage: true, wrongAt: true },
    });
    if (!due.length) return;
    await this.prisma.$transaction(due.map((d) => this.prisma.mistakeRetest.update({ where: { id: d.id }, data: nextStage(d) })));
  }

  /** A topic session's check was answered (OL-05). Wrong: the topic comes back
   *  in 3 days and again at 10. Right: a re-test that was due moves on; one
   *  that isn't due yet stays, because the student got it wrong once. */
  async topicChecked(studentId: string, topicSessionId: string, passed: boolean): Promise<void> {
    const now = new Date();
    if (!passed) {
      const again = { wrongAt: now, stage: 'DAY_3' as const, nextDueAt: new Date(now.getTime() + RETEST_DAY_3_MS), resolvedAt: null };
      await this.prisma.mistakeRetest.upsert({ where: { topicSessionId }, create: { studentId, topicSessionId, conceptIds: [], mistakeType: 'CONCEPT_GAP', ...again }, update: again });
      return;
    }
    const due = await this.prisma.mistakeRetest.findFirst({ where: { topicSessionId, stage: { not: 'DONE' }, nextDueAt: { lte: now } } });
    if (due) await this.prisma.mistakeRetest.update({ where: { id: due.id }, data: nextStage(due) });
  }
}

function nextStage(d: { stage: MistakeRetestStage; wrongAt: Date }): Prisma.MistakeRetestUpdateInput {
  return d.stage === 'DAY_3' ? { stage: 'DAY_10', nextDueAt: new Date(d.wrongAt.getTime() + RETEST_DAY_10_MS) } : { stage: 'DONE', resolvedAt: new Date() };
}
