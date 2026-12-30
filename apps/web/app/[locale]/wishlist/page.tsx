import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { CoursesFilterGrid } from '@/components/CoursesFilterGrid';
import { toFilterableCourses, type CourseListItem } from '@/lib/courses';
import type { ProductView, State, Exam } from '@rajyarank/contracts';
import { EmptyState } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  return { title: hi ? 'विशलिस्ट' : 'Wishlist' };
}

export default async function WishlistPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me || me.kind !== 'STUDENT') redirect(`/${locale}/login`);

  const [courseList, products, states, exams] = await Promise.all([
    apiFetchServer<CourseListItem[]>('/student/wishlist', cookie),
    apiFetchServer<ProductView[]>('/products', ''),
    apiFetchServer<State[]>('/states', ''),
    apiFetchServer<Exam[]>('/exams', ''),
  ]);
  const courses = toFilterableCourses(courseList ?? [], products ?? []);
  const heading = L('मेरी विशलिस्ट', 'My Wishlist');

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={heading}>
      <div className="mb-6">
        <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{heading}</h1>
        <p className="mt-1 text-sm text-site-body">{L('बाद में खरीदने के लिए सहेजे गए कोर्स।', 'Courses you saved to buy later.')}</p>
      </div>
      {courses.length === 0 ? (
        <EmptyState message={L('किसी कोर्स पर ♡ दबाकर उसे यहाँ सहेजें।', 'Tap ♡ on any course to save it here.')} />
      ) : (
        <CoursesFilterGrid courses={courses} states={states ?? []} exams={exams ?? []} locale={locale} mode="buy" isStudent />
      )}
    </StudentShell>
  );
}
