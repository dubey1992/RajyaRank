'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, formatDate } from '@rajyarank/ui';
import type { ParentPaymentCheckout, ParentPaymentView, PlanMonths } from '@rajyarank/contracts';
import { RENEWING_KEY, monthsLabel, planDate, planIncludes, rupees } from '@/lib/plans';
import { apiFetch, type ApiError } from '@/lib/api';
import { loadRazorpay, type RazorpayResult } from '@/lib/razorpay';

const STORE = 'rr_parent_link';
type OpenView = Extract<ParentPaymentView, { open: true }>;
type Screen = 'loading' | 'expired' | 'failed' | 'open' | 'confirming' | 'paid' | 'declined';

/** The token arrives after "#", which browsers never send to a server. It is
 *  then taken out of the address bar, and kept for this tab so a reload works. */
function takeToken(): string | null {
  const fromLink = window.location.hash.slice(1);
  if (fromLink) {
    sessionStorage.setItem(STORE, fromLink);
    window.history.replaceState(null, '', window.location.pathname);
  }
  return sessionStorage.getItem(STORE);
}

const post = <T,>(path: string, body: object) => apiFetch<T>(`/parent-payments/${path}`, { method: 'POST', body: JSON.stringify(body) });

export default function PayClient({ locale }: { locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [screen, setScreen] = useState<Screen>('loading');
  const [token, setToken] = useState('');
  const [view, setView] = useState<OpenView | null>(null);
  const [months, setMonths] = useState<PlanMonths | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(t: string) {
    setScreen('loading');
    try {
      const v = await post<ParentPaymentView>('view', { token: t });
      if (v.open) {
        setView(v);
        setMonths(v.plan?.months ?? null);
      }
      setScreen(v.open ? 'open' : 'expired');
    } catch (e) {
      // A cut-off link is refused as badly formed; anything else may be the network.
      setScreen((e as ApiError).code === 'VALIDATION_FAILED' ? 'expired' : 'failed');
    }
  }

  useEffect(() => {
    const open = () => {
      const t = takeToken();
      setToken(t ?? '');
      setRenewing(Boolean(t) && sessionStorage.getItem(RENEWING_KEY) === t);
      if (t) void load(t);
      else setScreen('expired');
    };
    open();
    // A second emailed link opened in this same tab changes only the "#" part.
    const onHash = () => { if (window.location.hash.length > 1) open(); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  async function confirm(checkout: ParentPaymentCheckout, r: RazorpayResult) {
    setScreen('confirming');
    try {
      await post('confirm', { token, providerId: checkout.providerId, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature });
    } catch {
      // Razorpay took the payment and also tells our server directly, so never
      // ask them to pay again.
      setError(L('भुगतान मिल गया है। इसे चालू होने में कुछ मिनट लग सकते हैं। दोबारा भुगतान न करें।', 'We have your payment. It may take a few minutes to start. Please don’t pay again.'));
    }
    sessionStorage.removeItem(STORE);
    setScreen('paid');
  }

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const checkout = await post<ParentPaymentCheckout>('checkout', { token, ...(months ? { months } : {}) });
      if (!checkout.razorpayKeyId || !(await loadRazorpay()) || !window.Razorpay) {
        setError(L('भुगतान विंडो नहीं खुली। थोड़ी देर बाद फिर कोशिश करें।', 'The payment window didn’t open. Try again in a moment.'));
        return;
      }
      new window.Razorpay({
        key: checkout.razorpayKeyId,
        ...(checkout.kind === 'SUBSCRIPTION' ? { subscription_id: checkout.providerId } : { order_id: checkout.providerId, amount: checkout.amountMinor, currency: checkout.currency }),
        name: 'RajyaRank',
        description: hi ? view!.titleHi : view!.titleEn,
        handler: (r: RazorpayResult) => void confirm(checkout, r),
      }).open();
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'NOT_FOUND') setScreen('expired');
      else setError(err.message ?? L('कुछ गड़बड़ हुई। फिर कोशिश करें।', 'Something went wrong. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function notNow() {
    setBusy(true);
    setError(null);
    try {
      await post('decline', { token });
      setScreen('declined');
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'NOT_FOUND') setScreen('expired');
      else setError(err.message ?? L('कुछ गड़बड़ हुई। फिर कोशिश करें।', 'Something went wrong. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  const card = 'rounded-xl border border-line bg-white p-6 shadow-sm';
  const contact = <a href={`/${locale}/contact`} className="font-bold text-teal-600 underline">{L('संपर्क पेज', 'Contact page')}</a>;

  if (screen === 'loading' || screen === 'confirming') {
    return <p role="status" className={`${card} text-center text-sm text-muted`}>{screen === 'loading' ? L('लोड हो रहा है…', 'Loading…') : L('भुगतान की पुष्टि हो रही है…', 'Confirming the payment…')}</p>;
  }
  if (screen === 'failed') {
    return (
      <div className={`${card} text-center`}>
        <h1 className="text-xl font-black text-navy-950">{L('पेज नहीं खुला', 'We couldn’t open this page')}</h1>
        <p className="mb-5 mt-2 text-sm text-muted">{L('इंटरनेट जाँचें और फिर कोशिश करें।', 'Check your internet connection and try again.')}</p>
        <Button type="button" onClick={() => void load(token)} className="w-full">{L('फिर कोशिश करें', 'Try again')}</Button>
      </div>
    );
  }
  if (screen === 'expired' || !view) {
    return (
      <div className={`${card} text-center`}>
        <h1 className="text-xl font-black text-navy-950">{L('यह लिंक अब नहीं चलेगा', 'This link has expired')}</h1>
        <p className="mt-2 text-sm text-muted">{L('हर लिंक 7 दिन चलता है और उससे एक ही बार भुगतान होता है। ज़रूरत हो तो अपने बच्चे से नया लिंक भेजने को कहें।', 'Each link works for 7 days and can be paid once. If you still need to pay, ask your child to send a new one.')}</p>
      </div>
    );
  }

  const child = view.childFirstName ?? L('आपका बच्चा', 'Your child');
  // A plan's title from the server names the length the child asked for.
  const title = view.plan ? (hi ? view.titleHi : view.titleEn).replace(/, \d+ \S+$/, '') : hi ? view.titleHi : view.titleEn;
  const startsAt = view.plan?.startsAt ? planDate(view.plan.startsAt, hi) : null;
  const family = Boolean(view.plan?.maxChildren);
  if (screen === 'paid') {
    return (
      <div className={`${card} text-center`}>
        <h1 className="text-xl font-black text-navy-950">{L('धन्यवाद, भुगतान हो गया', 'Thank you, payment received')}</h1>
        {error ? <div className="mt-3 text-left"><Alert tone="info">{error}</Alert></div> : startsAt ? <p className="mt-2 text-sm text-ink">{view.plan?.addsTime ? L(`${title} का नया समय ${startsAt} के बाद जुड़ गया है।`, `The new time is added to the ${title} after ${startsAt}.`) : L(`${title} ${startsAt} को शुरू होगा, जब मौजूदा प्लान खत्म होगा।`, `${title} starts on ${startsAt}, when the current plan ends.`)}</p> : <p className="mt-2 text-sm text-ink">{L(`${title} अब ${view.childFirstName ? `${view.childFirstName} के` : 'आपके बच्चे के'} खाते में चालू है।`, `${title} is now active on ${view.childFirstName ? `${view.childFirstName}’s` : 'your child’s'} account.`)}</p>}
        {family ? (
          <div className="mt-4 border-t border-line pt-4">
            <p className="text-sm text-ink">{L('दूसरे बच्चे को "मेरा परिवार" पेज पर जोड़ें। हमने यह लिंक आपको ईमेल पर भी भेजा है।', 'Add another child on the “My family” page. We’ve emailed you the link too.')}</p>
            <a href={`/${locale}/my-family`} className="mt-3 flex min-h-[48px] items-center justify-center rounded-md bg-orange-500 px-4 font-extrabold text-white">{L('मेरा परिवार खोलें', 'Open My family')}</a>
          </div>
        ) : null}
        <p className="mt-3 text-xs text-muted">{L('रसीद बच्चे के खाते में है।', 'The receipt is in your child’s account.')}</p>
      </div>
    );
  }

  if (screen === 'declined') {
    return (
      <div role="status" className={`${card} text-center`}>
        <h1 className="text-xl font-black text-navy-950">{L('कोई भुगतान नहीं हुआ', 'No payment made')}</h1>
        <p className="mb-5 mt-2 text-sm text-ink">{L(`हमने ${view.childFirstName ?? 'आपके बच्चे'} को बता दिया है। मन बदले तो यह लिंक ${formatDate(view.expiresAt)} तक चलेगा।`, `We have told ${view.childFirstName ?? 'your child'}. If you change your mind, this link works until ${formatDate(view.expiresAt)}.`)}</p>
        <button type="button" onClick={() => setScreen('open')} className="min-h-[48px] w-full rounded-md border border-line bg-white px-4 font-extrabold text-navy-950 hover:bg-surface-soft">{L('फिर से देखें', 'See it again')}</button>
      </div>
    );
  }

  const price = rupees(view.plan?.options.find((o) => o.months === months)?.amountMinor ?? view.amountMinor);
  const every = view.billingCycle === 'ANNUAL' ? L('हर साल', 'every year') : L('हर महीने', 'every month');
  return (
    <div className={card}>
      <h1 className="text-xl font-black text-navy-950">{renewing ? L('परिवार प्लान में समय जोड़ें', 'Add time to your Family plan') : L(`${child} ने आपसे भुगतान करने को कहा है`, `${child} asked you to pay`)}</h1>
      <p className="mt-2 text-sm text-muted">{renewing ? L('नया समय सभी बच्चों को मिलेगा।', 'Every child on the plan gets the new time.') : L('18 साल से कम उम्र के छात्र RajyaRank पर खुद भुगतान नहीं कर सकते।', 'Students under 18 can’t pay by themselves on RajyaRank.')}</p>
      <div className="my-5 flex items-end justify-between gap-4 border-y border-line py-4">
        <p className="min-w-0 break-words text-base font-extrabold text-navy-950">{title}</p>
        <p className="shrink-0 text-right">{view.plan ? null : <span className="text-2xl font-black text-navy-950">{price}</span>}{view.billingCycle ? <span className="block text-xs text-muted">{every}</span> : null}</p>
      </div>
      {view.plan ? (
        <>
          <fieldset className="mb-5 grid gap-2">
            <legend className="mb-2 text-sm font-extrabold text-navy-950">{L('कितने समय के लिए', 'For how long')}</legend>
            {view.plan.options.map((o) => (
              <label key={o.months} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${months === o.months ? 'border-teal-600 bg-teal-100' : 'border-line'}`}>
                <input type="radio" name="months" checked={months === o.months} onChange={() => setMonths(o.months)} className="accent-teal-600" />
                <span className="flex-1 font-bold">{monthsLabel(o.months, hi)}</span>
                <span className="font-black text-navy-950">{rupees(o.amountMinor)}</span>
              </label>
            ))}
          </fieldset>
          <p className="mb-2 text-sm font-extrabold text-navy-950">{L('कुल भुगतान, टैक्स सहित: ', 'Total you pay, taxes included: ')}{price}</p>
        </>
      ) : null}
      <ul className="mb-5 list-disc space-y-1.5 pl-5 text-sm text-ink">
        {view.billingCycle ? (
          <>
            {view.trialDays ? <li>{L(`पहले ${view.trialDays} दिन मुफ़्त हैं। उसके बाद ${price} कटेंगे।`, `The first ${view.trialDays} days are free. ${price} is taken after that.`)}</li> : null}
            <li>{L(`${price} ${every} अपने आप कटेंगे, जब तक प्लान रद्द न हो।`, `${price} is taken ${every} until the plan is cancelled.`)}</li>
            <li>{L('रद्द करने के लिए बच्चे के खाते में "सेल्फ-लर्निंग प्लान" खोलें, या हमें लिखें: ', 'To cancel, open Self-learning plans in your child’s account, or write to us from the ')}{contact}{L('।', '.')}</li>
          </>
        ) : (
          <>
            <li>{L('यह एक बार का भुगतान है। यह अपने आप दोबारा नहीं कटेगा।', 'This is a one-time payment. It won’t renew by itself.')}</li>
            {startsAt ? <li>{view.plan?.addsTime ? L(`नया समय ${startsAt} के बाद जुड़ेगा।`, `The new time is added after ${startsAt}.`) : L(`${child} के पास ${startsAt} तक एक प्लान है। यह प्लान उसके बाद शुरू होगा।`, `${child} has a plan until ${startsAt}. This one starts after it.`)}</li> : null}
            {family ? <li>{L('भुगतान के बाद आप दूसरे बच्चे को जोड़ सकते हैं। अगर उनके पास पहले से प्लान है, तो यह उनके लिए उसके खत्म होने पर शुरू होगा।', 'After you pay, you can add another child. If they already have a paid plan, this one starts for them when that ends.')}</li> : null}
            {view.plan ? planIncludes(view.plan, view.plan.hasExams, hi).map((x) => <li key={x}>{x}</li>) : null}
            {view.validityDays ? <li>{L(`यह ${view.validityDays} दिन चलेगा।`, `It lasts for ${view.validityDays} days.`)}</li> : null}
            <li>{L('कोई सवाल हो तो हमें लिखें: ', 'Questions? Write to us from the ')}{contact}{L('।', '.')}</li>
          </>
        )}
      </ul>
      {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}
      <Button type="button" loading={busy} onClick={() => void pay()} className="w-full">
        {view.trialDays ? L('मुफ़्त ट्रायल शुरू करें', 'Start the free trial') : L(`${price} का भुगतान करें`, `Pay ${price}`)}
      </Button>
      {view.canDecline ? <button type="button" disabled={busy} onClick={() => void notNow()} className="mt-2 min-h-[48px] w-full rounded-md border border-line bg-white px-4 font-extrabold text-navy-950 hover:bg-surface-soft disabled:opacity-50">{L('अभी नहीं', 'Not now')}</button> : null}
      <p className="mt-3 text-center text-xs text-muted">{L(`भुगतान Razorpay पर सुरक्षित होता है। यह लिंक ${formatDate(view.expiresAt)} तक चलेगा।`, `Payment is handled securely by Razorpay. This link works until ${formatDate(view.expiresAt)}.`)}</p>
    </div>
  );
}
