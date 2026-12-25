import Link from 'next/link';
import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import type { TestRosterRow } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** One test's full roster: every in-scope student's attempt, WITH rank and
 *  percentile — computed against every attempt on this test platform-wide,
 *  matching exactly what each student sees on their own result page (see
 *  TestRosterRow's doc comment in packages/contracts/src/reports.ts). */
export default async function TestRosterPage(props: { params: Promise<{ locale: string; testVersionId: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'टेस्ट रोस्टर' : 'Test roster';

  if (!can(me, 'reports.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="reports.view" />
      </Shell>
    );
  }

  const rows = await apiFetchServer<TestRosterRow[]>(`/admin/analytics/test-roster/${params.testVersionId}`, (await cookies()).toString());

  return (
    <Shell me={me} locale={locale} title={rows?.[0]?.testTitleEn ?? title}>
      <Link href={`/${locale}/admin/reports/test-records`} className="mb-4 inline-block text-xs font-extrabold text-orange-600">
        ← {hi ? 'टेस्ट रिकॉर्ड पर वापस' : 'Back to Test Records'}
      </Link>

      {!rows ? (
        <p className="text-sm text-muted">{hi ? 'यह टेस्ट नहीं मिला या आपके पास पहुँच नहीं है।' : 'Test not found, or you do not have access.'}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">{hi ? 'अभी तक कोई प्रयास नहीं।' : 'No attempts yet.'}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">{hi ? 'रैंक' : 'Rank'}</th>
                <th className="px-3 py-2">{hi ? 'छात्र' : 'Student'}</th>
                <th className="px-3 py-2">{hi ? 'स्कोर' : 'Score'}</th>
                <th className="px-3 py-2">{hi ? 'पर्सेंटाइल' : 'Percentile'}</th>
                <th className="px-3 py-2">{hi ? 'पास/फ़ेल' : 'Pass/Fail'}</th>
                <th className="px-3 py-2">{hi ? 'सबमिट किया गया' : 'Submitted'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.attemptId}>
                  <td className="px-3 py-2 font-extrabold text-navy-900">#{r.rank}</td>
                  <td className="px-3 py-2 font-bold text-ink">
                    <Link href={`/${locale}/admin/reports/student/${r.studentId}`} className="hover:underline">{r.studentName}</Link>
                  </td>
                  <td className="px-3 py-2">{r.scorePercent === null ? '—' : `${r.scorePercent}%`} <span className="text-muted">({r.score}/{r.maxScore})</span></td>
                  <td className="px-3 py-2 text-muted">{r.percentile === null ? '—' : `${r.percentile}th`}</td>
                  <td className="px-3 py-2">
                    {r.passed === null ? (
                      <span className="text-muted">—</span>
                    ) : r.passed ? (
                      <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-extrabold text-success">{hi ? 'पास' : 'Pass'}</span>
                    ) : (
                      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-extrabold text-danger">{hi ? 'फ़ेल' : 'Fail'}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted">{r.submittedAt ? new Date(r.submittedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
