import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { studentMenu, type StudentTestListItem } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { InstituteTestsOnly } from '@/components/InstituteTestsOnly';
import { SiteCard, EmptyState } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

const TYPE_META: Record<string, { icon: string; tone: string }> = {
  FULL_MOCK: { icon: '📝', tone: 'bg-site-sky text-site-sky-ink' },
  CHAPTER: { icon: '🧮', tone: 'bg-site-cream text-site-saffron-deep' },
  SUBJECT: { icon: '📚', tone: 'bg-site-mint text-site-mint-ink' },
  PREVIOUS_YEAR: { icon: '🕘', tone: 'bg-site-lilac text-site-sky-ink' },
  PRACTICE: { icon: '🧠', tone: 'bg-site-mint text-site-mint-ink' },
};

export default async function TestsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  const shown = studentMenu(me).tests;
  const tests = shown ? ((await apiFetchServer<StudentTestListItem[]>('/student/tests', cookie)) ?? []) : [];

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('टेस्ट और अभ्यास', 'Tests & Practice')}>
      <div className="mb-6">
        <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('टेस्ट और अभ्यास', 'Tests & Practice')}</h1>
        <p className="mt-1 text-sm text-site-body">{L('नियमित अभ्यास करें और जानें कि कहाँ सुधार करना है।', 'Practise regularly and understand exactly where to improve.')}</p>
      </div>

      {!shown ? <InstituteTestsOnly locale={locale} /> : tests.length === 0 ? (
        <EmptyState
          message={L('जैसे ही आपके कोर्स में टेस्ट प्रकाशित होंगे, वे यहाँ दिखेंगे।', 'Published tests for your course will appear here.')}
          action={<Link href={`/${locale}/my-quizzes`} className="mt-4 inline-flex min-h-[44px] items-center rounded-xl border border-site-rule px-5 text-xs font-extrabold text-site-ink">{L('तब तक अपना प्रैक्टिस टेस्ट बनाएँ', 'Build your own practice test meanwhile')} →</Link>}
        />
      ) : (
        <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
          {tests.map((t) => {
            const meta = TYPE_META[t.type] ?? { icon: '📝', tone: 'bg-site-sky text-site-sky-ink' };
            const locked = !t.accessible && !t.completedAttemptId;
            return (
              <SiteCard key={t.testVersionId} className={`relative overflow-hidden p-[18px] ${locked ? 'opacity-70' : ''}`}>
                <span className={`grid h-11 w-11 place-items-center rounded-[14px] text-xl ${meta.tone}`}>{locked ? '🔒' : meta.icon}</span>
                <h3 className="mt-3.5 text-[15px] font-bold text-site-ink">{hi ? t.titleHi : t.titleEn}</h3>
                <p className="mt-1 text-xs text-site-body">{t.type.replace(/_/g, ' ')}{t.accessible && !t.completedAttemptId ? ` · ${L('मुफ़्त', 'free')}` : ''}</p>
                <div className="my-3.5 grid grid-cols-3 gap-1.5">
                  <div className="rounded-[10px] bg-site-mist px-1 py-2 text-center"><strong className="block text-xs">{t.questionCount}</strong><small className="text-xs text-site-body">{L('प्रश्न', 'Questions')}</small></div>
                  <div className="rounded-[10px] bg-site-mist px-1 py-2 text-center"><strong className="block text-xs">{t.durationMinutes}m</strong><small className="text-xs text-site-body">{L('अवधि', 'Duration')}</small></div>
                  <div className="rounded-[10px] bg-site-mist px-1 py-2 text-center"><strong className="block text-xs">{L('हिं/EN', 'Hi/EN')}</strong><small className="text-xs text-site-body">{L('भाषा', 'Language')}</small></div>
                </div>
                {t.completedAttemptId ? (
                  <Link
                    href={`/${locale}/tests/${t.testVersionId}/review?attemptId=${t.completedAttemptId}`}
                    className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-site-rule bg-white text-center text-xs font-extrabold text-site-ink transition hover:bg-site-mist"
                  >
                    {L('परिणाम देखें', 'View results')}
                  </Link>
                ) : locked ? (
                  <Link href={`/${locale}/pricing`} className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-site-rule bg-white text-center text-xs font-extrabold text-site-ink transition hover:bg-site-mist">
                    {L('अनलॉक करें', 'Unlock')}
                  </Link>
                ) : (
                  <Link href={`/${locale}/tests/${t.testVersionId}`} className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-site-saffron text-center text-xs font-extrabold text-site-ink transition hover:bg-site-saffron-soft">
                    {L('टेस्ट शुरू करें', 'Start test')}
                  </Link>
                )}
              </SiteCard>
            );
          })}
        </div>
      )}
    </StudentShell>
  );
}
