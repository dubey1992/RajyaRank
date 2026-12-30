import { cookies } from 'next/headers';
import type { AskedExamsView } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { AccessDenied } from '@/components/AccessDenied';
import { Shell } from '@/components/Shell';

export const dynamic = 'force-dynamic';

/** Which syllabus page to publish next (OL-09). */
export default async function AskedExamsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('सबसे ज़्यादा माँगी गई परीक्षाएँ', 'Most-asked exams');
  // Super Admin only, as asked-exams.service.ts checks too.
  if (!me.roleKeys.includes('SUPER_ADMIN')) return <Shell me={me} locale={locale} title={title}><AccessDenied locale={locale} /></Shell>;

  const report = await apiFetchServer<AskedExamsView>('/admin/asked-exams', (await cookies()).toString());
  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {L('छात्र इन परीक्षाओं की तैयारी कर रहे हैं, पर RajyaRank पर इनका सिलेबस नहीं है। हर छात्र एक परीक्षा के लिए एक ही बार गिना जाता है।', 'Students are studying for these exams, but RajyaRank has no syllabus for them. Each student counts once for an exam.')}
      </p>
      {!report ? (
        <p className="text-sm text-danger">{L('रिपोर्ट नहीं खुल सकी। पेज फिर से खोलें।', 'The report couldn’t be loaded. Reload the page.')}</p>
      ) : !report.exams.length ? (
        <p className="text-sm text-muted">{L('अभी ऐसी कोई परीक्षा नहीं है।', 'There are none right now.')}</p>
      ) : (
        <div className="max-w-4xl overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs font-bold text-muted">
              <tr>
                <th className="px-4 py-3">{L('परीक्षा', 'Exam')}</th>
                <th className="px-4 py-3 text-right">{L('छात्र', 'Students')}</th>
                <th className="px-4 py-3">{L('RajyaRank पर', 'On RajyaRank')}</th>
                <th className="px-4 py-3">{L('ट्यूटर का सिलेबस', 'Tutor’s syllabus')}</th>
              </tr>
            </thead>
            <tbody>
              {report.exams.map((x) => (
                <tr key={x.examId ?? x.name} className="border-t border-line first:border-t-0">
                  <td className="break-words px-4 py-3 font-bold text-navy-950">{x.name}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{x.students}</td>
                  <td className="px-4 py-3">{x.examId ? L('परीक्षा है, सिलेबस नहीं', 'Listed, no syllabus') : L('नहीं है', 'Not listed')}</td>
                  <td className="px-4 py-3">
                    {x.kept ? (
                      <>{x.kept.sourceUrl ? <a href={x.kept.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-bold text-orange-600 hover:underline">{L('आधिकारिक पेज', 'Official page')}</a> : <span className="font-bold text-navy-900">{L('AI से लिखा', 'AI-written')}</span>}{x.kept.checked ? L(' · जाँचा हुआ', ' · checked') : L(' · जाँचा नहीं गया', ' · not checked')}</>
                    ) : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {report?.more ? <p className="mt-3 text-sm text-muted">{L(`और ${report.more} परीक्षाएँ।`, `And ${report.more} more.`)}</p> : null}
    </Shell>
  );
}
