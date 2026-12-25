'use client';
import { useState } from 'react';
import { Alert, Button, ConfirmDialog, Toast, formatDate } from '@rajyarank/ui';
import { apiFetch, apiDownload, type ApiError } from '@/lib/api';
import { INSTITUTE_TRIAL_DAYS, type OrganizationSubscriptionView, type InstitutionInvoiceView, type SubscriptionPlanView } from '@rajyarank/contracts';

function rupees(minor: number) {
  return `₹${(minor / 100).toLocaleString('en-IN')}`;
}

const STATUS_TONE: Record<string, string> = {
  ACTIVE: 'bg-teal-100 text-success',
  TRIAL: 'bg-blue-100 text-blue-700',
  TRIALING: 'bg-blue-100 text-blue-700',
  PAST_DUE: 'bg-orange-100 text-danger',
  CANCELED: 'bg-line text-muted',
  EXPIRED: 'bg-orange-100 text-danger',
  PAID: 'bg-teal-100 text-success',
  PENDING: 'bg-orange-100 text-orange-700',
  OVERDUE: 'bg-orange-100 text-danger',
  VOID: 'bg-line text-muted',
};

export function InstitutionBillingManager({
  initialSubscriptions,
  initialInvoices,
  plans,
  unsubscribedOrgs,
  locale,
}: {
  initialSubscriptions: OrganizationSubscriptionView[];
  initialInvoices: InstitutionInvoiceView[];
  plans: SubscriptionPlanView[];
  unsubscribedOrgs: { id: string; name: string }[];
  locale: 'hi' | 'en';
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [subscriptions, setSubscriptions] = useState(initialSubscriptions);
  const [invoices] = useState(initialInvoices);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [orgId, setOrgId] = useState('');
  const [planId, setPlanId] = useState(plans[0]?.id ?? '');
  const [cycle, setCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [cancelingOrgId, setCancelingOrgId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<OrganizationSubscriptionView | null>(null);
  const [newEndDates, setNewEndDates] = useState<Record<string, string>>({});
  const [extendingOrgId, setExtendingOrgId] = useState<string | null>(null);
  const [endingOrgId, setEndingOrgId] = useState<string | null>(null);
  const [endTarget, setEndTarget] = useState<OrganizationSubscriptionView | null>(null);
  const [seatOverrideDrafts, setSeatOverrideDrafts] = useState<Record<string, { seatCount: string; reason: string }>>({});
  const [savingSeatOverrideOrgId, setSavingSeatOverrideOrgId] = useState<string | null>(null);
  const [clearingSeatOverrideOrgId, setClearingSeatOverrideOrgId] = useState<string | null>(null);
  const [orgFilter, setOrgFilter] = useState('');
  const filterQuery = orgFilter.trim().toLowerCase();
  const filteredSubscriptions = filterQuery ? subscriptions.filter((s) => s.orgName.toLowerCase().includes(filterQuery)) : subscriptions;
  const filteredInvoices = filterQuery ? invoices.filter((i) => i.orgName.toLowerCase().includes(filterQuery)) : invoices;

  async function downloadInvoicePdf(invoice: InstitutionInvoiceView) {
    setDownloadingId(invoice.id);
    try {
      await apiDownload(`/admin/billing/invoices/${invoice.id}/pdf`, `${invoice.invoiceNumber}.pdf`);
    } catch (e) {
      setToast((e as ApiError).message);
    } finally {
      setDownloadingId(null);
    }
  }

  async function sendInvoiceEmail(invoice: InstitutionInvoiceView) {
    setSendingId(invoice.id);
    try {
      const res = await apiFetch<{ sent: boolean; to: string }>(`/admin/billing/invoices/${invoice.id}/send`, { method: 'POST' });
      setToast(L(`चालान ${res.to} पर भेज दिया गया।`, `Invoice sent to ${res.to}.`));
    } catch (e) {
      setToast((e as ApiError).message);
    } finally {
      setSendingId(null);
    }
  }

  async function cancelSubscription() {
    if (!cancelTarget) return;
    const s = cancelTarget;
    setCancelingOrgId(s.orgId);
    try {
      await apiFetch(`/admin/billing/organizations/${s.orgId}/cancel`, { method: 'POST' });
      const refreshed = await apiFetch<OrganizationSubscriptionView[]>('/admin/billing/subscriptions');
      setSubscriptions(refreshed);
      setToast(L('सदस्यता रद्द कर दी गई।', 'Subscription canceled.'));
    } catch (e) {
      setToast((e as ApiError).message);
    } finally {
      setCancelingOrgId(null);
      setCancelTarget(null);
    }
  }

  /** Pre-fills with the institution's actual current trial end date (falling
   *  back to a full trial from today if it has none yet) — so the field always starts by
   *  showing the real current value, editable in place, rather than a
   *  meaningless fixed default that looked like it "reverted" after saving. */
  function defaultNewEndDate(s: OrganizationSubscriptionView): string {
    if (s.currentPeriodEnd) return s.currentPeriodEnd.slice(0, 10);
    const d = new Date();
    d.setDate(d.getDate() + INSTITUTE_TRIAL_DAYS);
    return d.toISOString().slice(0, 10);
  }

  async function setTrialEnd(s: OrganizationSubscriptionView) {
    const newEndDate = newEndDates[s.orgId] ?? defaultNewEndDate(s);
    setExtendingOrgId(s.orgId);
    try {
      await apiFetch(`/admin/billing/organizations/${s.orgId}/trial/set-end`, { method: 'POST', body: JSON.stringify({ newEndDate }) });
      const refreshed = await apiFetch<OrganizationSubscriptionView[]>('/admin/billing/subscriptions');
      setSubscriptions(refreshed);
      setToast(L(`ट्रायल अब ${newEndDate} तक चलेगा।`, `Trial now runs through ${newEndDate}.`));
    } catch (e) {
      setToast((e as ApiError).message);
    } finally {
      setExtendingOrgId(null);
    }
  }

  async function setSeatOverride(s: OrganizationSubscriptionView) {
    const draft = seatOverrideDrafts[s.orgId] ?? { seatCount: String(s.trialStaffSeatOverride ?? s.planMaxStaffSeats), reason: '' };
    const seatCount = Number(draft.seatCount);
    if (!Number.isInteger(seatCount) || seatCount < 1) {
      setToast(L('सीटों की संख्या मान्य नहीं है।', 'Enter a valid seat count.'));
      return;
    }
    if (!draft.reason.trim()) {
      setToast(L('कृपया कारण दर्ज करें।', 'Enter a reason for the override.'));
      return;
    }
    setSavingSeatOverrideOrgId(s.orgId);
    try {
      await apiFetch(`/admin/billing/organizations/${s.orgId}/trial/staff-seat-override`, {
        method: 'POST',
        body: JSON.stringify({ seatCount, reason: draft.reason.trim() }),
      });
      const refreshed = await apiFetch<OrganizationSubscriptionView[]>('/admin/billing/subscriptions');
      setSubscriptions(refreshed);
      setSeatOverrideDrafts((d) => ({ ...d, [s.orgId]: { seatCount: String(seatCount), reason: '' } }));
      setToast(L(`स्टाफ़ सीट सीमा अब ${seatCount} है।`, `Staff seat cap is now ${seatCount}.`));
    } catch (e) {
      setToast((e as ApiError).message);
    } finally {
      setSavingSeatOverrideOrgId(null);
    }
  }

  async function clearSeatOverride(s: OrganizationSubscriptionView) {
    setClearingSeatOverrideOrgId(s.orgId);
    try {
      await apiFetch(`/admin/billing/organizations/${s.orgId}/trial/staff-seat-override/clear`, { method: 'POST' });
      const refreshed = await apiFetch<OrganizationSubscriptionView[]>('/admin/billing/subscriptions');
      setSubscriptions(refreshed);
      setToast(L('स्टाफ़ सीट ओवरराइड हटा दिया गया।', 'Staff seat override cleared.'));
    } catch (e) {
      setToast((e as ApiError).message);
    } finally {
      setClearingSeatOverrideOrgId(null);
    }
  }

  async function endTrialNow() {
    if (!endTarget) return;
    setEndingOrgId(endTarget.orgId);
    try {
      await apiFetch(`/admin/billing/organizations/${endTarget.orgId}/trial/end`, { method: 'POST' });
      const refreshed = await apiFetch<OrganizationSubscriptionView[]>('/admin/billing/subscriptions');
      setSubscriptions(refreshed);
      setToast(L('ट्रायल समाप्त कर दिया गया।', 'Trial ended.'));
    } catch (e) {
      setToast((e as ApiError).message);
    } finally {
      setEndingOrgId(null);
      setEndTarget(null);
    }
  }

  async function subscribe() {
    if (!orgId || !planId) {
      setError(L('संस्थान और योजना चुनें।', 'Select an institution and a plan.'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await apiFetch<{ id: string }>(`/admin/billing/organizations/${orgId}/subscribe`, {
        method: 'POST',
        body: JSON.stringify({ planId, billingCycle: cycle }),
      });
      const refreshed = await apiFetch<OrganizationSubscriptionView[]>('/admin/billing/subscriptions');
      setSubscriptions(refreshed);
      setToast(L('संस्थान को योजना दी गई।', 'Institution subscribed.'));
      void created;
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-2">
        <input
          type="search"
          value={orgFilter}
          onChange={(e) => setOrgFilter(e.target.value)}
          placeholder={L('संस्थान के नाम से फ़िल्टर करें…', 'Filter by institution name…')}
          className="w-full max-w-sm rounded-md border border-line px-3 py-2 text-sm"
          aria-label={L('संस्थान के नाम से फ़िल्टर करें', 'Filter by institution name')}
        />
        {filterQuery ? (
          <button type="button" onClick={() => setOrgFilter('')} className="rounded-md border border-line px-3 py-2 text-xs font-bold text-navy-900 hover:bg-surface-soft">
            {L('साफ़ करें', 'Clear')}
          </button>
        ) : null}
      </div>

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-3 text-lg font-extrabold text-navy-900">
          {L('संस्थान भुगतान स्वास्थ्य', 'Institution payment health')} ({filterQuery ? `${filteredSubscriptions.length} / ${subscriptions.length}` : subscriptions.length})
        </h2>
        {subscriptions.length === 0 ? (
          <p className="mb-4 text-sm text-muted">{L('अभी कोई संस्थान सब्सक्राइब नहीं है।', 'No institution is subscribed yet.')}</p>
        ) : filteredSubscriptions.length === 0 ? (
          <p className="mb-4 text-sm text-muted">{L('इस नाम से कोई संस्थान नहीं मिला।', 'No institution matches this name.')}</p>
        ) : (
          <div className="mb-2 overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
                <tr>
                  <th className="px-3 py-2">{L('संस्थान', 'Institution')}</th>
                  <th className="px-3 py-2">{L('योजना', 'Plan')}</th>
                  <th className="px-3 py-2">{L('बिलिंग', 'Billing')}</th>
                  <th className="px-3 py-2">{L('अगली अवधि समाप्ति', 'Period ends')}</th>
                  <th className="px-3 py-2">{L('स्टाफ़ सीटें', 'Staff seats')}</th>
                  <th className="px-3 py-2">{L('स्थिति', 'Status')}</th>
                  <th className="px-3 py-2 text-right">{L('कार्रवाई', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredSubscriptions.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-bold text-ink">{s.orgName}</td>
                    <td className="px-3 py-2">{hi ? s.planNameHi : s.planNameEn}</td>
                    <td className="px-3 py-2">{s.billingCycle === 'MONTHLY' ? L('मासिक', 'Monthly') : L('वार्षिक', 'Annual')}</td>
                    <td className="px-3 py-2">{s.currentPeriodEnd ? formatDate(s.currentPeriodEnd) : '—'}</td>
                    <td className="px-3 py-2">
                      {s.trialStaffSeatOverride != null ? (
                        <span title={s.overrideReason ?? undefined} className="font-bold text-orange-700">
                          {s.trialStaffSeatOverride} <span className="font-normal text-muted">({L('ओवरराइड', 'override')})</span>
                        </span>
                      ) : (
                        <span>{s.planMaxStaffSeats}</span>
                      )}
                      {s.status === 'TRIAL' ? (
                        <div className="mt-1 flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            placeholder={L('सीटें', 'Seats')}
                            value={seatOverrideDrafts[s.orgId]?.seatCount ?? ''}
                            onChange={(e) => setSeatOverrideDrafts((d) => ({ ...d, [s.orgId]: { seatCount: e.target.value, reason: d[s.orgId]?.reason ?? '' } }))}
                            className="w-16 rounded-md border border-line px-1.5 py-1 text-xs"
                            aria-label={L('नई सीट सीमा', 'New seat cap')}
                          />
                          <input
                            type="text"
                            placeholder={L('कारण', 'Reason')}
                            value={seatOverrideDrafts[s.orgId]?.reason ?? ''}
                            onChange={(e) => setSeatOverrideDrafts((d) => ({ ...d, [s.orgId]: { seatCount: d[s.orgId]?.seatCount ?? '', reason: e.target.value } }))}
                            className="w-28 rounded-md border border-line px-1.5 py-1 text-xs"
                            aria-label={L('ओवरराइड का कारण', 'Override reason')}
                          />
                          <button
                            type="button"
                            disabled={savingSeatOverrideOrgId === s.orgId}
                            className="rounded-md border border-line px-2 py-1 text-xs font-bold text-navy-900 hover:bg-surface-soft disabled:opacity-50"
                            onClick={() => void setSeatOverride(s)}
                          >
                            {savingSeatOverrideOrgId === s.orgId ? L('सहेजा जा रहा है…', 'Saving…') : L('सेट करें', 'Set')}
                          </button>
                          {s.trialStaffSeatOverride != null ? (
                            <button
                              type="button"
                              disabled={clearingSeatOverrideOrgId === s.orgId}
                              className="rounded-md border border-line px-2 py-1 text-xs font-bold text-danger hover:bg-surface-soft disabled:opacity-50"
                              onClick={() => void clearSeatOverride(s)}
                            >
                              {clearingSeatOverrideOrgId === s.orgId ? L('हट रहा है…', 'Clearing…') : L('हटाएँ', 'Clear')}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${STATUS_TONE[s.status] ?? 'bg-line text-muted'}`}>{s.status}</span></td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {s.status === 'TRIAL' || s.status === 'EXPIRED' ? (
                          <span className="flex items-center gap-1">
                            <input
                              type="date"
                              min={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)}
                              value={newEndDates[s.orgId] ?? defaultNewEndDate(s)}
                              onChange={(e) => setNewEndDates((d) => ({ ...d, [s.orgId]: e.target.value }))}
                              className="rounded-md border border-line px-1.5 py-1 text-xs"
                              aria-label={L('ट्रायल यहाँ तक चलेगा', 'Trial ends on')}
                            />
                            <button
                              type="button"
                              disabled={extendingOrgId === s.orgId}
                              className="rounded-md border border-line px-2 py-1 text-xs font-bold text-navy-900 hover:bg-surface-soft disabled:opacity-50"
                              onClick={() => void setTrialEnd(s)}
                            >
                              {extendingOrgId === s.orgId ? L('सहेजा जा रहा है…', 'Saving…') : L('तिथि सेट करें', 'Set end date')}
                            </button>
                          </span>
                        ) : null}
                        {s.status === 'TRIAL' ? (
                          <button
                            type="button"
                            disabled={endingOrgId === s.orgId}
                            className="rounded-md border border-line px-2 py-1 text-xs font-bold text-danger hover:bg-surface-soft disabled:opacity-50"
                            onClick={() => setEndTarget(s)}
                          >
                            {L('ट्रायल समाप्त करें', 'End trial')}
                          </button>
                        ) : null}
                        {s.status !== 'CANCELED' ? (
                          <button
                            type="button"
                            disabled={cancelingOrgId === s.orgId}
                            className="rounded-md border border-line px-2 py-1 text-xs font-bold text-danger hover:bg-surface-soft disabled:opacity-50"
                            onClick={() => setCancelTarget(s)}
                          >
                            {cancelingOrgId === s.orgId ? L('रद्द हो रहा है…', 'Canceling…') : L('रद्द करें', 'Cancel')}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {unsubscribedOrgs.length ? (
          <>
            <h3 className="mb-2 mt-4 text-sm font-extrabold text-navy-900">{L('संस्थान को सब्सक्राइब करें', 'Subscribe an institution')}</h3>
            {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
            <div className="grid gap-3 sm:grid-cols-4">
              <select value={orgId} onChange={(e) => setOrgId(e.target.value)} className="rounded-md border border-line px-3 py-3 text-sm">
                <option value="">{L('संस्थान चुनें…', 'Select institution…')}</option>
                {unsubscribedOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              <select value={planId} onChange={(e) => setPlanId(e.target.value)} className="rounded-md border border-line px-3 py-3 text-sm">
                {plans.map((p) => <option key={p.id} value={p.id}>{hi ? p.nameHi : p.nameEn}</option>)}
              </select>
              <select value={cycle} onChange={(e) => setCycle(e.target.value as 'MONTHLY' | 'ANNUAL')} className="rounded-md border border-line px-3 py-3 text-sm">
                <option value="MONTHLY">{L('मासिक', 'Monthly')}</option>
                <option value="ANNUAL">{L('वार्षिक', 'Annual')}</option>
              </select>
              <Button onClick={() => void subscribe()} loading={busy}>{L('सब्सक्राइब करें', 'Subscribe')}</Button>
            </div>
          </>
        ) : null}
      </section>

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-3 text-lg font-extrabold text-navy-900">
          {L('संस्थान चालान', 'Institute invoices')} ({filterQuery ? `${filteredInvoices.length} / ${invoices.length}` : invoices.length})
        </h2>
        {invoices.length === 0 ? (
          <p className="text-sm text-muted">{L('अभी कोई चालान नहीं।', 'No invoices yet.')}</p>
        ) : filteredInvoices.length === 0 ? (
          <p className="text-sm text-muted">{L('इस नाम से कोई चालान नहीं मिला।', 'No invoice matches this name.')}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
                <tr>
                  <th className="px-3 py-2">{L('चालान #', 'Invoice #')}</th>
                  <th className="px-3 py-2">{L('संस्थान', 'Institution')}</th>
                  <th className="px-3 py-2">{L('अवधि', 'Period')}</th>
                  <th className="px-3 py-2">{L('आधार योजना', 'Base plan')}</th>
                  <th className="px-3 py-2">{L('कुल', 'Total')}</th>
                  <th className="px-3 py-2">{L('देय तिथि', 'Due')}</th>
                  <th className="px-3 py-2">{L('स्थिति', 'Status')}</th>
                  <th className="px-3 py-2 text-right">{L('कार्रवाई', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredInvoices.map((i) => (
                  <tr key={i.id}>
                    <td className="px-3 py-2 font-mono text-xs">{i.invoiceNumber}</td>
                    <td className="px-3 py-2 font-bold text-ink">{i.orgName}</td>
                    <td className="px-3 py-2">{i.periodLabel}</td>
                    <td className="px-3 py-2">{rupees(i.basePlanMinor)}</td>
                    <td className="px-3 py-2">{rupees(i.totalMinor)}</td>
                    <td className="px-3 py-2">{formatDate(i.dueAt)}</td>
                    <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${STATUS_TONE[i.status] ?? 'bg-line text-muted'}`}>{i.status}</span></td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <button type="button" disabled={downloadingId === i.id} className="rounded-md border border-line px-2 py-1 text-xs font-bold hover:bg-surface-soft disabled:opacity-50" onClick={() => void downloadInvoicePdf(i)}>
                          {downloadingId === i.id ? L('डाउनलोड हो रहा है…', 'Downloading…') : L('PDF', 'PDF')}
                        </button>
                        <button
                          type="button"
                          disabled={sendingId === i.id}
                          title={L('संस्थान के शैक्षणिक प्रमुख को चालान PDF ईमेल करें', "Email the invoice PDF to the institution's Academic Head")}
                          className="rounded-md border border-line px-2 py-1 text-xs font-bold hover:bg-surface-soft disabled:opacity-50"
                          onClick={() => void sendInvoiceEmail(i)}
                        >
                          {sendingId === i.id ? L('भेजा जा रहा है…', 'Sending…') : L('भेजें', 'Send')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <ConfirmDialog
        open={!!cancelTarget}
        title={L('सदस्यता रद्द करें?', 'Cancel subscription?')}
        message={
          cancelTarget
            ? L(
                `"${cancelTarget.orgName}" की ${hi ? cancelTarget.planNameHi : cancelTarget.planNameEn} सदस्यता तुरंत रद्द कर दी जाएगी और संस्थान की प्लेटफ़ॉर्म एक्सेस बंद हो जाएगी।`,
                `"${cancelTarget.orgName}"'s ${cancelTarget.planNameEn} subscription will be canceled immediately, and the institution will lose platform access.`,
              )
            : ''
        }
        confirmLabel={L('रद्द करें', 'Cancel subscription')}
        cancelLabel={L('वापस जाएँ', 'Keep it')}
        tone="danger"
        busy={cancelingOrgId === cancelTarget?.orgId}
        onConfirm={() => void cancelSubscription()}
        onCancel={() => setCancelTarget(null)}
      />
      <ConfirmDialog
        open={!!endTarget}
        title={L('ट्रायल अभी समाप्त करें?', 'End trial now?')}
        message={
          endTarget
            ? L(
                `"${endTarget.orgName}" का निःशुल्क ट्रायल तुरंत समाप्त कर दिया जाएगा और संस्थान की प्लेटफ़ॉर्म एक्सेस बंद हो जाएगी, भले ही समय शेष हो।`,
                `"${endTarget.orgName}"'s free trial will end immediately and the institution will lose platform access, even if time remains.`,
              )
            : ''
        }
        confirmLabel={L('ट्रायल समाप्त करें', 'End trial')}
        cancelLabel={L('वापस जाएँ', 'Keep it')}
        tone="danger"
        busy={endingOrgId === endTarget?.orgId}
        onConfirm={() => void endTrialNow()}
        onCancel={() => setEndTarget(null)}
      />
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}
