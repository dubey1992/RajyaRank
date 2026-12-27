import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { SyllabusSource, SyllabusTopic } from '@rajyarank/contracts';
import { examNamed } from '../catalogue/exam-match';
import type { PrismaService } from '../prisma/prisma.service';

const DEFAULT_MINUTES = 30;
/** Fewer than this is a start, not a syllabus, so it mustn't stop a draft. */
const MIN_TOPICS = 5;
const MAX_TOPICS = 200;
/** RajyaRank has only some subjects in most classes. A whole class needs more. */
const MIN_CLASS_SUBJECTS = 3;

export interface FoundSyllabus { source: SyllabusSource; sourceName: string | null; topics: SyllabusTopic[] }

const NOT_A_SUBJECT = new Set(['cbse', 'ncert', 'icse', 'board', 'syllabus', 'full', 'all', 'subjects', 'class', 'grade', 'the', 'for', 'सिलेबस', 'बोर्ड', 'पूरा', 'सभी', 'विषय', 'कक्षा']);
const CLASS = /(?:class|grade|std\.?|कक्षा)\s*[-:]?\s*(\d{1,2})(?!\d)|(?<!\d)(\d{1,2})(?:st|nd|rd|th|वीं|वी)\s*(?:class|grade|std|कक्षा)?/iu;
/** 8 for "Class 8", "कक्षा 8" or "8th class"; null for an exam. */
export function classIn(title: string): number | null {
  const m = CLASS.exec(title);
  const level = Number(m?.[1] ?? m?.[2]);
  return level >= 1 && level <= 12 ? level : null;
}

/** The syllabus the student's institute has for this, or else RajyaRank's.
 *  `examId`: they picked this exam from the list, so there's no name to match. */
export async function ownSyllabus(prisma: PrismaService, p: Pick<Principal, 'orgId' | 'suspendedOrgId'>, title: string, board: string | null, hi: boolean, examId?: string | null): Promise<FoundSyllabus | null> {
  const orgId = p.orgId && p.orgId !== p.suspendedOrgId ? p.orgId : null;
  const institute = async () => (orgId ? ((await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }))?.name ?? null) : null);
  const name = (x: { nameHi: string; nameEn: string }) => (hi ? x.nameHi || x.nameEn : x.nameEn || x.nameHi);

  const fromCourses = async (where: Prisma.CourseWhereInput): Promise<SyllabusTopic[]> => {
    const order = { orderBy: { sequence: 'asc' as const }, where: { deletedAt: null } };
    const courses = await prisma.course.findMany({
      where: { ...where, status: 'ACTIVE', deletedAt: null },
      orderBy: { sequence: 'asc' },
      select: { subjects: { ...order, select: { nameHi: true, nameEn: true, chapters: { ...order, select: { nameHi: true, nameEn: true, topics: { ...order, select: { nameHi: true, nameEn: true } } } } } } },
    });
    const topics = courses.flatMap((c) => c.subjects.flatMap((s) => s.chapters.flatMap((ch) => ch.topics.map((t) => ({ subject: name(s), chapter: name(ch), name: name(t), minutes: DEFAULT_MINUTES })))));
    return [...new Map(topics.map((t) => [`${t.subject}|${t.chapter}|${t.name}`, t])).values()].slice(0, MAX_TOPICS);
  };
  const enough = (topics: SyllabusTopic[]) => topics.length >= MIN_TOPICS;

  const level = examId ? null : classIn(title);
  if (level) {
    // "Class 8 Science": only that subject. "Maths" also finds "Mathematics".
    const asked = title.replace(CLASS, ' ').toLowerCase().split(/[^\p{L}\p{M}]+/u).filter((w) => w.length > 2 && !NOT_A_SUBJECT.has(w) && w !== board?.toLowerCase());
    const starts = (text: string) => text.toLowerCase().split(/[^\p{L}\p{M}]+/u).map((w) => w.slice(0, 4));
    const only = (topics: SyllabusTopic[]) => (asked.length ? topics.filter((t) => starts(t.subject).some((w) => starts(asked.join(' ')).includes(w))) : topics);

    const theirs = orgId ? only(await fromCourses({ classLevel: level, orgId })) : [];
    if (enough(theirs)) return { source: 'INSTITUTE', sourceName: await institute(), topics: theirs };
    // RajyaRank's own classes follow CBSE.
    if (board && !/cbse|ncert/i.test(board)) return null;
    const ours = only(await fromCourses({ classLevel: level, orgId: null }));
    const whole = asked.length > 0 || new Set(ours.map((t) => t.subject)).size >= MIN_CLASS_SUBJECTS;
    return enough(ours) && whole ? { source: 'RAJYARANK', sourceName: null, topics: ours } : null;
  }

  const exam = examId ? await prisma.exam.findUnique({ where: { id: examId }, select: { id: true, orgId: true } }) : await examNamed(prisma, title, orgId);
  if (!exam) return null;
  const theirs = orgId ? await fromCourses({ examId: exam.id, orgId }) : [];
  if (enough(theirs)) return { source: 'INSTITUTE', sourceName: await institute(), topics: theirs };

  const concepts = await prisma.concept.findMany({ where: { examId: exam.id }, orderBy: { sequence: 'asc' }, select: { id: true, parentConceptId: true, nameHi: true, nameEn: true } });
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const parents = new Set(concepts.map((c) => c.parentConceptId));
  const topics = concepts
    .filter((c) => !parents.has(c.id))
    .map((c): SyllabusTopic => {
      const above: typeof concepts = [];
      for (let up = byId.get(c.parentConceptId ?? ''); up && !above.includes(up); up = byId.get(up.parentConceptId ?? '')) above.unshift(up);
      return { subject: name(above[0] ?? c), chapter: above[1] ? name(above.at(-1)!) : null, name: name(c), minutes: DEFAULT_MINUTES };
    })
    .slice(0, MAX_TOPICS);
  if (enough(topics)) return exam.orgId ? { source: 'INSTITUTE', sourceName: await institute(), topics } : { source: 'RAJYARANK', sourceName: null, topics };

  const ours = await fromCourses({ examId: exam.id, orgId: null });
  return enough(ours) ? { source: 'RAJYARANK', sourceName: null, topics: ours } : null;
}
