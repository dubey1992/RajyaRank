'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Alert, Toast } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { StaffListItem, TeacherLeaveRequestView } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';
import { LeaveRequestStatusPill } from './LeaveRequestStatusPill';

/** Academic Head/Content Admin review queue (Phase 2, part 4) — Approve
 *  opens a modal with an optional substitute-teacher dropdown (omitted =
 *  plain cancellation); Reject is a single click. Modal pattern modeled on
 *  AtRiskStudentsTable.tsx's Message modal. */
export function LeaveRequestReviewTable({ requests, teachers, locale }: { requests: TeacherLeaveRequestView[]; teachers: StaffListItem[]; locale: Locale }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [approveFor, setApproveFor] = useState<TeacherLeaveRequestView | null>(null);
  const [substituteId, setSubstituteId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  async function approve() {
    if (!approveFor) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/leave-requests/${approveFor.id}/approve`, {
        method: 'POST',
        body: JSON.stringify(substituteId ? { substituteTeacherId: substituteId } : {}),
      });
      setApproveFor(null);
      setSubstituteId('');
      setToast(L('अनुरोध स्वीकृत', 'Request approved'));
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function reject(id: string) {
    setBusy(true);
    try {
      await apiFetch(`/admin/leave-requests/${id}/reject`, { method: 'POST' });
      setToast(L('अनुरोध अस्वीकृत', 'Request rejected'));
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (requests.length === 0) {
    return <p className="text-sm text-muted">{L('कोई लंबित अनुरोध नहीं है।', 'No pending requests.')}</p>;
  }

  return (
    <div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="grid gap-3">
        {requests.map((r) => (
          <div key={r.id} className="rounded-lg border border-line bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-extrabold text-ink">{r.teacherName}</div>
                <div className="text-sm text-muted">{hi ? r.batchNameHi : r.batchNameEn}</div>
                <div className="text-xs tabular-nums text-muted">{new Date(r.startsAt).toLocaleString(hi ? 'hi-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div>
                <div className="mt-1 text-sm text-ink">{r.reason}</div>
              </div>
              <LeaveRequestStatusPill status={r.status} locale={locale} />
            </div>
            {r.status === 'PENDING' ? (
              <div className="mt-3 flex justify-end gap-2">
                <Button variant="outline" onClick={() => void reject(r.id)} loading={busy} className="min-h-[36px] px-3 text-xs">
                  {L('अस्वीकार करें', 'Reject')}
                </Button>
                <Button onClick={() => setApproveFor(r)} className="min-h-[36px] px-3 text-xs">
                  {L('स्वीकृत करें', 'Approve')}
                </Button>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {approveFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={(e) => e.target === e.currentTarget && setApproveFor(null)}>
          <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-xl">
            <h3 className="mb-1 text-lg font-black text-navy-900">{L('अनुरोध स्वीकृत करें', 'Approve request')}</h3>
            <p className="mb-3 text-sm text-muted">{approveFor.teacherName} — {hi ? approveFor.batchNameHi : approveFor.batchNameEn}</p>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <label className="mb-1 block text-sm font-extrabold text-ink">{L('विकल्प शिक्षक (वैकल्पिक)', 'Substitute teacher (optional)')}</label>
            <select
              value={substituteId}
              onChange={(e) => setSubstituteId(e.target.value)}
              className="w-full rounded-md border border-line bg-white px-3 py-3 outline-none focus:border-orange-500"
            >
              <option value="">{L('कोई नहीं — कक्षा रद्द करें', "None — cancel the class")}</option>
              {teachers.filter((t) => t.id !== approveFor.teacherId).map((t) => (
                <option key={t.id} value={t.id}>{t.fullName}</option>
              ))}
            </select>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setApproveFor(null)} className="min-h-[40px] px-4 text-sm">{L('रद्द करें', 'Cancel')}</Button>
              <Button onClick={() => void approve()} loading={busy} className="min-h-[40px] px-4 text-sm">{L('स्वीकृत करें', 'Approve')}</Button>
            </div>
          </div>
        </div>
      ) : null}

      <Toast message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
