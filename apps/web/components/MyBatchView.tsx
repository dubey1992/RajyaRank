'use client';
import { useEffect, useState } from 'react';
import type { BatchView, BatchMembershipView, ClassNoteView, StudentBatchAttendanceView } from '@rajyarank/contracts';
import { Button, Card, Field } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { AttendanceHeatmap } from './AttendanceHeatmap';
import { ClassNotesList } from './ClassNotesList';

const MODE_LABEL: Record<BatchView['mode'], { hi: string; en: string }> = {
  OFFLINE: { hi: 'ऑफ़लाइन', en: 'Offline' },
  ONLINE: { hi: 'ऑनलाइन', en: 'Online' },
  HYBRID: { hi: 'हाइब्रिड', en: 'Hybrid' },
};

const STATUS_LABEL: Record<BatchView['status'], { hi: string; en: string }> = {
  DRAFT: { hi: 'ड्राफ़्ट', en: 'Draft' },
  ADMISSIONS_OPEN: { hi: 'प्रवेश खुले हैं', en: 'Admissions open' },
  RUNNING: { hi: 'जारी', en: 'Running' },
  COMPLETED: { hi: 'पूर्ण', en: 'Completed' },
  ARCHIVED: { hi: 'संग्रहीत', en: 'Archived' },
};

// Mirrors JOIN_CODE_CHARS in apps/api/src/batches/batches.service.ts — no 0/O/1/I.
const JOIN_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

function InfoTile({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[9px] font-extrabold uppercase text-muted">{label}</div>
      <div className={`mt-0.5 text-sm font-black text-navy-950 ${mono ? 'font-mono tracking-widest' : ''}`}>{value}</div>
    </div>
  );
}

function JoinByCodeForm({ locale, onJoined }: { locale: 'hi' | 'en'; onJoined: () => void }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const joinCode = code.trim().toUpperCase();
    if (!joinCode) return;
    if (!JOIN_CODE_RE.test(joinCode)) {
      setError(L('यह एक मान्य जॉइन कोड नहीं लगता (6 अक्षर, जैसे AB23CD)।', "That doesn't look like a valid join code (6 characters, e.g. AB23CD)."));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiFetch<BatchMembershipView>('/student/batches/join', { method: 'POST', body: JSON.stringify({ joinCode }) });
      setCode('');
      onJoined();
    } catch (e2) {
      setError((e2 as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-start gap-3">
      <div className="min-w-[180px] flex-1">
        <Field
          label={L('बैच जॉइन कोड', 'Batch join code')}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={L('जैसे AB23CD', 'e.g. AB23CD')}
          maxLength={6}
          error={error ?? undefined}
        />
      </div>
      <Button type="submit" loading={busy} disabled={busy || !code.trim()} className="mt-[26px]">
        {L('जॉइन करें', 'Join')}
      </Button>
    </form>
  );
}

export function MyBatchView({ initialBatches, locale }: { initialBatches: BatchView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [batches, setBatches] = useState(initialBatches);
  const [selectedId, setSelectedId] = useState<string | null>(initialBatches[0]?.id ?? null);
  const [attendance, setAttendance] = useState<StudentBatchAttendanceView | null>(null);
  const [loadingAttendance, setLoadingAttendance] = useState(false);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [classNotes, setClassNotes] = useState<ClassNoteView[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [joinMessage, setJoinMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedId) {
      setAttendance(null);
      setAttendanceError(null);
      return;
    }
    let cancelled = false;
    setLoadingAttendance(true);
    setAttendanceError(null);
    apiFetch<StudentBatchAttendanceView>(`/student/batches/${selectedId}/attendance`)
      .then((res) => {
        if (!cancelled) setAttendance(res);
      })
      .catch((e) => {
        if (!cancelled) {
          setAttendance(null);
          setAttendanceError((e as ApiError).message ?? L('उपस्थिति लोड नहीं हो सकी।', 'Could not load attendance.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAttendance(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setClassNotes([]);
      setNotesError(null);
      return;
    }
    let cancelled = false;
    setLoadingNotes(true);
    setNotesError(null);
    apiFetch<ClassNoteView[]>(`/student/batches/${selectedId}/class-notes`)
      .then((res) => {
        if (!cancelled) setClassNotes(res);
      })
      .catch((e) => {
        if (!cancelled) {
          setClassNotes([]);
          setNotesError((e as ApiError).message ?? L('कक्षा नोट लोड नहीं हो सके।', 'Could not load class notes.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingNotes(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function handleJoined() {
    setJoinMessage(L('बैच में सफलतापूर्वक जुड़ गए!', 'Joined the batch successfully!'));
    const fresh = await apiFetch<BatchView[]>('/student/batches/mine').catch(() => null);
    if (!fresh) return;
    setBatches(fresh);
    if (!fresh.some((b) => b.id === selectedId)) setSelectedId(fresh[0]?.id ?? null);
  }

  const selected = batches.find((b) => b.id === selectedId) ?? null;

  return (
    <div className="grid gap-5">
      {batches.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {batches.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setSelectedId(b.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                b.id === selectedId ? 'bg-navy-900 text-white' : 'border border-line bg-white text-navy-900'
              }`}
            >
              {hi ? b.nameHi : b.nameEn}
            </button>
          ))}
        </div>
      ) : null}

      {selected ? (
        <Card padded={false} className="overflow-hidden">
          <div className="bg-gradient-to-br from-navy-900 to-navy-800 p-5 text-white">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="inline-flex rounded-full border border-white/15 bg-white/15 px-2 py-1 text-[8.5px] font-black">{selected.code}</span>
                <h2 className="mt-2 text-xl font-black">{hi ? selected.nameHi : selected.nameEn}</h2>
                <p className="text-xs text-[#bcd3df]">{hi ? selected.courseTitleHi : selected.courseTitleEn}</p>
              </div>
              <span className="shrink-0 rounded-full bg-white/15 px-3 py-1.5 text-[10px] font-extrabold">
                {hi ? STATUS_LABEL[selected.status].hi : STATUS_LABEL[selected.status].en}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
            <InfoTile label={L('मोड', 'Mode')} value={hi ? MODE_LABEL[selected.mode].hi : MODE_LABEL[selected.mode].en} />
            {selected.room ? <InfoTile label={L('कमरा', 'Room')} value={selected.room} /> : null}
            <InfoTile label={L('विद्यार्थी', 'Students')} value={String(selected.studentCount)} />
            {selected.joinCode ? <InfoTile label={L('जॉइन कोड', 'Join code')} value={selected.joinCode} mono /> : null}
          </div>
        </Card>
      ) : (
        <Card className="p-10 text-center">
          <div className="mx-auto grid h-16 w-16 place-items-center rounded-[20px] bg-surface-soft text-2xl">🎒</div>
          <h3 className="mt-3.5 text-[15px] font-black text-navy-900">{L('अभी आप किसी बैच में नहीं हैं', "You're not in a batch yet")}</h3>
          <p className="mx-auto mt-1 max-w-sm text-[10.5px] text-muted">
            {L('अपने शिक्षक या संस्थान से मिला जॉइन कोड नीचे डालें।', 'Enter the join code your teacher or institute gave you below.')}
          </p>
        </Card>
      )}

      <Card>
        <h3 className="mb-3 text-sm font-extrabold text-navy-900">{batches.length ? L('किसी और बैच में जॉइन करें', 'Join another batch') : L('बैच में जॉइन करें', 'Join a batch')}</h3>
        <JoinByCodeForm locale={locale} onJoined={() => void handleJoined()} />
        {joinMessage ? <p className="mt-1 text-xs font-bold text-success">{joinMessage}</p> : null}
      </Card>

      {selected ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-navy-900">{L('उपस्थिति', 'Attendance')}</h3>
            {attendance && attendance.totalSessions > 0 ? (
              <span className="text-xs font-bold text-muted">
                {attendance.presentCount}/{attendance.totalSessions} {L('उपस्थित', 'present')} ·{' '}
                <strong className={attendance.percentPresent < 75 ? 'text-danger' : 'text-success'}>{attendance.percentPresent}%</strong>
              </span>
            ) : null}
          </div>
          {loadingAttendance ? (
            <p className="text-sm text-muted">{L('लोड हो रहा है…', 'Loading…')}</p>
          ) : attendanceError ? (
            <p className="text-sm font-bold text-danger">{attendanceError}</p>
          ) : (
            <AttendanceHeatmap days={attendance?.days ?? []} locale={locale} />
          )}
        </Card>
      ) : null}

      {selected ? (
        <Card>
          <h3 className="mb-3 text-sm font-extrabold text-navy-900">{L('कक्षा नोट', 'Class notes')}</h3>
          {loadingNotes ? (
            <p className="text-sm text-muted">{L('लोड हो रहा है…', 'Loading…')}</p>
          ) : notesError ? (
            <p className="text-sm font-bold text-danger">{notesError}</p>
          ) : (
            <ClassNotesList notes={classNotes} locale={locale} />
          )}
        </Card>
      ) : null}
    </div>
  );
}
