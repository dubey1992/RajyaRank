import { z } from 'zod';
import { localeSchema } from './common';

/** Every class is open, whether or not RajyaRank has content for it (OL-02). */
export const CLASS_LEVELS = ['NURSERY', 'LKG', 'UKG', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'COLLEGE'] as const;
export type ClassLevel = (typeof CLASS_LEVELS)[number];
/** Youngest-to-oldest position, for range checks (e.g. current affairs'
 *  minClassLevel/maxClassLevel). -1 for anything not a real class level. */
export function classLevelIndex(level: string): number {
  return (CLASS_LEVELS as readonly string[]).indexOf(level);
}
/** Null in the database means the student didn't say; treat it as CBSE. */
export const BOARDS = ['CBSE', 'ICSE', 'STATE', 'OTHER'] as const;
export type Board = (typeof BOARDS)[number];

const YOUNGEST: Record<string, [string, string]> = { NURSERY: ['नर्सरी', 'Nursery'], LKG: ['LKG', 'LKG'], UKG: ['UKG', 'UKG'], COLLEGE: ['कॉलेज', 'College'] };
export function classLabel(level: string, hi: boolean): string {
  return YOUNGEST[level]?.[hi ? 0 : 1] ?? (hi ? `कक्षा ${level}` : `Class ${level}`);
}
export function boardLabel(board: string, hi: boolean): string {
  if (board === 'STATE') return hi ? 'राज्य बोर्ड' : 'State board';
  if (board === 'OTHER') return hi ? 'दूसरा बोर्ड' : 'Other board';
  return board;
}
/** "Class 7 · ICSE" or "College · B.Sc. Physics"; null when no class is saved. */
export function studyLabel(s: { classLevel?: string | null; board?: string | null; collegeCourse?: string | null } | null, hi: boolean): string | null {
  if (!s?.classLevel) return null;
  const more = s.classLevel === 'COLLEGE' ? s.collegeCourse : boardLabel(s.board ?? 'CBSE', hi);
  return [classLabel(s.classLevel, hi), more].filter(Boolean).join(' · ');
}

/** An exam with its body, "SBI Probationary Officer (PO)": two bodies can hold
 *  exams with one name, and "Clerk" alone says nothing. */
export function examTitle(exam: { nameHi: string; nameEn: string; examBody?: { code: string; nameHi: string; nameEn: string } | null }, hi: boolean): string {
  const name = hi ? exam.nameHi : exam.nameEn;
  if (!exam.examBody) return name;
  const { code, nameHi, nameEn } = exam.examBody;
  const body = /^[A-Z]{2,8}$/.test(code) ? code : hi ? nameHi : nameEn;
  return ` ${name} `.toLowerCase().includes(` ${body.toLowerCase()} `) ? name : `${body} ${name}`;
}

const base = {
  dateOfBirth: z.string().date().refine((d) => d >= '1920-01-01' && new Date(d) <= new Date(), 'Check the date of birth.'),
  locale: localeSchema.optional(),
};
export const studentStartSchema = z
  .discriminatedUnion('path', [
    z.object({
      path: z.literal('school'),
      ...base,
      classLevel: z.enum(CLASS_LEVELS),
      board: z.enum(BOARDS).optional(),
      /** Which state, for a state board. */
      stateId: z.guid().optional(),
      collegeCourse: z.string().trim().max(120).optional(),
    }),
    z.object({
      path: z.literal('exam'),
      ...base,
      targetExamId: z.guid().optional(),
      customExamName: z.string().trim().min(2).max(200).optional(),
    }),
    z.object({ path: z.literal('doubt'), ...base }),
  ])
  .refine((d) => d.path !== 'exam' || d.targetExamId || d.customExamName, { message: 'Select an exam or enter your own.', path: ['targetExamId'] });
export type StudentStart = z.infer<typeof studentStartSchema>;

export interface StudentStartView {
  onboarded: boolean;
  dateOfBirth: string | null;
  classLevel: ClassLevel | null;
  board: Board | null;
  stateId: string | null;
  collegeCourse: string | null;
  /** Never a school class: those show through classLevel. */
  exam: { id: string | null; nameHi: string; nameEn: string } | null;
  /** The class's exam, only when it has enough questions for a placement test. */
  placementExamId: string | null;
  /** The student took the placement test and has topics to work through. */
  hasPath: boolean;
}
