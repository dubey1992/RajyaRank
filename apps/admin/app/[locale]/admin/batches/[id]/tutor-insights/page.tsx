import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import type { BatchTutorInsightsView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** AT-06 — the teacher's batch screen's weekly "what did the tutor see"
 *  summary: topics the batch asked about most (from search_content's own
 *  lesson matches) and each student's concepts below 70% mastery. Never
 *  shows chat text — see AttendanceService#batchTutorInsights. */
export default async function BatchTutorInsightsPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('RajyaRank AI ट्यूटर उपयोग (साप्ताहिक)', 'RajyaRank AI Tutor use (weekly)');

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const insights = await apiFetchServer<BatchTutorInsightsView>(`/admin/attendance/batches/${params.id}/tutor-insights`, cookie);

  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="grid gap-4">
        <p className="text-sm text-muted">
          {L(
            `पिछले ${insights?.windowDays ?? 7} दिनों का सारांश — छात्रों की असली बातचीत कभी नहीं दिखाई जाती, केवल विषय और मास्टरी।`,
            `A summary of the last ${insights?.windowDays ?? 7} days — never the students' actual tutor conversations, only topics and mastery.`,
          )}
        </p>

        <div className="rounded-lg border border-line bg-white p-4">
          <h3 className="mb-3 text-sm font-extrabold text-navy-900">{L('सबसे ज़्यादा पूछे गए विषय', 'Topics asked about most')}</h3>
          {!insights?.topicsAskedMost.length ? (
            <p className="text-sm text-muted">{L('इस हफ्ते कोई विषय दर्ज नहीं हुआ।', 'No topics recorded this week.')}</p>
          ) : (
            <ul className="grid gap-2">
              {insights.topicsAskedMost.map((t) => (
                <li key={t.title} className="flex items-center justify-between rounded-md border border-line px-3 py-2 text-sm">
                  <span className="font-bold text-ink">{t.title}</span>
                  <span className="font-extrabold text-navy-900">{t.count}×</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-line bg-white p-4">
          <h3 className="mb-3 text-sm font-extrabold text-navy-900">{L('70% से कम मास्टरी वाले कॉन्सेप्ट, छात्र अनुसार', 'Concepts below 70% mastery, by student')}</h3>
          {!insights?.weakConceptsByStudent.length ? (
            <p className="text-sm text-muted">{L('किसी भी छात्र का कोई कमज़ोर कॉन्सेप्ट दर्ज नहीं है।', 'No student has a recorded weak concept.')}</p>
          ) : (
            <ul className="grid gap-3">
              {insights.weakConceptsByStudent.map((s) => (
                <li key={s.studentId} className="rounded-md border border-line px-3 py-2 text-sm">
                  <div className="mb-1 font-extrabold text-navy-900">{s.studentName}</div>
                  <div className="flex flex-wrap gap-2">
                    {s.concepts.map((c) => (
                      <span key={c.conceptId} className="whitespace-nowrap rounded-full bg-orange-100 px-2 py-0.5 text-xs font-extrabold text-warning">
                        {hi ? c.nameHi : c.nameEn} · {c.masteryPercent}%
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Shell>
  );
}
