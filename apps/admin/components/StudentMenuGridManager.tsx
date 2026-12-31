'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, ConfirmDialog, Toast } from '@rajyarank/ui';
import {
  STUDENT_AGE_GROUP_LABELS,
  STUDENT_MENU_ITEM_KEYS,
  STUDENT_MENU_ITEM_LABELS,
  studentMenuGroupsWithoutLearning,
  type StudentAgeGroup,
  type StudentMenuGridView,
  type StudentMenuItemKey,
} from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { formatDateMedium } from '@/lib/format-date';

const GROUPS: StudentAgeGroup[] = [1, 2, 3, 4];

type Grid = Record<StudentMenuItemKey, StudentAgeGroup[]>;

function sees(grid: Grid, key: StudentMenuItemKey, group: StudentAgeGroup) {
  return grid[key].includes(group);
}

function toggle(grid: Grid, key: StudentMenuItemKey, group: StudentAgeGroup): Grid {
  const current = grid[key];
  const next = current.includes(group) ? current.filter((g) => g !== group) : [...current, group].sort();
  return { ...grid, [key]: next };
}

export function StudentMenuGridManager({ initial, locale }: { initial: StudentMenuGridView; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [grid, setGrid] = useState<Grid>(initial.grid);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const dirty = JSON.stringify(grid) !== JSON.stringify(saved.grid);
  const emptyGroups = studentMenuGroupsWithoutLearning(grid);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const view = await apiFetch<StudentMenuGridView>('/admin/student-menu-grid', { method: 'PUT', body: JSON.stringify(grid) });
      setSaved(view);
      setGrid(view.grid);
      setToast(L('ग्रिड सहेजी गई।', 'Grid saved.'));
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    setError(null);
    try {
      const view = await apiFetch<StudentMenuGridView>('/admin/student-menu-grid/reset', { method: 'POST' });
      setSaved(view);
      setGrid(view.grid);
      setToast(L('शुरुआती सेटिंग्स बहाल कर दी गईं।', 'Restored the starting settings.'));
      router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
      setConfirmReset(false);
    }
  }

  return (
    <div className="grid max-w-5xl gap-4">
      {error ? <Alert tone="error">{error}</Alert> : null}
      {saved.updatedAt ? (
        <p className="text-xs text-muted">
          {L('बदला गया', 'Changed')} {formatDateMedium(saved.updatedAt, locale)}{saved.updatedByName ? ` · ${saved.updatedByName}` : ''}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-line bg-[#f8f9fb] text-left">
              <th className="px-4 py-3 font-bold text-navy-900">{L('मेनू आइटम', 'Menu item')}</th>
              {GROUPS.map((g) => (
                <th key={g} className="px-4 py-3 text-center font-bold text-navy-900">
                  {hi ? STUDENT_AGE_GROUP_LABELS[g].hi : STUDENT_AGE_GROUP_LABELS[g].en}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {STUDENT_MENU_ITEM_KEYS.map((key) => (
              <tr key={key} className="border-b border-line last:border-0">
                <td className="px-4 py-2.5 font-semibold text-navy-900">{hi ? STUDENT_MENU_ITEM_LABELS[key].hi : STUDENT_MENU_ITEM_LABELS[key].en}</td>
                {GROUPS.map((g) => (
                  <td key={g} className="px-4 py-0.5 text-center">
                    <label className="inline-grid min-h-[44px] min-w-[44px] cursor-pointer place-items-center">
                    <input
                      type="checkbox"
                      className="h-5 w-5"
                      aria-label={`${hi ? STUDENT_MENU_ITEM_LABELS[key].hi : STUDENT_MENU_ITEM_LABELS[key].en} — ${hi ? STUDENT_AGE_GROUP_LABELS[g].hi : STUDENT_AGE_GROUP_LABELS[g].en}`}
                      checked={sees(grid, key, g)}
                      onChange={() => setGrid((cur) => toggle(cur, key, g))}
                    />
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {emptyGroups.length > 0 ? (
        <Alert tone="error">
          {L(
            `इन उम्र-समूहों के पास पढ़ने के लिए कुछ नहीं बचा: ${emptyGroups.map((g) => STUDENT_AGE_GROUP_LABELS[g].hi).join(', ')}। हर समूह में मेरे विषय, स्टडी प्लान, मेरे कोर्स या लाइव क्लासेस में से कम से कम एक रखें।`,
            `These age groups have nothing left to learn from: ${emptyGroups.map((g) => STUDENT_AGE_GROUP_LABELS[g].en).join(', ')}. Keep at least one of My subjects, Study plan, My courses or Live classes for every group.`,
          )}
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-[40px] px-4 text-sm" loading={busy} disabled={!dirty || emptyGroups.length > 0} onClick={() => void save()}>
          {L('सहेजें', 'Save')}
        </Button>
        <Button type="button" variant="outline" className="min-h-[40px] px-4 text-sm" onClick={() => setConfirmReset(true)}>
          {L('शुरुआती सेटिंग्स पर लौटें', 'Back to the starting settings')}
        </Button>
      </div>

      <section className="grid gap-3 sm:grid-cols-2">
        {GROUPS.map((g) => (
          <div key={g} className="rounded-lg border border-line bg-white p-4">
            <h3 className="mb-2 text-sm font-extrabold text-navy-900">{hi ? STUDENT_AGE_GROUP_LABELS[g].hi : STUDENT_AGE_GROUP_LABELS[g].en}</h3>
            <ul className="grid gap-1 text-xs text-muted">
              {['home', ...STUDENT_MENU_ITEM_KEYS.filter((k) => sees(grid, k, g)), 'me', 'help'].map((k, i) => (
                <li key={`${k}-${i}`}>
                  {k === 'home' ? L('होम', 'Home') : k === 'me' ? L('मैं', 'Me') : k === 'help' ? L('सहायता', 'Help') : (hi ? STUDENT_MENU_ITEM_LABELS[k as StudentMenuItemKey].hi : STUDENT_MENU_ITEM_LABELS[k as StudentMenuItemKey].en)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <ConfirmDialog
        open={confirmReset}
        title={L('शुरुआती सेटिंग्स पर लौटें?', 'Back to the starting settings?')}
        message={L('यह अभी की ग्रिड को RajyaRank की सुझाई शुरुआती ग्रिड से बदल देगा।', 'This replaces the current grid with RajyaRank’s suggested starting grid.')}
        confirmLabel={L('लौटें', 'Restore')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        busy={busy}
        onConfirm={() => void reset()}
        onCancel={() => setConfirmReset(false)}
      />
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </div>
  );
}
