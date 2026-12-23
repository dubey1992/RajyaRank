'use client';
import { useState } from 'react';
import { Alert, Button, Field, Toast } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form';
import type { AiCreditPackView } from '@rajyarank/contracts';

function rupees(minor: number) {
  return `₹${(minor / 100).toLocaleString('en-IN')}`;
}

/** Super Admin's AI-credit top-up pack catalog (Manage Plans → AI Credits
 *  tab) — previously only settable via prisma/seed.ts's seedAiCreditPacks().
 *  Mirrors SubscriptionPlansManager's create/toggle pattern, plus an inline
 *  price/credit-amount edit (seed data never needed editing after creation;
 *  a real pricing catalog does). */
export function AiCreditPacksManager({ initial, locale }: { initial: AiCreditPackView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState<AiCreditPackView[]>(initial);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'error'>('success');
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Record<string, { priceRupees: string; credits: string }>>({});

  const [titleHi, setTitleHi] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [price, setPrice] = useState('');
  const [credits, setCredits] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function startEdit(row: AiCreditPackView) {
    setEditing((e) => ({ ...e, [row.id]: { priceRupees: String(row.priceMinor / 100), credits: String(row.aiCreditAmount) } }));
  }

  async function saveEdit(row: AiCreditPackView) {
    const draft = editing[row.id];
    if (!draft) return;
    setRowBusy(row.id);
    try {
      const updated = await apiFetch<AiCreditPackView>(`/admin/ai-credits/packs/${row.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ priceMinor: Math.round(Number(draft.priceRupees) * 100), aiCreditAmount: Number(draft.credits) }),
      });
      setRows((r) => r.map((x) => (x.id === row.id ? updated : x)));
      setEditing((e) => {
        const next = { ...e };
        delete next[row.id];
        return next;
      });
      setToastTone('success');
      setToast(L('अपडेट किया गया।', 'Updated.'));
    } catch (e) {
      setToastTone('error');
      setToast((e as ApiError).message);
    } finally {
      setRowBusy(null);
    }
  }

  async function togglePackActive(row: AiCreditPackView) {
    setRowBusy(row.id);
    try {
      await apiFetch(`/admin/ai-credits/packs/${row.id}`, { method: 'PATCH', body: JSON.stringify({ active: !row.active }) });
      setRows((r) => r.map((x) => (x.id === row.id ? { ...x, active: !x.active } : x)));
    } catch (e) {
      setToastTone('error');
      setToast((e as ApiError).message);
    } finally {
      setRowBusy(null);
    }
  }

  async function create() {
    const errs: Record<string, string> = {};
    if (!titleHi.trim()) errs.titleHi = L('हिन्दी शीर्षक दर्ज करें।', 'Enter the Hindi title.');
    if (!titleEn.trim()) errs.titleEn = L('English शीर्षक दर्ज करें।', 'Enter the English title.');
    if (!price || Number(price) <= 0) errs.price = L('मूल्य दर्ज करें।', 'Enter a price.');
    if (!credits || Number(credits) <= 0) errs.credits = L('क्रेडिट संख्या दर्ज करें।', 'Enter a credit amount.');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const created = await apiFetch<AiCreditPackView>('/admin/ai-credits/packs', {
        method: 'POST',
        body: JSON.stringify({ titleHi: titleHi.trim(), titleEn: titleEn.trim(), priceMinor: Math.round(Number(price) * 100), aiCreditAmount: Number(credits) }),
      });
      setRows((r) => [...r, created]);
      setTitleHi(''); setTitleEn(''); setPrice(''); setCredits(''); setErrors({});
      setToastTone('success');
      setToast(L('पैक बनाया गया।', 'Pack created.'));
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  const mini = 'rounded-md border border-line px-2 py-1 text-xs font-bold hover:bg-surface-soft disabled:opacity-50';

  return (
    <section className="rounded-lg border border-line bg-white p-5">
      <h2 className="mb-3 text-lg font-extrabold text-navy-900">{L('एआई क्रेडिट टॉप-अप पैक', 'AI-credit top-up packs')} ({rows.length})</h2>
      {rows.length === 0 ? (
        <p className="mb-4 text-sm text-muted">{L('अभी कोई पैक नहीं।', 'No packs yet.')}</p>
      ) : (
        <div className="mb-4 overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">{L('पैक', 'Pack')}</th>
                <th className="px-3 py-2">{L('मूल्य', 'Price')}</th>
                <th className="px-3 py-2">{L('क्रेडिट', 'Credits')}</th>
                <th className="px-3 py-2">{L('स्थिति', 'Status')}</th>
                <th className="px-3 py-2 text-right">{L('कार्रवाई', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((p) => {
                const draft = editing[p.id];
                return (
                  <tr key={p.id}>
                    <td className="px-3 py-2 font-bold text-ink">{hi ? p.titleHi : p.titleEn}</td>
                    <td className="px-3 py-2">
                      {draft ? (
                        <input
                          className="w-24 rounded border border-line px-2 py-1"
                          inputMode="numeric"
                          value={draft.priceRupees}
                          onChange={(e) => setEditing((s) => ({ ...s, [p.id]: { ...draft, priceRupees: e.target.value.replace(/[^\d.]/g, '') } }))}
                        />
                      ) : (
                        rupees(p.priceMinor)
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {draft ? (
                        <input
                          className="w-24 rounded border border-line px-2 py-1"
                          inputMode="numeric"
                          value={draft.credits}
                          onChange={(e) => setEditing((s) => ({ ...s, [p.id]: { ...draft, credits: e.target.value.replace(/\D/g, '') } }))}
                        />
                      ) : (
                        p.aiCreditAmount.toLocaleString('en-IN')
                      )}
                    </td>
                    <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${p.active ? 'bg-teal-100 text-success' : 'bg-orange-100 text-danger'}`}>{p.active ? L('सक्रिय', 'Active') : L('निष्क्रिय', 'Inactive')}</span></td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex justify-end gap-2">
                        {draft ? (
                          <button type="button" disabled={rowBusy === p.id} className={mini} onClick={() => void saveEdit(p)}>{L('सहेजें', 'Save')}</button>
                        ) : (
                          <button type="button" disabled={rowBusy === p.id} className={mini} onClick={() => startEdit(p)}>{L('संपादित करें', 'Edit')}</button>
                        )}
                        <button type="button" disabled={rowBusy === p.id} className={mini} onClick={() => void togglePackActive(p)}>
                          {p.active ? L('निष्क्रिय करें', 'Deactivate') : L('सक्रिय करें', 'Activate')}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="mb-2 text-sm font-extrabold text-navy-900">{L('नया पैक', 'New pack')}</h3>
      {errors._form ? <div className="mb-3"><Alert tone="error">{errors._form}</Alert></div> : null}
      <form noValidate onSubmit={(e) => { e.preventDefault(); void create(); }} className="grid gap-3 sm:grid-cols-4">
        <Field label={L('शीर्षक (हिन्दी)', 'Title (Hindi)')} name="titleHi" value={titleHi} error={errors.titleHi} onChange={(e) => setTitleHi(e.target.value)} />
        <Field label={L('शीर्षक (English)', 'Title (English)')} name="titleEn" value={titleEn} error={errors.titleEn} onChange={(e) => setTitleEn(e.target.value)} />
        <Field label={L('मूल्य (₹)', 'Price (₹)')} name="price" inputMode="numeric" value={price} error={errors.price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ''))} />
        <Field label={L('क्रेडिट', 'Credits')} name="credits" inputMode="numeric" value={credits} error={errors.credits} onChange={(e) => setCredits(e.target.value.replace(/\D/g, ''))} />
        <div className="sm:col-span-4">
          <Button type="submit" loading={busy} className="w-full">{L('पैक बनाएँ', 'Create pack')}</Button>
        </div>
      </form>
      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </section>
  );
}
