import type { PrismaService } from '../prisma/prisma.service';
import { NOT_SCHOOL_EXAM } from './school-courses';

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
