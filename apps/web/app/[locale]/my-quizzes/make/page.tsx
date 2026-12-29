import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { AiTestLimitsView, CustomTopicView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { FeaturePaused } from '@/components/FeaturePaused';
import { AiTestMaker } from '@/components/AiTestMaker';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  return { title: resolveLocale(params.locale) === 'hi' ? 'टेस्ट बनाएँ' : 'Make a test', robots: { index: false } };
}

/** AU-01 — the test maker's own small wizard: pick a topic, a chapter, a
 *  subject or the whole syllabus, then a size, then start. Linked from both
 *  /practice's "My tests" tab (phone) and /my-quizzes itself (wider screens)
 *  — one page for both entry points, since the result is the same: a new
 *  PersonalQuiz in My tests. */
export default async function MakeAiTestPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/my-quizzes/make`)}`);
  const paused = isPaused(me, 'ai_tests');

  const [topics, limits] = paused
    ? [null, null]
    : await Promise.all([
        apiFetchServer<CustomTopicView[]>('/student/study-plan/custom-topics', cookie),
        apiFetchServer<AiTestLimitsView>('/student/ai-tests/limits', cookie),
      ]);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('टेस्ट बनाएँ', 'Make a test')}>
      {paused ? (
        <FeaturePaused locale={locale} title={L('AI टेस्ट मेकर', 'AI test maker')} backHref={`/${locale}/my-quizzes`} backLabel={L('मेरे टेस्ट देखें', 'See my tests')} />
      ) : (
        <div className="mx-auto max-w-xl">
          <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{L('टेस्ट बनाएँ', 'Make a test')}</h1>
          <p className="mt-1 text-sm text-muted">
            {L('RajyaRank AI आपके टॉपिक से एक टाइम्ड टेस्ट बनाएगा — यह हमेशा आपका अपना टेस्ट है, "RajyaRank AI द्वारा बनाया गया" लेबल के साथ।', 'RajyaRank AI writes a timed test from your own topics — always your own test, labelled "Made by RajyaRank AI".')}
          </p>
          <div className="mt-5">
            <AiTestMaker locale={locale} topics={topics ?? []} initialLimits={limits ?? { usedToday: 0, dailyCap: null, maxQuestions: 100 }} />
          </div>
        </div>
      )}
    </StudentShell>
  );
}
