'use client';
import { useState } from 'react';
import { Alert, Button, SiteCard, ConfirmDialog, Toast, formatDate } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { planExtras } from '@/lib/plans';
import { loadRazorpay } from '@/lib/razorpay';
import { AskParentToPay } from '@/components/AskParentToPay';
import type { StudentSubscriptionPlanView, MyStudentSubscriptionView, StudentPlanSubscribeResult } from '@rajyarank/contracts';

function rupees(minor: number) {
  return minor === 0 ? null : `₹${(minor / 100).toLocaleString('en-IN')}`;
}

export default function SelfLearningPlansClient({
  plans,
  initialMine,
  locale,
}: {
  plans: StudentSubscriptionPlanView[];
  initialMine: MyStudentSubscriptionView | null;
  locale: string;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [mine, setMine] = useState(initialMine);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askParent, setAskParent] = useState<{ planId: string; billingCycle: 'MONTHLY' | 'ANNUAL' } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const isActiveOrTrialing = mine && (mine.status === 'ACTIVE' || mine.status === 'TRIALING');

  async function refreshMine() {
    const refreshed = await apiFetch<MyStudentSubscriptionView | null>('/self-learning/plans/mine');
    setMine(refreshed);
  }

  async function subscribe(planId: string, billingCycle: 'MONTHLY' | 'ANNUAL') {
    setBusyKey(`${planId}-${billingCycle}`);
    setError(null);
    try {
      const res = await apiFetch<StudentPlanSubscribeResult>('/self-learning/plans/subscribe', {
        method: 'POST',
        body: JSON.stringify({ planId, billingCycle }),
      });

      if (!res.razorpayKeyId) {
        // The Free plan needs no payment and has already started.
        await refreshMine();
        setToast(L('आपका प्लान अपडेट हो गया है।', 'Your plan has been updated.'));
        return;
      }

      const ok = await loadRazorpay();
      if (!ok || !window.Razorpay) {
        setError(hi ? 'भुगतान विंडो लोड नहीं हो सकी।' : 'Could not load the payment window.');
        return;
      }

      const rzp = new window.Razorpay({
        key: res.razorpayKeyId,
        subscription_id: res.subscriptionId,
        name: 'RajyaRank',
        description: L('सेल्फ-लर्निंग प्लान', 'Self-learning plan'),
        ...(res.razorpayCustomerId ? { customer_id: res.razorpayCustomerId } : {}),
        handler: async (resp: { razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            await apiFetch('/self-learning/plans/subscribe/verify', {
              method: 'POST',
              body: JSON.stringify({
                subscriptionId: res.subscriptionId,
                razorpayPaymentId: resp.razorpay_payment_id,
                razorpaySignature: resp.razorpay_signature,
              }),
            });
            // Full navigation, not client state — avoids a stale pre-payment
            // snapshot, same reasoning as BuyButton's post-purchase redirect.
            window.location.reload();
          } catch (e) {
            setError((e as ApiError).message);
          }
        },
      });
      rzp.open();
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'PARENT_PAYMENT_REQUIRED') setAskParent({ planId, billingCycle });
      else setError(err.message);
    } finally {
      setBusyKey(null);
    }
  }

  async function cancel() {
    setConfirmCancel(false);
    setCancelBusy(true);
    setError(null);
    try {
      await apiFetch('/self-learning/plans/cancel', { method: 'POST' });
      await refreshMine();
      setToast(L('आपका प्लान रद्द कर दिया गया है।', 'Your plan has been canceled.'));
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setCancelBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      {mine && isActiveOrTrialing ? (
        <Alert tone={mine.status === 'TRIALING' ? 'info' : 'success'}>
          {L(
            `आप अभी ${hi ? mine.planNameHi : mine.planNameEn} प्लान पर हैं${mine.status === 'TRIALING' ? ' (ट्रायल)' : ''}${mine.currentPeriodEnd ? `, ${formatDate(mine.currentPeriodEnd)} तक सक्रिय` : ''}।`,
            `You're currently on the ${mine.planNameEn} plan${mine.status === 'TRIALING' ? ' (trial)' : ''}${mine.currentPeriodEnd ? `, active through ${formatDate(mine.currentPeriodEnd)}` : ''}.`,
          )}
        </Alert>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr))]">
        {plans.map((p) => {
          const isCurrent = Boolean(mine?.planId === p.id && isActiveOrTrialing);
          const monthly = rupees(p.priceMonthlyMinor);
          return (
            <SiteCard key={p.id} className={`flex flex-col ${isCurrent ? 'border-site-saffron ring-1 ring-site-saffron/20' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-base font-bold text-site-ink">{hi ? p.nameHi : p.nameEn}</h2>
                {isCurrent ? (
                  <span className="rounded-full bg-site-mint px-2 py-0.5 text-xs font-extrabold text-site-mint-ink">{L('मौजूदा', 'Current')}</span>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-site-body">
                {p.dailyTutorQuestionCap == null
                  ? L('असीमित रोज़ाना ट्यूटर सवाल', 'Unlimited daily tutor questions')
                  : L(`रोज़ाना ${p.dailyTutorQuestionCap} ट्यूटर सवाल`, `${p.dailyTutorQuestionCap} tutor questions/day`)}
                {planExtras(p, hi).map((x) => ` · ${x}`)}
                {p.maxChildren ? L(` · ${p.maxChildren} बच्चों तक`, ` · up to ${p.maxChildren} children`) : ''}
                {p.trialDays ? L(` · ${p.trialDays} दिन का मुफ़्त ट्रायल`, ` · ${p.trialDays}-day free trial`) : ''}
              </p>
              <div className="mt-3 flex items-end gap-2">
                <span className="text-xl font-black text-site-ink">{monthly ?? L('नि:शुल्क', 'Free')}</span>
                {monthly ? <span className="pb-0.5 text-xs text-site-body">/{L('माह', 'mo')}</span> : null}
              </div>
              <div className="mt-auto grid gap-2 pt-3">
                <Button
                  type="button"
                  variant={monthly ? 'secondary' : 'primary'}
                  disabled={isCurrent}
                  loading={busyKey === `${p.id}-MONTHLY`}
                  onClick={() => void subscribe(p.id, 'MONTHLY')}
                  className="w-full"
                >
                  {isCurrent ? L('सक्रिय', 'Active') : monthly ? L('मासिक लें', 'Subscribe monthly') : L('चुनें', 'Choose')}
                </Button>
                {p.priceAnnualMinor != null && p.priceMonthlyMinor > 0 ? (
                  <Button
                    type="button"
                    disabled={isCurrent}
                    loading={busyKey === `${p.id}-ANNUAL`}
                    onClick={() => void subscribe(p.id, 'ANNUAL')}
                    className="w-full"
                  >
                    <span className="-mx-3 whitespace-nowrap text-[13px]">{L('वार्षिक लें', 'Subscribe annually')} · {rupees(p.priceAnnualMinor)}</span>
                  </Button>
                ) : null}
                {askParent?.planId === p.id ? <AskParentToPay key={askParent.billingCycle} item={askParent} locale={locale} /> : null}
              </div>
            </SiteCard>
          );
        })}
      </div>

      {mine && isActiveOrTrialing && mine.planCode !== 'FREE' ? (
        <Button type="button" variant="secondary" loading={cancelBusy} onClick={() => setConfirmCancel(true)} className="w-full sm:w-fit">
          {L('प्लान रद्द करें', 'Cancel plan')}
        </Button>
      ) : null}

      <ConfirmDialog
        open={confirmCancel}
        title={L('प्लान रद्द करें?', 'Cancel plan?')}
        message={L('आपका प्लान तुरंत रद्द हो जाएगा। आप कभी भी दोबारा सब्सक्राइब कर सकते हैं।', 'Your plan will be canceled immediately. You can resubscribe any time.')}
        confirmLabel={L('हाँ, रद्द करें', 'Yes, cancel')}
        cancelLabel={L('रखें', 'Keep it')}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => void cancel()}
      />
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}
