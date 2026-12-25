import { SelfLearningService } from './self-learning.service';

/**
 * SL-02's "ready for students" rule: a class is ready only once every topic
 * has at least 2 published placement questions AND the class has at least
 * 20 in total. examOptions() (public, start-screen picker) and
 * adminReadiness() (Super Admin / Content Admin screen) share this via the
 * same private helpers, so one course fixture below exercises both.
 */

function buildService(topicCounts: number[]) {
  const course = { id: 'course-1', classLevel: 7, exam: { id: 'exam-1', nameHi: 'सीबीएसई कक्षा 7', nameEn: 'CBSE Class 7' } };
  const topics = topicCounts.map((count, i) => ({
    id: `topic-${i}`,
    nameHi: `टॉपिक ${i}`,
    nameEn: `Topic ${i}`,
    chapter: { subject: { courseId: course.id } },
  }));
  const counts = topicCounts
    .map((count, i) => ({ topicId: `topic-${i}`, _count: { topicId: count } }))
    .filter((c) => c._count.topicId > 0);

  const prisma = {
    course: { findMany: jest.fn().mockResolvedValue([course]) },
    topic: { findMany: jest.fn().mockResolvedValue(topics) },
    question: { groupBy: jest.fn().mockResolvedValue(counts) },
  };
  const service = new SelfLearningService(prisma as never, {} as never, { isOn: jest.fn().mockResolvedValue(false) } as never);
  return { service, prisma };
}

describe('SelfLearningService — SL-02 class readiness', () => {
  it('is not ready with 19 total published questions even if every topic has >= 2', async () => {
    const { service } = buildService([10, 9]); // 19 total, both topics >= 2
    const [option] = await service.examOptions();
    expect(option!.ready).toBe(false);
  });

  it('is ready at exactly 20 total with every topic >= 2', async () => {
    const { service } = buildService([10, 10]); // 20 total
    const [option] = await service.examOptions();
    expect(option!.ready).toBe(true);
  });

  it('is not ready when one topic has fewer than 2, even if the class total is >= 20', async () => {
    const { service } = buildService([1, 19]); // 20 total, but one topic only has 1
    const [option] = await service.examOptions();
    expect(option!.ready).toBe(false);
  });

  it('is not ready when the class has no topics at all', async () => {
    const { service } = buildService([]);
    const [option] = await service.examOptions();
    expect(option!.ready).toBe(false);
  });

  it('adminReadiness() reports the same ready flag plus a per-topic published count', async () => {
    const { service } = buildService([2, 18]);
    const [view] = await service.adminReadiness();
    expect(view!.ready).toBe(true);
    expect(view!.totalPublished).toBe(20);
    expect(view!.topics).toEqual([
      { id: 'topic-0', nameHi: 'टॉपिक 0', nameEn: 'Topic 0', publishedCount: 2 },
      { id: 'topic-1', nameHi: 'टॉपिक 1', nameEn: 'Topic 1', publishedCount: 18 },
    ]);
  });
});
