'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { BatchView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { Alert } from '@rajyarank/ui';
import { SearchInput } from './SearchInput';
import { CreateBatchWizard } from './CreateBatchWizard';

const STATUS_TONE: Record<BatchView['status'], string> = {
  DRAFT: 'bg-line text-muted',
  ADMISSIONS_OPEN: 'bg-teal-100 text-success',
  RUNNING: 'bg-navy-100 text-navy-900',
  COMPLETED: 'bg-orange-100 text-warning',
  ARCHIVED: 'bg-line text-muted',
};

const MODE_LABEL: Record<BatchView['mode'], { hi: string; en: string }> = {
  OFFLINE: { hi: 'ऑफ़लाइन', en: 'Offline' },
  ONLINE: { hi: 'ऑनलाइन', en: 'Online' },
  HYBRID: { hi: 'हाइब्रिड', en: 'Hybrid' },
};

/** Main (Batches list) screen — KPI tiles, filter/search, batch cards, and
 *  the Create-Batch wizard trigger. Filtering follows StaffTable.tsx's own
 *  convention exactly: a client-side re-fetch via apiFetch on every search/
 *  filter change, not URL query params — this codebase doesn't use the
 *  latter for list filters (see Staff/Manage Students). */
export function BatchesManager({ initial, locale }: { initial: BatchView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState<BatchView[]>(initial);
  const [status, setStatus] = useState<BatchView['status'] | ''>('');
  const [error, setError] = useState<string | null>(null);

  async function refetch(nextSearch: string, nextStatus: BatchView['status'] | '') {
    try {
      setError(null);
      const params = new URLSearchParams();
      if (nextSearch) params.set('search', nextSearch);
      if (nextStatus) params.set('status', nextStatus);
      const qs = params.toString();
      setRows(await apiFetch<BatchView[]>(`/admin/batches${qs ? `?${qs}` : ''}`));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('सूची लोड करना विफल रहा।', 'Failed to load batches.'));
    }
  }

  const totalStudents = rows.reduce((sum, b) => sum + b.studentCount, 0);
  const totalWaitlisted = rows.reduce((sum, b) => sum + b.waitlistCount, 0);

  return (
    <section>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-md border border-line bg-surface-soft p-3">
          <div className="text-xs font-extrabold uppercase text-muted">{L('कुल बैच', 'Total batches')}</div>
          <div className="mt-1 text-xl font-black text-navy-950">{rows.length}</div>
        </div>
        <div className="rounded-md border border-line bg-surface-soft p-3">
          <div className="text-xs font-extrabold uppercase text-muted">{L('सक्रिय छात्र', 'Active students')}</div>
          <div className="mt-1 text-xl font-black text-navy-950">{totalStudents}</div>
        </div>
        <div className="rounded-md border border-line bg-surface-soft p-3">
          <div className="text-xs font-extrabold uppercase text-muted">{L('वेटलिस्ट', 'Waitlisted')}</div>
          <div className="mt-1 text-xl font-black text-navy-950">{totalWaitlisted}</div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput placeholder={L('बैच खोजें…', 'Search batches…')} onSearch={(q) => void refetch(q, status)} />
          <select
            value={status}
            onChange={(e) => { const next = e.target.value as BatchView['status'] | ''; setStatus(next); void refetch('', next); }}
            className="rounded-md border border-line px-2 py-2 text-sm"
          >
            <option value="">{L('सभी स्थिति', 'All statuses')}</option>
            <option value="DRAFT">{L('ड्राफ़्ट', 'Draft')}</option>
            <option value="ADMISSIONS_OPEN">{L('प्रवेश खुला', 'Admissions open')}</option>
            <option value="RUNNING">{L('चल रहा', 'Running')}</option>
            <option value="COMPLETED">{L('पूर्ण', 'Completed')}</option>
            <option value="ARCHIVED">{L('संग्रहीत', 'Archived')}</option>
          </select>
        </div>
        <CreateBatchWizard locale={locale} />
      </div>

      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

      {rows.length === 0 ? (
        <p className="text-sm text-muted">{L('कोई बैच नहीं मिला।', 'No batches found.')}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((b) => (
            <Link key={b.id} href={`/${locale}/admin/batches/${b.id}`} className="rounded-lg border border-line bg-white p-4 transition hover:border-orange-500">
              <div className="mb-1 flex items-start justify-between gap-2">
                <div className="font-extrabold text-navy-900">{hi ? b.nameHi : b.nameEn}</div>
                <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-extrabold ${STATUS_TONE[b.status]}`}>{b.status}</span>
              </div>
              <div className="mb-2 text-xs text-muted">{b.code} · {hi ? b.courseTitleHi : b.courseTitleEn}</div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-muted">
                <span className="rounded-full bg-line px-2 py-0.5">{hi ? MODE_LABEL[b.mode].hi : MODE_LABEL[b.mode].en}</span>
                <span>{L(`${b.studentCount} छात्र`, `${b.studentCount} student(s)`)}</span>
                {b.waitlistCount ? <span>{L(`${b.waitlistCount} वेटलिस्ट`, `${b.waitlistCount} waitlisted`)}</span> : null}
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
