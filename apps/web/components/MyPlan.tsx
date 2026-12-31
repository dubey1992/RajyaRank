'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Alert, ConfirmDialog } from '@rajyarank/ui';
import type { AutopayCheckout, MyStudentSubscriptionView, PlanAccessView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { loadRazorpay, type RazorpayResult } from '@/lib/razorpay';
import { monthsLabel, myPlanName, planDate, planEndsSoon, planIsOpen, rupees } from '@/lib/plans';

/** The student's plan in a few lines: what it is, until when, and whether
 *  anything will be charged by itself. Without a paid plan it shows the free
 *  days. `access` is missing while the one-plan switch is off. */
export function MyPlan({ mine, access, locale }: { mine: MyStudentSubscriptionView | null; access?: PlanAccessView | null; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [asking, setAsking] = useState<'on' | 'off' | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const offer = mine?.autopayOffer ?? null;

  async function autopayOff() {
    setAsking(null);
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/self-learning/plans/cancel', { method: 'POST' });
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  /** Razorpay asks the student to approve it. Nothing changes until they do. */
  async function autopayOn() {
    setAsking(null);
    setBusy(true);
    setError(null);
    try {
      const made = await apiFetch<AutopayCheckout>('/self-learning/plans/autopay', { method: 'POST' });
      if (!(await loadRazorpay()) || !window.Razorpay) return setError(L('Razorpay की विंडो नहीं खुली। थोड़ी देर बाद फिर कोशिश करें।', 'Razorpay’s window didn’t open. Try again in a moment.'));
      new window.Razorpay({
        key: made.razorpayKeyId,
        subscription_id: made.providerId,
        ...(made.razorpayCustomerId ? { customer_id: made.razorpayCustomerId } : {}),
        name: 'RajyaRank',
        description: L('ऑटोपे', 'Autopay'),
        handler: (r: RazorpayResult) => {
          apiFetch('/self-learning/plans/subscribe/verify', { method: 'POST', body: JSON.stringify({ subscriptionId: made.providerId, razorpayPaymentId: r.razorpay_payment_id, razorpaySignature: r.razorpay_signature }) })
            .then(() => router.refresh())
            // Razorpay also tells our server itself.
            .catch(() => setWaiting(true));
        },
      }).open();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const title = 'text-base font-black text-navy-950';
  if (access?.state === 'FREE') {
    return (
      <div className="grid gap-2">
        <p className={title}>{access.endsAt ? L('मुफ़्त दिन', 'Free days') : L('मुफ़्त', 'Free')}</p>
        {access.endsAt ? (
          planEndsSoon(access)
            ? <Alert tone="warning">{L(`आपके मुफ़्त दिन ${planDate(access.endsAt, true)} को पूरे होंगे। अभी प्लान लेने पर बचे हुए मुफ़्त दिन कम नहीं होंगे।`, `Your free days end on ${planDate(access.endsAt, false)}. If you choose a plan now, you keep the days you have left.`)}</Alert>
            : <p className="text-sm text-ink">{L(`${planDate(access.endsAt, true)} तक। उसके बाद पाठ, टेस्ट और ट्यूटर के लिए प्लान चाहिए। अपने आप कोई पैसा नहीं कटेगा।`, `Until ${planDate(access.endsAt, false)}. After that, lessons, tests and the tutor need a plan. Nothing is charged by itself.`)}</p>
        ) : null}
      </div>
    );
  }
  if (access?.paused) {
    return (
      <div className="grid gap-2">
        <p className={title}>{access.state === 'ENDED' ? L(`${mine ? `${myPlanName(mine, true)} प्लान` : 'आपका प्लान'} खत्म हो गया`, `${mine ? `${myPlanName(mine, false)} plan` : 'Your plan'} has ended`) : L('मुफ़्त दिन पूरे हो गए', 'Free days have ended')}</p>
        <Alert tone="warning">{L('पाठ, टेस्ट और ट्यूटर रुक गए हैं। आगे पढ़ने के लिए प्लान चुनें। आपका पुराना काम सुरक्षित है।', 'Lessons, tests and the tutor are paused. Choose a plan to carry on. Your earlier work is safe.')}</Alert>
      </div>
    );
  }

  if (!mine) return <p className="text-sm text-muted">{L('अभी कोई प्लान नहीं।', 'No plan yet.')}</p>;
  const name = myPlanName(mine, hi);
  // Another child's Family plan: someone else pays for it.
  const member = Boolean(mine.family && !mine.family.holder && !mine.family.afterOwn);
  const theyRenew = L('इसे वही बढ़ा सकते हैं जिन्होंने इसका भुगतान किया है।', 'The person who pays for it can renew it.');
  const until = mine.currentPeriodEnd ? planDate(mine.currentPeriodEnd, hi) : null;
  if (!planIsOpen(mine)) {
    return <p className="text-sm text-muted">{until && mine.status !== 'CANCELED' ? L(`आपका ${name} प्लान ${until} को खत्म हो गया।`, `Your ${name} plan ended on ${until}.`) : L('अभी कोई प्लान नहीं।', 'No plan yet.')}</p>;
  }
  return (
    <div className="grid gap-2">
      <p className="text-base font-black text-navy-950">
        {name}
        {mine.status === 'TRIALING' ? <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-extrabold text-success">{L('ट्रायल', 'Trial')}</span> : null}
      </p>
      {mine.graceEndsAt ? (
        <Alert tone="warning">{L(`प्लान ${until} को खत्म हो गया। यह ${planDate(mine.graceEndsAt, true)} तक खुला रहेगा। ${member ? theyRenew : 'जारी रखने के लिए अभी भुगतान करें।'}`, `Your plan ended on ${until}. It stays open until ${planDate(mine.graceEndsAt, false)}. ${member ? theyRenew : 'Pay now to keep going.'}`)}</Alert>
      ) : access && planEndsSoon(access) ? (
        <Alert tone="warning">{L(`प्लान ${until} को खत्म होगा। ${member ? theyRenew : 'जारी रखने के लिए और समय जोड़ें। बचे हुए दिन कम नहीं होंगे।'}`, `Your plan ends on ${until}. ${member ? theyRenew : 'Add more time to keep going. You keep the days you have left.'}`)}</Alert>
      ) : until ? (
        <p className="text-sm text-ink">{mine.autopay ? L(`${until} को अपने आप बढ़ेगा।`, `Renews by itself on ${until}.`) : L(`${until} तक चलेगा। अपने आप कोई पैसा नहीं कटेगा।`, `Runs until ${until}. Nothing is charged by itself.`)}</p>
      ) : null}
      {mine.family ? <FamilyLines family={mine.family} locale={locale} /> : null}
      {mine.next ? <p className="text-sm text-ink">{L(`अगला प्लान: ${mine.next.planNameHi}, ${monthsLabel(mine.next.months, true)}, ${planDate(mine.next.startsAt, true)} से। भुगतान हो चुका है।`, `Next plan: ${mine.next.planNameEn}, ${monthsLabel(mine.next.months, false)}, from ${planDate(mine.next.startsAt, false)}. Already paid.`)}</p> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {waiting ? <Alert tone="info">{L('मंज़ूरी मिल गई। ऑटोपे चालू होने में कुछ मिनट लग सकते हैं।', 'Approved. Autopay may take a few minutes to turn on.')}</Alert> : offer && !mine.autopay ? (
        <button type="button" disabled={busy} onClick={() => setAsking('on')} className="min-h-[44px] w-fit rounded-lg border border-line px-4 text-xs font-extrabold text-navy-900 hover:bg-surface-soft disabled:opacity-50">{L('ऑटोपे चालू करें', 'Turn autopay on')}</button>
      ) : null}
      {offer ? (
        <ConfirmDialog
          open={asking === 'on'}
          title={L('ऑटोपे चालू करें?', 'Turn autopay on?')}
          message={L(
            `${planDate(offer.firstChargeAt, true)} से हर ${offer.months === 12 ? 'साल' : 'महीने'} ${rupees(offer.amountMinor)} अपने आप कटेंगे, जब तक आप बंद न करें। आज प्लान का कोई पैसा नहीं कटेगा। Razorpay जाँच के लिए छोटी रकम लेकर लौटा सकता है।`,
            `${rupees(offer.amountMinor)} is taken every ${offer.months === 12 ? 'year' : 'month'} from ${planDate(offer.firstChargeAt, false)}, until you turn it off. You don’t pay for the plan today. Razorpay may take a small amount to check your payment method and return it.`,
          )}
          confirmLabel={L('चालू करें', 'Turn on')}
          cancelLabel={L('अभी नहीं', 'Not now')}
          onCancel={() => setAsking(null)}
          onConfirm={() => void autopayOn()}
        />
      ) : null}
      {mine.autopay ? <button type="button" disabled={busy} onClick={() => setAsking('off')} className="w-fit py-1 text-xs font-extrabold text-teal-600 hover:underline disabled:opacity-50">{L('ऑटोपे बंद करें', 'Turn autopay off')}</button> : null}
      <ConfirmDialog
        open={asking === 'off'}
        title={L('ऑटोपे बंद करें?', 'Turn autopay off?')}
        message={L(`प्लान ${until ?? ''} तक चलता रहेगा। उसके बाद अपने आप कोई पैसा नहीं कटेगा।`, `Your plan keeps running until ${until ?? 'its end'}. Nothing is charged by itself after that.`)}
        confirmLabel={L('बंद करें', 'Turn off')}
        cancelLabel={L('चालू रखें', 'Keep it on')}
        onCancel={() => setAsking(null)}
        onConfirm={() => void autopayOff()}
      />
    </div>
  );
}

/** Only numbers: children never see who else is on the plan. */
function FamilyLines({ family: f, locale }: { family: NonNullable<MyStudentSubscriptionView['family']>; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  if (f.afterOwn) return <p className="text-sm text-ink">{L(`इसके बाद आपका परिवार प्लान शुरू होगा${f.endsAt ? `, ${planDate(f.endsAt, true)} तक` : ''}।`, `After this, your Family plan takes over${f.endsAt ? `, until ${planDate(f.endsAt, false)}` : ''}.`)}</p>;
  return (
    <div className="text-sm text-ink">
      <p>{L(`इस प्लान पर ${f.max} में से ${f.children} ${f.children === 1 ? 'बच्चा है' : 'बच्चे हैं'}। आपके सवाल और आपका काम सिर्फ़ आपका है।`, `${f.children} of ${f.max} children ${f.children === 1 ? 'is' : 'are'} on this plan. Your questions and your work are only yours.`)}</p>
      {f.holder ? <p>{L('बच्चों को जोड़ना या हटाना हो, तो भुगतान करने वाले ', 'To add or remove a child, the person who paid opens ')}<Link href={`/${locale}/my-family`} className="font-bold text-teal-600 underline">{L('मेरा परिवार', 'My family')}</Link>{L(' पेज खोलें।', '.')}</p> : null}
    </div>
  );
}
