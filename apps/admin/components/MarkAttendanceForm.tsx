'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Field } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { AttendanceStatusPill } from './AttendanceStatusPill';
import type { AttendanceRecordRow, AttendanceStatusValue, BatchSessionView, UploadIntentResponse } from '@rajyarank/contracts';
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

  const [topicHi, setTopicHi] = useState(session.topicCoveredHi ?? '');
  const [topicEn, setTopicEn] = useState(session.topicCoveredEn ?? '');
  const [homeworkHi, setHomeworkHi] = useState(session.homeworkHi ?? '');
  const [homeworkEn, setHomeworkEn] = useState(session.homeworkEn ?? '');
  const [noteFile, setNoteFile] = useState<File | null>(null);
  const [noteFileName, setNoteFileName] = useState(session.noteFileName);
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteSaved, setNoteSaved] = useState(false);

  const locked = session.derivedStatus === 'LOCKED';
  const readOnly = session.derivedStatus === 'CANCELLED' || !canMark || (locked && !canOverride);
  // Notes aren't attendance records, so they're never subject to the 24h
  // lock — only gated by permission and by the session not being cancelled.
  const noteReadOnly = session.derivedStatus === 'CANCELLED' || !canMark;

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

  async function saveNote() {
    setNoteBusy(true);
    setNoteError(null);
    setNoteSaved(false);
    try {
      let noteFileId: string | undefined;
      if (noteFile) {
        const intent = await apiFetch<UploadIntentResponse>('/staff/assets/upload-intents', {
          method: 'POST',
          body: JSON.stringify({ assetType: 'DOCUMENT', fileName: noteFile.name, mimeType: noteFile.type, sizeBytes: noteFile.size }),
        });
        const put = await fetch(intent.uploadUrl, { method: 'PUT', headers: { 'content-type': noteFile.type }, body: noteFile });
        if (!put.ok) throw new Error(L('फ़ाइल अपलोड विफल रही।', 'File upload to storage failed.'));
        const completed = await apiFetch<{ id: string; status: string }>(`/staff/assets/${intent.assetId}/complete`, { method: 'POST', body: JSON.stringify({}) });
        noteFileId = completed.id;
      }
      await apiFetch(`/admin/attendance/sessions/${session.id}/note`, {
        method: 'POST',
        body: JSON.stringify({
          topicCoveredHi: topicHi.trim(),
          topicCoveredEn: topicEn.trim(),
          homeworkHi: homeworkHi.trim(),
          homeworkEn: homeworkEn.trim(),
          ...(noteFileId ? { noteFileId } : {}),
        }),
      });
      if (noteFileId) {
        setNoteFileName(noteFile?.name ?? null);
        setNoteFile(null);
      }
      setNoteSaved(true);
    } catch (e) {
      setNoteError((e as ApiError | Error).message ?? L('सहेजना विफल रहा।', 'Failed to save.'));
    } finally {
      setNoteBusy(false);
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

      <div className="mt-5 rounded-lg border border-line bg-white p-3">
        <h3 className="mb-2 text-sm font-extrabold text-ink">{L('कक्षा नोट', 'Class note')}</h3>
        {noteError ? <div className="mb-2"><Alert tone="error">{noteError}</Alert></div> : null}
        {noteSaved ? <div className="mb-2"><Alert tone="success">{L('नोट सहेजा गया।', 'Note saved.')}</Alert></div> : null}
        {noteReadOnly ? (
          <div className="grid gap-2 text-sm">
            <p><span className="font-bold text-ink">{L('विषय: ', 'Topic: ')}</span>{(hi ? topicHi : topicEn) || L('—', '—')}</p>
            <p><span className="font-bold text-ink">{L('गृहकार्य: ', 'Homework: ')}</span>{(hi ? homeworkHi : homeworkEn) || L('—', '—')}</p>
            {noteFileName ? <p className="font-bold text-navy-900">{L('अनुलग्नक: ', 'Attachment: ')}{noteFileName}</p> : null}
          </div>
        ) : (
          <div className="grid gap-3">
            <Field name="topicHi" label={L('कवर किया गया विषय (हिन्दी)', 'Topic covered (Hindi)')} value={topicHi} onChange={(e) => setTopicHi(e.target.value)} />
            <Field name="topicEn" label={L('कवर किया गया विषय (English)', 'Topic covered (English)')} value={topicEn} onChange={(e) => setTopicEn(e.target.value)} />
            <div>
              <label className="mb-1 block text-sm font-extrabold text-ink" htmlFor="homeworkHi">{L('गृहकार्य (हिन्दी)', 'Homework (Hindi)')}</label>
              <textarea id="homeworkHi" value={homeworkHi} onChange={(e) => setHomeworkHi(e.target.value)} rows={2} className="w-full rounded-md border border-line px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-extrabold text-ink" htmlFor="homeworkEn">{L('गृहकार्य (English)', 'Homework (English)')}</label>
              <textarea id="homeworkEn" value={homeworkEn} onChange={(e) => setHomeworkEn(e.target.value)} rows={2} className="w-full rounded-md border border-line px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-sm font-extrabold text-ink" htmlFor="noteFile">{L('अनुलग्नक (वैकल्पिक)', 'Attachment (optional)')}</label>
              {noteFileName && !noteFile ? <p className="mb-1 text-xs text-muted">{L('वर्तमान में: ', 'Currently: ')}{noteFileName}</p> : null}
              <input id="noteFile" type="file" onChange={(e) => setNoteFile(e.target.files?.[0] ?? null)} className="w-full text-sm" />
            </div>
            <Button onClick={() => void saveNote()} loading={noteBusy} className="w-fit text-sm">
              {L('नोट सहेजें', 'Save note')}
            </Button>
          </div>
        )}
      </div>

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
