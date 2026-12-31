import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { OversightTestDetail } from '@rajyarank/contracts';
import { Chip, Facts, Institute, Nothing, Pager, Section, Table, oversightClosed } from '@/components/OversightParts';
import { Shell } from '@/components/Shell';
import { apiFetchServer } from '@/lib/api';
import { getMeOrRedirect } from '@/lib/auth';
import { resolveLocale } from '@/lib/i18n';
import { TEST_TYPE_LABEL } from '@/lib/labels';
import { TEST_STATUS_LABEL, day, dayTime, filtersFrom, queryText } from '@/lib/oversight';

export const dynamic = 'force-dynamic';
type Question = OversightTestDetail['sections'][number]['questions'][number];

/** The answer in words, for questions whose answer is not one of the options
 *  marked in the list. */
function answerText({ correctAnswer: a, options }: Question, hi: boolean): string | null {
  if (Array.isArray(a)) {
    const pairs = a.filter((x): x is { left: string; right: string } => typeof x === 'object' && x !== null && 'left' in x);
    if (pairs.length) return pairs.map((p) => `${p.left} → ${p.right}`).join(', ');
    const left = a.map(String).filter((k) => !options.some((o) => String(o.key) === k));
    return left.length ? left.map((k) => ({ TRUE: hi ? 'सही' : 'True', FALSE: hi ? 'गलत' : 'False' })[k.toUpperCase()] ?? k).join(', ') : null;
  }
  if (typeof a === 'object' && a !== null && 'value' in a) {
    const { value, tolerance } = a as { value: number; tolerance?: number };
    return tolerance ? `${value} (± ${tolerance})` : String(value);
  }
  return a === null || a === undefined ? null : String(a);
}

export default async function AllTestsDetailPage(props: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('टेस्ट', 'Test');
  const closed = oversightClosed(me, locale, title);
  if (closed) return closed;

  const t = await apiFetchServer<OversightTestDetail>(`/admin/oversight/tests/${encodeURIComponent(params.id)}${queryText(filtersFrom(await props.searchParams, ['page']))}`, (await cookies()).toString());
  if (!t) notFound();
  let number = 0;
  return (
    <Shell me={me} locale={locale} title={title}>
      <Link prefetch={false} href={`/${locale}/admin/all-tests`} className="inline-flex min-h-[44px] items-center text-sm font-bold text-navy-900 underline">{L('← सभी टेस्ट', '← All Tests')}</Link>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="break-words text-xl font-black text-navy-900">{hi ? t.titleHi : t.titleEn}</h1>
        {t.status ? <Chip label={TEST_STATUS_LABEL[t.status]} locale={locale} /> : null}
      </div>
      <Facts items={[
        [L('संस्थान', 'Institute'), <Institute key="i" of={t.institute} none="RajyaRank" locale={locale} />],
        [L('प्रकार', 'Type'), TEST_TYPE_LABEL[t.type][locale]],
        [L('परीक्षा', 'Exam'), hi ? t.examHi : t.examEn],
        [L('प्रश्न', 'Questions'), String(t.questions)],
        [L('समय', 'Time'), t.durationMinutes === null ? null : L(`${t.durationMinutes} मिनट`, `${t.durationMinutes} minutes`)],
        [L('प्रयास', 'Attempts'), String(t.attempts)],
        [L('औसत स्कोर', 'Average score'), t.averagePercent === null ? null : `${t.averagePercent}%`],
        [L('बनाया', 'Created'), day(t.createdAt)],
        [L('प्रकाशित', 'Published'), day(t.publishedAt)],
      ]} />

      <Section title={L(`परिणाम (${t.results.total})`, `Results (${t.results.total})`)}>
        {t.results.total !== t.attempts ? <p className="mb-2 text-xs text-muted">{L('डेमो संस्थान के छात्र सूची में दिखते हैं, पर ऊपर के प्रयास और औसत में नहीं जुड़ते।', 'Demo students are listed here but not counted in the attempts and average above.')}</p> : null}
        {t.results.rows.length ? (
          <Table minWidth="min-w-[560px]" heads={[L('छात्र', 'Student'), L('संस्थान', 'Institute'), L('स्कोर', 'Score'), L('जमा किया', 'Submitted')]}>
            {t.results.rows.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2">{r.studentId ? <Link prefetch={false} href={`/${locale}/admin/all-students/${r.studentId}`} className="inline-flex min-h-[32px] items-center font-bold text-navy-900 underline-offset-2 hover:underline">{r.studentName || L('नाम नहीं दिया', 'No name yet')}</Link> : <span className="text-muted">{L('हटाया गया खाता', 'Deleted account')}</span>}</td>
                <td className="px-3 py-2"><Institute of={r.institute} none={L('कोई संस्थान नहीं', 'No institute')} locale={locale} /></td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{r.score} / {r.maxScore}</td>
                <td className="whitespace-nowrap px-3 py-2">{dayTime(r.submittedAt)}</td>
              </tr>
            ))}
          </Table>
        ) : <Nothing>{L('अभी किसी ने यह टेस्ट पूरा नहीं किया।', 'Nobody has finished this test yet.')}</Nothing>}
        <Pager path={`/${locale}/admin/all-tests/${t.id}`} values={{}} page={t.results.page} count={t.results.total} locale={locale} />
      </Section>

      <Section title={L('प्रश्न और उत्तर', 'Questions and answers')}>
        {t.questions ? t.sections.map((s) => (
          <div key={s.id} className="mb-4">
            <h3 className="mb-2 text-sm font-extrabold text-navy-900">{hi ? s.nameHi : s.nameEn}</h3>
            <ol className="grid gap-3">
              {s.questions.map((q) => {
                const keys = Array.isArray(q.correctAnswer) ? q.correctAnswer.map(String) : [];
                const answer = answerText(q, hi);
                const why = (hi ? q.explanationHi : q.explanationEn) || q.explanationEn || q.explanationHi;
                return (
                  <li key={q.id} className="rounded-lg border border-line bg-white p-4 text-sm">
                    <p className="mb-2 whitespace-pre-line break-words font-bold text-ink">{++number}. {(hi ? q.textHi : q.textEn) || q.textEn || q.textHi || '—'}</p>
                    {q.options.length ? (
                      <ul className="mb-2 grid gap-1">
                        {q.options.map((o) => {
                          const right = keys.includes(String(o.key));
                          return <li key={o.key} className={`break-words rounded px-2 py-1 ${right ? 'bg-teal-100 font-extrabold text-success' : 'bg-surface-soft text-ink'}`}>{o.key}. {(hi ? o.hi : o.en) || o.en || o.hi}{right ? ` ✓ ${L('सही उत्तर', 'Correct answer')}` : ''}</li>;
                        })}
                      </ul>
                    ) : null}
                    {answer ? <p className="mb-2 font-bold text-success">{L('उत्तर: ', 'Answer: ')}{answer}</p> : null}
                    {why ? <p className="whitespace-pre-line break-words text-muted">{L('व्याख्या: ', 'Explanation: ')}{why}</p> : null}
                    <p className="mt-1 text-xs text-muted">{L(`सही पर ${q.marks} अंक, गलत पर ${q.negativeMarks} अंक कटेंगे`, `${q.marks} for a right answer, minus ${q.negativeMarks} for a wrong one`)}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        )) : <Nothing>{L('इस टेस्ट में अभी कोई प्रश्न नहीं है।', 'This test has no questions yet.')}</Nothing>}
      </Section>
    </Shell>
  );
}
