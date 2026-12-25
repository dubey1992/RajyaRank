import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { TopicMatch } from '@rajyarank/contracts';
import type { PrismaService } from '../prisma/prisma.service';

const D = '[\\d०-९]';
const NUM = `${D}+(?:\\.${D}+)*`;
/** "Chapter 3: ", "3. ", "3.1 ", "अध्याय 2 - ". Not "2-digit" or "3D". */
const NUMBERING = new RegExp(`^\\s*(?:(?:chapter|unit|lesson|topic|ch|अध्याय|पाठ|इकाई)\\.?\\s*${NUM}\\s*[.):–-]*\\s+|${D}+(?:\\.${D}+)+[.):]?\\s+|${D}+\\s*[.):](?!${D})\\s*|${NUM}\\s+[–-]\\s+)`, 'iu');
const SMALL_WORDS = new Set(['the', 'a', 'an', 'and', 'of', 'in', 'to', 'on', 'for', 'और', 'एवं', 'व', 'का', 'की', 'के', 'में']);

/** Two names match when they hold the same words in any order, ignoring
 *  numbering, punctuation, small words and a plural "s". */
export function nameKey(name: string): string {
  const words = name.normalize('NFC').toLowerCase().replace(NUMBERING, '').replace(/['’]/g, '').split(/[^\p{L}\p{M}\p{N}]+/u);
  const kept = words.filter((w) => w && !SMALL_WORDS.has(w)).map((w) => (/^[a-z]{4,}$/.test(w) && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
  return [...new Set(kept)].sort().join(' ');
}

/** What makes two of a student's own topics the same one. */
export function ownTopicKey(t: { subject?: string | null; chapter?: string | null; name: string }): string {
  return [t.subject, t.chapter, t.name].map((s) => (s ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()).join('|');
}

/** Topics this student may see: RajyaRank's own, or their institute's unless
 *  it is suspended. */
export function openTopics(p: Pick<Principal, 'orgId' | 'suspendedOrgId'>): Prisma.TopicWhereInput {
  const ownOrg = p.orgId && p.orgId !== p.suspendedOrgId ? [{ orgId: p.orgId }] : [];
  return { deletedAt: null, chapter: { deletedAt: null, subject: { deletedAt: null, course: { status: 'ACTIVE', deletedAt: null, OR: [{ orgId: null }, ...ownOrg] } } } };
}

export const MATCH_SELECT = {
  id: true,
  nameHi: true,
  nameEn: true,
  chapter: { select: { subject: { select: { nameHi: true, nameEn: true } } } },
  lessons: { where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' } }, orderBy: { sequence: 'asc' }, take: 1, select: { id: true } },
} satisfies Prisma.TopicSelect;
type MatchTopic = Prisma.TopicGetPayload<{ select: typeof MATCH_SELECT }>;

export function toMatch(t: MatchTopic): TopicMatch {
  return { topicId: t.id, nameHi: t.nameHi, nameEn: t.nameEn, lessonId: t.lessons[0]?.id ?? null };
}

export function findMatch(topics: MatchTopic[], name: string, subject?: string | null): TopicMatch | null {
  const key = nameKey(name);
  if (!key) return null;
  let same = topics.filter((t) => nameKey(t.nameEn) === key || nameKey(t.nameHi) === key);
  if (same.length > 1 && subject) {
    const wanted = nameKey(subject);
    same = same.filter(({ chapter: { subject: s } }) => nameKey(s.nameEn) === wanted || nameKey(s.nameHi) === wanted);
  }
  // Two topics with one name: a wrong link is worse than none.
  return same.length === 1 ? toMatch(same[0]!) : null;
}

/** The student's class, and a way to find RajyaRank's topic for a name. Looks
 *  only in the student's own class and target exam, so a Class 1 "Shapes" is
 *  never linked to a Class 10 one. */
export async function topicMatcher(prisma: PrismaService, p: Principal) {
  const profile = await prisma.studentProfile.findUnique({ where: { userId: p.userId }, select: { classLevel: true, board: true, targetExamId: true } });
  const level = Number(profile?.classLevel) || null;
  const scope: Prisma.CourseWhereInput[] = [...(level ? [{ classLevel: level }] : []), ...(profile?.targetExamId ? [{ examId: profile.targetExamId }] : [])];
  const topics = scope.length
    ? await prisma.topic.findMany({ where: { AND: [openTopics(p), { chapter: { subject: { course: { OR: scope } } } }] }, select: MATCH_SELECT })
    : [];
  return {
    classLevel: profile?.classLevel ?? null,
    board: profile?.board ?? null,
    find: (name: string, subject?: string | null) => findMatch(topics, name, subject),
  };
}
