'use client';
import { useState } from 'react';
import { Alert, Button, Toast } from '@rajyarank/ui';
import { apiFetch, apiDownload, type ApiError } from '@/lib/api';
import type { AiCreditsBalanceView, AiCreditsUsageView, ProductView, AiCreditPurchaseView } from '@rajyarank/contracts';

// Razorpay's checkout.js attaches a global constructor — same declaration
// and loader as BillingSelfServe.tsx (this is a separate client bundle, so
// it can't just import that file's copy).
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpay(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

function rupees(minor: number) {
  return `₹${(minor / 100).toLocaleString('en-IN')}`;
}

interface TopUpOrderResult {
  orderId: string;
  providerOrderId: string | null;
  amountMinor: number;
  currency: string;
  razorpayKeyId: string;
  productTitle: string;
  razorpayCustomerId?: string | null;
}

/** Inst-AI-Credits admin page (Phase 11) — balance, usage-by-action/
 *  usage-by-batch breakdowns, top-up pack purchase, auto-top-up and "pause
 *  the AI coach" toggles. Purchase flow mirrors BillingSelfServe.tsx's
 *  Razorpay Checkout pattern, against the dedicated academic/ai-credits/
 *  top-up endpoint (see PaymentsService.createTopUpOrder's own doc comment
 *  on why it's separate from the student /orders flow) — confirmation
 *  reuses the same kind-agnostic /payments/razorpay/verify the student
 *  checkout flow already calls. */
export function AiCreditsPanel({
  initialBalance,
  initialUsage,
  topUpPacks,
  purchases,
  topUpsPaused,
  locale,
}: {
  initialBalance: AiCreditsBalanceView;
  initialUsage: AiCreditsUsageView;
  topUpPacks: ProductView[];
  purchases: AiCreditPurchaseView[];
  topUpsPaused: boolean;
  locale: 'hi' | 'en';
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [balance, setBalance] = useState(initialBalance);
  const [usage] = useState(initialUsage);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [dailyLimitInput, setDailyLimitInput] = useState(String(initialBalance.studentDailyTutorLimit));
  const [savingDailyLimit, setSavingDailyLimit] = useState(false);

  async function downloadInvoice(purchase: AiCreditPurchaseView) {
    setDownloadingId(purchase.id);
    try {
      await apiDownload(`/academic/ai-credits/purchases/${purchase.id}/receipt`, `receipt-${purchase.id.slice(0, 8)}.pdf`);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setDownloadingId(null);
    }
  }

  async function refreshBalance() {
    const refreshed = await apiFetch<AiCreditsBalanceView>('/academic/ai-credits');
    setBalance(refreshed);
  }

  async function togglePaused() {
    setToggling(true);
    setError(null);
    try {
      await apiFetch('/academic/ai-credits/pause', { method: 'POST', body: JSON.stringify({ paused: !balance.assistantPaused }) });
      await refreshBalance();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setToggling(false);
    }
  }

  async function saveDailyLimit() {
    const limit = Number(dailyLimitInput);
    if (!Number.isInteger(limit) || limit < 1) {
      setError(L('सीमा 1 या उससे अधिक की पूर्ण संख्या होनी चाहिए।', 'The limit must be a whole number of 1 or more.'));
      return;
    }
    setSavingDailyLimit(true);
    setError(null);
    try {
      await apiFetch('/academic/ai-credits/student-daily-limit', { method: 'POST', body: JSON.stringify({ limit }) });
      await refreshBalance();
      setToast(L('सीमा सहेज दी गई।', 'Limit saved.'));
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setSavingDailyLimit(false);
    }
  }

  async function buyPack(pack: ProductView) {
    setBusyKey(pack.id);
    setError(null);
    try {
      const res = await apiFetch<TopUpOrderResult>('/academic/ai-credits/top-up', { method: 'POST', body: JSON.stringify({ productId: pack.id }) });
      const ok = await loadRazorpay();
      if (!ok || !window.Razorpay) {
        setError(hi ? 'भुगतान विंडो लोड नहीं हो सकी।' : 'Could not load the payment window.');
        return;
      }
      const rzp = new window.Razorpay({
        key: res.razorpayKeyId,
        order_id: res.providerOrderId,
        amount: res.amountMinor,
        currency: res.currency,
        name: 'RajyaRank',
        description: res.productTitle,
        ...(res.razorpayCustomerId ? { customer_id: res.razorpayCustomerId } : {}),
        handler: async (resp: { razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            await apiFetch('/payments/razorpay/verify', {
              method: 'POST',
              body: JSON.stringify({ orderId: res.orderId, razorpayPaymentId: resp.razorpay_payment_id, razorpaySignature: resp.razorpay_signature }),
            });
            await refreshBalance();
            setToast(L('क्रेडिट जोड़ दिए गए।', 'Credits added.'));
          } catch (e) {
            setError((e as ApiError).message);
          }
        },
      });
      rzp.open();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="grid gap-4">
      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="rounded-lg border border-line bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted">{L('उपलब्ध एआई क्रेडिट', 'Available AI credits')}</p>
            <p className="text-2xl font-black text-navy-900">{balance.balance.toLocaleString('en-IN')}</p>
          </div>
          <Button type="button" variant={balance.assistantPaused ? 'primary' : 'secondary'} loading={toggling} onClick={() => void togglePaused()}>
            {balance.assistantPaused ? L('एआई सहायक फिर से चालू करें', 'Resume AI assistant') : L('एआई सहायक रोकें', 'Pause AI assistant')}
          </Button>
        </div>
        {balance.assistantPaused ? (
          <p className="mt-2 text-xs text-danger">{L('एआई सहायक अभी आपके स्टाफ़ के लिए रुका हुआ है।', 'The AI assistant is currently paused for your staff.')}</p>
        ) : balance.balance === 0 ? (
          <p className="mt-2 text-xs text-danger">{topUpsPaused ? L('क्रेडिट खत्म हो गए हैं।', 'Credits are used up.') : L('क्रेडिट खत्म हो गए हैं — नीचे से टॉप-अप करें।', 'Credits are exhausted — top up below.')}</p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-4">
          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wide text-muted" htmlFor="student-daily-limit">
              {L('प्रति छात्र प्रतिदिन ट्यूटर सीमा', 'Per-student daily tutor limit')}
            </label>
            <input
              id="student-daily-limit"
              type="number"
              min={1}
              className="w-28 rounded-md border border-line px-3 py-1.5 text-sm"
              value={dailyLimitInput}
              onChange={(e) => setDailyLimitInput(e.target.value)}
            />
          </div>
          <Button type="button" variant="secondary" loading={savingDailyLimit} onClick={() => void saveDailyLimit()}>
            {L('सहेजें', 'Save')}
          </Button>
          <p className="w-full text-xs text-muted">
            {L(
              'आपके संस्थान के छात्र RajyaRank AI ट्यूटर से प्रतिदिन इतने ही संस्थान-भुगतान वाले प्रश्न पूछ सकते हैं; इसके बाद वे अपने निजी प्लान की सीमा पर चले जाते हैं।',
              "Your institute's students get this many institute-paid tutor questions a day; beyond that, they fall back to their own personal plan's limit.",
            )}
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-line bg-white p-5">
        <p className="mb-3 text-sm font-bold text-navy-900">{L('टॉप-अप पैक खरीदें', 'Buy a top-up pack')}</p>
        {topUpsPaused ? (
          <p className="text-sm text-muted">{L('टॉप-अप अभी रुका हुआ है। आपके मौजूदा क्रेडिट काम करते रहेंगे।', 'Top-ups are paused right now. Your existing credits keep working.')}</p>
        ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {topUpPacks.map((pack) => (
            <div key={pack.id} className="rounded-lg border border-line p-4">
              <p className="text-sm font-bold text-navy-900">{hi ? pack.titleHi : pack.titleEn}</p>
              <p className="mt-1 text-lg font-black text-navy-900">{rupees(pack.priceMinor)}</p>
              <Button type="button" className="mt-3 w-full" loading={busyKey === pack.id} onClick={() => void buyPack(pack)}>
                {L('खरीदें', 'Buy')}
              </Button>
            </div>
          ))}
        </div>
        )}
      </div>

      <div className="rounded-lg border border-line bg-white p-5">
        <p className="mb-3 text-sm font-bold text-navy-900">{L('टॉप-अप खरीद और चालान', 'Top-up purchases & invoices')}</p>
        {purchases.length === 0 ? (
          <p className="text-xs text-muted">{L('अभी तक कोई खरीद नहीं।', 'No purchases yet.')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-bold uppercase tracking-wide text-muted">
                <th className="py-1">{L('पैक', 'Pack')}</th>
                <th className="py-1">{L('राशि', 'Amount')}</th>
                <th className="py-1">{L('स्थिति', 'Status')}</th>
                <th className="py-1 text-right">{L('चालान', 'Invoice')}</th>
              </tr>
            </thead>
            <tbody>
              {purchases.map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <td className="py-1">{hi ? p.productTitleHi : p.productTitleEn}</td>
                  <td className="py-1 tabular-nums">{rupees(p.amountMinor)}</td>
                  <td className="py-1">{p.status}</td>
                  <td className="py-1 text-right">
                    {p.status === 'PAID' ? (
                      <button
                        type="button"
                        disabled={downloadingId === p.id}
                        className="rounded-md border border-line px-2 py-1 text-xs font-bold hover:bg-surface-soft disabled:opacity-50"
                        onClick={() => void downloadInvoice(p)}
                      >
                        {downloadingId === p.id ? L('डाउनलोड हो रहा है…', 'Downloading…') : L('PDF', 'PDF')}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="rounded-lg border border-line bg-white p-5">
        <p className="mb-3 text-sm font-bold text-navy-900">{L('पिछले 30 दिनों का उपयोग', 'Usage — last 30 days')}</p>
        {usage.byAction.length === 0 ? (
          <p className="text-xs text-muted">{L('अभी तक कोई उपयोग दर्ज नहीं हुआ।', 'No usage recorded yet.')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-bold uppercase tracking-wide text-muted">
                <th className="py-1">{L('कार्य', 'Action')}</th>
                <th className="py-1 text-right">{L('क्रेडिट', 'Credits')}</th>
              </tr>
            </thead>
            <tbody>
              {usage.byAction.map((row) => (
                <tr key={row.action} className="border-t border-line">
                  <td className="py-1">{row.action}</td>
                  <td className="py-1 text-right font-bold tabular-nums">{row.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="rounded-lg border border-line bg-white p-5">
        <p className="mb-3 text-sm font-bold text-navy-900">{L('बैच के अनुसार उपयोग — पिछले 30 दिन', 'Usage by batch — last 30 days')}</p>
        {usage.byBatch.length === 0 ? (
          <p className="text-xs text-muted">{L('अभी तक कोई उपयोग दर्ज नहीं हुआ।', 'No usage recorded yet.')}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-bold uppercase tracking-wide text-muted">
                <th className="py-1">{L('बैच', 'Batch')}</th>
                <th className="py-1 text-right">{L('क्रेडिट', 'Credits')}</th>
              </tr>
            </thead>
            <tbody>
              {usage.byBatch.map((row) => (
                <tr key={row.batchId} className="border-t border-line">
                  <td className="py-1">{hi ? row.nameHi : row.nameEn}</td>
                  <td className="py-1 text-right font-bold tabular-nums">{row.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}
