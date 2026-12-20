'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Field } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { BatchView, StaffListItem } from '@rajyarank/contracts';

interface CourseRef { id: string; code: string; titleHi: string; titleEn: string }
interface Subject { id: string; nameHi: string; nameEn: string }
interface Outline { subjects: Subject[] }

type Mode = 'OFFLINE' | 'ONLINE' | 'HYBRID';
type Language = 'HINDI' | 'ENGLISH' | 'BILINGUAL';

interface ScheduleRow {
  uid: number;
  dayOfWeek: number;
  startTime: string; // "HH:MM", converted to startMinute on submit
  endTime: string;
  subjectId: string;
  teacherId: string;
  room: string;
}
let scheduleUid = 0;
function newScheduleRow(): ScheduleRow {
  return { uid: scheduleUid++, dayOfWeek: 1, startTime: '10:00', endTime: '11:00', subjectId: '', teacherId: '', room: '' };
}

function timeToMinute(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

const STEPS = ['basics', 'timetable', 'students', 'review'] as const;
type Step = (typeof STEPS)[number];

/** 4-step Create-Batch wizard (Main screen's "+ Create batch" trigger) —
 *  Phase 1 only: manual student add (one identifier per line), no CSV/
 *  smart-rule UI (that's Phase 2, see the plan's correction #1). Modeled
 *  directly on CreateContentWizard.tsx's step-chip/modal pattern. */
export function CreateBatchWizard({ locale }: { locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unresolved, setUnresolved] = useState<string[]>([]);

  const [courses, setCourses] = useState<CourseRef[]>([]);
  const [courseId, setCourseId] = useState('');
  const [outline, setOutline] = useState<Outline | null>(null);
  const [teachers, setTeachers] = useState<StaffListItem[] | null>(null); // null = not fetched / no permission

  const [code, setCode] = useState('');
  const [nameHi, setNameHi] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [mode, setMode] = useState<Mode>('OFFLINE');
  const [capacity, setCapacity] = useState('');
  const [language, setLanguage] = useState<Language | ''>('');
  const [room, setRoom] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [joinCode, setJoinCode] = useState('');

  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [studentsText, setStudentsText] = useState('');

  useEffect(() => {
    if (!open) return;
    apiFetch<CourseRef[]>('/admin/courses').then(setCourses).catch(() => setCourses([]));
    apiFetch<StaffListItem[]>('/admin/staff').then(setTeachers).catch(() => setTeachers(null));
  }, [open]);

  useEffect(() => {
    setOutline(null);
    if (!courseId) return;
    apiFetch<Outline>(`/admin/courses/${courseId}`).then(setOutline).catch(() => setOutline(null));
  }, [courseId]);

  const subjects = outline?.subjects ?? [];
  const teacherOptions = (teachers ?? []).filter((t) => t.roleKeys.includes('TEACHER'));
  const selectedCourse = courses.find((c) => c.id === courseId) ?? null;
  const studentIdentifiers = studentsText.split('\n').map((s) => s.trim()).filter(Boolean);

  function reset() {
    setStepIndex(0); setError(null); setUnresolved([]);
    setCourseId(''); setOutline(null);
    setCode(''); setNameHi(''); setNameEn(''); setMode('OFFLINE'); setCapacity(''); setLanguage(''); setRoom('');
    setStartsAt(''); setEndsAt(''); setJoinCode('');
    setSchedules([]); setStudentsText('');
  }
  function close() { setOpen(false); reset(); }

  function canAdvance(): boolean {
    if (STEPS[stepIndex] === 'basics') return !!courseId && code.trim().length >= 1 && nameHi.trim().length >= 1 && nameEn.trim().length >= 1;
    return true;
  }

  function updateSchedule(uid: number, patch: Partial<ScheduleRow>) {
    setSchedules((rows) => rows.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  }

  async function submit() {
    if (!selectedCourse) return;
    setBusy(true); setError(null);
    try {
      const created = await apiFetch<BatchView & { unresolvedIdentifiers: string[] }>('/admin/batches', {
        method: 'POST',
        body: JSON.stringify({
          courseId,
          code: code.trim(),
          nameHi: nameHi.trim(),
          nameEn: nameEn.trim(),
          mode,
          ...(capacity ? { capacity: Number(capacity) } : {}),
          ...(language ? { language } : {}),
          ...(room ? { room } : {}),
          ...(startsAt ? { startsAt: new Date(startsAt).toISOString() } : {}),
          ...(endsAt ? { endsAt: new Date(endsAt).toISOString() } : {}),
          ...(joinCode ? { joinCode: joinCode.trim() } : {}),
          schedules: schedules.map((s) => ({
            dayOfWeek: s.dayOfWeek,
            startMinute: timeToMinute(s.startTime),
            endMinute: timeToMinute(s.endTime),
            ...(s.subjectId ? { subjectId: s.subjectId } : {}),
            ...(s.teacherId ? { teacherId: s.teacherId } : {}),
            ...(s.room ? { room: s.room } : {}),
          })),
          studentIdentifiers,
        }),
      });
      if (created.unresolvedIdentifiers.length) {
        // Batch was still created — surface the misses rather than block.
        setUnresolved(created.unresolvedIdentifiers);
        setBusy(false);
        return;
      }
      router.push(`/${locale}/admin/batches/${created.id}`);
      router.refresh();
      close();
    } catch (e) {
      const err = e as ApiError;
      setError(
        err?.code === 'PERMISSION_DENIED'
          ? L('पहुँच अस्वीकृत — आपके पास बैच बनाने की अनुमति नहीं है।', 'Access denied — you cannot create batches.')
          : err?.code === 'CONFLICT'
            ? (err.message ?? L('समय-सारणी में टकराव है।', 'There is a timetable clash.'))
            : err?.code === 'VALIDATION_FAILED'
              ? L('कृपया सभी आवश्यक फ़ील्ड सही भरें।', 'Please complete all required fields correctly.')
              : err?.message ?? L('बैच बनाना विफल रहा।', 'Failed to create batch.'),
      );
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)} className="text-sm">
        {L('+ नया बैच बनाएँ', '+ Create batch')}
      </Button>
    );
  }

  const STEP_LABELS: Record<Step, string> = {
    basics: L('1. मूल जानकारी', '1. Basics'),
    timetable: L('2. समय-सारणी', '2. Timetable'),
    students: L('3. छात्र', '3. Students'),
    review: L('4. समीक्षा व बनाएँ', '4. Review & create'),
  };
  const DAY_LABELS = [
    L('रवि', 'Sun'), L('सोम', 'Mon'), L('मंगल', 'Tue'), L('बुध', 'Wed'), L('गुरु', 'Thu'), L('शुक्र', 'Fri'), L('शनि', 'Sat'),
  ];

  // If the batch was created but some identifiers didn't resolve, show that
  // as a standalone success-with-warning screen instead of the wizard body.
  if (unresolved.length) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" role="dialog" aria-modal="true">
        <div className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl">
          <h2 className="mb-2 text-lg font-black text-navy-900">{L('बैच बन गया', 'Batch created')}</h2>
          <Alert tone="info">
            {L(
              `बैच बन गया, लेकिन ये पहचानकर्ता किसी छात्र से मेल नहीं खाए: ${unresolved.join(', ')}`,
              `The batch was created, but these identifiers didn't match a student: ${unresolved.join(', ')}`,
            )}
          </Alert>
          <div className="mt-4 flex justify-end">
            <Button onClick={() => { router.refresh(); close(); }}>{L('ठीक है', 'OK')}</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" role="dialog" aria-modal="true">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-black text-navy-900">{L('नया बैच', 'New batch')}</h2>
          <button type="button" onClick={close} aria-label={L('बंद करें', 'Close')} className="text-muted hover:text-ink">✕</button>
        </div>
        <ol className="mb-4 flex flex-wrap gap-2 text-xs font-bold">
          {STEPS.map((s, i) => (
            <li key={s} className={`rounded-full px-2 py-1 ${i === stepIndex ? 'bg-navy-950 text-white' : i < stepIndex ? 'bg-teal-100 text-success' : 'bg-line text-muted'}`}>{STEP_LABELS[s]}</li>
          ))}
        </ol>

        {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

        {STEPS[stepIndex] === 'basics' ? (
          <div className="grid gap-3">
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="w-full rounded-md border border-line px-3 py-2 text-sm">
              <option value="">{L('कोर्स चुनें…', 'Select course…')}</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{hi ? c.titleHi : c.titleEn} ({c.code})</option>)}
            </select>
            <Field label={L('बैच कोड', 'Batch code')} name="code" value={code} onChange={(e) => setCode(e.target.value)} />
            <div className="grid grid-cols-2 gap-3">
              <Field label={L('नाम (हिन्दी)', 'Name (Hindi)')} name="nameHi" value={nameHi} onChange={(e) => setNameHi(e.target.value)} />
              <Field label={L('नाम (English)', 'Name (English)')} name="nameEn" value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-extrabold text-ink" htmlFor="mode">{L('मोड', 'Mode')}</label>
                <select id="mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="w-full rounded-md border border-line px-3 py-2 text-sm">
                  <option value="OFFLINE">{L('ऑफ़लाइन', 'Offline')}</option>
                  <option value="ONLINE">{L('ऑनलाइन', 'Online')}</option>
                  <option value="HYBRID">{L('हाइब्रिड', 'Hybrid')}</option>
                </select>
              </div>
              <Field label={L('क्षमता (वैकल्पिक)', 'Capacity (optional)')} name="capacity" inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value.replace(/\D/g, ''))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-extrabold text-ink" htmlFor="language">{L('भाषा (वैकल्पिक)', 'Language (optional)')}</label>
                <select id="language" value={language} onChange={(e) => setLanguage(e.target.value as Language | '')} className="w-full rounded-md border border-line px-3 py-2 text-sm">
                  <option value="">{L('कोई नहीं', 'None')}</option>
                  <option value="HINDI">{L('हिन्दी', 'Hindi')}</option>
                  <option value="ENGLISH">{L('English', 'English')}</option>
                  <option value="BILINGUAL">{L('द्विभाषी', 'Bilingual')}</option>
                </select>
              </div>
              <Field label={L('कमरा (वैकल्पिक)', 'Room (optional)')} name="room" value={room} onChange={(e) => setRoom(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={L('आरंभ तिथि (वैकल्पिक)', 'Start date (optional)')} name="startsAt" type="date" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
              <Field label={L('समाप्ति तिथि (वैकल्पिक)', 'End date (optional)')} name="endsAt" type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </div>
            <Field label={L('जॉइन कोड (खाली छोड़ें तो स्वतः बनेगा)', 'Join code (leave blank to auto-generate)')} name="joinCode" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} />
          </div>
        ) : null}

        {STEPS[stepIndex] === 'timetable' ? (
          <div className="grid gap-3">
            <p className="text-xs text-muted">{L('समय-सारणी वैकल्पिक है — आप इसे बाद में बैच विवरण से भी जोड़ सकते हैं।', 'The timetable is optional — you can add it later from the batch detail page too.')}</p>
            {schedules.map((s) => (
              <div key={s.uid} className="grid gap-2 rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select value={s.dayOfWeek} onChange={(e) => updateSchedule(s.uid, { dayOfWeek: Number(e.target.value) })} className="rounded-md border border-line px-2 py-1.5 text-sm">
                    {DAY_LABELS.map((d, i) => <option key={i} value={i}>{d}</option>)}
                  </select>
                  <input type="time" value={s.startTime} onChange={(e) => updateSchedule(s.uid, { startTime: e.target.value })} className="rounded-md border border-line px-2 py-1.5 text-sm" />
                  <span className="text-muted">–</span>
                  <input type="time" value={s.endTime} onChange={(e) => updateSchedule(s.uid, { endTime: e.target.value })} className="rounded-md border border-line px-2 py-1.5 text-sm" />
                  <button type="button" onClick={() => setSchedules((rows) => rows.filter((r) => r.uid !== s.uid))} className="ml-auto text-xs font-bold text-danger">{L('हटाएँ', 'Remove')}</button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select value={s.subjectId} onChange={(e) => updateSchedule(s.uid, { subjectId: e.target.value })} disabled={!subjects.length} className="min-w-40 flex-1 rounded-md border border-line px-2 py-1.5 text-sm">
                    <option value="">{L('विषय (वैकल्पिक)…', 'Subject (optional)…')}</option>
                    {subjects.map((sub) => <option key={sub.id} value={sub.id}>{hi ? sub.nameHi : sub.nameEn}</option>)}
                  </select>
                  {teachers !== null ? (
                    <select value={s.teacherId} onChange={(e) => updateSchedule(s.uid, { teacherId: e.target.value })} className="min-w-40 flex-1 rounded-md border border-line px-2 py-1.5 text-sm">
                      <option value="">{L('शिक्षक (वैकल्पिक)…', 'Teacher (optional)…')}</option>
                      {teacherOptions.map((t) => <option key={t.id} value={t.id}>{t.fullName || t.email}</option>)}
                    </select>
                  ) : (
                    <input
                      value={s.teacherId}
                      onChange={(e) => updateSchedule(s.uid, { teacherId: e.target.value })}
                      placeholder={L('शिक्षक का यूज़र ID (वैकल्पिक)', "Teacher's user ID (optional)")}
                      className="min-w-40 flex-1 rounded-md border border-line px-2 py-1.5 text-sm"
                    />
                  )}
                  <input value={s.room} onChange={(e) => updateSchedule(s.uid, { room: e.target.value })} placeholder={L('कमरा', 'Room')} className="w-28 rounded-md border border-line px-2 py-1.5 text-sm" />
                </div>
              </div>
            ))}
            <Button variant="outline" onClick={() => setSchedules((rows) => [...rows, newScheduleRow()])} className="text-sm">{L('+ समय जोड़ें', '+ Add time slot')}</Button>
          </div>
        ) : null}

        {STEPS[stepIndex] === 'students' ? (
          <div className="grid gap-2">
            <p className="text-xs text-muted">
              {L(
                'केवल मैन्युअल जोड़ — प्रति पंक्ति एक फ़ोन, ईमेल या यूज़र ID। बल्क CSV और स्मार्ट-नियम बैच बाद में आएंगे।',
                "Manual add only — one phone, email, or user ID per line. Bulk CSV and smart-rule batches are coming later.",
              )}
            </p>
            <textarea
              value={studentsText}
              onChange={(e) => setStudentsText(e.target.value)}
              rows={8}
              placeholder={L('9876543210\nstudent@example.com\n…', '9876543210\nstudent@example.com\n…')}
              className="w-full rounded-md border border-line px-3 py-2 text-sm"
            />
            <p className="text-xs text-muted">{L(`पहचाने गए: ${studentIdentifiers.length}`, `Entered: ${studentIdentifiers.length}`)}</p>
          </div>
        ) : null}

        {STEPS[stepIndex] === 'review' ? (
          <div className="grid gap-3 text-sm">
            <dl className="grid gap-1">
              <div className="flex justify-between"><dt className="text-muted">{L('कोर्स', 'Course')}</dt><dd className="font-bold text-ink">{selectedCourse ? (hi ? selectedCourse.titleHi : selectedCourse.titleEn) : '—'}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{L('बैच', 'Batch')}</dt><dd className="font-bold text-ink">{hi ? nameHi : nameEn} ({code})</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{L('मोड', 'Mode')}</dt><dd className="font-bold text-ink">{mode}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{L('समय-सारणी', 'Timetable')}</dt><dd className="font-bold text-ink">{L(`${schedules.length} स्लॉट`, `${schedules.length} slot(s)`)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">{L('छात्र', 'Students')}</dt><dd className="font-bold text-ink">{studentIdentifiers.length}</dd></div>
            </dl>
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap justify-between gap-2">
          <Button variant="outline" onClick={() => (stepIndex === 0 ? close() : setStepIndex((s) => s - 1))} className="text-sm">
            {stepIndex === 0 ? L('रद्द करें', 'Cancel') : L('पीछे', 'Back')}
          </Button>
          {stepIndex < STEPS.length - 1 ? (
            <Button onClick={() => canAdvance() && setStepIndex((s) => s + 1)} disabled={!canAdvance()} className="text-sm">
              {L('आगे', 'Next')}
            </Button>
          ) : (
            <Button onClick={() => void submit()} loading={busy} className="text-sm">
              {L('बैच बनाएँ', 'Create batch')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
