import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { SyllabusLibraryPanel } from '@/components/SyllabusLibraryPanel';
import { SharedTopicContentPanel } from '@/components/SharedTopicContentPanel';
import type { ExamSyllabusCoverage, SharedTopicLessonView, SharedTopicQuestionSetView, SyllabusLibraryView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function ExamSyllabusCoveragePage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('सिलेबस कवरेज', 'Syllabus Coverage');

  // The concept-coverage table is course.manage (Content Admin/Academic
  // Head); the syllabus library panel is syllabus.moderate, and the shared
  // topic-session content panel below is shared_content.moderate (both
  // Content Admin/Super Admin — both platform-wide, see permissions.ts).
  // A user needs only one of the three to see this page at all.
  const hasCoverage = can(me, 'course.manage');
  const hasLibrary = can(me, 'syllabus.moderate');
  const hasSharedContent = can(me, 'shared_content.moderate');
  if (!hasCoverage && !hasLibrary && !hasSharedContent) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="course.manage" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const rows = hasCoverage ? ((await apiFetchServer<ExamSyllabusCoverage[]>('/admin/concepts/coverage', cookie)) ?? []) : [];
  // Null for an institute's staff: these are shared by students everywhere.
  const kept = hasLibrary ? await apiFetchServer<SyllabusLibraryView[]>('/admin/syllabus-library', cookie) : null;
  const sharedLessons = hasSharedContent ? await apiFetchServer<SharedTopicLessonView[]>('/admin/shared-topic-content/lessons', cookie) : null;
  const sharedSets = hasSharedContent ? await apiFetchServer<SharedTopicQuestionSetView[]>('/admin/shared-topic-content/question-sets', cookie) : null;

  return (
    <Shell me={me} locale={locale} title={title}>
      {hasCoverage ? (
        <>
          <p className="mb-4 max-w-2xl text-sm text-muted">
            {L(
              'हर परीक्षा में कितने कॉन्सेप्ट हैं और उनमें से कितनों से अभी तक कोई पाठ नहीं जुड़ा — यही तय करता है कि RajyaRank AI ट्यूटर और सार्वजनिक सिलेबस पेज किसी टॉपिक के लिए पाठ दिखा पाएँगे या नहीं।',
              "How many concepts each exam has, and how many still have no lesson linked — this is exactly what decides whether RajyaRank AI Tutor and the public syllabus page can show a lesson for a topic.",
            )}
          </p>

          {rows.length === 0 ? (
            <p className="text-sm text-muted">
              {L('अभी किसी परीक्षा के लिए कॉन्सेप्ट नहीं बनाए गए — पहले कॉन्सेप्ट ग्राफ़ में जोड़ें।', 'No exam has any concepts authored yet — add some in the Concept Graph first.')}
            </p>
          ) : (
            <table className="w-full max-w-3xl text-left text-sm">
              <thead>
                <tr className="text-xs font-bold uppercase text-muted">
                  <th className="pb-1">{L('परीक्षा', 'Exam')}</th>
                  <th className="pb-1">{L('कुल कॉन्सेप्ट', 'Total concepts')}</th>
                  <th className="pb-1">{L('बिना पाठ के', 'With no lesson')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.examId} className="border-t border-line">
                    <td className="py-1.5">{hi ? r.nameHi : r.nameEn}</td>
                    <td className="py-1.5">{r.conceptCount}</td>
                    <td className="py-1.5">
                      {r.conceptsWithNoLessonCount === 0 ? (
                        <span className="text-teal-700">{L('ठीक', 'OK')}</span>
                      ) : (
                        <span className="font-bold text-orange-700">{r.conceptsWithNoLessonCount}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : null}
      {kept ? <SyllabusLibraryPanel initial={kept} locale={locale} /> : null}
      {sharedLessons && sharedSets ? <SharedTopicContentPanel initialLessons={sharedLessons} initialQuestionSets={sharedSets} locale={locale} /> : null}
    </Shell>
  );
}
