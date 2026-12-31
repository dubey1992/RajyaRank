import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { MeResponse, RevisionSheetSummary, WeakTopic } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { isPaused } from '@/lib/student';
import { topicHref } from '@/lib/topic-session';
import { StudentShell } from '@/components/StudentShell';

export const dynamic = 'force-dynamic';

// AT-07/AU-04 — DAY_10 is a deprecated stage (see schema.prisma's
// MistakeRetestStage comment): no row is created or advanced to it any
// more, but the type stays here so an old cached response, or a row from
// before the AU-04 migration finished, still renders instead of crashing.
type RetestStage = 'DAY_1' | 'DAY_3' | 'DAY_7' | 'DAY_14' | 'DAY_30' | 'DAY_10';

interface DueRetest {
  retestId: string;
  topic?: { customTopicId?: string; topicId?: string };
  stage: RetestStage;
  mistakeType: string;
  conceptIds: string[];
  conceptNames: { id: string; nameHi: string; nameEn: string }[];
  dueSince: string;
}

interface RevisionResponse {
  bookmarked: { lessonId: string; titleHi: string; titleEn: string }[];
  inProgress: { lessonId: string; titleHi: string; titleEn: string; percentComplete: number }[];
  // AT-07 — same source (MistakeRetestService.dueForStudent) the tutor's
  // get_due_retests tool reads, so this page and the tutor always agree.
  dueRetests: DueRetest[];
}

const STAGE_LABEL: Record<RetestStage, { hi: string; en: string }> = {
  DAY_1: { hi: '1-दिन पुनः-परीक्षण', en: '1-day re-test' },
  DAY_3: { hi: '3-दिन पुनः-परीक्षण', en: '3-day re-test' },
  DAY_7: { hi: '7-दिन पुनः-परीक्षण', en: '7-day re-test' },
  DAY_14: { hi: '14-दिन पुनः-परीक्षण', en: '14-day re-test' },
  DAY_30: { hi: '30-दिन पुनः-परीक्षण', en: '30-day re-test' },
  DAY_10: { hi: '10-दिन पुनः-परीक्षण', en: '10-day re-test' },
};

function initialsOf(name: string | null): string {
  if (!name) return 'S';
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || 'S';
}

export default async function RevisionPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await apiFetchServer<MeResponse>('/auth/me', cookie);
  if (!me) redirect(`/${locale}/login`);

  const [weak, revision, sheets] = await Promise.all([
    apiFetchServer<WeakTopic[]>('/student/weak-topics', cookie),
    apiFetchServer<RevisionResponse>('/student/revision', cookie),
    apiFetchServer<RevisionSheetSummary[]>('/student/revision-sheets', cookie),
  ]);
  const weakTopics = weak ?? [];
  const bookmarked = revision?.bookmarked ?? [];
  const inProgress = revision?.inProgress ?? [];
  const dueRetests = revision?.dueRetests ?? [];
  const revisionSheets = sheets ?? [];

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('रिवीज़न केंद्र', 'Revision centre')}>
      <div className="mb-6">
        <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{L('रिवीज़न', 'Revision')}</h1>
        <p className="mt-1 text-sm text-muted">{L('दोबारा पढ़ने की हर चीज़ एक ही जगह पर।', 'Everything you need to revisit, organised in one place.')}</p>
      </div>

      {/* Due re-tests (AT-07) — same source as the tutor's get_due_retests tool */}
      {dueRetests.length ? (
        <section className="mb-6">
          <h2 className="mb-3 text-[19px] font-black tracking-tight text-navy-950">{L('अभी देय पुनः-परीक्षण', 'Re-tests due now')}</h2>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {dueRetests.map((r) => (
              <article key={r.retestId} className="rounded-[15px] border border-orange-200 bg-orange-50 p-4">
                <div className="mb-1.5 text-[10px] font-black uppercase tracking-wide text-orange-600">
                  {L(STAGE_LABEL[r.stage].hi, STAGE_LABEL[r.stage].en)}
                </div>
                <div className="text-[12.5px] font-bold text-navy-900">{r.conceptNames.map((c) => (hi ? c.nameHi : c.nameEn)).join(', ') || L('सामान्य समीक्षा', 'General review')}</div>
                {r.topic ? <Link href={topicHref(locale, r.topic)} className="mt-2 inline-flex min-h-[44px] items-center text-xs font-extrabold text-orange-700 hover:underline">
                  {L('अभी दोबारा जाँचें →', 'Take the re-test now →')}
                </Link> : isPaused(me, 'student_tutor') ? null : <Link href={`/${locale}/tutor?ask=retest`} className="mt-2 inline-block text-[11px] font-extrabold text-orange-600 hover:underline">
                  {L('ट्यूटर से पुनः-परीक्षण माँगें →', 'Ask your tutor for a re-test →')}
                </Link>}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* Weak topics */}
      <section className="mb-6">
        <h2 className="mb-3 text-[19px] font-black tracking-tight text-navy-950">{L('कमज़ोर विषय', 'Weak topics')}</h2>
        {weakTopics.length === 0 ? (
          <p className="text-sm text-muted">
            {L('अभी कोई डेटा नहीं — कुछ टेस्ट दें या ', 'No data yet — attempt a few tests, or ')}
            <Link href={`/${locale}/my-quizzes`} className="font-bold text-orange-600 hover:underline">{L('अपना एक प्रैक्टिस टेस्ट लें', 'take one of your own practice tests')}</Link>
            {L('।', '.')}
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {weakTopics.map((w) => (
              <article key={`${w.kind}:${w.id}`} className="rounded-[15px] border border-line bg-white p-4">
                <div className="flex items-center justify-between text-[12px]">
                  <span>
                    <strong className="text-ink">{hi ? w.nameHi : w.nameEn}</strong>
                    <span className="ml-1.5 rounded-full bg-surface-soft px-1.5 py-0.5 text-[8.5px] font-black uppercase text-muted">
                      {w.kind === 'subject' ? L('विषय', 'Subject') : L('टॉपिक', 'Topic')}
                    </span>
                  </span>
                  <span className={`font-extrabold ${w.accuracy < 50 ? 'text-danger' : w.accuracy < 75 ? 'text-warning' : 'text-success'}`}>{w.accuracy}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                  <span className={`block h-full rounded-full ${w.accuracy < 50 ? 'bg-danger' : w.accuracy < 75 ? 'bg-warning' : 'bg-teal-600'}`} style={{ width: `${w.accuracy}%` }} />
                </div>
                <div className="mt-1.5 text-[10px] text-muted">{w.correct}/{w.total} {L('सही', 'correct')}</div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* In progress */}
      {inProgress.length ? (
        <section className="mb-6">
          <h2 className="mb-3 text-[19px] font-black tracking-tight text-navy-950">{L('जारी पाठ', 'In-progress lessons')}</h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {inProgress.map((l) => (
              <Link key={l.lessonId} href={`/${locale}/learn/${l.lessonId}`} className="rounded-[15px] border border-line bg-white p-4 transition hover:-translate-y-0.5">
                <div className="flex items-center justify-between">
                  <strong className="truncate text-[12.5px] text-navy-900">{hi ? l.titleHi : l.titleEn}</strong>
                  <span className="text-[11px] text-muted">{l.percentComplete}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line"><span className="block h-full rounded-full bg-orange-500" style={{ width: `${l.percentComplete}%` }} /></div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Revision sheets (AU-07) — notes, flashcards and a one-page sheet made from a topic already learned */}
      {revisionSheets.length ? (
        <section className="mb-6">
          <h2 className="mb-3 text-[19px] font-black tracking-tight text-navy-950">{L('आपकी रिवीज़न शीट', 'Your revision sheets')}</h2>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {revisionSheets.map((s) => (
              <Link key={s.id} href={topicHref(locale, s.topic)} className="flex items-center gap-3 rounded-[15px] border border-line bg-white p-4 transition hover:-translate-y-0.5">
                <span className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-orange-100 text-orange-600">📝</span>
                <strong className="truncate text-[12.5px] text-navy-900">{s.title}</strong>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Bookmarked */}
      <section>
        <h2 className="mb-3 text-[19px] font-black tracking-tight text-navy-950">{L('सेव किए गए पाठ', 'Saved lessons')}</h2>
        {bookmarked.length === 0 ? (
          <p className="text-sm text-muted">{L('अभी कोई बुकमार्क नहीं। पाठ में बुकमार्क दबाएँ।', 'No bookmarks yet. Bookmark a lesson to save it here.')}</p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {bookmarked.map((l) => (
              <Link key={l.lessonId} href={`/${locale}/learn/${l.lessonId}`} className="flex items-center gap-3 rounded-[15px] border border-line bg-white p-4 transition hover:-translate-y-0.5">
                <span className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-orange-100 text-orange-600">🔖</span>
                <strong className="truncate text-[12.5px] text-navy-900">{hi ? l.titleHi : l.titleEn}</strong>
              </Link>
            ))}
          </div>
        )}
      </section>
    </StudentShell>
  );
}
