import Link from 'next/link';
import type { TutorOffReason } from '@rajyarank/contracts';

export interface TutorHelp { hasInstitute: boolean; expertsPaused: boolean; mySubjects: boolean }
type Locale = 'hi' | 'en';

/** What a student can still do without the AI. Every link works with the
 *  tutor switched off. */
export function TutorNextSteps({ locale, hasInstitute, expertsPaused, mySubjects }: TutorHelp & { locale: Locale }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const steps = [
    { href: '/my-quizzes', title: L('मेरे प्रैक्टिस टेस्ट', 'My practice tests'), text: L('टेस्ट बनाएँ या पुराना फिर से दें।', 'Make a test or retake an old one.') },
    { href: '/my-courses', title: L('मेरे कोर्स', 'My courses'), text: L('पाठ देखें और टेस्ट दें।', 'Watch lessons and take tests.') },
    { href: '/study-plan', title: L('स्टडी प्लान', 'Study plan'), text: L('आज का काम पूरा करें।', 'Finish today’s tasks.') },
    ...(mySubjects ? [{ href: '/my-subjects', title: L('मेरे विषय', 'My subjects'), text: L('अपने सिलेबस के टॉपिक जोड़ें।', 'Add topics from your syllabus.') }] : []),
    ...(hasInstitute
      ? [{ href: '/doubts', title: L('अपने शिक्षक से पूछें', 'Ask your teacher'), text: L('आमतौर पर 24 घंटे में जवाब।', 'Usually replies within 24 hours.') }]
      : expertsPaused
        ? []
        : [{ href: '/doubts', title: L('विशेषज्ञ से पूछें', 'Ask an expert'), text: L('आमतौर पर 24 घंटे में जवाब।', 'Usually replies within 24 hours.') }]),
  ];
  return (
    <nav aria-labelledby="tutor-next-steps" className="mt-3 text-left">
      <h2 id="tutor-next-steps" className="mb-2 text-sm font-bold text-navy-950">{L('तब तक आप यह कर सकते हैं', 'Meanwhile, you can')}</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.href}>
            <Link href={`/${locale}${s.href}`} className="block h-full rounded-xl border border-line bg-white px-4 py-3 hover:border-orange-500">
              <span className="block text-sm font-bold text-navy-900">{s.title}</span>
              <span className="block text-xs text-muted">{s.text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Shown in place of the chat while the tutor can't answer this student. */
export function TutorOff({ locale, reason, ...help }: TutorHelp & { locale: Locale; reason: TutorOffReason }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const { title, text } = {
    not_set_up: { title: L('ट्यूटर अभी चालू नहीं हुआ है', 'The tutor isn’t switched on yet'), text: L('चालू होने पर आप यहीं सवाल पूछ सकेंगे।', 'You’ll be able to ask questions here once it is.') },
    paused: { title: L('ट्यूटर अभी रुका हुआ है', 'The tutor is paused right now'), text: L('हम इसे फिर चालू करेंगे। आपका पुराना काम सुरक्षित है।', 'We’ll switch it back on. Your earlier work is safe.') },
    resting: { title: L('ट्यूटर सुबह 6 बजे तक आराम कर रहा है', 'The tutor is resting until 6 AM'), text: L('आज सभी छात्रों के मुफ़्त सवाल पूरे हो गए। सुबह 6 बजे के बाद फिर पूछें।', 'Today’s free questions for everyone are used up. Ask again after 6 AM.') },
  }[reason];
  return (
    <section className="mx-auto max-w-2xl rounded-[18px] border border-line bg-surface-soft p-5 sm:p-6">
      <h1 className="text-xl font-black text-navy-950">{title}</h1>
      <p className="mt-1 text-sm text-muted">{text}</p>
      <TutorNextSteps locale={locale} {...help} />
      {reason === 'resting' ? (
        <p className="mt-4 text-sm text-muted">
          {L('पेड प्लान वाले छात्र अभी भी पूछ सकते हैं।', 'Students on a paid plan can still ask.')}{' '}
          <Link href={`/${locale}/pricing`} className="font-bold text-orange-600 hover:underline">{L('प्लान देखें', 'See plans')}</Link>
        </p>
      ) : null}
      <p className="mt-4 text-xs text-muted">{L('परेशान हैं या किसी से बात करनी है? टेली-मानस को 14416 पर कॉल करें। यह मुफ़्त है और 24 घंटे खुला है।', 'Upset, or need to talk to someone? Call Tele-MANAS on 14416. It’s free and open 24 hours.')}</p>
    </section>
  );
}
