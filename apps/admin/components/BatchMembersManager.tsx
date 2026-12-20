'use client';
import { useEffect, useState } from 'react';
import type { BatchMembershipView, BatchView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { Alert, Button, ConfirmDialog, Toast } from '@rajyarank/ui';

const STATUS_TONE: Record<BatchMembershipView['status'], string> = {
  ACTIVE: 'bg-teal-100 text-success',
  WAITLISTED: 'bg-orange-100 text-warning',
  REMOVED: 'bg-line text-muted',
};

/** Students tab (BatchDetail) — roster, manual add (Phase 1: id/phone/email
 *  per line, no CSV/smart-rule UI), move-to-another-batch, remove. The
 *  join-code self-enrol path (shown on the page header) applies here too —
 *  see the plan's correction #7, join-code/waitlist is not smart-batch-only. */
export function BatchMembersManager({ batchId, locale }: { batchId: string; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState<BatchMembershipView[] | null>(null);
  const [otherBatches, setOtherBatches] = useState<BatchView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addText, setAddText] = useState('');
  const [adding, setAdding] = useState(false);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [moveFor, setMoveFor] = useState<BatchMembershipView | null>(null);
  const [moveTarget, setMoveTarget] = useState('');
  const [removeFor, setRemoveFor] = useState<BatchMembershipView | null>(null);

  async function load() {
    try {
      setError(null);
      setRows(await apiFetch<BatchMembershipView[]>(`/admin/batches/${batchId}/members`));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('सूची लोड करना विफल रहा।', 'Failed to load the roster.'));
    }
  }
  useEffect(() => { void load(); }, [batchId]);
  useEffect(() => { apiFetch<BatchView[]>('/admin/batches').then(setOtherBatches).catch(() => setOtherBatches([])); }, []);

  async function submitAdd() {
    const identifiers = addText.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!identifiers.length) return;
    setAdding(true); setError(null); setUnresolved([]);
    try {
      const res = await apiFetch<{ added: BatchMembershipView[]; unresolvedIdentifiers: string[] }>(`/admin/batches/${batchId}/members`, {
        method: 'POST',
        body: JSON.stringify({ identifiers, method: 'MANUAL' }),
      });
      setUnresolved(res.unresolvedIdentifiers);
      setAddText('');
      await load();
      setToast(L(`${res.added.length} छात्र जोड़े गए।`, `${res.added.length} student(s) added.`));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('छात्र जोड़ना विफल रहा।', 'Failed to add students.'));
    } finally {
      setAdding(false);
    }
  }

  async function confirmMove() {
    if (!moveFor || !moveTarget) return;
    setBusyId(moveFor.id);
    try {
      await apiFetch(`/admin/batches/${batchId}/members/${moveFor.id}/move`, { method: 'PATCH', body: JSON.stringify({ targetBatchId: moveTarget }) });
      setMoveFor(null); setMoveTarget('');
      await load();
      setToast(L('छात्र स्थानांतरित किया गया।', 'Student moved.'));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('स्थानांतरण विफल रहा।', 'Move failed.'));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmRemove() {
    if (!removeFor) return;
    setBusyId(removeFor.id);
    try {
      await apiFetch(`/admin/batches/${batchId}/members/${removeFor.id}`, { method: 'DELETE' });
      setRemoveFor(null);
      await load();
      setToast(L('छात्र हटाया गया।', 'Student removed.'));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('हटाना विफल रहा।', 'Remove failed.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

      <div className="mb-4 rounded-md border border-dashed border-line bg-surface-soft p-3">
        <div className="mb-1 text-sm font-extrabold text-ink">{L('छात्र जोड़ें', 'Add students')}</div>
        <p className="mb-2 text-xs text-muted">
          {L('केवल मैन्युअल जोड़ — प्रति पंक्ति एक फ़ोन, ईमेल या यूज़र ID।', 'Manual add only — one phone, email, or user ID per line.')}
        </p>
        <textarea value={addText} onChange={(e) => setAddText(e.target.value)} rows={3} className="mb-2 w-full rounded-md border border-line px-3 py-2 text-sm" placeholder="9876543210" />
        {unresolved.length ? (
          <div className="mb-2"><Alert tone="info">{L(`मेल नहीं खाए: ${unresolved.join(', ')}`, `Did not match a student: ${unresolved.join(', ')}`)}</Alert></div>
        ) : null}
        <Button onClick={() => void submitAdd()} loading={adding} className="text-sm">{L('जोड़ें', 'Add')}</Button>
      </div>

      {rows === null ? (
        <p className="text-sm text-muted">{L('लोड हो रहा है…', 'Loading…')}</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">{L('अभी तक कोई छात्र नहीं जुड़ा।', 'No students added yet.')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">{L('नाम', 'Name')}</th>
                <th className="px-3 py-2">{L('स्थिति', 'Status')}</th>
                <th className="px-3 py-2">{L('तरीका', 'Method')}</th>
                <th className="px-3 py-2 text-right">{L('क्रियाएँ', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((m) => (
                <tr key={m.id} className={busyId === m.id ? 'opacity-50' : ''}>
                  <td className="px-3 py-2">
                    <div className="font-bold text-ink">{m.studentName}</div>
                    {m.studentPhone ? <div className="text-xs text-muted">{m.studentPhone}</div> : null}
                  </td>
                  <td className="px-3 py-2"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-extrabold ${STATUS_TONE[m.status]}`}>{m.status}</span></td>
                  <td className="px-3 py-2 text-xs text-muted">{m.method}</td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-2">
                      <button type="button" disabled={busyId === m.id} onClick={() => { setMoveFor(m); setMoveTarget(''); }} className="text-xs font-bold text-navy-900 hover:underline">{L('स्थानांतरित करें', 'Move')}</button>
                      <button type="button" disabled={busyId === m.id} onClick={() => setRemoveFor(m)} className="text-xs font-bold text-danger hover:underline">{L('हटाएँ', 'Remove')}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {moveFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" onClick={() => setMoveFor(null)}>
          <div className="w-full max-w-sm rounded-lg border border-line bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-lg font-black text-navy-900">{L('बैच में स्थानांतरित करें', 'Move to batch')}</h3>
            <select value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)} className="mb-3 w-full rounded-md border border-line px-3 py-2 text-sm">
              <option value="">{L('बैच चुनें…', 'Select batch…')}</option>
              {otherBatches.filter((b) => b.id !== batchId).map((b) => <option key={b.id} value={b.id}>{hi ? b.nameHi : b.nameEn} ({b.code})</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-md border border-line px-3 py-2 text-sm font-bold" onClick={() => setMoveFor(null)}>{L('रद्द करें', 'Cancel')}</button>
              <Button onClick={() => void confirmMove()} disabled={!moveTarget} loading={busyId === moveFor.id}>{L('स्थानांतरित करें', 'Move')}</Button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={!!removeFor}
        title={L('छात्र हटाएँ?', 'Remove student?')}
        message={removeFor ? L(`${removeFor.studentName} को इस बैच से हटाया जाएगा।`, `${removeFor.studentName} will be removed from this batch.`) : undefined}
        confirmLabel={L('हटाएँ', 'Remove')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        tone="danger"
        busy={!!busyId}
        onConfirm={() => void confirmRemove()}
        onCancel={() => setRemoveFor(null)}
      />
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}
