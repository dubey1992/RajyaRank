import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { MAX_OWN_TOPICS, type AddMyTopics, type AddMyTopicsResult, type MySubjectsView, type TopicSource } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { StudyPlanService } from './study-plan.service';
import { MATCH_SELECT, openTopics, ownTopicKey, toMatch, topicMatcher } from './topic-match';

/** "My subjects" (OL-03): the student's own syllabus as subjects, chapters and
 *  topics. The rows are the study plan's own topics, so editing and removing
 *  one uses the study plan's endpoints. */
@Injectable()
export class MySubjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureFlagsService,
    private readonly studyPlan: StudyPlanService,
  ) {}

  private async studentId(p: Principal): Promise<string> {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    await this.features.assertOn('my_subjects', p);
    return p.userId;
  }

  async list(p: Principal): Promise<MySubjectsView> {
    const studentId = await this.studentId(p);
    const [profile, topics, done] = await Promise.all([
      this.prisma.studentProfile.findUnique({ where: { userId: studentId }, select: { classLevel: true, board: true } }),
      this.prisma.customTopic.findMany({ where: { studentId, deletedAt: null }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.planItem.findMany({ where: { customTopicId: { not: null }, status: 'DONE', plan: { studentId } }, select: { customTopicId: true } }),
    ]);
    const linked = topics.flatMap((t) => t.topicId ?? []);
    const matches = linked.length ? await this.prisma.topic.findMany({ where: { AND: [{ id: { in: linked } }, openTopics(p)] }, select: MATCH_SELECT }) : [];
    const matchById = new Map(matches.map((m) => [m.id, toMatch(m)]));
    const doneIds = new Set(done.map((d) => d.customTopicId));
    return {
      classLevel: profile?.classLevel ?? null,
      board: profile?.board ?? null,
      topics: topics.map((t) => ({
        id: t.id,
        name: t.name,
        subject: t.subject || null,
        chapter: t.moduleName || null,
        source: t.source as TopicSource,
        done: doneIds.has(t.id),
        match: (t.topicId && matchById.get(t.topicId)) || null,
      })),
    };
  }

  async add(p: Principal, dto: AddMyTopics): Promise<AddMyTopicsResult> {
    const studentId = await this.studentId(p);
    const [existing, matcher] = await Promise.all([
      this.prisma.customTopic.findMany({ where: { studentId, deletedAt: null }, select: { subject: true, moduleName: true, name: true, sequence: true } }),
      topicMatcher(this.prisma, p),
    ]);
    const seen = new Set(existing.map((t) => ownTopicKey({ ...t, chapter: t.moduleName })));
    const fresh = dto.topics.filter((t) => {
      const key = ownTopicKey(t);
      return !seen.has(key) && seen.add(key);
    });
    if (existing.length + fresh.length > MAX_OWN_TOPICS) throw AppError.conflict(await this.tooMany(studentId));
    const next = Math.max(-1, ...existing.map((t) => t.sequence)) + 1;
    if (fresh.length) {
      await this.prisma.customTopic.createMany({
        data: fresh.map((t, i) => ({
          studentId,
          name: t.name,
          subject: t.subject || null,
          moduleName: t.chapter || null,
          classLevel: matcher.classLevel,
          board: matcher.board,
          source: dto.source,
          topicId: matcher.find(t.name, t.subject)?.topicId ?? null,
          ...(t.minutes ? { estimatedMinutes: t.minutes } : {}),
          sequence: next + i,
        })),
      });
      await this.studyPlan.generate(studentId);
    }
    return { ...(await this.list(p)), added: fresh.length, skipped: dto.topics.length - fresh.length };
  }

  private async tooMany(userId: string): Promise<string> {
    const hi = (await this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }))?.locale === 'hi';
    return hi ? `आप ज़्यादा से ज़्यादा ${MAX_OWN_TOPICS} टॉपिक रख सकते हैं। पहले कुछ पुराने टॉपिक हटाएँ।` : `You can keep up to ${MAX_OWN_TOPICS} topics. Remove some old ones first.`;
  }
}
