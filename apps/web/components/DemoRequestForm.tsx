'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  DEMO_CALL_TIMES,
  DEMO_INTERESTS,
  DEMO_STUDENT_RANGES,
  checkDemoEmail,
  checkDemoStepOne,
  type DemoCallTime,
  type DemoFieldError,
  type DemoInterest,
  type DemoStudentRange,
} from '@rajyarank/contracts';
import { trackEvent } from '@/lib/analytics';
import type { ApiError } from '@/lib/api';
import { EMPTY_DRAFT, demoFieldMessage, demoSaveMessage, draftPhone, keepDraft, readDraft, saveLead } from '@/lib/demo-lead';
import { CheckRow, ChoiceChips, Honeypot, PhoneField, TextField, focusFirstError } from './site/form';
import { BTN_INK, BTN_OUTLINE, H1, Icon, TEXT_LINK, WRAP } from './site/ui';

export interface DemoFacts {
  trial: { days: number; maxStudents: number } | null;
  /** Already formatted, such as "₹1,499". */
  starterPrice: string | null;
  tutorLive: boolean;
  staffAssistantLive: boolean;
  parentConfirms: boolean;
}
type Step = 'one' | 'two' | 'done';
type Errors = Partial<Record<'contactName' | 'institutionName' | 'phone' | 'city' | 'studentRange' | 'email', DemoFieldError>>;

/** Books a demo in two short steps. Step 1 saves the lead; step 2 is optional
 *  and adds to it. Students are sent to sign up instead. */
export function DemoRequestForm({ locale, facts }: { locale: 'hi' | 'en'; facts: DemoFacts }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [mode, setMode] = useState<'institute' | 'student'>('institute');
  const [step, setStep] = useState<Step>('one');
  const [form, setForm] = useState(EMPTY_DRAFT);
  const [callTime, setCallTime] = useState('');
  const [interests, setInterests] = useState<DemoInterest[]>([]);
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState(false);
  const [askEmailFirst, setAskEmailFirst] = useState(false);
  const [hp, setHp] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const institute = mode === 'institute';

  useEffect(() => {
    const draft = readDraft();
    if (draft) setForm(draft);
  }, []);
  // The step changes in place, so tell screen readers where they are now.
  useEffect(() => {
    if (step !== 'one') heading.current?.focus();
  }, [step]);

  const set = (part: Partial<typeof form>) => setForm((f) => ({ ...f, ...part }));
  const message = (field: keyof Errors) => demoFieldMessage(errors[field], form, hi);

  const stepOne = () => ({
    contactName: form.contactName.trim(),
    institutionName: form.institutionName.trim(),
    phone: draftPhone(form),
    city: form.city.trim(),
    studentRange: form.studentRange as DemoStudentRange,
    email: email.trim() || undefined,
  });

  async function save(lead: Parameters<typeof saveLead>[0], then: (token?: string) => void) {
    setBusy(true);
    setFailed(null);
    try {
      then(await saveLead(lead, form.token, 'request_demo_form', hp));
    } catch (e) {
      // An API older than this page still wants an email.
      if (step === 'one' && (e as ApiError).fieldErrors?.some((f) => f.path === 'email')) {
        setAskEmailFirst(true);
        setErrors({ email: 'required' });
      } else setFailed(demoSaveMessage(e, hi));
    } finally {
      setBusy(false);
    }
  }

  function submitOne(el: HTMLFormElement) {
    const found: Errors = checkDemoStepOne(form);
    const emailError = checkDemoEmail(email) ?? (askEmailFirst && !email.trim() ? 'required' : null);
    if (askEmailFirst && emailError) found.email = emailError;
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError(el);
    void save(stepOne(), (token) => {
      const next = { ...form, token };
      setForm(next);
      // Without a token this tab can't add to the lead, so step 2 is skipped.
      keepDraft(token ? next : null);
      setStep(token ? 'two' : 'done');
    });
  }

  function finish() {
    keepDraft(null);
    setStep('done');
  }
  function submitTwo(el: HTMLFormElement) {
    const emailError = checkDemoEmail(email);
    setErrors(emailError ? { email: emailError } : {});
    if (emailError) return focusFirstError(el);
    if (!callTime && !interests.length && !email.trim() && !whatsapp) return finish();
    void save({ ...stepOne(), preferredCallTime: (callTime || undefined) as DemoCallTime | undefined, interests: interests.length ? interests : undefined, whatsappOptIn: whatsapp }, () => {
      trackEvent('demo_step2_complete', { has_call_time: Boolean(callTime), interest_count: interests.length, has_email: Boolean(email.trim()), whatsapp });
      finish();
    });
  }

  const tutor = L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor');
  const soonUnless = (live: boolean) => (live ? '' : L(' (जल्द शुरू)', ' (starting soon)'));
  const soon = soonUnless(facts.tutorLive);
  const staffSoon = soonUnless(facts.staffAssistantLive);
  const side = institute
    ? [
        L('शैक्षणिक प्रमुख डैशबोर्ड और जोखिम वाले छात्र', 'The Academic Head dashboard and students at risk'),
        L('आपकी परीक्षाओं के साथ बैच, उपस्थिति और टेस्ट', 'Batches, attendance and tests with your exams'),
        L(`आपके छात्रों के लिए ${tutor}${soon}, और AI क्रेडिट कैसे काम करते हैं`, `${tutor} for your students${soon}, and how AI credits work`),
        L(`स्टाफ़ सहायक${staffSoon}, जो संदेश और प्रश्न तैयार करता है`, `The staff assistant that drafts nudges and questions${staffSoon}`),
        L('अपने कोर्स बेचना, अपने छात्रों के लिए अलग कीमत के साथ', 'Selling your courses, with private pricing for your students'),
      ]
    : [
        L('दैनिक स्टडी प्लान और मुफ़्त डेमो क्विज़', 'Daily study plan and the free demo quiz'),
        L(`मुफ़्त प्लान में भी ${tutor}${soon}`, `${tutor} on the Free plan too${soon}`),
        L('मॉक टेस्ट, पिछले वर्षों के प्रश्न और परीक्षा अलर्ट', 'Mock tests, previous-year questions and exam alerts'),
        L('हिंदी और अंग्रेज़ी, कम डेटा पर', 'Hindi and English, on low data'),
        L('अपग्रेड सिर्फ़ तब जब ज़रूरत हो', 'Upgrade only if you need more'),
      ];
  const numbers: [string, string][] = institute
    ? [
        ...(facts.trial
          ? ([
              [L(`${facts.trial.days} दिन`, `${facts.trial.days} days`), L('मुफ़्त ट्रायल', 'Free trial')],
              [String(facts.trial.maxStudents), L('ट्रायल में छात्र', 'Students in the trial')],
              [L('कार्ड नहीं', 'No card'), L('ट्रायल के लिए', 'Needed for the trial')],
            ] as [string, string][])
          : []),
        ...(facts.starterPrice ? ([[facts.starterPrice, L('स्टार्टर, प्रति माह', 'Starter, per month')]] as [string, string][]) : []),
      ]
    : [
        ['₹0', L('शुरू करने के लिए', 'To start')],
        ['2', L('भाषाएँ', 'Languages')],
      ];

  return (
    <div className={`${WRAP} relative flex flex-col gap-7 pb-20 pt-10 md:pt-12`}>
      <div className="flex max-w-[760px] flex-col gap-2.5 text-white">
        <h1 className={`${H1} md:text-[52px] md:[&:lang(hi)]:text-[44px]`}>{institute ? L('अपने संस्थान के लिए मुफ़्त डेमो बुक करें', 'Book a free demo for your institute') : L('आज ही मुफ़्त सीखना शुरू करें', 'Start learning free, today')}</h1>
        <p className="text-lg leading-[1.55] text-site-soft">
          {institute
            ? L(`अपनी परीक्षाओं और बैचों के साथ RajyaRank देखें, ${tutor} सहित। दो छोटे चरण, फिर हम आपको कॉल करेंगे।`, `See RajyaRank with your own exams and batches, including ${tutor} for your students. Two short steps, then we call you.`)
            : L('छात्रों को डेमो की ज़रूरत नहीं। मुफ़्त साइन अप करें और दैनिक प्लान व मॉक टेस्ट तुरंत आज़माएँ।', 'Students don’t need a demo. Sign up free and try the daily plan and mock tests right away.')}
        </p>
      </div>

      <div role="group" aria-label={L('आप कौन हैं?', 'Who are you?')} className="rr-on-ink grid max-w-[620px] grid-cols-2 gap-1.5 rounded-[30px] bg-site-raised p-1.5">
        {([['institute', L('मेरा अपना संस्थान है', 'I run an institute')], ['student', L('मैं छात्र या अभिभावक हूँ', 'I’m a student or parent')]] as const).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={`min-h-[48px] rounded-full px-3 text-[15px] font-semibold leading-tight ${mode === value ? 'bg-site-saffron text-site-ink' : 'text-white hover:bg-site-line'}`}>{label}</button>
        ))}
      </div>

      <div className="grid items-start gap-7 lg:grid-cols-[3fr_2fr]">
        <div className="min-w-0 rounded-panel bg-white p-5 shadow-card sm:p-8">
          {!institute ? (
            <div className="flex flex-col gap-4">
              <h2 className="text-2xl font-bold">{L('2 मिनट में मुफ़्त शुरू करें', 'Start free in 2 minutes')}</h2>
              <p className="text-base leading-[1.6] text-site-body">{L('अपना खाता बनाएँ, अपनी परीक्षा या कक्षा चुनें और आज का प्लान पाएँ।', 'Create your account, choose what you want to study and get today’s plan.')}</p>
              <Link prefetch={false} href={`/${locale}/signup`} className={BTN_INK}>{L('मुफ़्त साइन अप करें', 'Sign up free')}</Link>
              <Link prefetch={false} href={`/${locale}/login?tab=student`} className={BTN_OUTLINE}>{L('मेरा खाता पहले से है', 'I already have an account')}</Link>
              {facts.parentConfirms ? <p className="rounded-xl bg-site-cream p-3.5 text-sm leading-[1.5]">{L('18 से कम उम्र? इस्तेमाल से पहले आपके अभिभावक एक कोड से पुष्टि करेंगे।', 'Under 18? Your parent confirms with a code before you use the tutor.')}</p> : null}
              <p className="border-t border-site-rule pt-3 text-sm text-site-body">
                {L('अभिभावक हैं और कोई सवाल है?', 'A parent with questions?')}{' '}
                <Link prefetch={false} href={`/${locale}/contact`} className={TEXT_LINK}>{L('हमें लिखें', 'Write to us')}</Link>
              </p>
            </div>
          ) : step === 'one' ? (
            <form method="post" noValidate onSubmit={(e) => { e.preventDefault(); submitOne(e.currentTarget); }} className="relative flex flex-col gap-4">
              <h2 className="text-[13px] font-bold uppercase text-site-sky-ink">{L('चरण 1 / 2 · लगभग 30 सेकंड', 'Step 1 of 2 · about 30 seconds')}</h2>
              {form.token ? <p className="rounded-xl bg-site-mint px-3.5 py-3 text-sm font-medium text-site-mint-ink">{L('आपका नंबर मिल गया। बस शहर और छात्रों की संख्या बताएँ।', 'We have your number. Just add your city and how many students you have.')}</p> : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="demo-name" name="name" label={L('आपका नाम', 'Your name')} autoComplete="name" value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} error={message('contactName')} />
                <TextField id="demo-institute" name="institute" label={L('कोचिंग या संस्थान का नाम', 'Coaching or institute name')} autoComplete="organization" value={form.institutionName} onChange={(e) => set({ institutionName: e.target.value })} error={message('institutionName')} />
              </div>
              <PhoneField id="demo-phone" hi={hi} dial={form.dial} phone={form.phone} onChange={set} error={message('phone')} />
              {askEmailFirst ? <TextField id="demo-email-first" name="email" type="email" label={L('ईमेल', 'Email')} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={message('email')} /> : null}
              <TextField id="demo-city" name="city" label={L('शहर', 'City')} autoComplete="address-level2" value={form.city} onChange={(e) => set({ city: e.target.value })} error={message('city')} />
              <ChoiceChips name="demo-students" legend={L('कितने छात्र हैं?', 'How many students?')} options={DEMO_STUDENT_RANGES} value={form.studentRange} onChange={(studentRange) => set({ studentRange })} error={message('studentRange')} hi={hi} />
              <Honeypot value={hp} onChange={setHp} />
              {failed ? <p role="alert" className="text-sm font-medium text-site-error">{failed}</p> : null}
              <button type="submit" disabled={busy} className={`${BTN_INK} w-full disabled:opacity-70`}>{busy ? L('सेव हो रहा है…', 'Saving…') : L('आगे बढ़ें', 'Continue')}</button>
              <p className="text-sm text-site-body">{L('कोई स्पैम नहीं। आपका नंबर सिर्फ़ डेमो तय करने के लिए है।', 'No spam. We use your number only to arrange the demo.')}</p>
            </form>
          ) : step === 'two' ? (
            <form method="post" noValidate onSubmit={(e) => { e.preventDefault(); submitTwo(e.currentTarget); }} className="flex flex-col gap-5">
              <div>
                <p className="text-[13px] font-bold uppercase text-site-sky-ink">{L('चरण 2 / 2 · वैकल्पिक', 'Step 2 of 2 · optional')}</p>
                <h2 ref={heading} tabIndex={-1} className="mt-1 text-xl font-bold outline-none">{L('आपका अनुरोध मिल गया। डेमो को अपने हिसाब से बनाएँ।', 'Your request is in. Make the demo fit you.')}</h2>
              </div>
              <ChoiceChips name="demo-time" legend={L('हम आपको कब कॉल करें?', 'When should we call you?')} options={DEMO_CALL_TIMES} value={callTime} onChange={setCallTime} hi={hi} />
              <fieldset>
                <legend className="mb-1 text-sm font-semibold">{L('आप क्या देखना चाहेंगे?', 'What would you like to see?')}</legend>
                <div className="grid gap-x-4 sm:grid-cols-2">
                  {(Object.keys(DEMO_INTERESTS) as DemoInterest[]).map((key) => (
                    <CheckRow key={key} checked={interests.includes(key)} onChange={(on) => setInterests((all) => (on ? [...all, key] : all.filter((x) => x !== key)))}>{DEMO_INTERESTS[key][hi ? 0 : 1]}</CheckRow>
                  ))}
                </div>
              </fieldset>
              <TextField id="demo-email" name="email" type="email" label={L('ईमेल, निमंत्रण के लिए (वैकल्पिक)', 'Email, for the invite (optional)')} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={message('email')} />
              <CheckRow checked={whatsapp} onChange={setWhatsapp}>{L('मुझे डेमो की जानकारी WhatsApp पर भी भेजें', 'Send me demo updates on WhatsApp too')}</CheckRow>
              {failed ? <p role="alert" className="text-sm font-medium text-site-error">{failed}</p> : null}
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button type="submit" disabled={busy} className={`${BTN_INK} flex-[2] disabled:opacity-70`}>{busy ? L('सेव हो रहा है…', 'Saving…') : L('मेरा डेमो बुक करें', 'Book my demo')}</button>
                <button type="button" disabled={busy} onClick={finish} className={`${BTN_OUTLINE} flex-1`}>{L('छोड़ें, बस कॉल करें', 'Skip, just call me')}</button>
              </div>
            </form>
          ) : (
            <div className="flex flex-col gap-4">
              <h2 ref={heading} tabIndex={-1} className="text-[26px] font-bold leading-tight outline-none">{L(`धन्यवाद, ${form.contactName.trim()}। आपका डेमो अनुरोध मिल गया है।`, `Thanks, ${form.contactName.trim()}. Your demo request is in.`)}</h2>
              <p className="text-base leading-[1.6] text-site-body">
                {L(`समय तय करने के लिए हम आपको +${form.dial} ${form.phone} पर कॉल करेंगे।`, `We’ll call you on +${form.dial} ${form.phone} to fix a time.`)}
              </p>
              <div>
                <h3 className="font-bold">{L('आगे क्या होगा', 'What happens next')}</h3>
                <ol className="mt-2 list-decimal space-y-2 pl-5 text-[15px] leading-[1.5]">
                  <li>{L('आपके हिसाब का समय तय करने के लिए एक छोटी कॉल।', 'A short call to fix a time that suits you.')}</li>
                  <li>{L('आपकी परीक्षाओं और बैचों के साथ डेमो।', 'The demo, with your exams and batches.')}</li>
                  {facts.trial ? <li>{L(`${facts.trial.maxStudents} छात्रों तक के लिए आपका ${facts.trial.days} दिन का मुफ़्त ट्रायल।`, `Your ${facts.trial.days}-day free trial for up to ${facts.trial.maxStudents} students.`)}</li> : null}
                </ol>
              </div>
              <Link prefetch={false} href={`/${locale}/ai-tutor`} className={`${BTN_OUTLINE} self-start`}>{L('तब तक RajyaRank AI ट्यूटर देखें', 'Meanwhile, see RajyaRank AI Tutor')}</Link>
            </div>
          )}
        </div>

        <aside className="flex min-w-0 flex-col gap-4">
          <div className="rounded-panel bg-site-saffron p-6 sm:p-7">
            <h2 className="text-lg font-bold">{institute ? L('डेमो में आप देखेंगे', 'In the demo you will see') : L('पहले दिन से मुफ़्त', 'Free, from day one')}</h2>
            <ul className="mt-3 flex flex-col gap-3 text-[15px] leading-[1.5]">
              {side.map((s) => <li key={s} className="flex gap-2"><Icon name="tick" size={18} strokeWidth={3} className="mt-0.5" />{s}</li>)}
            </ul>
          </div>
          {numbers.length ? (
            <dl className="grid grid-cols-2 gap-4 rounded-panel bg-white p-6 shadow-card">
              {numbers.map(([n, label]) => (
                <div key={label} className="flex flex-col-reverse justify-end"><dt className="text-sm text-site-body">{label}</dt><dd className="font-display text-[22px] font-extrabold">{n}</dd></div>
              ))}
            </dl>
          ) : null}
          {institute ? <Link href={`/${locale}/request-demo/ai-pricing`} prefetch={false} className={TEXT_LINK}>{L('अपने संस्थान की AI लागत का अनुमान लगाएँ', 'Estimate what AI would cost your institute')}</Link> : null}
        </aside>
      </div>
    </div>
  );
}
