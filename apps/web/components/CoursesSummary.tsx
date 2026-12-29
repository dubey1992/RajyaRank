import Link from 'next/link';
import type { StudentCourseSummary } from '@rajyarank/contracts';
import { ListRow, ProgressBar, SiteCard, formatDate } from '@rajyarank/ui';

const COVERS = ['bg-site-ink', 'bg-site-raised', 'bg-[#145A52]'];

/** The Learn board's "Courses" view: owned/in-progress courses, Live
 *  classes, Saved for later, Browse all — shared by the full /my-courses
 *  page and the compact phone /learn tab (RV-04). The institute-courses
 *  "not yet owned" section stays page-local (full page only). */
export function CoursesSummary({ locale, courses, liveCount, savedCount }: { locale: 'hi' | 'en'; courses: StudentCourseSummary[]; liveCount: number; savedCount: number }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const fb = hi ? '' : 'font-body';
  const fd = hi ? '' : 'font-display';

  return (
    <div>
      {courses.length === 0 ? (
        <SiteCard className={`p-10 text-center ${fb}`}>
          <h3 className="text-[16px] font-bold text-site-ink">{L('अभी कोई नामांकित कोर्स नहीं', 'No enrolled courses yet')}</h3>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-site-body">{L('कोर्स खोजें और नामांकन करें — वे यहाँ प्रगति के साथ दिखेंगे।', 'Explore and enrol in a course — it will appear here with your progress.')}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href={`/${locale}/courses`} className="inline-flex min-h-[44px] items-center rounded-xl bg-site-saffron px-5 text-sm font-bold text-site-ink">{L('कोर्स खोजें', 'Explore courses')} →</Link>
            <Link href={`/${locale}/study-plan`} className="inline-flex min-h-[44px] items-center rounded-xl border border-site-rule px-5 text-sm font-bold text-site-ink">{L('या अपनी खुद की स्टडी प्लान बनाएँ', 'Or build your own study plan')} →</Link>
          </div>
        </SiteCard>
      ) : (
        <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c, i) => (
            <article key={c.courseId} className="overflow-hidden rounded-[20px] border border-site-rule bg-white">
              <div className={`relative overflow-hidden ${COVERS[i % COVERS.length]} p-4 text-white`}>
                <span className="inline-flex rounded-full border border-white/20 bg-white/15 px-2 py-1 text-[12px] font-bold">{c.code}</span>
                <h3 className={`mt-5 max-w-[250px] text-[17px] font-bold leading-tight ${fd}`}>{hi ? c.titleHi : c.titleEn}</h3>
              </div>
              <div className={`p-4 ${fb}`}>
                <div className="mb-3 flex flex-wrap gap-3 text-[13px] text-site-body">
                  <span>{c.lessonsTotal} {L('पाठ', 'lessons')}</span>
                  <span>{c.lessonsCompleted} {L('पूर्ण', 'done')}</span>
                </div>
                <ProgressBar value={c.percentComplete} tone="mint" label={L('प्रगति', 'Progress')} />
                <div className="mt-1.5 flex justify-between text-[12px] text-site-body">
                  <span>{c.percentComplete}% {L('पूर्ण', 'complete')}</span>
                  <span>{c.lessonsCompleted}/{c.lessonsTotal} {L('पाठ', 'lessons')}</span>
                </div>
                <div className="mt-3.5 flex items-center justify-between gap-2">
                  <small className="text-[12px] text-site-body">{c.validUntil ? `${L('वैध', 'Valid until')} ${formatDate(c.validUntil)}` : L('पूर्ण एक्सेस', 'Full access')}</small>
                  <Link href={`/${locale}/my-courses/${c.courseId}`} className="inline-flex min-h-[44px] items-center rounded-full bg-site-ink px-4 text-[13px] font-bold text-white transition hover:opacity-90">
                    {L('जारी रखें', 'Continue')} {Math.min(c.lessonsCompleted + 1, c.lessonsTotal)}
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="mt-6 grid gap-3">
        <ListRow as={Link} href={`/${locale}/live-classes`} title={L('लाइव क्लासेस', 'Live classes')} subtitle={liveCount > 0 ? L(`${liveCount} आने वाली`, `${liveCount} upcoming`) : L('कोई बुक नहीं', 'None booked')} className={`border border-site-rule bg-white ${fb}`} />
        <ListRow as={Link} href={`/${locale}/wishlist`} title={L('बाद के लिए सहेजे गए', 'Saved for later')} subtitle={L(`${savedCount} कोर्स`, `${savedCount} course${savedCount === 1 ? '' : 's'}`)} className={`border border-site-rule bg-white ${fb}`} />
      </div>
      <Link href={`/${locale}/courses`} className={`mt-3 flex min-h-[44px] items-center justify-center rounded-full border border-site-rule text-sm font-bold text-site-ink hover:bg-site-mist ${fb}`}>
        {L('सभी कोर्स देखें', 'Browse all courses')}
      </Link>
    </div>
  );
}
