'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Alert, Button, Field } from '@rajyarank/ui';
import type { FamilyChildView, FamilyJoinPreview } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { planDate } from '@/lib/plans';

const post = <T,>(path: string, body: object) => apiFetch<T>(`/student/family/${path}`, { method: 'POST', body: JSON.stringify(body) });

/** Two ways in: a code from the parent, or asking them. Only the parent can
 *  say yes to someone who asks. */
export function JoinFamily({ locale, initial }: { locale: 'hi' | 'en'; initial: FamilyChildView }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<FamilyJoinPreview | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<'code' | 'ask' | null>(null);
  const [error, setError] = useState<{ on: 'code' | 'ask'; text: string } | null>(null);

  async function run(on: 'code' | 'ask', task: () => Promise<void>) {
    setBusy(on);
    setError(null);
    try {
      await task();
    } catch (e) {
      const { code: why, message } = e as ApiError;
      setError({
        on,
        text: why === 'VALIDATION_FAILED' ? (on === 'code' ? L('कोड में 8 अक्षर और अंक होते हैं। फिर से जाँचें।', 'The code has 8 letters and numbers. Check it again.') : L('सही ईमेल भरें।', 'Enter a valid email.'))
          : why === 'AUTH_OTP_TOO_MANY_ATTEMPTS' ? L('बहुत बार कोशिश हुई। एक घंटे बाद फिर कोशिश करें।', 'Too many tries. Wait an hour and try again.')
          : message || L('इंटरनेट जाँचें और फिर कोशिश करें।', 'Check your internet connection and try again.'),
      });
    } finally {
      setBusy(null);
    }
  }
  const check = () => run('code', async () => setPreview(await post<FamilyJoinPreview>('preview', { code })));
  const join = () => run('code', async () => { await post('join', { code }); setPreview(null); setView({ inFamily: true, request: null }); router.refresh(); });
  const ask = () => run('ask', async () => setView(await post<FamilyChildView>('ask', { parentEmail: email.trim() })));

  const card = 'rounded-xl border border-site-rule bg-white p-5';
  const title = 'mb-1 text-base font-extrabold text-site-ink';
  if (view.inFamily) {
    return (
      <div className={`${card} max-w-xl`}>
        <Alert tone="success">{L('आप परिवार प्लान पर हैं।', 'You’re on a Family plan.')}</Alert>
        <Link href={`/${locale}/self-learning/plans`} className="mt-3 inline-flex min-h-[44px] items-center text-sm font-extrabold text-site-sky-ink hover:underline">{L('मेरा प्लान देखें', 'See my plan')}</Link>
      </div>
    );
  }
  return (
    <div className="grid max-w-3xl items-start gap-4 md:grid-cols-2">
      <section className={card}>
        <h2 className={title}>{L('मेरे पास कोड है', 'I have a code')}</h2>
        {preview ? (
          <>
            <ul className="my-3 list-disc space-y-1.5 pl-5 text-sm text-site-ink">
              {preview.ownPlanUntil
                ? <li>{L(`आपका अपना प्लान ${planDate(preview.ownPlanUntil, true)} तक चलेगा। परिवार प्लान उसके बाद शुरू होगा।`, `Your own plan runs until ${planDate(preview.ownPlanUntil, false)}. The Family plan starts after that.`)}</li>
                : <li>{preview.startsAt ? L(`यह प्लान ${planDate(preview.startsAt, true)} को शुरू होगा।`, `This plan starts on ${planDate(preview.startsAt, false)}.`) : L('यह प्लान अभी से खुल जाएगा।', 'This plan opens for you now.')}</li>}
              {preview.stopsAutopay ? <li>{L('आपका ऑटोपे बंद हो जाएगा, ताकि दो बार पैसा न कटे।', 'Your autopay is turned off, so nobody pays twice.')}</li> : null}
              <li>{L(`परिवार प्लान सभी के लिए ${planDate(preview.endsAt, true)} को खत्म होगा।`, `The Family plan ends for everyone on ${planDate(preview.endsAt, false)}.`)}</li>
            </ul>
            {error?.on === 'code' ? <div className="mb-3"><Alert tone="error">{error.text}</Alert></div> : null}
            <Button type="button" loading={busy === 'code'} onClick={() => void join()} className="w-full">{L('प्लान से जुड़ें', 'Join the plan')}</Button>
            <button type="button" onClick={() => { setPreview(null); setError(null); }} className="mt-1 min-h-[44px] w-full text-sm font-bold text-site-sky-ink hover:underline">{L('अभी नहीं', 'Not now')}</button>
          </>
        ) : (
          <form noValidate onSubmit={(e) => { e.preventDefault(); void check(); }}>
            <p className="mb-3 text-sm text-site-body">{L('आपके अभिभावक यह कोड अपने "मेरा परिवार" पेज से देंगे।', 'Your parent gets this code from their “My family” page.')}</p>
            {error?.on === 'code' ? <div className="mb-3"><Alert tone="error">{error.text}</Alert></div> : null}
            <Field label={L('कोड', 'Code')} name="family-code" autoComplete="off" autoCapitalize="characters" maxLength={12} placeholder="ABCD-2345" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
            <Button type="submit" loading={busy === 'code'} disabled={busy !== null || code.replace(/[^A-Z0-9]/g, '').length < 8} className="w-full">{L('आगे बढ़ें', 'Continue')}</Button>
          </form>
        )}
      </section>
      <section className={card}>
        <h2 className={title}>{L('अभिभावक से पूछें', 'Ask a parent')}</h2>
        {view.request ? (
          <p role="status" className="my-3 break-words text-sm text-site-ink">{L(`अनुरोध भेज दिया। अगर ${view.request.sentTo} पर परिवार प्लान है, तो वे ${planDate(view.request.expiresAt, true)} तक हाँ कह सकते हैं।`, `Request sent. If ${view.request.sentTo} has a Family plan, they can say yes until ${planDate(view.request.expiresAt, false)}.`)}</p>
        ) : <p className="mb-3 text-sm text-site-body">{L('आप तभी जुड़ेंगे जब वे हाँ कहेंगे।', 'You join only if they say yes.')}</p>}
        <form noValidate onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          {error?.on === 'ask' ? <div className="mb-3"><Alert tone="error">{error.text}</Alert></div> : null}
          <Field label={L('अभिभावक का ईमेल', 'Parent’s email')} name="parent-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button type="submit" disabled={busy !== null || !email.includes('@')} className="min-h-[44px] w-full rounded-lg border border-site-rule bg-white px-4 text-sm font-extrabold text-site-ink hover:bg-surface-soft disabled:opacity-50">{view.request ? L('फिर से पूछें', 'Ask again') : L('पूछें', 'Ask')}</button>
        </form>
      </section>
    </div>
  );
}
