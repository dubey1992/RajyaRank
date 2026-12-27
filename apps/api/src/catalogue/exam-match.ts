import { examTitle } from '@rajyarank/contracts';
import type { PrismaService } from '../prisma/prisma.service';
import { NOT_SCHOOL_EXAM } from './school-courses';

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
/** Not part of an exam's name: "SBI PO Exam 2027" is "SBI PO". */
const EXTRA = new Set(['exam', 'examination', 'exams', 'syllabus', 'recruitment', 'bharti', 'परीक्षा', 'सिलेबस', 'भर्ती']);

/** One key for the ways students write the same exam: any case, spacing, word
 *  order or year. "" when nothing is left. */
export function examKey(name: string): string {
  const words = wordsOf(name.normalize('NFC')).filter((w) => !EXTRA.has(w) && !/^(?:19|20)\d\d$/.test(w));
  return [...new Set(words)].sort().join(' ');
}

export const EXAM_NAMES = { id: true, code: true, nameHi: true, nameEn: true, orgId: true, examBody: { select: { code: true, nameHi: true, nameEn: true } } } as const;
type NamedExam = { code: string; nameHi: string; nameEn: string; examBody: { code: string; nameHi: string; nameEn: string } };
/** The keys that mean this exam and no other. Never its name alone: SBI and
 *  IBPS both have a "Probationary Officer (PO)". */
export const examKeys = (e: NamedExam): string[] => [e.code, examTitle(e, true), examTitle(e, false)].map(examKey).filter(Boolean);

/** RajyaRank's exam with exactly this code or full name. Used where a near
 *  match would change the student's goal without asking. */
export async function sameExam(prisma: PrismaService, title: string, orgId: string | null) {
  const key = examKey(title);
  if (!key) return null;
  const exams = await prisma.exam.findMany({ where: { ...NOT_SCHOOL_EXAM, OR: [{ orgId: null }, ...(orgId ? [{ orgId }] : [])] }, select: EXAM_NAMES });
  const same = exams.filter((e) => examKeys(e).includes(key));
  return same.find((e) => e.orgId) ?? same[0] ?? null;
}

/** RajyaRank's exam with every one of these words in its name, if it is the
 *  only one. The student's institute's own exam comes first. */
export async function examNamed(prisma: PrismaService, title: string, orgId: string | null) {
  const words = title.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 2);
  if (!words.length) return null;
  const exams = await prisma.exam.findMany({
    where: { ...NOT_SCHOOL_EXAM, OR: [{ orgId: null }, ...(orgId ? [{ orgId }] : [])] },
    select: { id: true, code: true, nameHi: true, nameEn: true, orgId: true },
  });
  // Whole words, so "PO" doesn't find "Police".
  const same = exams.filter((e) => {
    const name = new Set(`${e.code} ${e.nameEn} ${e.nameHi}`.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u));
    return words.every((w) => name.has(w));
  });
  const own = same.filter((e) => e.orgId);
  return own.length === 1 ? own[0]! : same.length === 1 ? same[0]! : null;
}
