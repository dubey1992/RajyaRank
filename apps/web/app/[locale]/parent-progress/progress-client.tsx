'use client';
import { useState } from 'react';
import { Alert, Button, Field, formatDate } from '@rajyarank/ui';
import { classLabel, type ParentProgressView } from '@rajyarank/contracts';
import { parentCard as card } from '@/components/ParentPage';
import { TutorReply } from '@/components/TutorReply';
import { apiFetch } from '@/lib/api';
import { codeErrorText } from '@/lib/parent-consent';
import { withoutSteer } from '@/lib/tutor';

const post = <T,>(path: string, body: object) => apiFetch<T>(`/parent-progress/${path}`, { method: 'POST', body: JSON.stringify(body) });

/** What opens is kept only on this screen: a reload asks for a new code, so the
 *  next person on a shared phone doesn't see it. */
export default function ProgressClient({ locale }: { locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [children, setChildren] = useState<ParentProgressView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(codeErrorText(e, hi));
    } finally {
      setBusy(false);
    }
  }
  const send = (to: string) => run(async () => { await post('code', { email: to, locale }); setSentTo(to); setCode(''); });
  const open = () => run(async () => setChildren(await post<ParentProgressView[]>('open', { email: sentTo, code })));

  if (children) {
    return (
      <>
        <h1 className="mb-1 text-2xl font-black text-navy-950">{L('पिछले 7 दिन', 'The last 7 days')}</h1>
        <p className="mb-4 text-sm text-muted">{L('पेज बंद करने पर दोबारा देखने के लिए नया कोड लगेगा।', 'If you close this page, you’ll need a new code to see it again.')}</p>
        <div className="grid gap-4">{children.map((c, i) => <Child key={i} locale={locale} child={c} />)}</div>
        {children.length ? null : <p className={card}>{L('अभी दिखाने के लिए कुछ नहीं है।', 'There’s nothing to show right now.')}</p>}
      </>
    );
  }
  return (
    <div className={`${card} mx-auto max-w-md`}>
      <h1 className="text-xl font-black text-navy-950">{L('अपने बच्चे की प्रगति देखें', 'See your child’s progress')}</h1>
      <p className="mb-4 mt-2 text-sm text-muted">{L('वही ईमेल भरें जिससे आपने सहमति दी थी। हम वहाँ एक कोड भेजेंगे।', 'Enter the email you gave consent with. We’ll send a code there.')}</p>
      {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}
      {sentTo ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void open(); }}>
          <p className="mb-3 break-words text-sm text-ink">{L(`अगर ${sentTo} से किसी बच्चे के लिए सहमति दी गई है, तो कोड वहाँ पहुँच रहा है। यह 15 मिनट चलेगा।`, `If ${sentTo} gave consent for a child, a code is on its way there. It works for 15 minutes.`)}</p>
          <Field label={L('ईमेल में आया कोड', 'Code from the email')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <Button type="submit" loading={busy} disabled={busy || code.length < 4} className="w-full">{L('प्रगति देखें', 'See progress')}</Button>
          <button type="button" disabled={busy} onClick={() => { setError(null); setSentTo(null); }} className="mt-2 min-h-[44px] w-full text-sm font-bold text-orange-600 hover:underline">{L('ईमेल बदलें या नया कोड भेजें', 'Change the email or send a new code')}</button>
        </form>
      ) : (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void send(email.trim().toLowerCase()); }}>
          <Field label={L('आपका ईमेल', 'Your email')} name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={busy} disabled={busy || !email.includes('@')} className="w-full">{L('मुझे कोड भेजें', 'Send me a code')}</Button>
        </form>
      )}
    </div>
  );
}

function Child({ locale, child }: { locale: 'hi' | 'en'; child: ParentProgressView }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [hours, minutes] = [Math.floor(child.minutes / 60), child.minutes % 60];
  const time = [hours ? L(`${hours} घंटे`, `${hours} h`) : '', minutes || !hours ? L(`${minutes} मिनट`, `${minutes} min`) : ''].filter(Boolean).join(' ');
  const stats = [
    { label: L('पढ़ाई का समय (अनुमान)', 'Time spent (estimate)'), value: time },
    { label: L('पढ़ाई के दिन', 'Days active'), value: L(`${child.activeDays} / 7`, `${child.activeDays} of 7`) },
    { label: L('ट्यूटर से सवाल', 'Tutor questions'), value: String(child.questions) },
    { label: L('आज के सवाल', 'Questions today'), value: String(child.questionsToday) },
  ];
  return (
    <section className={card}>
      <h2 className="text-lg font-black text-navy-950">
        {child.childFirstName ?? L('आपका बच्चा', 'Your child')}
        {child.classLevel ? <span className="ml-2 text-sm font-bold text-muted">{classLabel(child.classLevel, hi)}</span> : null}
      </h2>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-col-reverse justify-end rounded-lg bg-surface-soft p-3">
            <dt className="text-xs text-muted">{s.label}</dt>
            <dd className="text-lg font-black text-navy-950">{s.value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mb-2 mt-5 text-sm font-extrabold text-navy-950">{L('टॉपिक', 'Topics')}</h3>
      {child.topics.length ? (
        <ul className="grid gap-1.5 text-sm text-ink">
          {child.topics.map((t, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 break-words">{hi ? t.nameHi : t.nameEn}</span>
              <span className={`shrink-0 text-xs font-bold ${t.done ? 'text-teal-600' : 'text-muted'}`}>{t.done ? L('पूरा', 'Done') : L('चल रहा है', 'In progress')}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">{L('इस हफ़्ते कोई टॉपिक नहीं पढ़ा।', 'No topics this week.')}</p>}
      {child.chats ? (
        <>
          <h3 className="mb-2 mt-5 text-sm font-extrabold text-navy-950">{L('ट्यूटर से बातचीत', 'Chats with the tutor')}</h3>
          {child.chats.length ? child.chats.map((chat) => (
            <details key={chat.at} className="mb-2 rounded-lg border border-line">
              <summary className="min-h-[44px] cursor-pointer px-3 py-3 text-sm font-bold text-navy-900">{formatDate(chat.at)}: {withoutSteer(chat.messages.find((m) => m.fromChild)?.text ?? '').slice(0, 60) || L('फ़ोटो', 'Photo')}</summary>
              <div className="grid gap-2 border-t border-line p-3">
                {chat.messages.map((m, i) => (
                  <div key={i} className="text-sm">
                    <p className="text-xs font-bold text-muted">{m.fromChild ? child.childFirstName ?? L('बच्चा', 'Child') : L('ट्यूटर', 'Tutor')}</p>
                    {m.fromChild ? <p className="whitespace-pre-wrap break-words text-ink">{m.photo ? L('[फ़ोटो] ', '[Photo] ') : ''}{withoutSteer(m.text)}</p> : <TutorReply text={m.text} />}
                  </div>
                ))}
              </div>
            </details>
          )) : <p className="text-sm text-muted">{L('इस हफ़्ते कोई बातचीत नहीं हुई।', 'No chats this week.')}</p>}
        </>
      ) : <p className="mt-4 text-xs text-muted">{L('कक्षा 6 से ट्यूटर की बातचीत अभिभावक को नहीं दिखती।', 'From Class 6, parents don’t see chats with the tutor.')}</p>}
    </section>
  );
}
