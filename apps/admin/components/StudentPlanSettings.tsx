'use client';
import { useState } from 'react';
import { Alert, Button, Field } from '@rajyarank/ui';
import { MAX_FAMILY_CHILDREN, TUTOR_PHOTOS_PER_DAY, type PlanExamAccess, type StudentSubscriptionPlanView, type UpdateStudentPlanSettings } from '@rajyarank/contracts';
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
const limitText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
const toLimit = (text: string) => (text ? Number(text) : null);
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
    messages: limitText(plan.tutorMessagesPerDay), photos: limitText(plan.photosPerDay), lookups: limitText(plan.lookupsPerDay), syllabuses: limitText(plan.syllabusesPerMonth),
    aiTests: limitText(plan.aiTestsPerDay), aiTestSize: limitText(plan.aiTestMaxQuestions),
    papers: limitText(plan.papersMarkedPerDay), written: limitText(plan.writtenAnswersPerDay),
    children: limitText(plan.maxChildren),
  });
  // An older server doesn't send them.
  const hasLimits = plan.tutorMessagesPerDay !== undefined;
  const hasAiTests = plan.aiTestsPerDay !== undefined;
  const hasMarking = plan.papersMarkedPerDay !== undefined;
  const family = plan.maxChildren !== null && plan.maxChildren !== undefined;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const set = (change: Partial<typeof form>) => { setForm((f) => ({ ...f, ...change })); setNote(null); };

  async function save() {
    if (!form.nameHi.trim() || !form.nameEn.trim()) return setNote({ tone: 'error', text: L('दोनों नाम भरें।', 'Enter both names.') });
    const wanted: UpdateStudentPlanSettings = free
      ? { nameHi: form.nameHi.trim(), nameEn: form.nameEn.trim(), freeDays: Number(form.freeDays) || null }
      : { nameHi: form.nameHi.trim(), nameEn: form.nameEn.trim(), priceMonthlyMinor: toMinor(form.month) ?? 0, priceQuarterlyMinor: toMinor(form.quarter), priceAnnualMinor: toMinor(form.year), examAccess: form.examAccess, active: form.active };
    if (hasLimits) Object.assign(wanted, { tutorMessagesPerDay: toLimit(form.messages), photosPerDay: toLimit(form.photos), lookupsPerDay: toLimit(form.lookups), syllabusesPerMonth: toLimit(form.syllabuses) });
    if (hasAiTests) Object.assign(wanted, { aiTestsPerDay: toLimit(form.aiTests), aiTestMaxQuestions: toLimit(form.aiTestSize) });
    if (hasMarking) Object.assign(wanted, { papersMarkedPerDay: toLimit(form.papers), writtenAnswersPerDay: toLimit(form.written) });
    if ((wanted.papersMarkedPerDay ?? 0) > 100 || (wanted.writtenAnswersPerDay ?? 0) > 100) return setNote({ tone: 'error', text: L('जाँच की सीमा रोज़ 100 तक रख सकते हैं।', 'Marking limits can be 100 a day at most.') });
    if (family) {
      const children = Number(form.children);
      if (!(children >= 1 && children <= MAX_FAMILY_CHILDREN)) return setNote({ tone: 'error', text: L(`इस प्लान पर 1 से ${MAX_FAMILY_CHILDREN} बच्चे रख सकते हैं।`, `Set 1 to ${MAX_FAMILY_CHILDREN} children on this plan.`) });
      wanted.maxChildren = children;
    }
    if (wanted.tutorMessagesPerDay === 0) return setNote({ tone: 'error', text: L('रोज़ कम से कम 1 सवाल रखें।', 'Allow at least 1 question a day.') });
    if ((wanted.photosPerDay ?? 0) > TUTOR_PHOTOS_PER_DAY) return setNote({ tone: 'error', text: L(`फ़ोटो रोज़ ${TUTOR_PHOTOS_PER_DAY} तक रख सकते हैं।`, `Photos can be ${TUTOR_PHOTOS_PER_DAY} a day at most.`) });
    if (wanted.aiTestMaxQuestions !== undefined && wanted.aiTestMaxQuestions !== null && wanted.aiTestMaxQuestions < 10) return setNote({ tone: 'error', text: L('एक टेस्ट में कम से कम 10 सवाल रखें।', 'Allow at least 10 questions in one test.') });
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
  const limit = (key: 'messages' | 'photos' | 'lookups' | 'syllabuses', label: string) => (
    <Field label={label} name={`${plan.code}-${key}`} inputMode="numeric" maxLength={4} value={form[key]} onChange={(e) => set({ [key]: e.target.value.replace(/\D/g, '') })} />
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
        <p className="self-end pb-3 text-xs text-muted">{hasLimits ? L('स्विच बंद होने पर ट्यूटर सवाल रोज़: ', 'Tutor questions a day with the switch off: ') : L('ट्यूटर सवाल रोज़: ', 'Tutor questions a day: ')}{plan.dailyTutorQuestionCap ?? L('असीमित', 'Unlimited')}</p>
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
        {family ? (
          <fieldset className="grid gap-3 border-t border-line pt-3 sm:col-span-3 sm:grid-cols-3">
            <legend className="sr-only">{L('परिवार', 'Family')}</legend>
            <Field label={L('इस प्लान पर बच्चे', 'Children on this plan')} name={`${plan.code}-children`} inputMode="numeric" maxLength={1} value={form.children} onChange={(e) => set({ children: e.target.value.replace(/\D/g, '') })} />
            <div className="self-center text-sm text-ink sm:col-span-2">
              <p className="font-bold">{L('नीचे की हर सीमा हर बच्चे के लिए अलग है।', 'Every limit below is for each child separately.')}</p>
              {hasLimits ? <p data-testid="family-questions">{form.messages && form.children
                ? L(`हर बच्चे को रोज़ ${form.messages} सवाल। पूरा परिवार एक दिन में ज़्यादा से ज़्यादा ${Number(form.messages) * Number(form.children)} सवाल पूछ सकता है।`, `${form.messages} questions a day for each child. The whole family could ask up to ${Number(form.messages) * Number(form.children)} a day.`)
                : L('सवालों की कोई सीमा नहीं है, इसलिए पूरे परिवार की भी नहीं।', 'Questions have no limit, so neither does the whole family.')}</p> : null}
            </div>
            <p className="text-xs text-muted sm:col-span-3">{L('संख्या बढ़ाने पर सभी परिवारों को तुरंत जगह मिलती है। घटाने पर कोई बच्चा नहीं हटता: जिस परिवार ने भुगतान कर दिया है, उसकी जगहें अगले भुगतान तक बनी रहती हैं।', 'A higher number gives every family a place at once. A lower one removes nobody: a family that has paid keeps its places until it next pays.')}</p>
          </fieldset>
        ) : null}
        {hasLimits ? (
          <fieldset className="grid gap-3 border-t border-line pt-3 sm:col-span-3 sm:grid-cols-4">
            <legend className="sr-only">{L('ट्यूटर की सीमाएँ', 'Tutor limits')}</legend>
            {limit('messages', L('सवाल, रोज़', 'Questions a day'))}
            {limit('photos', L('फ़ोटो, रोज़', 'Photos a day'))}
            {limit('lookups', L('आधिकारिक खोज, रोज़', 'Official look-ups a day'))}
            {limit('syllabuses', L('नए सिलेबस, हर महीने', 'New syllabuses a month'))}
            <p className="text-xs text-muted sm:col-span-4">{L('ये सीमाएँ तब लगती हैं जब "साफ़ और उचित सीमाएँ" स्विच चालू हो, और इस प्लान के हर छात्र पर तुरंत लगती हैं। खाली का मतलब कोई सीमा नहीं (फ़ोटो 40 तक)।', 'Used while the “Fair, clear limits” switch is on, and then at once for every student on this plan. Empty means no limit (photos: 40 at most).')}</p>
          </fieldset>
        ) : null}
        {hasAiTests ? (
          <fieldset className="grid gap-3 border-t border-line pt-3 sm:col-span-3 sm:grid-cols-4">
            <legend className="sr-only">{L('AI टेस्ट मेकर की सीमाएँ (AU-01)', 'AI test maker limits (AU-01)')}</legend>
            <Field label={L('AI टेस्ट, रोज़', 'AI tests a day')} name={`${plan.code}-ai-tests`} inputMode="numeric" maxLength={3} value={form.aiTests} onChange={(e) => set({ aiTests: e.target.value.replace(/\D/g, '') })} />
            <Field label={L('एक टेस्ट में ज़्यादा से ज़्यादा सवाल', 'Most questions in one test')} name={`${plan.code}-ai-test-size`} inputMode="numeric" maxLength={3} value={form.aiTestSize} onChange={(e) => set({ aiTestSize: e.target.value.replace(/\D/g, '') })} />
            <p className="text-xs text-muted sm:col-span-4">{L('ये सीमाएँ हमेशा लगती हैं, चाहे "साफ़ और उचित सीमाएँ" स्विच कैसा भी हो। खाली का मतलब कोई सीमा नहीं (एक टेस्ट में ज़्यादा से ज़्यादा 100 सवाल)।', 'These always apply, whatever the “Fair, clear limits” switch is set to. Empty means no limit (100 questions at most in one test).')}</p>
          </fieldset>
        ) : null}
        {hasMarking ? (
          <fieldset className="grid gap-3 border-t border-line pt-3 sm:col-span-3 sm:grid-cols-4">
            <legend className="sr-only">{L('AI जाँच की सीमाएँ', 'AI marking limits')}</legend>
            <Field label={L('AI से जाँचे पेपर, रोज़', 'Papers marked by AI a day')} name={`${plan.code}-papers-marked`} inputMode="numeric" maxLength={3} value={form.papers} onChange={(e) => set({ papers: e.target.value.replace(/\D/g, '') })} />
            <Field label={L('जाँचे लिखित उत्तर, रोज़', 'Written answers marked a day')} name={`${plan.code}-written-answers`} inputMode="numeric" maxLength={3} value={form.written} onChange={(e) => set({ written: e.target.value.replace(/\D/g, '') })} />
            <p className="text-xs text-muted sm:col-span-4">{L('ये सीमाएँ हमेशा लगती हैं। खाली का मतलब कोई सीमा नहीं, और हर जाँच पर AI का खर्च आता है।', 'These always apply. Empty means no limit, and every marking costs AI usage.')}</p>
          </fieldset>
        ) : null}
        <div className="grid gap-3 sm:col-span-3">
          {note ? <Alert tone={note.tone}>{note.text}</Alert> : null}
          <Button type="submit" loading={busy} className="sm:w-fit">{L('सेव करें', 'Save')}</Button>
        </div>
      </form>
    </details>
  );
}
