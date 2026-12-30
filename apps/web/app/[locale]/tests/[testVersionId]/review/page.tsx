import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { AttemptResult } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { EmptyState } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

const TRUE_FALSE_OPTIONS = [
  { key: 'TRUE', hi: 'सही', en: 'True' },
  { key: 'FALSE', hi: 'ग़लत', en: 'False' },
];

const MISTAKE_LABEL: Record<string, { hi: string; en: string }> = {
  CONCEPT_GAP: { hi: 'कॉन्सेप्ट गैप', en: 'Concept gap' },
  SLOW_CALCULATION: { hi: 'धीमी गणना', en: 'Slow calculation' },
  GUESSING: { hi: 'अंदाज़ा', en: 'Guessing' },
  MISREAD: { hi: 'गलत पढ़ाई', en: 'Misread' },
};

function asKeySet(v: unknown): Set<string> {
  if (Array.isArray(v)) return new Set(v.map(String));
  if (typeof v === 'string' || typeof v === 'number') return new Set([String(v)]);
  return new Set();
}

export default async function TestReviewPage(props: {
  params: Promise<{ locale: string; testVersionId: string }>;
  searchParams: Promise<{ attemptId?: string }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  if (!searchParams.attemptId) redirect(`/${locale}/tests`);

  const result = await apiFetchServer<AttemptResult>(`/student/attempts/${searchParams.attemptId}/result`, cookie);
  if (!result) redirect(`/${locale}/tests`);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('उत्तर समीक्षा', 'Review answers')}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('उत्तर समीक्षा', 'Review answers')}</h1>
          <p className="mt-1 text-sm text-site-body">
            {result.score}/{result.maxScore} {L('अंक', 'marks')} · {result.correctCount} {L('सही', 'correct')} · {result.incorrectCount} {L('ग़लत', 'incorrect')} · {result.unansweredCount} {L('अनुत्तरित', 'unanswered')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/${locale}/tests`} className="flex min-h-[44px] items-center rounded-xl border border-site-rule bg-white px-3.5 text-xs font-extrabold text-site-ink transition hover:bg-site-mist">
            {L('सभी टेस्ट', 'Back to tests')}
          </Link>
          <Link href={`/${locale}/revision`} className="flex min-h-[44px] items-center rounded-xl bg-site-saffron px-3.5 text-xs font-extrabold text-site-ink transition hover:bg-site-saffron-soft">
            {L('कमज़ोर विषय देखें', 'View weak topics')}
          </Link>
        </div>
      </div>

      {!result.released || !result.questions ? (
        <EmptyState message={L('विस्तृत समाधान परिणाम जारी होने पर दिखेंगे।', 'Detailed solutions appear once results are released.')} />
      ) : (
        <div className="grid gap-3.5">
          {result.questions.map((q, i) => {
            const opts = q.type === 'TRUE_FALSE' ? TRUE_FALSE_OPTIONS : q.options;
            const correctKeys = asKeySet(q.correctAnswer);
            const selectedKeys = asKeySet(q.response);
            const choiceBased = opts.length > 0;
            const answered = q.response !== null && q.response !== undefined;

            return (
              <article key={q.questionVersionId} className="rounded-[18px] border border-site-rule bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm font-bold leading-relaxed text-site-ink">
                    {i + 1}. {(hi ? q.textHi : q.textEn) ?? q.textEn ?? q.textHi}
                  </p>
                  <span className={`flex-none rounded-full px-2.5 py-1 text-xs font-black ${q.isCorrect ? 'bg-site-mint text-site-mint-ink' : answered ? 'bg-[#fff1f2] text-site-error' : 'bg-site-rule text-site-body'}`}>
                    {q.isCorrect ? L('सही', 'Correct') : answered ? L('ग़लत', 'Incorrect') : L('अनुत्तरित', 'Unanswered')} · {q.awarded != null ? (q.awarded >= 0 ? `+${q.awarded}` : q.awarded) : '—'}
                  </span>
                </div>
                {!q.isCorrect && q.mistakeType ? (
                  <p className="mb-3 text-xs font-bold text-site-body">
                    {L('क्यों ग़लत हुआ', 'Why this went wrong')}: {hi ? MISTAKE_LABEL[q.mistakeType]!.hi : MISTAKE_LABEL[q.mistakeType]!.en}
                  </p>
                ) : null}

                {choiceBased ? (
                  <ul className="grid gap-2">
                    {opts.map((o) => {
                      const isCorrectOpt = correctKeys.has(o.key);
                      const isSelectedOpt = selectedKeys.has(o.key);
                      const tone = isCorrectOpt
                        ? 'border-site-mint-soft bg-site-mint text-site-mint-ink'
                        : isSelectedOpt
                          ? 'border-site-error bg-[#fff1f2] text-site-error'
                          : 'border-site-rule bg-white text-site-ink';
                      return (
                        <li key={o.key} className={`flex items-center justify-between gap-2 rounded-[12px] border p-2.5 text-sm ${tone}`}>
                          <span><strong className="mr-2">{o.key}.</strong>{(hi ? o.hi : o.en) ?? o.en ?? o.hi}</span>
                          <span className="flex-none text-xs font-black">
                            {isCorrectOpt ? '✓ ' + L('सही उत्तर', 'Correct answer') : ''}
                            {isSelectedOpt && !isCorrectOpt ? '✗ ' + L('आपका उत्तर', 'Your answer') : ''}
                            {isSelectedOpt && isCorrectOpt ? ' · ' + L('आपका उत्तर', 'your answer') : ''}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="grid gap-1.5 text-sm">
                    <p><strong className="text-site-ink">{L('आपका उत्तर', 'Your answer')}:</strong> {answered ? JSON.stringify(q.response) : L('अनुत्तरित', 'Not answered')}</p>
                    <p><strong className="text-site-mint-ink">{L('सही उत्तर', 'Correct answer')}:</strong> {JSON.stringify(q.correctAnswer)}</p>
                  </div>
                )}

                {(hi ? q.explanationHi : q.explanationEn) ? (
                  <p className="mt-3 rounded-[12px] bg-site-mist p-2.5 text-xs text-site-body">
                    <strong className="text-site-ink">{L('व्याख्या', 'Explanation')}: </strong>
                    {hi ? q.explanationHi : q.explanationEn}
                  </p>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </StudentShell>
  );
}
