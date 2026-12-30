import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { topicHref } from '@/lib/topic-session';
import { FeaturePaused } from '@/components/FeaturePaused';
import { Button, SiteCard } from '@rajyarank/ui';
import type { MySubjectsView, PlacementResultView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function SelfLearningPathPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/path`)}`);

  const shellProps = { locale, name: me.displayName ?? L('विद्यार्थी', 'Student'), initials: initialsOf(me.displayName), target: L('आपका रास्ता', 'Your path') };
  const breadcrumbItems = [
    { label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` },
    { label: L('सेल्फ़-लर्निंग', 'Self-learning'), href: `/${locale}/self-learning/start` },
    { label: L('आपका रास्ता', 'Your path') },
  ];

  if (isPaused(me, 'self_learning')) {
    return (
      <StudentShell {...shellProps}>
        <FeaturePaused locale={locale} title={L('सेल्फ़-लर्निंग', 'Self-learning')} backHref={`/${locale}/dashboard`} backLabel={L('डैशबोर्ड पर जाएँ', 'Go to dashboard')} />
      </StudentShell>
    );
  }

  const [result, mine] = await Promise.all([
    apiFetchServer<PlacementResultView>('/self-learning/path', cookie),
    isPaused(me, 'my_subjects') ? null : apiFetchServer<MySubjectsView>('/student/my-subjects', cookie),
  ]);
  const sessions = !isPaused(me, 'topic_sessions');
  const onPath = new Set(result?.path.map((t) => t.topicId));
  const own = (mine?.topics ?? []).filter((t) => !t.done && !(t.match && onPath.has(t.match.topicId)));
  /** Null while My subjects is off. */
  const ownTopics = mine ? (
    <SiteCard>
      <h2 className="mb-2 text-base font-bold text-site-ink">{L('आपके अपने टॉपिक', 'Your own topics')}</h2>
      {own.length ? (
        <ul className="mb-2 grid gap-1 text-sm text-site-ink">
          {own.slice(0, 5).map((t) => <li key={t.id} className="break-words">{sessions ? <Link href={topicHref(locale, { customTopicId: t.id })} className="inline-flex min-h-[44px] items-center font-bold text-site-ink underline decoration-site-saffron underline-offset-4">{t.name}</Link> : t.name}{t.subject ? <span className="text-site-body"> · {t.subject}</span> : null}</li>)}
          {own.length > 5 ? <li className="text-site-body">{L(`और ${own.length - 5}`, `and ${own.length - 5} more`)}</li> : null}
        </ul>
      ) : (
        <p className="mb-2 text-sm text-site-body">{L('स्कूल या परीक्षा के सिलेबस से टॉपिक जोड़ें।', 'Add topics from your school or exam syllabus.')}</p>
      )}
      <Link href={`/${locale}/my-subjects`} className="inline-flex min-h-[44px] items-center text-sm font-bold text-site-saffron-deep hover:underline">{own.length ? L('मेरे विषय खोलें', 'Open My subjects') : L('टॉपिक जोड़ें', 'Add topics')}</Link>
    </SiteCard>
  ) : null;

  // A completed placement with zero gaps is a real, reachable outcome (every
  // answer correct) — distinct from never having taken the test. Conflating
  // them sent a student who just aced it back to "complete the placement
  // test first," asking them to redo something they'd already passed.
  if (result && result.status === 'EVALUATED' && !result.path.length) {
    return (
      <StudentShell {...shellProps}>
        <Breadcrumbs items={breadcrumbItems} />
        <div className="mx-auto max-w-md">
          <SiteCard className="bg-site-cream">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-site-saffron-deep">{L('प्लेसमेंट टेस्ट पूरा', 'Placement test done')}</p>
            <h1 className="mb-2 text-xl font-bold leading-snug text-site-ink">{L('शानदार! अभी कोई कमज़ोर टॉपिक नहीं मिला', "Great result! We didn't find any gaps")}</h1>
            <p className="text-sm text-site-body">
              {L('आपने प्लेसमेंट टेस्ट के सभी सवाल सही किए। जैसे ही इस स्तर के लिए नए टॉपिक जुड़ेंगे, हम आपको बताएंगे।', "You answered every placement question correctly. We'll let you know as soon as more topics open up at your level.")}
            </p>
          </SiteCard>
          <Link href={`/${locale}/dashboard`} className="mt-4 block">
            <Button type="button" className="w-full">{L('डैशबोर्ड पर जाएँ', 'Go to dashboard')}</Button>
          </Link>
          {ownTopics ? <div className="mt-4">{ownTopics}</div> : null}
        </div>
      </StudentShell>
    );
  }

  if (!result || !result.path.length) {
    return (
      <StudentShell {...shellProps}>
        <Breadcrumbs items={breadcrumbItems} />
        <div className="mx-auto max-w-md">
          <h1 className="mb-3 text-xl font-bold text-site-ink">{L('अभी कोई प्लेसमेंट नतीजा नहीं है', 'No placement result yet')}</h1>
          <p className="mb-6 text-sm text-site-body">{L('पहले अपनी कक्षा चुनकर प्लेसमेंट टेस्ट पूरा करें।', 'Pick your class and complete the placement test first.')}</p>
          <Link href={`/${locale}/self-learning/start`}>
            <Button type="button" className="w-full">{L('शुरू करें', 'Get started')}</Button>
          </Link>
          {ownTopics ? <div className="mt-6">{ownTopics}</div> : null}
        </div>
      </StudentShell>
    );
  }

  const classLevels = [...new Set(result.path.map((t) => t.classLevel).filter((n): n is number => n != null))].sort((a, b) => a - b);
  const classLabel = classLevels.length
    ? hi
      ? `कक्षा ${classLevels.join(' और ')}`
      : `Class${classLevels.length > 1 ? 'es' : ''} ${classLevels.join(' and ')}`
    : '';

  return (
    <StudentShell {...shellProps}>
      <Breadcrumbs items={breadcrumbItems} />
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <SiteCard className="bg-site-cream">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-site-saffron-deep">{L('प्लेसमेंट टेस्ट पूरा', 'Placement test done')}</p>
          <h1 className="mb-2 text-xl font-bold leading-snug text-site-ink">
            {L(
              `आपका गणित का रास्ता ${classLabel} के ${result.path.length} विषयों से शुरू होता है`,
              `Your maths path starts with ${result.path.length} topic${result.path.length > 1 ? 's' : ''} from ${classLabel}`,
            )}
          </h1>
          <p className="text-sm text-site-body">
            {L('इन्हें पूरा करें और आप अपनी कक्षा के स्तर के लिए तैयार होंगे।', "Finish them and you'll be ready for your class level.")}
          </p>
        </SiteCard>

        <div className="flex flex-col">
          {result.path.map((topic, i) => (
            <div key={topic.topicId} className="flex gap-3">
              <div className="flex w-6 flex-col items-center">
                <div className={`h-5 w-5 rounded-full border-[3px] ${i === 0 ? 'border-site-saffron-soft bg-site-saffron' : 'border-site-rule bg-white'}`} />
                {i < result.path.length - 1 ? <div className="w-0.5 flex-1 bg-site-rule" /> : null}
              </div>
              <div className="pb-4">
                <div className="font-semibold text-site-ink">{sessions ? <Link href={topicHref(locale, { topicId: topic.topicId })} className="underline decoration-site-saffron underline-offset-4">{hi ? topic.nameHi : topic.nameEn}</Link> : hi ? topic.nameHi : topic.nameEn}</div>
                <div className="text-sm text-site-body">
                  {topic.classLevel ? L(`कक्षा ${topic.classLevel}`, `Class ${topic.classLevel}`) : ''}
                  {i === 0 ? L(' · आज', ' · Today') : ''}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex justify-between text-sm text-site-body">
            <span>{L('दैनिक लक्ष्य', 'Daily goal')}</span>
            <span>{L('15 मिनट', '15 minutes')}</span>
          </div>
          <Link href={`/${locale}/self-learning/session`}>
            <Button type="button" className="w-full">{L('आज का सेशन शुरू करें', "Start today's session")}</Button>
          </Link>
        </div>
        {ownTopics}
      </div>
    </StudentShell>
  );
}
