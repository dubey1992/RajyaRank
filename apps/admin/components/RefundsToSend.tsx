'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Toast, formatDate } from '@rajyarank/ui';
import type { PendingRefundView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

/** Approved refunds whose money has not been sent yet. RajyaRank sends it by
 *  hand in Razorpay; saving the refund id here tells the student and clears the row. */
export function RefundsToSend({ refunds, locale }: { refunds: PendingRefundView[]; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const router = useRouter();
  const [ids, setIds] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const total = refunds.reduce((sum, r) => sum + r.amountMinor, 0);
  const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN')}`;

  async function save(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/admin/refunds/${id}/paid`, { method: 'POST', body: JSON.stringify({ providerRefundId: ids[id]?.trim() }) });
      setToast(L('सहेजा गया। छात्र को बता दिया गया है।', 'Saved. The student has been told.'));
      router.refresh();
    } catch (e) {
      const err = e as ApiError;
      setError({ id, text: err.fieldErrors?.length ? L('Razorpay रिफ़ंड आईडी डालें। यह rfnd_ से शुरू होती है।', 'Enter the Razorpay refund id. It starts with rfnd_.') : err.message });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="rounded-lg border border-line bg-white p-5" aria-labelledby="refunds-to-send">
      <h2 id="refunds-to-send" className="text-lg font-extrabold text-navy-900">
        {L('स्वीकृत, पैसा भेजना बाकी', 'Approved, money still to send')} ({refunds.length}{refunds.length ? ` · ${rupees(total)}` : ''})
      </h2>
      <p className="mb-3 mt-1 text-xs text-muted">
        {L('RajyaRank अपने आप पैसा नहीं भेजता। Razorpay में भुगतान खोलें, धनवापसी करें, फिर रिफ़ंड आईडी यहाँ सहेजें।', 'RajyaRank does not send the money by itself. Open the payment in Razorpay, refund it there, then save the refund id here.')}
      </p>
      {refunds.length === 0 ? (
        <p className="text-sm text-muted">{L('भेजने के लिए कोई धनवापसी नहीं।', 'No refunds to send.')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">{L('छात्र', 'Student')}</th>
                <th className="px-3 py-2">{L('उत्पाद', 'Product')}</th>
                <th className="px-3 py-2">{L('राशि', 'Amount')}</th>
                <th className="px-3 py-2">{L('Razorpay भुगतान', 'Razorpay payment')}</th>
                <th className="px-3 py-2">{L('अनुरोध की तारीख', 'Asked on')}</th>
                <th className="px-3 py-2">{L('रिफ़ंड आईडी', 'Refund id')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {refunds.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-bold text-ink">{r.buyer}{r.orgName ? <span className="block text-xs font-normal text-muted">{r.orgName}</span> : null}</td>
                  <td className="px-3 py-2">{r.productTitle}</td>
                  <td className="px-3 py-2 font-bold">{rupees(r.amountMinor)}</td>
                  <td className="select-all px-3 py-2 font-mono text-xs">{r.providerPaymentId ?? '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-muted">{formatDate(r.createdAt)}</td>
                  <td className="px-3 py-2">
                    <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void save(r.id); }}>
                      <input
                        required
                        value={ids[r.id] ?? ''}
                        onChange={(e) => setIds((all) => ({ ...all, [r.id]: e.target.value }))}
                        placeholder="rfnd_…"
                        aria-label={L(`${r.buyer} की Razorpay रिफ़ंड आईडी`, `Razorpay refund id for ${r.buyer}`)}
                        className="w-48 rounded-md border border-line px-2 py-1 font-mono text-xs"
                      />
                      <button type="submit" disabled={busyId === r.id} className="whitespace-nowrap rounded-md bg-teal-600 px-2 py-1 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-50">
                        {L('पैसा भेज दिया', 'Mark as sent')}
                      </button>
                    </form>
                    {error?.id === r.id ? <p role="alert" className="mt-1 text-xs font-bold text-danger">{error.text}</p> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </section>
  );
}
