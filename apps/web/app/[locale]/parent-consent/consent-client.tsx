'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Field } from '@rajyarank/ui';
import type { ConsentLinkView } from '@rajyarank/contracts';
import { parentCard as card } from '@/components/ParentPage';
import { apiFetch, type ApiError } from '@/lib/api';
import { takeHashToken } from '@/lib/hash-token';
import { codeErrorText } from '@/lib/parent-consent';

type OpenView = Extract<ConsentLinkView, { state: 'OPEN' }>;
type Screen = 'loading' | 'failed' | 'CLOSED' | 'CONFIRMED' | 'agreed' | 'OPEN';
const post = <T,>(path: string, body: object) => apiFetch<T>(`/parent-consent/${path}`, { method: 'POST', body: JSON.stringify(body) });

export default function ConsentClient({ locale }: { locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [screen, setScreen] = useState<Screen>('loading');
  const [token, setToken] = useState('');
  const [view, setView] = useState<OpenView | null>(null);
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function load(t: string) {
    setScreen('loading');
    try {
      const v = await post<ConsentLinkView>('view', { token: t });
      if (v.state === 'OPEN') {
        setView(v);
        setEmail(v.email ?? '');
        setSentTo(v.email);
      }
      setScreen(v.state);
    } catch (e) {
      // A cut-off link is refused as badly formed; anything else may be the network.
      setScreen((e as ApiError).code === 'VALIDATION_FAILED' ? 'CLOSED' : 'failed');
    }
  }

  useEffect(() => takeHashToken('rr_consent_link', (t) => {
    setToken(t ?? '');
    setNote(null);
    setCode('');
    if (t) void load(t);
    else setScreen('CLOSED');
  }), []);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setNote(null);
    try {
      await task();
    } catch (e) {
      if ((e as ApiError).code === 'NOT_FOUND') void load(token);
      else setNote({ tone: 'error', text: codeErrorText(e, hi) });
    } finally {
      setBusy(false);
    }
  }
  const send = (to: string, again = false) =>
    run(async () => {
      await post('code', { token, email: to });
      setSentTo(to);
      setCode('');
      if (again) setNote({ tone: 'success', text: L('नया कोड भेज दिया।', 'We sent a new code.') });
    });
  const agree = () =>
    run(async () => {
      await post('confirm', { token, code });
      sessionStorage.removeItem('rr_consent_link');
      setScreen('agreed');
    });

  if (screen === 'loading') return <p role="status" className={`${card} text-center text-sm text-muted`}>{L('लोड हो रहा है…', 'Loading…')}</p>;
  if (screen === 'failed') {
    return (
      <div className={`${card} text-center`}>
        <h1 className="text-xl font-black text-navy-950">{L('पेज नहीं खुला', 'We couldn’t open this page')}</h1>
        <p className="mb-5 mt-2 text-sm text-muted">{L('इंटरनेट जाँचें और फिर कोशिश करें।', 'Check your internet connection and try again.')}</p>
        <Button type="button" onClick={() => void load(token)} className="w-full">{L('फिर कोशिश करें', 'Try again')}</Button>
      </div>
    );
  }
  const progress = <Link href={`/${locale}/parent-progress`} className="mt-5 flex min-h-[48px] items-center justify-center rounded-md border border-line bg-white px-4 font-extrabold text-navy-950 hover:border-orange-500">{L('बच्चे की प्रगति देखें', 'See your child’s progress')}</Link>;
  if (screen === 'agreed' || screen === 'CONFIRMED') {
    return (
      <div role="status" className={`${card} text-center`}>
        <h1 className="text-xl font-black text-navy-950">{screen === 'agreed' ? L('धन्यवाद, आपकी सहमति दर्ज हो गई', 'Thank you, your consent is saved') : L('सहमति पहले ही दी जा चुकी है', 'Consent has already been given')}</h1>
        <p className="mt-2 text-sm text-ink">{L('आपका बच्चा अब RajyaRank AI ट्यूटर इस्तेमाल कर सकता है।', 'Your child can now use RajyaRank AI Tutor.')}</p>
        {progress}
        <p className="mt-4 text-xs text-muted">{L('सहमति वापस लेने के लिए हमें लिखें: ', 'To withdraw consent, write to us from the ')}<a href={`/${locale}/contact`} className="font-bold text-teal-600 underline">{L('संपर्क पेज', 'Contact page')}</a>{L('।', '.')}</p>
      </div>
    );
  }
  if (screen === 'CLOSED' || !view) {
    return (
      <div className={`${card} text-center`}>
        <h1 className="text-xl font-black text-navy-950">{L('यह लिंक अब नहीं चलेगा', 'This link has expired')}</h1>
        <p className="mt-2 text-sm text-muted">{L('हर लिंक 7 दिन चलता है। अपने बच्चे से RajyaRank AI ट्यूटर खोलकर नया लिंक भेजने को कहें।', 'Each link works for 7 days. Ask your child to open RajyaRank AI Tutor and send you a new one.')}</p>
      </div>
    );
  }

  const points = [
    L('RajyaRank बच्चे की उम्र, कक्षा और पढ़ाई की प्रगति सहेजेगा।', 'RajyaRank will store your child’s age, class and study progress.'),
    L('बच्चा RajyaRank AI ट्यूटर से पढ़ाई के सवाल पूछ सकेगा। AI से गलती हो सकती है, इसलिए ज़रूरी बातें जाँच लें।', 'Your child can ask RajyaRank AI Tutor study questions. AI can make mistakes, so check anything important.'),
    view.seesChats
      ? L('आप उनके टॉपिक, समय, सवालों की गिनती और ट्यूटर से बातचीत देख सकेंगे।', 'You can see their topics, time spent, number of questions and chats with the tutor.')
      : L('आप उनके टॉपिक, समय और सवालों की गिनती देख सकेंगे, बातचीत नहीं।', 'You can see their topics, time spent and number of questions, but not their chats.'),
    L('हम हर हफ़्ते पढ़ाई का सारांश आपके ईमेल पर भेज सकते हैं।', 'We may send a weekly study summary to your email.'),
  ];
  return (
    <div className={card}>
      <h1 className="text-xl font-black text-navy-950">{view.childFirstName ? L(`${view.childFirstName} को आपकी सहमति चाहिए`, `${view.childFirstName} needs your consent`) : L('आपके बच्चे को आपकी सहमति चाहिए', 'Your child needs your consent')}</h1>
      <p className="mt-2 text-sm text-muted">{L('18 साल से कम उम्र के छात्र माता-पिता की सहमति के बाद ही AI ट्यूटर इस्तेमाल कर सकते हैं। आप सहमत होते हैं कि:', 'Students under 18 can use the AI tutor only after a parent agrees. By agreeing, you accept that:')}</p>
      <ul className="my-4 list-disc space-y-1.5 pl-5 text-sm text-ink">{points.map((p) => <li key={p}>{p}</li>)}</ul>
      {note ? <div className="mb-4"><Alert tone={note.tone}>{note.text}</Alert></div> : null}
      {sentTo ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void agree(); }}>
          <p className="mb-3 break-words text-sm text-ink">{L(`${sentTo} पर आया कोड भरें। कोड 30 मिनट चलता है। ईमेल न मिले तो स्पैम फ़ोल्डर देखें।`, `Enter the code we sent to ${sentTo}. It works for 30 minutes. If it isn’t there, check the spam folder.`)}</p>
          <Field label={L('ईमेल में आया कोड', 'Code from the email')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <Button type="submit" loading={busy} disabled={busy || code.length < 4} className="w-full">{L('मैं सहमत हूँ', 'I agree')}</Button>
          <button type="button" disabled={busy} onClick={() => void send(sentTo, true)} className="mt-2 min-h-[44px] w-full text-sm font-bold text-orange-600 hover:underline">{L('नया कोड भेजें', 'Send a new code')}</button>
          <button type="button" disabled={busy} onClick={() => { setNote(null); setSentTo(null); }} className="min-h-[44px] w-full text-sm font-bold text-orange-600 hover:underline">{L('ईमेल बदलें', 'Change the email')}</button>
        </form>
      ) : (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void send(email.trim().toLowerCase()); }}>
          <Field label={L('आपका ईमेल', 'Your email')} name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={busy} disabled={busy || !email.includes('@')} className="w-full">{L('मुझे कोड भेजें', 'Send me a code')}</Button>
        </form>
      )}
      <p className="mt-4 text-xs text-muted">{L('आप इस बच्चे के माता-पिता या अभिभावक नहीं हैं? तो यह पेज बंद कर दें।', 'Not this child’s parent or guardian? Close this page.')}</p>
    </div>
  );
}
