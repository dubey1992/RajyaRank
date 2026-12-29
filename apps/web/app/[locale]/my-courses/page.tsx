import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { StudentCourseSummary, InstituteCourseSummary, CoursePricingResolved, LiveClassView } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { BuyButton } from '@/components/BuyButton';
import { CoursesSummary } from '@/components/CoursesSummary';
import type { CourseListItem } from '@/lib/courses';

export const dynamic = 'force-dynamic';

export default async function MyCoursesPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const fb = hi ? '' : 'font-body';
  const fd = hi ? '' : 'font-display';
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  const [courses, instituteCourses, liveClasses, wishlist] = await Promise.all([
    apiFetchServer<StudentCourseSummary[]>('/student/courses', cookie),
    apiFetchServer<InstituteCourseSummary[]>('/student/institute-courses', cookie),
    apiFetchServer<LiveClassView[]>('/student/live-classes/upcoming', cookie),
    apiFetchServer<CourseListItem[]>('/student/wishlist', cookie),
  ]);

  // Courses owned by the student's own institute (including "institute only"
  // ones that never appear in the public catalogue) that they haven't bought yet.
  const notYetOwned = (instituteCourses ?? []).filter((c) => !c.entitled);
  const institutePricing = await Promise.all(
    notYetOwned.map((c) => apiFetchServer<CoursePricingResolved>(`/student/courses/${c.courseId}/pricing`, cookie)),
  );
  const liveCount = liveClasses?.length ?? 0;
  const savedCount = wishlist?.length ?? 0;

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('मेरे कोर्स', 'My Courses')}>
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div className={fb}>
          <h1 className={`text-[27px] font-extrabold tracking-tight text-site-ink md:text-[34px] ${fd}`}>{L('मेरे कोर्स', 'My Courses')}</h1>
          <p className="mt-1 text-sm text-site-body">{L('अपने नामांकित कोर्स जारी रखें और प्रगति देखें।', 'Continue your enrolled courses and monitor progress.')}</p>
        </div>
        <Link href={`/${locale}/courses`} className={`inline-flex min-h-[44px] items-center gap-2 self-start rounded-xl bg-site-saffron px-4 text-sm font-bold text-site-ink transition hover:opacity-90 ${fb}`}>
          {L('कोर्स खोजें', 'Explore courses')}
        </Link>
      </div>

      <CoursesSummary locale={locale} courses={courses ?? []} liveCount={liveCount} savedCount={savedCount} />

      {notYetOwned.length ? (
        <div className={`mt-9 ${fb}`}>
          <h2 className={`text-[18px] font-bold text-site-ink ${fd}`}>{L('आपके संस्थान के कोर्स', 'Your institute’s courses')}</h2>
          <p className="mt-1 text-sm text-site-body">{L('आपके संस्थान द्वारा उपलब्ध कराए गए कोर्स, जिन्हें आपने अभी तक नहीं खरीदा है।', 'Courses made available by your institute that you haven’t bought yet.')}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {notYetOwned.map((c, i) => {
              const pricing = institutePricing[i];
              const product = pricing?.qualifiesForInstitute && pricing.institute ? pricing.institute : pricing?.public;
              return (
                <div key={c.courseId} className="rounded-[20px] border border-site-rule bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-site-ink">{hi ? c.titleHi : c.titleEn}</h3>
                    {c.visibility === 'PRIVATE' ? <span className="shrink-0 rounded-full bg-site-cream px-2 py-1 text-[12px] font-bold text-site-saffron-deep">{L('केवल संस्थान', 'Institute only')}</span> : null}
                  </div>
                  <div className="text-[13px] text-site-body">{c.code}</div>
                  {product ? (
                    <>
                      <div className="mt-3 flex items-end gap-2">
                        {product.priceMinor === 0 ? (
                          <strong className="text-xl font-bold text-site-ink">{L('नि:शुल्क', 'Free')}</strong>
                        ) : (
                          <>
                            <strong className="text-xl font-bold text-site-ink">₹{(product.priceMinor / 100).toLocaleString('en-IN')}</strong>
                            {product.originalPriceMinor && product.originalPriceMinor > product.priceMinor ? (
                              <span className="text-[13px] text-site-body line-through">₹{(product.originalPriceMinor / 100).toLocaleString('en-IN')}</span>
                            ) : null}
                          </>
                        )}
                      </div>
                      <div className="mt-3">
                        <BuyButton productId={product.id!} locale={locale} showCoupon />
                      </div>
                    </>
                  ) : (
                    <p className="mt-3 text-[13px] text-site-body">{L('मूल्य निर्धारण जल्द उपलब्ध होगा।', 'Pricing coming soon.')}</p>
                  )}
                  {c.visibility === 'PUBLIC' ? (
                    <Link href={`/${locale}/courses/${c.courseId}`} className="mt-2 inline-flex min-h-[44px] items-center text-[13px] font-bold text-site-sky-ink hover:underline">{L('विवरण देखें →', 'View details →')}</Link>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </StudentShell>
  );
}
