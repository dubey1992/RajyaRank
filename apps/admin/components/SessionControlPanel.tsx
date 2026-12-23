'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { BatchSessionView } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Head-direct cancel/reschedule (fix-note item 10) — distinct from the
 *  automatic cancel that happens when a teacher's leave request is approved
 *  without a substitute. Only rendered when the caller holds
 *  attendance.override (ACADEMIC_HEAD), matching the fix-note's "Head needs
 *  a direct control" wording. Sends the same bilingual student alert
 *  LiveClasses already sends on reschedule/cancel, but scoped to this
 *  batch's own active members. */
export function SessionControlPanel({ locale, session }: { locale: Locale; session: BatchSessionView }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [mode, setMode] = useState<'none' | 'cancel' | 'reschedule'>('none');
  const [reason, setReason] = useState('');
  const [startsAt, setStartsAt] = useState(() => toLocalInputValue(session.startsAt));
  const [endsAt, setEndsAt] = useState(() => toLocalInputValue(session.endsAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session.derivedStatus === 'CANCELLED') return null;

  function reset() {
    setMode('none');
    setError(null);
  }

  async function cancelSession() {
    if (!reason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/attendance/sessions/${session.id}/cancel`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      router.refresh();
    } catch (e) {
      setError((e as ApiError)?.message ?? L('रद्द करना विफल रहा।', 'Failed to cancel.'));
    } finally {
      setBusy(false);
    }
  }

  async function rescheduleSession() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/attendance/sessions/${session.id}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() }),
      });
      setMode('none');
      router.refresh();
    } catch (e) {
      setError((e as ApiError)?.message ?? L('समय बदलना विफल रहा।', 'Failed to reschedule.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-4 rounded-lg border border-line bg-white p-3">
      <h3 className="mb-2 text-sm font-extrabold text-ink">{L('सत्र नियंत्रण', 'Session control')}</h3>
      {error ? (
        <div className="mb-2">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {mode === 'none' ? (
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setMode('cancel')} className="text-sm">
            {L('कक्षा रद्द करें', 'Cancel class')}
          </Button>
          <Button variant="outline" onClick={() => setMode('reschedule')} className="text-sm">
            {L('समय बदलें', 'Reschedule')}
          </Button>
        </div>
      ) : mode === 'cancel' ? (
        <div className="grid gap-2">
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder={L('रद्द करने का कारण…', 'Reason for cancelling…')}
            className="w-full rounded-md border border-line px-3 py-2 text-sm"
          />
          <p className="text-xs text-muted">{L('इस बैच के सभी सक्रिय छात्रों को सूचित किया जाएगा।', 'All active students in this batch will be notified.')}</p>
          <div className="flex gap-2">
            <Button onClick={() => void cancelSession()} loading={busy} disabled={!reason.trim()} className="text-sm">
              {L('पुष्टि करें', 'Confirm cancel')}
            </Button>
            <Button variant="outline" onClick={reset} disabled={busy} className="text-sm">
              {L('वापस', 'Back')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-2">
          <label className="text-xs font-bold text-muted" htmlFor="sessionNewStart">
            {L('नया प्रारंभ समय', 'New start time')}
          </label>
          <input id="sessionNewStart" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="rounded-md border border-line px-3 py-2 text-sm" />
          <label className="text-xs font-bold text-muted" htmlFor="sessionNewEnd">
            {L('नया समाप्ति समय', 'New end time')}
          </label>
          <input id="sessionNewEnd" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="rounded-md border border-line px-3 py-2 text-sm" />
          <p className="text-xs text-muted">{L('इस बैच के सभी सक्रिय छात्रों को सूचित किया जाएगा।', 'All active students in this batch will be notified.')}</p>
          <div className="flex gap-2">
            <Button onClick={() => void rescheduleSession()} loading={busy} className="text-sm">
              {L('पुष्टि करें', 'Confirm reschedule')}
            </Button>
            <Button variant="outline" onClick={reset} disabled={busy} className="text-sm">
              {L('वापस', 'Back')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
