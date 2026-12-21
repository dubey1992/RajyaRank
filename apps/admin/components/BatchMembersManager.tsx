'use client';
import { useEffect, useMemo, useState } from 'react';
import type {
  BatchMatchCondition,
  BatchMatchFieldValue,
  BatchMatchPreviewView,
  BatchMatchRuleTemplateView,
  BatchMembershipView,
  BatchView,
} from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { Alert, Button, ConfirmDialog, Toast } from '@rajyarank/ui';
import type { CatalogRef } from './AssignmentsEditor';

const STATUS_TONE: Record<BatchMembershipView['status'], string> = {
  ACTIVE: 'bg-teal-100 text-success',
  WAITLISTED: 'bg-orange-100 text-warning',
  REMOVED: 'bg-line text-muted',
};

const QUALIFICATIONS: { value: string; hi: string; en: string }[] = [
  { value: '10TH', hi: '10वीं', en: '10th' },
  { value: '12TH', hi: '12वीं', en: '12th' },
  { value: 'GRADUATE', hi: 'स्नातक', en: 'Graduate' },
  { value: 'POSTGRADUATE', hi: 'स्नातकोत्तर', en: 'Postgraduate' },
  { value: 'TECHNICAL', hi: 'तकनीकी', en: 'Technical' },
];

const FIELD_OPTIONS: { value: BatchMatchFieldValue; hi: string; en: string }[] = [
  { value: 'stateId', hi: 'राज्य', en: 'State' },
  { value: 'targetExamId', hi: 'लक्ष्य परीक्षा', en: 'Target exam' },
  { value: 'qualification', hi: 'योग्यता', en: 'Qualification' },
];

interface ConditionRow extends BatchMatchCondition {
  uid: number;
}
let conditionUid = 0;
function newCondition(field: BatchMatchFieldValue = 'stateId'): ConditionRow {
  return { uid: conditionUid++, field, value: '' };
}

/** Students tab (BatchDetail) — roster, manual add (Phase 1: id/phone/email
 *  per line) plus smart-rule add (Phase 2: AND-combined state/target-exam/
 *  qualification conditions, live match preview, auto-fill or suggest-and-
 *  pick, optional saved template), move-to-another-batch, remove. The
 *  join-code self-enrol path (shown on the page header) applies here too —
 *  see the plan's correction #7, join-code/waitlist is not smart-batch-only. */
export function BatchMembersManager({ batchId, locale, states, exams }: { batchId: string; locale: 'hi' | 'en'; states: CatalogRef[]; exams: CatalogRef[] }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState<BatchMembershipView[] | null>(null);
  const [otherBatches, setOtherBatches] = useState<BatchView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<'MANUAL' | 'SMART'>('MANUAL');
  const [addText, setAddText] = useState('');
  const [adding, setAdding] = useState(false);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [moveFor, setMoveFor] = useState<BatchMembershipView | null>(null);
  const [moveTarget, setMoveTarget] = useState('');
  const [removeFor, setRemoveFor] = useState<BatchMembershipView | null>(null);

  // Smart-rule state
  const [templates, setTemplates] = useState<BatchMatchRuleTemplateView[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [conditions, setConditions] = useState<ConditionRow[]>([newCondition()]);
  const [preview, setPreview] = useState<BatchMatchPreviewView | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [applyChoice, setApplyChoice] = useState<'AUTO' | 'SUGGEST'>('AUTO');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [templateNameHi, setTemplateNameHi] = useState('');
  const [templateNameEn, setTemplateNameEn] = useState('');
  const [applying, setApplying] = useState(false);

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
  useEffect(() => { apiFetch<BatchMatchRuleTemplateView[]>('/admin/batch-match-templates').then(setTemplates).catch(() => setTemplates([])); }, []);

  const validConditions = useMemo(() => conditions.filter((c) => c.value.trim()), [conditions]);

  // Debounced live preview — refetches whenever the condition set changes.
  useEffect(() => {
    if (addMode !== 'SMART' || !validConditions.length) { setPreview(null); return; }
    setPreviewLoading(true);
    const handle = setTimeout(() => {
      apiFetch<BatchMatchPreviewView>(`/admin/batches/${batchId}/smart-rule/preview`, {
        method: 'POST',
        body: JSON.stringify({ conditions: validConditions.map(({ field, value }) => ({ field, value })) }),
      })
        .then((res) => { setPreview(res); setSelectedIds(new Set(res.students.map((s) => s.id))); })
        .catch(() => setPreview(null))
        .finally(() => setPreviewLoading(false));
    }, 400);
    return () => clearTimeout(handle);
  }, [batchId, addMode, JSON.stringify(validConditions.map(({ field, value }) => ({ field, value })))]);

  function valueOptionsFor(field: BatchMatchFieldValue): { value: string; label: string }[] {
    if (field === 'stateId') return states.map((s) => ({ value: s.id, label: hi ? s.nameHi : s.nameEn }));
    if (field === 'targetExamId') return exams.map((e) => ({ value: e.id, label: hi ? e.nameHi : e.nameEn }));
    return QUALIFICATIONS.map((q) => ({ value: q.value, label: hi ? q.hi : q.en }));
  }

  function applyTemplate(id: string) {
    setTemplateId(id);
    const tpl = templates.find((t) => t.id === id);
    if (!tpl) return;
    setConditions(tpl.conditions.map((c) => ({ ...c, uid: conditionUid++ })));
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submitSmartRule() {
    if (!validConditions.length) return;
    setApplying(true); setError(null);
    try {
      if (saveTemplate && templateNameHi.trim() && templateNameEn.trim()) {
        await apiFetch('/admin/batch-match-templates', {
          method: 'POST',
          body: JSON.stringify({ nameHi: templateNameHi.trim(), nameEn: templateNameEn.trim(), conditions: validConditions.map(({ field, value }) => ({ field, value })) }),
        });
        apiFetch<BatchMatchRuleTemplateView[]>('/admin/batch-match-templates').then(setTemplates).catch(() => {});
      }
      const res = await apiFetch<{ added: BatchMembershipView[] }>(`/admin/batches/${batchId}/smart-rule/apply`, {
        method: 'POST',
        body: JSON.stringify({
          conditions: validConditions.map(({ field, value }) => ({ field, value })),
          mode: applyChoice,
          ...(applyChoice === 'SUGGEST' ? { selectedStudentIds: [...selectedIds] } : {}),
        }),
      });
      setConditions([newCondition()]); setPreview(null); setTemplateId(''); setSaveTemplate(false); setTemplateNameHi(''); setTemplateNameEn('');
      await load();
      setToast(L(`${res.added.length} छात्र जोड़े गए।`, `${res.added.length} student(s) added.`));
    } catch (e) {
      setError((e as ApiError)?.message ?? L('छात्र जोड़ना विफल रहा।', 'Failed to add students.'));
    } finally {
      setApplying(false);
    }
  }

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
        <div className="mb-2 flex items-center justify-between">
          <div className="text-sm font-extrabold text-ink">{L('छात्र जोड़ें', 'Add students')}</div>
          <div className="flex gap-1 rounded-full border border-line bg-white p-0.5 text-xs font-bold">
            <button type="button" onClick={() => setAddMode('MANUAL')} className={`rounded-full px-2.5 py-1 ${addMode === 'MANUAL' ? 'bg-navy-950 text-white' : 'text-muted'}`}>{L('मैन्युअल', 'Manual')}</button>
            <button type="button" onClick={() => setAddMode('SMART')} className={`rounded-full px-2.5 py-1 ${addMode === 'SMART' ? 'bg-navy-950 text-white' : 'text-muted'}`}>{L('स्मार्ट नियम', 'Smart rule')}</button>
          </div>
        </div>

        {addMode === 'MANUAL' ? (
          <>
            <p className="mb-2 text-xs text-muted">
              {L('प्रति पंक्ति एक फ़ोन, ईमेल या यूज़र ID।', 'One phone, email, or user ID per line.')}
            </p>
            <textarea value={addText} onChange={(e) => setAddText(e.target.value)} rows={3} className="mb-2 w-full rounded-md border border-line px-3 py-2 text-sm" placeholder="9876543210" />
            {unresolved.length ? (
              <div className="mb-2"><Alert tone="info">{L(`मेल नहीं खाए: ${unresolved.join(', ')}`, `Did not match a student: ${unresolved.join(', ')}`)}</Alert></div>
            ) : null}
            <Button onClick={() => void submitAdd()} loading={adding} className="text-sm">{L('जोड़ें', 'Add')}</Button>
          </>
        ) : (
          <div className="grid gap-2">
            <p className="text-xs text-muted">
              {L('शर्तें जोड़ें (सभी का मिलान होना चाहिए) — मेल खाने वाले छात्रों की संख्या नीचे दिखेगी।', 'Add conditions (all must match) — the number of matching students shows below.')}
            </p>
            {templates.length ? (
              <select value={templateId} onChange={(e) => applyTemplate(e.target.value)} className="rounded-md border border-line px-2 py-1.5 text-sm">
                <option value="">{L('टेम्पलेट चुनें (वैकल्पिक)…', 'Choose a template (optional)…')}</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{hi ? t.nameHi : t.nameEn}</option>)}
              </select>
            ) : null}
            {conditions.map((c) => (
              <div key={c.uid} className="flex flex-wrap items-center gap-2">
                <select
                  value={c.field}
                  onChange={(e) => setConditions((rows2) => rows2.map((r) => (r.uid === c.uid ? { ...r, field: e.target.value as BatchMatchFieldValue, value: '' } : r)))}
                  className="rounded-md border border-line px-2 py-1.5 text-sm"
                >
                  {FIELD_OPTIONS.map((f) => <option key={f.value} value={f.value}>{hi ? f.hi : f.en}</option>)}
                </select>
                <select
                  value={c.value}
                  onChange={(e) => setConditions((rows2) => rows2.map((r) => (r.uid === c.uid ? { ...r, value: e.target.value } : r)))}
                  className="min-w-40 flex-1 rounded-md border border-line px-2 py-1.5 text-sm"
                >
                  <option value="">{L('मान चुनें…', 'Select value…')}</option>
                  {valueOptionsFor(c.field).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {conditions.length > 1 ? (
                  <button type="button" onClick={() => setConditions((rows2) => rows2.filter((r) => r.uid !== c.uid))} className="text-xs font-bold text-danger">{L('हटाएँ', 'Remove')}</button>
                ) : null}
              </div>
            ))}
            {conditions.length < 5 ? (
              <Button variant="outline" onClick={() => setConditions((rows2) => [...rows2, newCondition()])} className="text-sm">{L('+ शर्त जोड़ें', '+ Add condition')}</Button>
            ) : null}

            <div className="mt-1 text-sm font-bold text-ink">
              {previewLoading ? L('मिलान हो रहा है…', 'Matching…') : preview ? L(`${preview.matchCount} छात्र मेल खाते हैं`, `${preview.matchCount} student(s) match`) : null}
            </div>

            <div className="flex gap-4 text-xs font-bold text-ink">
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={applyChoice === 'AUTO'} onChange={() => setApplyChoice('AUTO')} /> {L('सभी को स्वतः जोड़ें', 'Auto-add all matches')}
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" checked={applyChoice === 'SUGGEST'} onChange={() => setApplyChoice('SUGGEST')} /> {L('चुनकर जोड़ें', 'Suggest and pick')}
              </label>
            </div>

            {applyChoice === 'SUGGEST' && preview?.students.length ? (
              <div className="max-h-40 overflow-y-auto rounded-md border border-line bg-white p-2">
                {preview.students.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 py-0.5 text-sm">
                    <input type="checkbox" checked={selectedIds.has(s.id)} onChange={() => toggleSelected(s.id)} /> {s.name}
                  </label>
                ))}
                {preview.matchCount > preview.students.length ? (
                  <p className="pt-1 text-xs text-muted">{L(`+${preview.matchCount - preview.students.length} और मेल खाते हैं (नहीं दिखाए गए)`, `+${preview.matchCount - preview.students.length} more match (not shown)`)}</p>
                ) : null}
              </div>
            ) : null}

            <label className="flex items-center gap-2 text-xs font-bold text-ink">
              <input type="checkbox" checked={saveTemplate} onChange={(e) => setSaveTemplate(e.target.checked)} /> {L('टेम्पलेट के रूप में सहेजें', 'Save as template')}
            </label>
            {saveTemplate ? (
              <div className="grid grid-cols-2 gap-2">
                <input value={templateNameHi} onChange={(e) => setTemplateNameHi(e.target.value)} placeholder={L('नाम (हिन्दी)', 'Name (Hindi)')} className="rounded-md border border-line px-2 py-1.5 text-sm" />
                <input value={templateNameEn} onChange={(e) => setTemplateNameEn(e.target.value)} placeholder={L('नाम (English)', 'Name (English)')} className="rounded-md border border-line px-2 py-1.5 text-sm" />
              </div>
            ) : null}

            <Button
              onClick={() => void submitSmartRule()}
              loading={applying}
              disabled={!validConditions.length || (applyChoice === 'SUGGEST' && !selectedIds.size)}
              className="text-sm"
            >
              {L('मेल खाने वाले छात्र जोड़ें', 'Add matched students')}
            </Button>
          </div>
        )}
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
