import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe } from '@/lib/student';
import { Button, Card } from '@rajyarank/ui';
import type { PlacementResultView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function SelfLearningPathPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = cookies().toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/path`)}`);

  const result = await apiFetchServer<PlacementResultView>('/self-learning/path', cookie);

  // A completed placement with zero gaps is a real, reachable outcome (every
  // answer correct) — distinct from never having taken the test. Conflating
  // them sent a student who just aced it back to "complete the placement
  // test first," asking them to redo something they'd already passed.
  if (result && result.status === 'EVALUATED' && !result.path.length) {
    return (
      <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
        <Card className="bg-orange-50">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-orange-600">{L('प्लेसमेंट टेस्ट पूरा', 'Placement test done')}</p>
          <h1 className="mb-2 text-xl font-bold leading-snug text-navy-950">{L('शानदार! अभी कोई कमज़ोर टॉपिक नहीं मिला', "Great result! We didn't find any gaps")}</h1>
          <p className="text-sm text-muted">
            {L('आपने प्लेसमेंट टेस्ट के सभी सवाल सही किए। जैसे ही इस स्तर के लिए नए टॉपिक जुड़ेंगे, हम आपको बताएंगे।', "You answered every placement question correctly. We'll let you know as soon as more topics open up at your level.")}
          </p>
        </Card>
        <Link href={`/${locale}/dashboard`} className="mt-4">
          <Button type="button" className="w-full">{L('डैशबोर्ड पर जाएँ', 'Go to dashboard')}</Button>
        </Link>
      </main>
    );
  }

  if (!result || !result.path.length) {
    return (
      <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
        <h1 className="mb-3 text-xl font-bold text-navy-950">{L('अभी कोई प्लेसमेंट नतीजा नहीं है', 'No placement result yet')}</h1>
        <p className="mb-6 text-sm text-muted">{L('पहले अपनी कक्षा चुनकर प्लेसमेंट टेस्ट पूरा करें।', 'Pick your class and complete the placement test first.')}</p>
        <Link href={`/${locale}/self-learning/start`}>
          <Button type="button" className="w-full">{L('शुरू करें', 'Get started')}</Button>
        </Link>
      </main>
    );
  }

  const classLevels = [...new Set(result.path.map((t) => t.classLevel).filter((n): n is number => n != null))].sort((a, b) => a - b);
  const classLabel = classLevels.length
    ? hi
      ? `कक्षा ${classLevels.join(' और ')}`
      : `Class${classLevels.length > 1 ? 'es' : ''} ${classLevels.join(' and ')}`
    : '';

  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col gap-4 px-4 py-8">
      <Card className="bg-orange-50">
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-orange-600">{L('प्लेसमेंट टेस्ट पूरा', 'Placement test done')}</p>
        <h1 className="mb-2 text-xl font-bold leading-snug text-navy-950">
          {L(
            `आपका गणित का रास्ता ${classLabel} के ${result.path.length} विषयों से शुरू होता है`,
            `Your maths path starts with ${result.path.length} topic${result.path.length > 1 ? 's' : ''} from ${classLabel}`,
          )}
        </h1>
        <p className="text-sm text-muted">
          {L('इन्हें पूरा करें और आप अपनी कक्षा के स्तर के लिए तैयार होंगे।', "Finish them and you'll be ready for your class level.")}
        </p>
      </Card>

      <div className="flex flex-col">
        {result.path.map((topic, i) => (
          <div key={topic.topicId} className="flex gap-3">
            <div className="flex w-6 flex-col items-center">
              <div className={`h-5 w-5 rounded-full border-[3px] ${i === 0 ? 'border-orange-100 bg-orange-500' : 'border-line bg-white'}`} />
              {i < result.path.length - 1 ? <div className="w-0.5 flex-1 bg-line" /> : null}
            </div>
            <div className="pb-4">
              <div className="font-semibold text-navy-900">{hi ? topic.nameHi : topic.nameEn}</div>
              <div className="text-sm text-muted">
                {topic.classLevel ? L(`कक्षा ${topic.classLevel}`, `Class ${topic.classLevel}`) : ''}
                {i === 0 ? L(' · आज', ' · Today') : ''}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-auto flex flex-col gap-3">
        <div className="flex justify-between text-sm text-muted">
          <span>{L('दैनिक लक्ष्य', 'Daily goal')}</span>
          <span>{L('15 मिनट', '15 minutes')}</span>
        </div>
        <Link href={`/${locale}/self-learning/session`}>
          <Button type="button" className="w-full">{L('आज का सेशन शुरू करें', "Start today's session")}</Button>
        </Link>
      </div>
    </main>
  );
}
