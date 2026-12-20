'use client';
import { useEffect, useState } from 'react';
import type { BatchScheduleView, StaffListItem } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { Alert, Button, ConfirmDialog, Toast } from '@rajyarank/ui';

interface Outline { subjects: { id: string; nameHi: string; nameEn: string }[] }

function timeToMinute(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
function minuteToTime(min: number): string {
  const h = Math.floor(min / 60).toString().padStart(2, '0');
  const m = (min % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
}

interface DraftRow { dayOfWeek: number; startTime: string; endTime: string; subjectId: string; teacherId: string; room: string }
function blankDraft(): DraftRow { return { dayOfWeek: 1, startTime: '10:00', endTime: '11:00', subjectId: '', teacherId: '', room: '' }; }

/** Timetable tab (BatchDetail) — add/edit/remove BatchSchedule rows. Every
 *  add/edit runs clash-check first and shows the conflict inline before the
 *  real POST/PATCH commits, matching the prototype's "live clash-check"
 *  requirement for CreateTimetable. */
export function BatchTimetableManager({ batchId, courseId, locale }: { batchId: string; courseId: string; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const DAY_LABELS = [L('रवि', 'Sun'), L('सोम', 'Mon'), L('मंगल', 'Tue'), L('बुध', 'Wed'), L('गुरु', 'Thu'), L('शुक्र', 'Fri'), L('शनि', 'Sat')];

  const [rows, setRows] = useState<BatchScheduleView[] | null>(null);
  const [subjects, setSubjects] = useState<{ id: string; nameHi: string; nameEn: string }[]>([]);
  const [teachers, setTeachers] = useState<StaffListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<BatchScheduleView | 'new' | null>(null);
  const [draft, setDraft] = useState<DraftRow>(blankDraft());
  const [clashMsg, setClashMsg] = useState<string | null>(null);
  const [removeFor, setRemoveFor] = useState<BatchScheduleView | null>(null);

  async function load() {
    try {
      setError(null);
      const detail = await apiFetch<{ schedules: BatchScheduleView[] }>(`/admin/batches/${batchId}`);
      setRows(detail.schedules);
    } catch (e) {
      setError((e as ApiError)?.message ?? L('समय-सारणी लोड करना विफल रहा।', 'Failed to load the timetable.'));
    }
  }
  useEffect(() => { void load(); }, [batchId]);
  useEffect(() => {
    apiFetch<Outline>(`/admin/courses/${courseId}`).then((o) => setSubjects(o.subjects)).catch(() => setSubjects([]));
    apiFetch<StaffListItem[]>('/admin/staff').then(setTeachers).catch(() => setTeachers(null));
  }, [courseId]);

  const teacherOptions = (teachers ?? []).filter((t) => t.roleKeys.includes('TEACHER'));

  function openNew() { setEditing('new'); setDraft(blankDraft()); setClashMsg(null); }
  function openEdit(row: BatchScheduleView) {
    setEditing(row);
    setDraft({ dayOfWeek: row.dayOfWeek, startTime: minuteToTime(row.startMinute), endTime: minuteToTime(row.endMinute), subjectId: row.subjectId ?? '', teacherId: row.teacherId ?? '', room: row.room ?? '' });
    setClashMsg(null);
  }

  async function submitDraft() {
    setBusy(true); setClashMsg(null); setError(null);
    const startMinute = timeToMinute(draft.startTime);
    const endMinute = timeToMinute(draft.endTime);
    try {
      if (draft.teacherId) {
        const check = await apiFetch<{ conflicts: BatchScheduleView[] }>(`/admin/batches/${batchId}/schedules/clash-check`, {
          method: 'POST',
          body: JSON.stringify({
            teacherId: draft.teacherId,
            dayOfWeek: draft.dayOfWeek,
            startMinute,
            endMinute,
            ...(editing !== 'new' && editing ? { excludeScheduleId: editing.id } : {}),
          }),
        });
        if (check.conflicts.length) {
          const c = check.conflicts[0]!;
          setClashMsg(L(
            `टकराव: इस शिक्षक की पहले से ${DAY_LABELS[c.dayOfWeek]} को ${minuteToTime(c.startMinute)}–${minuteToTime(c.endMinute)} क्लास है।`,
            `Clash: this teacher already has a class on ${DAY_LABELS[c.dayOfWeek]} at ${minuteToTime(c.startMinute)}–${minuteToTime(c.endMinute)}.`,
          ));
          setBusy(false);
          return;
        }
      }
      const body = {
        dayOfWeek: draft.dayOfWeek, startMinute, endMinute,
        ...(draft.subjectId ? { subjectId: draft.subjectId } : {}),
        ...(draft.teacherId ? { teacherId: draft.teacherId } : {}),
        ...(draft.room ? { room: draft.room } : {}),
      };
      if (editing === 'new') {
        await apiFetch(`/admin/batches/${batchId}/schedules`, { method: 'POST', body: JSON.stringify(body) });
      } else if (editing) {
        await apiFetch(`/admin/batches/${batchId}/schedules/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      }
      setEditing(null);
      await load();
      setToast(L('समय-सारणी सहेजी गई।', 'Timetable saved.'));
    } catch (e) {
      const err = e as ApiError;
      setError(err?.code === 'CONFLICT' ? (err.message ?? L('टकराव हुआ।', 'There was a clash.')) : err?.message ?? L('सहेजना विफल रहा।', 'Save failed.'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!removeFor) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/batches/${batchId}/schedules/${removeFor.id}`, { method: 'DELETE' });
      setRemoveFor(null);
      await load();
      setToast(L('समय हटाया गया।', 'Time slot removed.'));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('हटाना विफल रहा।', 'Remove failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

      {rows === null ? (
        <p className="text-sm text-muted">{L('लोड हो रहा है…', 'Loading…')}</p>
      ) : rows.length === 0 ? (
        <p className="mb-3 text-sm text-muted">{L('अभी तक कोई समय-सारणी नहीं जोड़ी गई।', 'No timetable slots added yet.')}</p>
      ) : (
        <div className="mb-3 grid gap-2">
          {rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-md border border-line p-3 text-sm">
              <span className="w-10 font-extrabold text-navy-900">{DAY_LABELS[r.dayOfWeek]}</span>
              <span className="font-bold text-ink">{minuteToTime(r.startMinute)}–{minuteToTime(r.endMinute)}</span>
              {r.subjectNameHi ? <span className="rounded-full bg-line px-2 py-0.5 text-xs font-bold text-muted">{hi ? r.subjectNameHi : r.subjectNameEn}</span> : null}
              {r.teacherName ? <span className="text-xs text-muted">{r.teacherName}</span> : null}
              {r.room ? <span className="text-xs text-muted">{r.room}</span> : null}
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={() => openEdit(r)} className="text-xs font-bold text-navy-900 hover:underline">{L('संपादित करें', 'Edit')}</button>
                <button type="button" onClick={() => setRemoveFor(r)} className="text-xs font-bold text-danger hover:underline">{L('हटाएँ', 'Remove')}</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <Button variant="outline" onClick={openNew} className="text-sm">{L('+ समय जोड़ें', '+ Add time slot')}</Button>

      {editing ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={() => setEditing(null)}>
          <div className="w-full max-w-md rounded-lg border border-line bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-lg font-black text-navy-900">{editing === 'new' ? L('नया समय जोड़ें', 'Add time slot') : L('समय संपादित करें', 'Edit time slot')}</h3>
            {clashMsg ? <div className="mb-3"><Alert tone="error">{clashMsg}</Alert></div> : null}
            <div className="grid gap-2">
              <select value={draft.dayOfWeek} onChange={(e) => setDraft({ ...draft, dayOfWeek: Number(e.target.value) })} className="rounded-md border border-line px-2 py-1.5 text-sm">
                {DAY_LABELS.map((d, i) => <option key={i} value={i}>{d}</option>)}
              </select>
              <div className="flex items-center gap-2">
                <input type="time" value={draft.startTime} onChange={(e) => setDraft({ ...draft, startTime: e.target.value })} className="rounded-md border border-line px-2 py-1.5 text-sm" />
                <span className="text-muted">–</span>
                <input type="time" value={draft.endTime} onChange={(e) => setDraft({ ...draft, endTime: e.target.value })} className="rounded-md border border-line px-2 py-1.5 text-sm" />
              </div>
              <select value={draft.subjectId} onChange={(e) => setDraft({ ...draft, subjectId: e.target.value })} className="rounded-md border border-line px-2 py-1.5 text-sm">
                <option value="">{L('विषय (वैकल्पिक)…', 'Subject (optional)…')}</option>
                {subjects.map((s) => <option key={s.id} value={s.id}>{hi ? s.nameHi : s.nameEn}</option>)}
              </select>
              {teachers !== null ? (
                <select value={draft.teacherId} onChange={(e) => setDraft({ ...draft, teacherId: e.target.value })} className="rounded-md border border-line px-2 py-1.5 text-sm">
                  <option value="">{L('शिक्षक (वैकल्पिक)…', 'Teacher (optional)…')}</option>
                  {teacherOptions.map((t) => <option key={t.id} value={t.id}>{t.fullName || t.email}</option>)}
                </select>
              ) : (
                <input value={draft.teacherId} onChange={(e) => setDraft({ ...draft, teacherId: e.target.value })} placeholder={L('शिक्षक का यूज़र ID (वैकल्पिक)', "Teacher's user ID (optional)")} className="rounded-md border border-line px-2 py-1.5 text-sm" />
              )}
              <input value={draft.room} onChange={(e) => setDraft({ ...draft, room: e.target.value })} placeholder={L('कमरा (वैकल्पिक)', 'Room (optional)')} className="rounded-md border border-line px-2 py-1.5 text-sm" />
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" className="rounded-md border border-line px-3 py-2 text-sm font-bold" onClick={() => setEditing(null)}>{L('रद्द करें', 'Cancel')}</button>
              <Button onClick={() => void submitDraft()} loading={busy}>{L('सहेजें', 'Save')}</Button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={!!removeFor}
        title={L('समय हटाएँ?', 'Remove time slot?')}
        confirmLabel={L('हटाएँ', 'Remove')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        tone="danger"
        busy={busy}
        onConfirm={() => void confirmRemove()}
        onCancel={() => setRemoveFor(null)}
      />
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}
