'use client';
import { useState } from 'react';
import { Alert, Button, Field } from '@rajyarank/ui';
import type { PlanExamAccess, StudentSubscriptionPlanView, UpdateStudentPlanSettings } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

/** Prices and limits of the plans students buy for the tutor and exam courses.
 *  A change applies to new purchases; paid time is never changed. */
export function StudentPlanSettings({ initial, locale }: { initial: StudentSubscriptionPlanView[]; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  return (
    <section className="mb-4 rounded-lg border border-line bg-white p-5">
      <h2 className="text-lg font-extrabold text-navy-900">{L('एक प्लान, एक कीमत', 'One plan, one price')}</h2>
      <p className="mb-4 mt-1 max-w-2xl text-sm text-muted">{L('कीमतों में GST शामिल है। बदलाव सिर्फ़ नई खरीद पर लागू होते हैं। खाली कीमत का मतलब है कि वह अवधि नहीं बिकती।', 'Prices include GST. Changes apply to new purchases only. Leave a price empty to not sell that length.')}</p>
      <div className="grid gap-3">{initial.map((p) => <PlanRow key={p.id} plan={p} locale={locale} />)}</div>
    </section>
  );
}

const rupeesText = (minor: number | null) => (minor === null ? '' : String(minor / 100));
const toMinor = (text: string) => (text ? Math.round(Number(text) * 100) : null);

function PlanRow({ plan, locale }: { plan: StudentSubscriptionPlanView; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const free = plan.code === 'FREE';
  const [saved, setSaved] = useState(plan);
  const [form, setForm] = useState({
    nameHi: plan.nameHi, nameEn: plan.nameEn,
    month: rupeesText(plan.priceMonthlyMinor), quarter: rupeesText(plan.priceQuarterlyMinor), year: rupeesText(plan.priceAnnualMinor),
    examAccess: plan.examAccess, freeDays: String(plan.freeDays ?? ''), active: plan.active,
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const set = (change: Partial<typeof form>) => { setForm((f) => ({ ...f, ...change })); setNote(null); };

  async function save() {
    if (!form.nameHi.trim() || !form.nameEn.trim()) return setNote({ tone: 'error', text: L('दोनों नाम भरें।', 'Enter both names.') });
    const wanted: UpdateStudentPlanSettings = free
      ? { nameHi: form.nameHi.trim(), nameEn: form.nameEn.trim(), freeDays: Number(form.freeDays) || null }
      : { nameHi: form.nameHi.trim(), nameEn: form.nameEn.trim(), priceMonthlyMinor: toMinor(form.month) ?? 0, priceQuarterlyMinor: toMinor(form.quarter), priceAnnualMinor: toMinor(form.year), examAccess: form.examAccess, active: form.active };
    // Only what changed, so two people editing don't undo each other.
    const change = Object.fromEntries(Object.entries(wanted).filter(([k, v]) => saved[k as keyof typeof saved] !== v));
    if (!Object.keys(change).length) return setNote({ tone: 'success', text: L('कुछ बदला नहीं।', 'Nothing to save.') });
    setBusy(true);
    try {
      setSaved(await apiFetch<StudentSubscriptionPlanView>(`/admin/student-plans/settings/${plan.id}`, { method: 'PATCH', body: JSON.stringify(change) }));
      setNote({ tone: 'success', text: L('सेव हो गया।', 'Saved.') });
    } catch (e) {
      setNote({ tone: 'error', text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  }

  const price = (key: 'month' | 'quarter' | 'year', label: string) => (
    <Field label={label} name={`${plan.code}-${key}`} inputMode="decimal" value={form[key]} onChange={(e) => set({ [key]: e.target.value.replace(/[^\d.]/g, '') })} />
  );
  return (
    <details className="rounded-lg border border-line">
      <summary className="cursor-pointer px-4 py-3 text-sm font-extrabold text-navy-900">
        {hi ? saved.nameHi : saved.nameEn}
        <span className="ml-2 font-normal text-muted">
          {free ? L(`${saved.freeDays} दिन मुफ़्त`, `${saved.freeDays} free days`) : [[1, saved.priceMonthlyMinor], [3, saved.priceQuarterlyMinor], [12, saved.priceAnnualMinor]].filter(([, v]) => v).map(([m, v]) => `${L(`${m} महीने`, `${m} mo`)} ₹${(v! / 100).toLocaleString('en-IN')}`).join(' · ')}
          {saved.active ? '' : L(' · बंद', ' · Off')}
        </span>
      </summary>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} className="grid gap-3 border-t border-line p-4 sm:grid-cols-3">
        <Field label={L('नाम (हिन्दी)', 'Name (Hindi)')} name={`${plan.code}-hi`} value={form.nameHi} onChange={(e) => set({ nameHi: e.target.value })} />
        <Field label={L('नाम (English)', 'Name (English)')} name={`${plan.code}-en`} value={form.nameEn} onChange={(e) => set({ nameEn: e.target.value })} />
        <p className="self-end pb-3 text-xs text-muted">{L('ट्यूटर सवाल रोज़: ', 'Tutor questions a day: ')}{plan.dailyTutorQuestionCap ?? L('असीमित', 'Unlimited')}</p>
        {free ? (
          <Field label={L('मुफ़्त दिन', 'Free days')} name={`${plan.code}-days`} inputMode="numeric" value={form.freeDays} onChange={(e) => set({ freeDays: e.target.value.replace(/\D/g, '') })} />
        ) : (
          <>
            {price('month', L('1 महीना (₹)', '1 month (₹)'))}
            {price('quarter', L('3 महीने (₹)', '3 months (₹)'))}
            {price('year', L('12 महीने (₹)', '12 months (₹)'))}
            <label className="block text-xs font-bold text-muted">
              {L('परीक्षा कोर्स', 'Exam courses')}
              <select value={form.examAccess} onChange={(e) => set({ examAccess: e.target.value as PlanExamAccess })} className="mt-1 w-full rounded-md border border-line px-3 py-3 text-sm font-normal text-ink">
                <option value="NONE">{L('कोई नहीं', 'None')}</option>
                <option value="ONE_EXAM">{L('एक परीक्षा या विषय', 'One exam or subject')}</option>
                <option value="ALL_EXAMS">{L('सभी परीक्षाएँ', 'All exams')}</option>
              </select>
            </label>
            <label className="flex items-center gap-2 self-end pb-3 text-sm text-ink"><input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} /> {L('बिक्री चालू', 'On sale')}</label>
          </>
        )}
        <div className="grid gap-3 sm:col-span-3">
          {note ? <Alert tone={note.tone}>{note.text}</Alert> : null}
          <Button type="submit" loading={busy} className="sm:w-fit">{L('सेव करें', 'Save')}</Button>
        </div>
      </form>
    </details>
  );
}
