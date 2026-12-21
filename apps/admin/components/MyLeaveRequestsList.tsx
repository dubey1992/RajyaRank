'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Alert } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { TeacherLeaveRequestView } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';
import { LeaveRequestStatusPill } from './LeaveRequestStatusPill';

/** Teacher's own request history, with a withdraw action on still-PENDING
 *  rows (POST .../teacher/leave-requests/:id/cancel). */
export function MyLeaveRequestsList({ requests, locale }: { requests: TeacherLeaveRequestView[]; locale: Locale }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function cancel(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`/teacher/leave-requests/${id}/cancel`, { method: 'POST' });
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusyId(null);
    }
  }

  if (requests.length === 0) {
    return <p className="text-sm text-muted">{L('आपने अभी तक कोई अवकाश अनुरोध नहीं भेजा है।', "You haven't sent any leave requests yet.")}</p>;
  }

  return (
    <div className="grid gap-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {requests.map((r) => (
        <div key={r.id} className="rounded-lg border border-line bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-extrabold text-ink">{hi ? r.batchNameHi : r.batchNameEn}</div>
              <div className="text-xs tabular-nums text-muted">{new Date(r.startsAt).toLocaleString(hi ? 'hi-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</div>
              <div className="mt-1 text-sm text-muted">{r.reason}</div>
              {r.status === 'APPROVED' ? (
                <div className="mt-1 text-xs font-bold text-success">
                  {r.substituteTeacherName ? L(`विकल्प शिक्षक: ${r.substituteTeacherName}`, `Substitute: ${r.substituteTeacherName}`) : L('कक्षा रद्द की गई', 'Class cancelled')}
                </div>
              ) : null}
            </div>
            <LeaveRequestStatusPill status={r.status} locale={locale} />
          </div>
          {r.status === 'PENDING' ? (
            <div className="mt-3 flex justify-end">
              <Button variant="outline" onClick={() => void cancel(r.id)} loading={busyId === r.id} className="min-h-[36px] px-3 text-xs">
                {L('अनुरोध वापस लें', 'Withdraw request')}
              </Button>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
