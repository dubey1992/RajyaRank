'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, formatDate } from '@rajyarank/ui';
import type { AskParentToPay as Item, ParentPaymentRequestView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { ParentConsentForm } from './ParentConsentForm';

const matches = (r: ParentPaymentRequestView, item: Item) =>
  'months' in item ? r.planId === item.planId && r.months === item.months && r.examId === (item.examId ?? null) && r.subject === (item.subject ?? null)
  : 'planId' in item ? r.planId === item.planId && r.billingCycle === item.billingCycle : r.productId === item.productId;

/** Shown to a student under 18 in place of the payment window (SS-02). */
export function AskParentToPay({ item, locale }: { item: Item; locale: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [sent, setSent] = useState<ParentPaymentRequestView | null>(null);
  const [needsEmail, setNeedsEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // They may have asked for this same thing earlier. Once is enough: the item
  // doesn't change while this is on screen.
  useEffect(() => {
    apiFetch<ParentPaymentRequestView[]>('/student/parent-payments')
      .then((all) => setSent((now) => now ?? all.find((r) => matches(r, item)) ?? null))
      .catch(() => {});
  }, []);

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      setSent(await apiFetch<ParentPaymentRequestView>('/student/parent-payments', { method: 'POST', body: JSON.stringify(item) }));
      setNeedsEmail(false);
    } catch (e) {
      const err = e as ApiError;
      if (err.code === 'PARENT_CONSENT_REQUIRED') setNeedsEmail(true);
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-line bg-surface-soft p-4 text-left">
      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
      {sent ? (
        <>
          <p className="text-sm font-extrabold text-navy-950">{L('अभिभावक के भुगतान का इंतज़ार है', 'Waiting for your parent')}</p>
          <p className="mt-1 break-words text-xs text-muted">
            {L(`हमने ${sent.sentTo} पर भुगतान का लिंक भेजा है। यह ${formatDate(sent.expiresAt)} तक चलेगा।`, `We emailed a payment link to ${sent.sentTo}. It works until ${formatDate(sent.expiresAt)}.`)}
          </p>
          <button type="button" disabled={busy} onClick={() => void ask()} className="mt-3 text-xs font-extrabold text-teal-600 hover:underline disabled:opacity-50">
            {L('नया लिंक भेजें', 'Send a new link')}
          </button>
        </>
      ) : needsEmail ? (
        <>
          <p className="mb-3 text-sm text-ink">{L('पहले अभिभावक का ईमेल पक्का करें। हम वहाँ एक कोड भेजेंगे, फिर भुगतान का लिंक।', 'First, confirm your parent’s email. We’ll send a code there, then the payment link.')}</p>
          <ParentConsentForm locale={hi ? 'hi' : 'en'} onVerified={ask} />
        </>
      ) : (
        <>
          <p className="mb-3 text-sm text-ink">{L('आपकी उम्र 18 साल से कम है, इसलिए भुगतान अभिभावक करेंगे। हम उन्हें ईमेल पर लिंक भेजेंगे।', 'You’re under 18, so a parent needs to pay. We’ll email them a link.')}</p>
          <Button type="button" loading={busy} onClick={() => void ask()} className="w-full">{L('अभिभावक से भुगतान कराएँ', 'Ask my parent to pay')}</Button>
        </>
      )}
    </div>
  );
}
