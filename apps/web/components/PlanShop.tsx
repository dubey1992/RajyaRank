'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Alert, Button } from '@rajyarank/ui';
import { PLAN_MONTHS, PLAN_SUBJECTS, planPriceMinor, type BuyStudentPlanResult, type MyStudentSubscriptionView, type PlanAccessView, type PlanChoice, type PlanExamChoice, type PlanMonths, type PlanSubject, type StudentSubscriptionPlanView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { getFacebookBrowserIds, newEventId, trackPixelEvent } from '@/lib/analytics';
import { loadRazorpay, type RazorpayResult } from '@/lib/razorpay';
import { monthsLabel, planDate, planIncludes, planIsOpen, rupees } from '@/lib/plans';
import { AskParentToPay } from './AskParentToPay';

/** Every student plan with its full price, and the one checkout for all of
 *  them. Prices, limits and what is included come from the plan settings. */
export function PlanShop({ plans, exams, mine, access, locale, loggedIn, isMinor = false, start }: {
  plans: StudentSubscriptionPlanView[];
  exams: PlanExamChoice[];
  mine: MyStudentSubscriptionView | null;
  /** Signed-in students only, for the free days still left. */
  access?: PlanAccessView | null;
  locale: 'hi' | 'en';
  loggedIn: boolean;
  isMinor?: boolean;
  /** What was picked before signing in. */
  start?: { plan?: string; months?: string };
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  // Only a length some paid plan actually has a price for today — never a
  // hardcoded list. An admin adding a 12-month price back brings its button
  // back by itself, next time this runs with the fresh plans the API sends.
  const soldMonths = PLAN_MONTHS.filter((m) => plans.some((p) => planPriceMinor(p, m)));
  const [months, setMonths] = useState<PlanMonths>(PLAN_MONTHS.find((m) => String(m) === start?.months && soldMonths.includes(m)) ?? 1);
  const [chosen, setChosen] = useState(plans.find((p) => p.code === start?.plan && planPriceMinor(p, months)) ?? null);
  const [choice, setChoice] = useState(''); // "exam:<id>" or "subject:<KEY>"
  const [autopay, setAutopay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  const [askParent, setAskParent] = useState<PlanChoice | null>(null);

  const current = mine && planIsOpen(mine) && plans.find((p) => p.id === mine.planId)?.priceMonthlyMinor !== 0 ? mine : null;
  const timeLeft = current?.currentPeriodEnd && !current.graceEndsAt ? current.currentPeriodEnd : null;

  // Someone else pays for their plan, so there is nothing for them to buy.
  const onFamily = Boolean(timeLeft && current?.family && !current.family.holder && !current.family.afterOwn);

  const freeUntil = !timeLeft && access?.freeUntil ? planDate(access.freeUntil, hi) : null;

  function pick(plan: StudentSubscriptionPlanView | null, length = months) {
    setChosen(plan);
    setMonths(length);
    setAskParent(null);
    setError(null);
    if (length === 3) setAutopay(false);
  }

  async function confirm(made: BuyStudentPlanResult, r: RazorpayResult) {
    const pay = { razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature };
    try {
      if (made.kind === 'ORDER') await apiFetch('/payments/razorpay/verify', { method: 'POST', body: JSON.stringify({ orderId: made.orderId, ...pay }) });
      else await apiFetch('/self-learning/plans/subscribe/verify', { method: 'POST', body: JSON.stringify({ subscriptionId: made.providerId, ...pay }) });
      // Full navigation, so every page reads the new plan.
      window.location.assign(`/${locale}/self-learning/plans?paid=1`);
    } catch {
      // Razorpay has the money and tells our server itself.
      setPaid(true);
    }
  }

  async function pay() {
    if (!chosen) return;
    const [kind, value] = choice.split(':');
    if (chosen.examAccess === 'ONE_EXAM' && !value) return setError(exams.length ? L('एक परीक्षा या एक विषय चुनें।', 'Choose one exam or one school subject.') : L('एक विषय चुनें।', 'Choose one school subject.'));
    const picked: PlanChoice = { planId: chosen.id, months, ...(chosen.examAccess === 'ONE_EXAM' ? (kind === 'exam' ? { examId: value } : { subject: value as PlanSubject }) : {}) };
    setBusy(true);
    setError(null);
    try {
      const eventId = newEventId();
      const { fbp, fbc } = getFacebookBrowserIds();
      const made = await apiFetch<BuyStudentPlanResult>('/self-learning/plans/buy', { method: 'POST', body: JSON.stringify({ ...picked, autopay }), headers: { 'x-fb-event-id': eventId, 'x-fb-fbp': fbp ?? '', 'x-fb-fbc': fbc ?? '' } });
      if (!(await loadRazorpay()) || !window.Razorpay) return setError(L('भुगतान विंडो नहीं खुली। थोड़ी देर बाद फिर कोशिश करें।', 'The payment window didn’t open. Try again in a moment.'));
      trackPixelEvent('InitiateCheckout', eventId, { value: made.amountMinor / 100, currency: made.currency });
      new window.Razorpay({
        key: made.razorpayKeyId,
        ...(made.kind === 'ORDER' ? { order_id: made.providerId, amount: made.amountMinor, currency: made.currency } : { subscription_id: made.providerId }),
        ...(made.razorpayCustomerId ? { customer_id: made.razorpayCustomerId } : {}),
        name: 'RajyaRank',
        description: `${hi ? chosen.nameHi : chosen.nameEn}, ${monthsLabel(months, hi)}`,
        handler: (r: RazorpayResult) => void confirm(made, r),
      }).open();
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'PARENT_PAYMENT_REQUIRED') setAskParent(picked);
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (paid) {
    return <Alert tone="info">{L('भुगतान मिल गया है। प्लान चालू होने में कुछ मिनट लग सकते हैं। दोबारा भुगतान न करें।', 'We have your payment. The plan may take a few minutes to start. Please don’t pay again.')}</Alert>;
  }

  const lengths = (p?: StudentSubscriptionPlanView) => (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="mb-2 text-sm font-extrabold text-navy-950">{L('कितने समय के लिए', 'For how long')}</legend>
      {PLAN_MONTHS.filter((m) => (p ? planPriceMinor(p, m) : soldMonths.includes(m))).map((m) => (
        <label key={m} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-bold ${months === m ? 'border-teal-600 bg-teal-100 text-navy-950' : 'border-line bg-white text-ink'}`}>
          <input type="radio" name="plan-months" checked={months === m} onChange={() => pick(chosen, m)} className="accent-teal-600" />
          {monthsLabel(m, hi)}{p ? `: ${rupees(planPriceMinor(p, m)!)}` : ''}
        </label>
      ))}
    </fieldset>
  );

  if (chosen && loggedIn && !onFamily) {
    const price = planPriceMinor(chosen, months)!;
    const same = current?.months && current.planId === chosen.id;
    return (
      <section aria-labelledby="plan-checkout" className="mx-auto grid max-w-lg gap-5 rounded-xl border border-line bg-white p-5 shadow-sm md:p-6">
        <div>
          <button type="button" onClick={() => pick(null)} className="mb-2 text-xs font-extrabold text-teal-600 hover:underline">← {L('सभी प्लान', 'All plans')}</button>
          <h2 id="plan-checkout" className="text-xl font-black text-navy-950">{hi ? chosen.nameHi : chosen.nameEn}</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink">{planIncludes(chosen, exams.length > 0, hi).map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
        {chosen.maxChildren ? (
          <ul className="list-disc space-y-1 rounded-lg bg-surface-soft py-3 pl-8 pr-3 text-sm text-ink">
            <li>{isMinor ? L('भुगतान के बाद हम आपके अभिभावक को ईमेल पर एक लिंक भेजेंगे। दूसरे बच्चे को वही जोड़ेंगे।', 'After payment, we email your parent a link. They add the other children.') : L('भुगतान के बाद हम आपको ईमेल पर एक लिंक भेजेंगे। दूसरे बच्चे को आप वहीं से जोड़ेंगे।', 'After you pay, we email you a link. You add the other children there.')}</li>
            <li>{L('अगर किसी बच्चे के पास पहले से प्लान है, तो यह प्लान उनके लिए उसके खत्म होने पर शुरू होगा।', 'If a child already has a paid plan, this one starts for them when that ends.')}</li>
            <li>{L('यह सभी बच्चों के लिए एक ही दिन खत्म होगा।', 'It ends for every child on the same day.')}</li>
          </ul>
        ) : null}
        {chosen.examAccess === 'ONE_EXAM' ? (
          <label className="grid gap-1.5 text-sm font-extrabold text-navy-950">
            {exams.length ? L('कौन सी परीक्षा या विषय', 'Which exam or subject') : L('कौन सा विषय', 'Which subject')}
            <select value={choice} onChange={(e) => { setChoice(e.target.value); setAskParent(null); setError(null); }} className="min-h-[46px] w-full rounded-lg border border-line bg-white px-3 text-sm font-normal">
              <option value="">{L('चुनें', 'Choose')}</option>
              {exams.length ? <optgroup label={L('परीक्षाएँ', 'Exams')}>{exams.map((x) => <option key={x.id} value={`exam:${x.id}`}>{hi ? x.nameHi : x.nameEn}</option>)}</optgroup> : null}
              <optgroup label={L('स्कूल के विषय', 'School subjects')}>{Object.entries(PLAN_SUBJECTS).map(([key, s]) => <option key={key} value={`subject:${key}`}>{hi ? s.hi : s.en}</option>)}</optgroup>
            </select>
          </label>
        ) : null}
        {lengths(chosen)}
        {!isMinor && months !== 3 && !timeLeft && !freeUntil ? (
          <label className="flex cursor-pointer items-start gap-3 text-sm text-ink">
            <input type="checkbox" checked={autopay} onChange={(e) => setAutopay(e.target.checked)} className="mt-1 h-4 w-4 accent-teal-600" />
            <span><b>{L('ऑटोपे चालू करें (ज़रूरी नहीं)', 'Turn on autopay (optional)')}</b><br />{L(`हर ${months === 12 ? 'साल' : 'महीने'} ${rupees(price)} अपने आप कटेंगे, जब तक आप बंद न करें।`, `${rupees(price)} is taken every ${months === 12 ? 'year' : 'month'} until you turn it off.`)}</span>
          </label>
        ) : null}
        <div className="border-t border-line pt-4">
          <p className="flex items-end justify-between gap-4"><span className="text-sm font-extrabold text-navy-950">{L('कुल भुगतान, टैक्स सहित', 'Total you pay, taxes included')}</span><span className="text-2xl font-black text-navy-950">{rupees(price)}</span></p>
          <p className="mt-1.5 text-xs text-muted">
            {timeLeft ? (same ? L(`यह समय ${planDate(timeLeft, true)} के बाद जुड़ेगा।`, `This time is added after ${planDate(timeLeft, false)}.`) : L(`यह प्लान ${planDate(timeLeft, true)} को शुरू होगा, जब आपका मौजूदा प्लान खत्म होगा।`, `This plan starts on ${planDate(timeLeft, false)}, when your current one ends.`)) : freeUntil ? L(`प्लान भुगतान होते ही खुल जाता है। इसका समय मुफ़्त दिनों के बाद, ${freeUntil} से गिना जाएगा।`, `Your plan opens as soon as you pay. Its time is counted after your free days, from ${freeUntil}.`) : L('भुगतान होते ही प्लान शुरू हो जाता है।', 'Your plan starts as soon as you pay.')}{' '}
            {autopay ? '' : L('यह अपने आप नहीं बढ़ेगा।', 'It doesn’t renew by itself.')}
          </p>
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {askParent ? <AskParentToPay key={JSON.stringify(askParent)} item={askParent} locale={locale} /> : (
          <Button type="button" loading={busy} onClick={() => void pay()} className="w-full">{isMinor ? L('आगे बढ़ें', 'Continue') : L(`${rupees(price)} का भुगतान करें`, `Pay ${rupees(price)}`)}</Button>
        )}
      </section>
    );
  }

  return (
    <div className="grid gap-5">
      {onFamily ? <Alert tone="info">{L('आप परिवार प्लान पर हैं, इसलिए आपको अलग से कुछ लेने की ज़रूरत नहीं है। इसे वही बढ़ा सकते हैं जिन्होंने इसका भुगतान किया है।', 'You’re on a Family plan, so you don’t need to buy one. The person who pays for it can renew it.')}</Alert> : null}
      {lengths()}
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr))]">
        {plans.map((p) => {
          const free = p.priceMonthlyMinor === 0;
          const price = planPriceMinor(p, months);
          const isMine = planIsOpen(mine) && mine?.planId === p.id;
          const buyHref = `/${locale}/self-learning/plans?plan=${p.code}&months=${months}`;
          return (
            <article key={p.id} className={`flex flex-col rounded-xl border bg-white p-5 shadow-sm ${isMine ? 'border-teal-500/50 ring-1 ring-teal-500/20' : 'border-line'}`}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-lg font-black text-navy-950">{hi ? p.nameHi : p.nameEn}</h3>
                {isMine ? <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-extrabold text-success">{L('मौजूदा', 'Current')}</span> : null}
              </div>
              <p className="mt-2 text-2xl font-black text-navy-950">{free ? '₹0' : price ? <>{rupees(price)} <span className="text-xs font-bold text-muted">{L(`${monthsLabel(months, true, true)} के लिए`, `for ${monthsLabel(months, false)}`)}</span></> : <span className="text-sm text-muted">{L(`${monthsLabel(months, true, true)} के लिए नहीं मिलता`, `Not sold for ${monthsLabel(months, false)}`)}</span>}</p>
              {!free && price ? <p className="mt-1 text-xs text-muted">{L('कुल भुगतान, टैक्स सहित', 'Total you pay, taxes included')}</p> : null}
              <ul className="my-4 list-disc space-y-1.5 pl-5 text-sm text-ink">{planIncludes(p, exams.length > 0, hi).map((x) => <li key={x}>{x}</li>)}</ul>
              <div className="mt-auto">
                {free ? (loggedIn ? null : <Link href={`/${locale}/signup`} className="flex min-h-[44px] items-center justify-center rounded-lg border border-line text-sm font-extrabold text-navy-900">{L('मुफ़्त शुरू करें', 'Start free')}</Link>)
                  : !price || onFamily ? null
                  : loggedIn ? <Button type="button" onClick={() => pick(p)} className="w-full">{isMine && mine?.months ? L('और समय जोड़ें', 'Add more time') : L('यह प्लान लें', 'Choose this plan')}</Button>
                  : <Link href={`/${locale}/login?next=${encodeURIComponent(buyHref)}`} className="flex min-h-[44px] items-center justify-center rounded-lg bg-orange-500 text-sm font-extrabold text-white">{L('यह प्लान लें', 'Choose this plan')}</Link>}
              </div>
            </article>
          );
        })}
      </div>
      <p className="text-sm text-muted">
        {L('एक बार भुगतान करें। जब तक आप ऑटोपे चालू नहीं करते, प्लान अपने आप नहीं बढ़ता। समय खत्म होने के बाद प्लान 3 दिन और खुला रहता है। संस्थानों के कोर्स और अलग से खरीदी चीज़ें प्लान में शामिल नहीं हैं।', 'Pay once. A plan doesn’t renew unless you turn on autopay, and stays open 3 more days after it ends. Courses sold by institutes and single items are separate.')}
      </p>
    </div>
  );
}
