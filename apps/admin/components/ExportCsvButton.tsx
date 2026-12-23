'use client';
import { useState } from 'react';
import { apiDownload, type ApiError } from '@/lib/api';

/** Small reusable "Export CSV" trigger — same apiDownload path
 *  TestRecordsManager already uses, just factored out since the
 *  register/report pages that need it (fix-note item 8) are server
 *  components and can't call apiDownload directly. */
export function ExportCsvButton({ path, filename, label }: { path: string; filename: string; label: string }) {
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setExporting(true);
    setError(null);
    try {
      await apiDownload(path, filename);
    } catch (e) {
      setError((e as ApiError).message ?? 'Export failed.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={exporting}
        className="rounded-md border border-line bg-white px-3 py-2 text-xs font-bold text-navy-900 hover:bg-surface-soft disabled:opacity-50"
      >
        {exporting ? '…' : label}
      </button>
      {error ? <span className="text-[11px] text-danger">{error}</span> : null}
    </div>
  );
}
