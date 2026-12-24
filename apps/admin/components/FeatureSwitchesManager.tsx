'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, ConfirmDialog, Toast } from '@rajyarank/ui';
import { FEATURES, type FeatureFlagView, type FeatureSetting } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatDateMedium } from '@/lib/format-date';

interface Institute { id: string; name: string }

export function FeatureSwitchesManager({ initial, institutes, locale }: { initial: FeatureFlagView[]; institutes: Institute[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [flags, setFlags] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState<FeatureFlagView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const nameOf = (f: FeatureFlagView) => (hi ? FEATURES[f.key].nameHi : FEATURES[f.key].nameEn);

  async function save(flag: FeatureFlagView, next: FeatureSetting) {
    setBusy(flag.key);
    setError(null);
    try {
      const saved = await apiFetch<FeatureFlagView>(`/admin/feature-flags/${flag.key}`, { method: 'PUT', body: JSON.stringify(next) });
      setFlags((all) => all.map((f) => (f.key === saved.key ? saved : f)));
      setEditing(null);
      setToast(L(`सहेजा गया: ${nameOf(flag)}`, `Saved: ${nameOf(flag)}`));
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(null);
      setConfirmOff(null);
    }
  }

  function status(f: FeatureFlagView): { label: string; tone: string } {
    if (!f.enabled) return { label: L('बंद', 'Off'), tone: 'bg-[#fff1f2] text-danger' };
    const limits = [
      f.orgIds.length ? L(`${f.orgIds.length} संस्थान`, `${f.orgIds.length} institute${f.orgIds.length > 1 ? 's' : ''}`) : null,
      f.percent !== null ? L(`${f.percent}% छात्र`, `${f.percent}% of students`) : null,
    ].filter(Boolean);
    if (limits.length) return { label: L(`सीमित: ${limits.join(' + ')}`, `Limited: ${limits.join(' + ')}`), tone: 'bg-orange-100 text-orange-600' };
    return { label: L('सबके लिए चालू', 'On for everyone'), tone: 'bg-teal-100 text-teal-600' };
  }

  return (
    <div className="grid max-w-4xl gap-3">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {flags.map((f) => {
        const def = FEATURES[f.key];
        const s = status(f);
        return (
          <section key={f.key} data-feature={f.key} className="rounded-lg border border-line bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-64">
                <h2 className="text-base font-extrabold text-navy-900">{nameOf(f)}</h2>
                <p className="mt-1 text-xs text-muted"><strong>{L('बंद करने पर:', 'When off:')}</strong> {hi ? def.descHi : def.descEn}</p>
                <span className={`mt-2 inline-block rounded-full px-2.5 py-1 text-[11px] font-black ${s.tone}`}>{s.label}</span>
                {f.updatedAt ? (
                  <span className="ml-2 text-[11px] text-muted">
                    {L('बदला गया', 'Changed')} {formatDateMedium(f.updatedAt, locale)}{f.updatedByName ? ` · ${f.updatedByName}` : ''}
                  </span>
                ) : null}
              </div>
              <div className="flex gap-2">
                {def.orgs || def.percent ? (
                  <Button type="button" variant="outline" className="min-h-[40px] px-4 text-sm" aria-expanded={editing === f.key} onClick={() => setEditing(editing === f.key ? null : f.key)}>
                    {L('किसके लिए', 'Who gets it')}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant={f.enabled ? 'secondary' : 'primary'}
                  className="min-h-[40px] px-4 text-sm"
                  loading={busy === f.key}
                  onClick={() => (f.enabled ? setConfirmOff(f) : void save(f, { enabled: true, orgIds: f.orgIds, percent: f.percent }))}
                >
                  {f.enabled ? L('बंद करें', 'Turn off') : L('चालू करें', 'Turn on')}
                </Button>
              </div>
            </div>
            {editing === f.key ? <LimitsForm flag={f} institutes={institutes} locale={locale} busy={busy === f.key} onSave={(next) => void save(f, next)} /> : null}
          </section>
        );
      })}
      <ConfirmDialog
        open={!!confirmOff}
        title={confirmOff ? L(`${nameOf(confirmOff)} बंद करें?`, `Turn off ${nameOf(confirmOff)}?`) : ''}
        message={confirmOff ? `${hi ? FEATURES[confirmOff.key].descHi : FEATURES[confirmOff.key].descEn} ${L('असर 30 सेकंड के अंदर दिखेगा।', 'This takes effect within 30 seconds.')}` : ''}
        confirmLabel={L('बंद करें', 'Turn off')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        busy={busy !== null}
        onConfirm={() => { if (confirmOff) void save(confirmOff, { enabled: false, orgIds: confirmOff.orgIds, percent: confirmOff.percent }); }}
        onCancel={() => setConfirmOff(null)}
      />
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}

function LimitsForm({ flag, institutes, locale, busy, onSave }: { flag: FeatureFlagView; institutes: Institute[]; locale: 'hi' | 'en'; busy: boolean; onSave: (s: FeatureSetting) => void }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const def = FEATURES[flag.key];
  const [orgIds, setOrgIds] = useState(flag.orgIds);
  const [percent, setPercent] = useState(flag.percent === null ? '' : String(flag.percent));
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const shown = institutes.filter((i) => i.name.toLowerCase().includes(query.trim().toLowerCase()));

  function submit() {
    const p = percent.trim() === '' ? null : Number(percent);
    if (p !== null && (!Number.isInteger(p) || p < 1 || p > 99)) {
      setProblem(L('1 से 99 तक की पूरी संख्या लिखें, या सभी छात्रों के लिए खाली छोड़ें।', 'Enter a whole number from 1 to 99, or leave it empty for all students.'));
      return;
    }
    setProblem(null);
    onSave({ enabled: flag.enabled, orgIds, percent: p });
  }

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(); }} className="mt-4 grid gap-4 border-t border-line pt-4">
      <p className="text-xs text-muted">
        {def.orgs && def.percent
          ? L('कुछ न चुनें तो सबको मिलेगा। दोनों भरें तो चुने हुए संस्थानों को, और बाकी छात्रों में से इतने प्रतिशत को मिलेगा।', 'Leave both empty to give it to everyone. Fill in both to give it to the chosen institutes, plus this percent of other students.')
          : L('खाली छोड़ें तो सबको मिलेगा।', 'Leave it empty to give it to everyone.')}
      </p>
      {def.orgs ? (
        <fieldset>
          <legend className="mb-1 text-xs font-bold text-navy-900">{L('केवल ये संस्थान', 'Only these institutes')} ({orgIds.length})</legend>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={L('संस्थान खोजें', 'Search institutes')}
            placeholder={L('संस्थान खोजें', 'Search institutes')}
            className="mb-2 w-full max-w-sm rounded-md border border-line px-3 py-1.5 text-sm"
          />
          <div className="grid max-h-44 gap-1 overflow-y-auto rounded-md border border-line p-2 sm:grid-cols-2">
            {shown.map((i) => (
              <label key={i.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={orgIds.includes(i.id)} onChange={(e) => setOrgIds((ids) => (e.target.checked ? [...ids, i.id] : ids.filter((x) => x !== i.id)))} />
                {i.name}
              </label>
            ))}
            {shown.length === 0 ? <p className="text-xs text-muted">{L('कोई संस्थान नहीं मिला।', 'No institute found.')}</p> : null}
          </div>
        </fieldset>
      ) : null}
      {def.percent ? (
        <div>
          <label htmlFor={`percent-${flag.key}`} className="mb-1 block text-xs font-bold text-navy-900">{L('छात्रों का प्रतिशत (1 से 99)', 'Percent of students (1 to 99)')}</label>
          <input id={`percent-${flag.key}`} inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)} className="w-28 rounded-md border border-line px-3 py-1.5 text-sm" />
        </div>
      ) : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      <Button type="submit" loading={busy} className="min-h-[40px] justify-self-start px-4 text-sm">{L('सहेजें', 'Save')}</Button>
    </form>
  );
}
