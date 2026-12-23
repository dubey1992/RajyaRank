'use client';
import { useEffect, useState } from 'react';
import type { BatchView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { Alert, Button, ConfirmDialog, Toast } from '@rajyarank/ui';

interface CourseRef { id: string; code: string; titleHi: string; titleEn: string }

/** "Courses" tab (BatchDetail, fix-note item 9) — the batch's one primary
 *  course (read-only here, set at creation) plus whichever additional
 *  courses it also covers (e.g. a GS batch that also covers Maths), with
 *  add/remove. Fetches its own copy of the batch (rather than taking the
 *  server-rendered one as a prop) so it can refresh itself after a change,
 *  same pattern as BatchMembersManager. */
export function BatchCoursesManager({ batchId, locale }: { batchId: string; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [batch, setBatch] = useState<BatchView | null>(null);
  const [allCourses, setAllCourses] = useState<CourseRef[]>([]);
  const [pickCourseId, setPickCourseId] = useState('');
  const [adding, setAdding] = useState(false);
  const [removeFor, setRemoveFor] = useState<{ courseId: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  async function load() {
    try {
      setBatch(await apiFetch<BatchView>(`/admin/batches/${batchId}`));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('लोड नहीं हो सका।', 'Could not load.'));
    }
  }

  useEffect(() => {
    void load();
    apiFetch<CourseRef[]>('/admin/courses').then(setAllCourses).catch(() => setAllCourses([]));
  }, [batchId]);

  if (!batch) return error ? <Alert tone="error">{error}</Alert> : null;

  const attachedIds = new Set([batch.courseId, ...batch.additionalCourses.map((c) => c.courseId)]);
  const available = allCourses.filter((c) => !attachedIds.has(c.id));

  async function addCourse() {
    if (!pickCourseId) return;
    setAdding(true);
    setError(null);
    try {
      await apiFetch(`/admin/batches/${batchId}/courses`, { method: 'POST', body: JSON.stringify({ courseId: pickCourseId }) });
      await load();
      setPickCourseId('');
      setToast(L('कोर्स जोड़ा गया।', 'Course added.'));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('कोर्स जोड़ना विफल रहा।', 'Failed to add course.'));
    } finally {
      setAdding(false);
    }
  }

  async function confirmRemove() {
    if (!removeFor) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/batches/${batchId}/courses/${removeFor.courseId}`, { method: 'DELETE' });
      await load();
      setRemoveFor(null);
      setToast(L('कोर्स हटाया गया।', 'Course removed.'));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('हटाना विफल रहा।', 'Remove failed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4">
      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="rounded-lg border border-line bg-white p-4">
        <h3 className="mb-1 text-sm font-extrabold text-navy-900">{L('मुख्य कोर्स', 'Primary course')}</h3>
        <p className="mb-3 text-xs text-muted">{L('यह बनाते समय तय हुआ और स्कोप/अनुमति जाँच इसी से होती है।', 'Set at creation — all scope/permission checks key off this one.')}</p>
        <div className="rounded-md border border-line bg-surface-soft px-3 py-2 text-sm font-bold text-ink">{hi ? batch.courseTitleHi : batch.courseTitleEn}</div>
      </div>

      <div className="rounded-lg border border-line bg-white p-4">
        <h3 className="mb-1 text-sm font-extrabold text-navy-900">{L('अतिरिक्त कोर्स', 'Additional courses')}</h3>
        <p className="mb-3 text-xs text-muted">{L('यह बैच जो अन्य कोर्स भी कवर करता है (जैसे GS बैच जो Maths भी कवर करे)।', 'Other courses this batch also covers (e.g. a GS batch that also covers Maths).')}</p>

        {batch.additionalCourses.length === 0 ? (
          <p className="text-sm text-muted">{L('कोई अतिरिक्त कोर्स नहीं जोड़ा गया।', 'No additional course added yet.')}</p>
        ) : (
          <ul className="mb-3 grid gap-2">
            {batch.additionalCourses.map((c) => (
              <li key={c.courseId} className="flex items-center justify-between rounded-md border border-line px-3 py-2 text-sm">
                <span className="font-bold text-ink">{hi ? c.courseTitleHi : c.courseTitleEn}</span>
                <Button variant="outline" onClick={() => setRemoveFor({ courseId: c.courseId, title: hi ? c.courseTitleHi : c.courseTitleEn })}>
                  {L('हटाएँ', 'Remove')}
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <select value={pickCourseId} onChange={(e) => setPickCourseId(e.target.value)} className="rounded-md border border-line px-3 py-2 text-sm">
            <option value="">{L('कोर्स चुनें…', 'Select course…')}</option>
            {available.map((c) => <option key={c.id} value={c.id}>{hi ? c.titleHi : c.titleEn} ({c.code})</option>)}
          </select>
          <Button onClick={() => void addCourse()} disabled={!pickCourseId || adding}>
            {adding ? L('जोड़ रहे हैं…', 'Adding…') : L('+ कोर्स जोड़ें', '+ Add course')}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={!!removeFor}
        title={L('कोर्स हटाएँ?', 'Remove course?')}
        message={removeFor ? L(`"${removeFor.title}" को इस बैच से हटाया जाएगा।`, `"${removeFor.title}" will be removed from this batch.`) : undefined}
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
