'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, ConfirmDialog, formatDate } from '@rajyarank/ui';
import type { MyStudentSubscriptionView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { monthsLabel, myPlanName, planIsOpen } from '@/lib/plans';

/** The student's plan in a few lines: what it is, until when, and whether
 *  anything will be charged by itself. */
export function MyPlan({ mine, locale }: { mine: MyStudentSubscriptionView | null; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function autopayOff() {
    setAsking(false);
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

  if (!mine) return <p className="text-sm text-muted">{L('अभी कोई प्लान नहीं।', 'No plan yet.')}</p>;
  const name = myPlanName(mine, hi);
  const until = mine.currentPeriodEnd ? formatDate(mine.currentPeriodEnd) : null;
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
        <Alert tone="warning">{L(`प्लान ${until} को खत्म हो गया। यह ${formatDate(mine.graceEndsAt)} तक खुला रहेगा। जारी रखने के लिए अभी भुगतान करें।`, `Your plan ended on ${until}. It stays open until ${formatDate(mine.graceEndsAt)}. Pay now to keep going.`)}</Alert>
      ) : until ? (
        <p className="text-sm text-ink">{mine.autopay ? L(`${until} को अपने आप बढ़ेगा।`, `Renews by itself on ${until}.`) : L(`${until} तक चलेगा। अपने आप कोई पैसा नहीं कटेगा।`, `Runs until ${until}. Nothing is charged by itself.`)}</p>
      ) : null}
      {mine.next ? <p className="text-sm text-ink">{L(`अगला प्लान: ${mine.next.planNameHi}, ${monthsLabel(mine.next.months, true)}, ${formatDate(mine.next.startsAt)} से। भुगतान हो चुका है।`, `Next plan: ${mine.next.planNameEn}, ${monthsLabel(mine.next.months, false)}, from ${formatDate(mine.next.startsAt)}. Already paid.`)}</p> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {mine.autopay ? <button type="button" disabled={busy} onClick={() => setAsking(true)} className="w-fit py-1 text-xs font-extrabold text-teal-600 hover:underline disabled:opacity-50">{L('ऑटोपे बंद करें', 'Turn autopay off')}</button> : null}
      <ConfirmDialog
        open={asking}
        title={L('ऑटोपे बंद करें?', 'Turn autopay off?')}
        message={L(`प्लान ${until ?? ''} तक चलता रहेगा। उसके बाद अपने आप कोई पैसा नहीं कटेगा।`, `Your plan keeps running until ${until ?? 'its end'}. Nothing is charged by itself after that.`)}
        confirmLabel={L('बंद करें', 'Turn off')}
        cancelLabel={L('चालू रखें', 'Keep it on')}
        onCancel={() => setAsking(false)}
        onConfirm={() => void autopayOff()}
      />
    </div>
  );
}
