'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, Alert } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { AttendanceTodayRow } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

/** Teacher's "request leave" picker (Phase 2) — checkboxes over the
 *  teacher's own upcoming (next 14 days) sessions, one shared reason
 *  applied to every checked session (POST .../teacher/leave-requests takes
 *  sessionIds[] + a single reason — see createLeaveRequestSchema). Modeled
 *  on GoLiveButton.tsx's fetch/busy/error pattern. */
export function RequestLeaveForm({ sessions, locale }: { sessions: AttendanceTodayRow[]; locale: Locale }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle(sessionId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) next.delete(sessionId);
      else next.add(sessionId);
      return next;
    });
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/teacher/leave-requests', { method: 'POST', body: JSON.stringify({ sessionIds: [...selected], reason }) });
      setSelected(new Set());
      setReason('');
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (sessions.length === 0) {
    return <p className="text-sm text-muted">{L('अगले 14 दिनों में आपकी कोई आगामी कक्षा निर्धारित नहीं है।', 'You have no upcoming classes in the next 14 days.')}</p>;
  }

  return (
    <div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <ul className="mb-4 grid gap-2">
        {sessions.map((s) => (
          <li key={s.sessionId} className="flex items-center gap-3 rounded-md border border-line p-3">
            <input type="checkbox" checked={selected.has(s.sessionId)} onChange={() => toggle(s.sessionId)} className="h-4 w-4" />
            <div>
              <div className="text-sm font-extrabold text-ink">{hi ? s.batchNameHi : s.batchNameEn}</div>
              <div className="text-xs text-muted">
                {(hi ? s.subjectNameHi : s.subjectNameEn) ?? '—'}
                {' · '}
                {new Date(s.startsAt).toLocaleString(hi ? 'hi-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Field
        label={L('कारण', 'Reason')}
        name="reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={L('उदाहरण: तबीयत ठीक नहीं है', 'e.g. unwell')}
      />
      <div className="mt-3 flex justify-end">
        <Button onClick={() => void submit()} loading={busy} disabled={selected.size === 0 || !reason.trim()} className="min-h-[40px] px-4 text-sm">
          {L('अवकाश का अनुरोध करें', 'Request leave')}
        </Button>
      </div>
    </div>
  );
}
