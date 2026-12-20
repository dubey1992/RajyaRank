'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { AttendanceStatusPill } from './AttendanceStatusPill';
import type { AttendanceRecordRow, AttendanceStatusValue, BatchSessionView } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';
import { formatDateMedium } from '@/lib/format-date';

const CYCLE: AttendanceStatusValue[] = ['PRESENT', 'ABSENT', 'LATE', 'LEAVE'];

const TONE: Record<AttendanceStatusValue, string> = {
  PRESENT: 'bg-success text-white',
  ABSENT: 'bg-danger text-white',
  LATE: 'bg-warning text-white',
  LEAVE: 'bg-navy-900 text-white',
};

const LABEL: Record<AttendanceStatusValue, { hi: string; en: string }> = {
  PRESENT: { hi: 'उपस्थित', en: 'Present' },
  ABSENT: { hi: 'अनुपस्थित', en: 'Absent' },
  LATE: { hi: 'देर से', en: 'Late' },
  LEAVE: { hi: 'अवकाश', en: 'Leave' },
};

function fmtTime(iso: string, locale: Locale) {
  return new Date(iso).toLocaleTimeString(locale === 'hi' ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' });
}
function fmtDate(iso: string, locale: Locale) {
  return formatDateMedium(iso, locale);
}

/** 4-state tap-to-cycle roll call — one big button per student, not a tiny
 *  dropdown, so a teacher can mark a whole classroom from their phone without
 *  fiddly taps. Cycles PRESENT → ABSENT → LATE → LEAVE → PRESENT…, defaulting
 *  to whatever the session already has marked (or unmarked). */
export function MarkAttendanceForm({
  locale,
  session,
  roster,
  canMark,
  canOverride,
}: {
  locale: Locale;
  session: BatchSessionView;
  roster: AttendanceRecordRow[];
  canMark: boolean;
  canOverride: boolean;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [statuses, setStatuses] = useState<Record<string, AttendanceStatusValue | null>>(
    () => Object.fromEntries(roster.map((r) => [r.studentId, r.status])),
  );
  const [overrideReason, setOverrideReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const locked = session.derivedStatus === 'LOCKED';
  const readOnly = session.derivedStatus === 'CANCELLED' || !canMark || (locked && !canOverride);

  function cycle(studentId: string) {
    if (readOnly) return;
    setStatuses((prev) => {
      const current = prev[studentId];
      const idx = current ? CYCLE.indexOf(current) : -1;
      const next: AttendanceStatusValue = CYCLE[(idx + 1) % CYCLE.length] ?? CYCLE[0]!;
      return { ...prev, [studentId]: next };
    });
  }

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const records = roster
        .filter((r) => statuses[r.studentId])
        .map((r) => ({ studentId: r.studentId, status: statuses[r.studentId] as AttendanceStatusValue }));
      await apiFetch(`/admin/attendance/sessions/${session.id}/mark`, {
        method: 'POST',
        body: JSON.stringify({ records, ...(locked ? { overrideReason: overrideReason.trim() } : {}) }),
      });
      setSaved(true);
      router.refresh();
    } catch (e) {
      const err = e as ApiError;
      setError(
        err?.code === 'PERMISSION_DENIED'
          ? (err.message ?? L('अनुमति अस्वीकृत।', 'Permission denied.'))
          : err?.message ?? L('सहेजना विफल रहा।', 'Failed to save.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md pb-24">
      <div className="mb-4 rounded-lg border border-line bg-white p-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-extrabold text-ink">{hi ? session.subjectNameHi ?? '—' : session.subjectNameEn ?? '—'}</div>
            <div className="text-xs text-muted">
              {fmtDate(session.startsAt, locale)} · {fmtTime(session.startsAt, locale)}–{fmtTime(session.endsAt, locale)}
            </div>
          </div>
          <AttendanceStatusPill status={session.derivedStatus} locale={locale} />
        </div>
      </div>

      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
      {saved ? <div className="mb-3"><Alert tone="success">{L('उपस्थिति सहेजी गई।', 'Attendance saved.')}</Alert></div> : null}

      {session.derivedStatus === 'CANCELLED' ? (
        <p className="text-sm text-muted">{L('यह सत्र रद्द कर दिया गया है।', 'This session was cancelled.')}</p>
      ) : !canMark ? (
        <p className="text-sm text-muted">{L('आपके पास उपस्थिति लेने की अनुमति नहीं है।', 'You do not have permission to mark attendance.')}</p>
      ) : locked && !canOverride ? (
        <Alert tone="error">
          {L(
            'यह सत्र लॉक है (समाप्ति के 24 घंटे से अधिक बीत चुके हैं)। बदलाव के लिए ओवरराइड अनुमति चाहिए।',
            'This session is locked (more than 24h past its end). Changing it requires the override permission.',
          )}
        </Alert>
      ) : null}

      {roster.length === 0 ? (
        <p className="text-sm text-muted">{L('इस बैच में कोई सक्रिय छात्र नहीं है।', 'No active students in this batch.')}</p>
      ) : (
        <ul className="grid gap-2">
          {roster.map((r) => {
            const status = statuses[r.studentId];
            return (
              <li key={r.studentId} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-white p-3">
                <span className="font-bold text-ink">{r.studentName}</span>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => cycle(r.studentId)}
                  className={`min-w-[104px] rounded-full px-4 py-2 text-xs font-extrabold transition disabled:opacity-60 ${status ? TONE[status] : 'bg-line text-muted'}`}
                >
                  {status ? (hi ? LABEL[status].hi : LABEL[status].en) : L('अचिह्नित', 'Unmarked')}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {locked && canOverride ? (
        <div className="mt-4">
          <label className="mb-1 block text-sm font-extrabold text-ink" htmlFor="overrideReason">
            {L('ओवरराइड कारण (आवश्यक)', 'Override reason (required)')}
          </label>
          <textarea
            id="overrideReason"
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            rows={2}
            className="w-full rounded-md border border-line px-3 py-2 text-sm"
            placeholder={L('यह सत्र लॉक है — बदलाव का कारण बताएँ…', 'This session is locked — explain why you are changing it…')}
          />
        </div>
      ) : null}

      {!readOnly ? (
        <div className="fixed inset-x-0 bottom-0 border-t border-line bg-white p-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
          <div className="mx-auto max-w-md">
            <Button
              onClick={() => void save()}
              loading={busy}
              disabled={locked && canOverride && !overrideReason.trim()}
              className="w-full text-sm"
            >
              {L('सहेजें', 'Save')}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
