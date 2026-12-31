'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, ConfirmDialog, Toast } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { CourseHowItWorksButton } from './CourseHowItWorksButton';

export interface CourseRow {
  id: string;
  code: string;
  titleHi: string;
  titleEn: string;
  status: string;
  visibility: string;
  /** Null for RajyaRank's own course, shared with every institute. */
  orgId: string | null;
}

export function CoursesManager({
  initial,
  locale,
  isInstitute,
}: {
  initial: CourseRow[];
  locale: 'hi' | 'en';
  isInstitute: boolean;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();

  const [rows, setRows] = useState<CourseRow[]>(initial);
  const [busy, setBusy] = useState(false);
  const [toggleBusyId, setToggleBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [del, setDel] = useState<CourseRow | null>(null);

  /** Only ACTIVE/INACTIVE are toggled here — DRAFT (never published) and
   *  ARCHIVED (a deliberate end state) are left to Course Studio, not this
   *  quick list-view control. Deactivating only removes the course from
   *  student browsing/discovery (catalogue.controller.ts filters on
   *  status: 'ACTIVE'); students already enrolled keep their access, since
   *  entitlement checks never look at course status. */
  async function toggleActive(row: CourseRow) {
    if (row.status !== 'ACTIVE' && row.status !== 'INACTIVE') return;
    const nextStatus = row.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setToggleBusyId(row.id);
    try {
      await apiFetch(`/admin/courses/${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
      setRows((r) => r.map((c) => (c.id === row.id ? { ...c, status: nextStatus } : c)));
      setToast({ text: nextStatus === 'ACTIVE' ? L('कोर्स सक्रिय किया गया।', 'Course activated.') : L('कोर्स निष्क्रिय किया गया।', 'Course deactivated.'), tone: 'success' });
    } catch {
      setToast({ text: L('स्थिति बदलना विफल रहा।', 'Could not change status.'), tone: 'error' });
    } finally {
      setToggleBusyId(null);
      router.refresh();
    }
  }

  async function removeCourse() {
    if (!del) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/courses/${del.id}`, { method: 'DELETE' });
      setRows((r) => r.filter((c) => c.id !== del.id));
      setToast({ text: L('कोर्स हटाया गया।', 'Course deleted.'), tone: 'success' });
    } catch (e) {
      setToast({
        text: (e as ApiError)?.code === 'CONFLICT'
          ? L('छात्रों ने यह कोर्स खरीदा है, इसलिए इसे हटाया नहीं जा सकता। आप इसे निष्क्रिय कर सकते हैं।', 'Students have bought this course, so it can’t be deleted. You can deactivate it instead.')
          : L('हटाना विफल रहा।', 'Delete failed.'),
        tone: 'error',
      });
    } finally {
      setBusy(false);
      setDel(null);
      router.refresh();
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <section>
        <h2 className="mb-3 text-lg font-extrabold text-navy-900">{L('कोर्स', 'Courses')} ({rows.length})</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">{L('अभी कोई कोर्स नहीं। दाईं ओर से बनाएँ।', 'No courses yet. Create one on the right.')}</p>
        ) : (
          <ul className="grid gap-2">
            {rows.map((c) => {
              const locked = isInstitute && !c.orgId;
              return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-white p-3">
                <div className="min-w-0">
                  <Link href={`/${locale}/admin/courses/studio/${c.id}`} className="font-bold text-navy-900 hover:underline">
                    {hi ? c.titleHi : c.titleEn}
                  </Link>
                  <div className="text-xs text-muted">{c.code} · {c.status} · {c.visibility}</div>
                  {locked ? <div className="mt-1 inline-block rounded-full bg-navy-100 px-2 py-0.5 text-xs font-extrabold text-navy-900">{L('RajyaRank का कोर्स · सिर्फ़ देखें', 'RajyaRank course · view only')}</div> : null}
                </div>
                <div className="flex items-center gap-2">
                  <Link href={`/${locale}/admin/courses/studio/${c.id}`} className="rounded-md border border-line px-2 py-1 text-xs font-bold text-navy-900 hover:bg-surface-soft">
                    {locked ? L('देखें', 'View') : L('प्रबंधन', 'Manage')}
                  </Link>
                  {!locked && (c.status === 'ACTIVE' || c.status === 'INACTIVE') ? (
                    <button
                      type="button"
                      disabled={toggleBusyId === c.id}
                      onClick={() => void toggleActive(c)}
                      className="rounded-md border border-line px-2 py-1 text-xs font-bold text-navy-900 hover:bg-surface-soft disabled:opacity-50"
                    >
                      {c.status === 'ACTIVE' ? L('निष्क्रिय करें', 'Deactivate') : L('सक्रिय करें', 'Activate')}
                    </button>
                  ) : null}
                  {locked ? null : (
                    <button type="button" onClick={() => setDel(c)} className="rounded-md border border-line px-2 py-1 text-xs font-bold text-danger hover:bg-orange-100/50">
                      {L('हटाएँ', 'Delete')}
                    </button>
                  )}
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="rounded-lg border border-line bg-white p-5">
        <h2 className="mb-3 text-lg font-extrabold text-navy-900">{L('नया कोर्स', 'New course')}</h2>
        <p className="mb-3 text-xs text-muted">
          {L('कोर्स स्टूडियो टेम्पलेट, बुनियादी जानकारी, पाठ्यक्रम, कंटेंट, मूल्य निर्धारण व प्रकाशन-तैयारी को एक ही प्रवाह में जोड़ता है।', 'Course Studio walks you through template, basics, curriculum, content, pricing, and publish-readiness in one flow.')}
        </p>
        <Link href={`/${locale}/admin/courses/studio/new`}>
          <Button className="w-full text-sm">{L('+ कोर्स स्टूडियो खोलें', '+ Open Course Studio')}</Button>
        </Link>
        <div className="mt-2">
          <CourseHowItWorksButton locale={locale} />
        </div>
      </section>

      <ConfirmDialog
        open={!!del}
        title={L('कोर्स हटाएँ?', 'Delete course?')}
        message={del ? (hi ? del.titleHi : del.titleEn) : ''}
        confirmLabel={L('हटाएँ', 'Delete')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        tone="danger"
        busy={busy}
        onConfirm={() => void removeCourse()}
        onCancel={() => setDel(null)}
      />
      <Toast message={toast?.text ?? null} tone={toast?.tone ?? 'success'} onDismiss={() => setToast(null)} />
    </div>
  );
}
