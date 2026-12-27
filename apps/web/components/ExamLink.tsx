import Link from 'next/link';
import type { MyExamView } from '@rajyarank/contracts';

/** The way to "My exam" from the pages that use its topics. Nothing for a
 *  student with no exam goal. */
export function ExamLink({ locale, exam }: { locale: 'hi' | 'en'; exam: MyExamView['exam'] | undefined }) {
  if (!exam) return null;
  const hi = locale === 'hi';
  return (
    <Link href={`/${locale}/my-exam`} className="mb-5 flex min-h-[56px] items-center justify-between gap-3 rounded-2xl border border-orange-300 bg-orange-50 px-4 py-3 hover:border-orange-500">
      <span className="min-w-0 break-words text-sm font-extrabold text-navy-950">{hi ? `${exam.nameHi}: सिलेबस और प्लान` : `${exam.nameEn}: syllabus and plan`}</span>
      <span aria-hidden className="text-orange-600">→</span>
    </Link>
  );
}
