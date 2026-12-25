import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import type { SelfLearningReadinessView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function SelfLearningReadinessPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('स्कूल कंटेंट तैयारी', 'School Content Readiness');

  if (!can(me, 'course.manage')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="course.manage" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const classes = (await apiFetchServer<SelfLearningReadinessView[]>('/admin/self-learning/readiness', cookie)) ?? [];

  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {L(
          'हर स्कूल कक्षा में हर टॉपिक पर कम से कम 2 और कुल मिलाकर कम से कम 20 प्रकाशित प्लेसमेंट प्रश्न होने पर ही वह कक्षा छात्रों के लिए "तैयार" मानी जाती है — यहीं से /self-learning/start का कक्षा चयन तय होता है।',
          'A school class only counts as "ready for students" once every topic has at least 2 published placement questions and the class has at least 20 in total — this is exactly what drives the class picker on /self-learning/start.',
        )}
      </p>

      {classes.length === 0 ? (
        <p className="text-sm text-muted">
          {L(
            'अभी कोई स्कूल कक्षा संरचना नहीं है — पहले seed-school-content ops स्क्रिप्ट चलाएँ।',
            'No school-class structure exists yet — run the seed-school-content ops script first.',
          )}
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {classes.map((c) => (
            <div key={c.examId} className="rounded-xl border border-line bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <strong className="text-base text-navy-950">{hi ? c.nameHi : c.nameEn}</strong>
                  <span className="ml-2 text-xs text-muted">{L(`कुल प्रकाशित प्रश्न: ${c.totalPublished}`, `Total published questions: ${c.totalPublished}`)}</span>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${c.ready ? 'bg-teal-100 text-teal-700' : 'bg-orange-100 text-orange-700'}`}>
                  {c.ready ? L('छात्रों के लिए तैयार', 'Ready for students') : L('अभी तैयार नहीं', 'Not ready yet')}
                </span>
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs font-bold uppercase text-muted">
                    <th className="pb-1">{L('टॉपिक', 'Topic')}</th>
                    <th className="pb-1">{L('प्रकाशित प्रश्न', 'Published questions')}</th>
                    <th className="pb-1">{L('स्थिति', 'Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {c.topics.map((t) => (
                    <tr key={t.id} className="border-t border-line">
                      <td className="py-1.5">{hi ? t.nameHi : t.nameEn}</td>
                      <td className="py-1.5">{t.publishedCount}</td>
                      <td className="py-1.5">
                        {t.publishedCount >= 2 ? (
                          <span className="text-teal-700">{L('ठीक', 'OK')}</span>
                        ) : (
                          <span className="text-orange-700">{L(`${2 - t.publishedCount} और चाहिए`, `Needs ${2 - t.publishedCount} more`)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}
