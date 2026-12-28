'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Field } from '@rajyarank/ui';
import { MAX_PLAN_DAYS, type AddMyTopics, type AddMyTopicsResult, type MyExamView, type SyllabusDraftView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { tutorErrorText } from '@/lib/tutor';
import { saveErrorText } from '@/lib/save-error';
import { AddTopics } from './AddTopics';
import { AskBirthDate } from './AskBirthDate';
import type { PhotoGate } from './MySubjects';
import { ParentConsentGate } from './ParentConsentGate';
import { PhotoTopics } from './PhotoTopics';
import { PlanCard } from './PlanCard';
import { SyllabusCard } from './SyllabusCard';

const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
/** A plan for someone who doesn't know the date yet. */
const NO_DATE_DAYS = 90;
const LAST_DAY = MAX_PLAN_DAYS - 1;

const box = 'mb-5 rounded-2xl border border-line bg-white p-4';
const link = 'inline-flex min-h-[44px] items-center text-sm font-bold text-orange-600 hover:underline';

/** Syllabus, then exam date, then plan (OL-09). Typing and photos stay open
 *  whatever happens to the first button. */
export function MyExam({ locale, initial, gate, drafts, tests, changeHref }: { locale: 'hi' | 'en'; initial: MyExamView; gate: PhotoGate; /** The AI may write syllabuses and plans up to a date. */ drafts: boolean; tests: boolean; changeHref: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [draftId, setDraftId] = useState(initial.draftId);
  /** RajyaRank's or the institute's own was shown, so another can be asked for. */
  const [ours, setOurs] = useState(false);
  const [mode, setMode] = useState<'photo' | 'type' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<'age' | 'consent' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [topics, setTopics] = useState(initial.topics);
  const [saves, setSaves] = useState(0);
  const known = initial.examDate && initial.examDate > dayFromNow(0) ? initial.examDate : '';
  const [date, setDate] = useState(known);
  const [dateError, setDateError] = useState<string | null>(null);
  const [until, setUntil] = useState(known && drafts ? clamp(known) : null);
  const [savingDate, setSavingDate] = useState(false);
  const [dateSaved, setDateSaved] = useState(false);

  if (!initial.exam) {
    return (
      <div className="mx-auto max-w-2xl">
        <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{L('मेरी परीक्षा', 'My exam')}</h1>
        <p className="mb-5 mt-1 text-sm text-muted">{L('परीक्षा चुनें या उसका नाम लिखें। सूची में न हो तब भी चलेगा।', 'Choose your exam or type its name. It doesn’t have to be in our list.')}</p>
        <Link href={changeHref} className="flex min-h-[48px] items-center justify-center rounded-md bg-orange-500 px-4 text-sm font-extrabold text-white hover:bg-orange-600">{L('परीक्षा चुनें', 'Choose your exam')}</Link>
      </div>
    );
  }
  const name = hi ? initial.exam.nameHi : initial.exam.nameEn;

  async function getSyllabus(fresh = false) {
    if (gate === 'age') return setAsk('age');
    setBusy(true);
    setError(null);
    setNotice(null);
    setMode(null);
    try {
      const draft = await apiFetch<SyllabusDraftView>('/student/my-exam/syllabus', { method: 'POST', body: JSON.stringify({ locale, fresh }) });
      setOurs(draft.source === 'RAJYARANK' || draft.source === 'INSTITUTE');
      setDraftId(draft.id);
    } catch (e) {
      if ((e as ApiError).code === 'PARENT_CONSENT_REQUIRED') setAsk('consent');
      else setError(tutorErrorText(e, locale));
    } finally {
      setBusy(false);
    }
  }

  function added(count: number) {
    setTopics((n) => n + count);
    setSaves((n) => n + 1);
  }

  /** Throws when it wasn't saved, so the form keeps what was typed. */
  async function save(input: AddMyTopics) {
    const res = await apiFetch<AddMyTopicsResult>('/student/my-subjects/topics', { method: 'POST', body: JSON.stringify(input) });
    setNotice(L(`${res.added} टॉपिक जुड़ गए।`, `${res.added} topic${res.added === 1 ? '' : 's'} added.`) + (res.skipped ? ` ${L(`${res.skipped} पहले से थे।`, `${res.skipped} already in your list.`)}` : ''));
    added(res.added);
  }

  async function saveDate(day: string | null) {
    if (day !== null && (!day || day <= dayFromNow(0) || day > dayFromNow(3650))) return setDateError(L('आज के बाद की सही तारीख भरें।', 'Enter a date after today.'));
    setSavingDate(true);
    setDateError(null);
    try {
      await apiFetch('/student/profile/goals', { method: 'PATCH', body: JSON.stringify({ targetDate: day ? new Date(`${day}T00:00:00Z`).toISOString() : null }) });
      if (!day) setDate('');
      if (drafts) setUntil(day ? clamp(day) : dayFromNow(NO_DATE_DAYS));
      setDateSaved(true);
    } catch (e) {
      setDateError(saveErrorText(e, hi));
    } finally {
      setSavingDate(false);
    }
  }

  const { rajyarank, exam } = initial;
  const ownLinks: [string, string][] = [
    ...(exam.id && rajyarank.syllabus ? [[`/exams/${exam.id}/syllabus`, L('RajyaRank का सिलेबस और पाठ', 'RajyaRank’s syllabus and lessons')] as [string, string]] : []),
    ...(exam.id && rajyarank.notices ? [['/exam-notices', L(`आधिकारिक सूचनाएँ (${rajyarank.notices})`, `Official notices (${rajyarank.notices})`)] as [string, string]] : []),
    ...(tests ? [['/tests', L('टेस्ट', 'Tests')] as [string, string]] : []),
    ...(topics ? [['/my-quizzes', L('अपने टॉपिक पर अभ्यास टेस्ट बनाएँ', 'Make a practice test on your topics')] as [string, string]] : []),
  ];
  const way = (key: 'photo' | 'type', text: string) => (
    <button type="button" aria-expanded={mode === key} onClick={() => { setNotice(null); setAsk(null); setMode(mode === key ? null : key); }} className={`min-h-[48px] flex-1 rounded-md border px-3 text-sm font-extrabold ${mode === key ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-line bg-white text-navy-900 hover:border-orange-500'}`}>{text}</button>
  );

  return (
    <div className="mx-auto max-w-2xl">
      <p className="text-xs font-extrabold uppercase tracking-wide text-muted">{L('मेरी परीक्षा', 'My exam')}</p>
      <div className="mb-5 flex items-baseline justify-between gap-3">
        <h1 className="min-w-0 break-words text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{name}</h1>
        <Link href={changeHref} className={link}>{L('बदलें', 'Change')}</Link>
      </div>

      <section className={box} aria-labelledby="syllabus-heading">
        <h2 id="syllabus-heading" className="text-lg font-black text-navy-950">{L('सिलेबस', 'Syllabus')}</h2>
        <p className="mb-3 mt-1 text-sm text-muted">
          {topics
            ? L(`"मेरे विषय" में आपके ${topics} टॉपिक हैं।`, `You have ${topics} topic${topics === 1 ? '' : 's'} in My subjects.`)
            : drafts
              ? L('टॉपिक की सूची पाएँ, या अपने नोटिस से जोड़ें। सेव करने से पहले आप उसे देख सकते हैं।', 'Get a list of topics, or add them from your notice. You look through it before saving.')
              : L('अपने नोटिस की फ़ोटो लें, या टॉपिक लिखें।', 'Take a photo of your notice, or type the topics.')}
          {topics ? <> <Link href={`/${locale}/my-subjects`} className="font-bold text-orange-600 hover:underline">{L('देखें', 'See them')}</Link></> : null}
        </p>

        {notice ? <div className="mb-3"><Alert tone="success">{notice}</Alert></div> : null}
        {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

        {draftId ? (
          <>
            <SyllabusCard key={draftId} locale={locale} draftId={draftId} onSaved={(count) => added(count)} onAsk={() => void getSyllabus(!ours)} />
            {ours ? <button type="button" disabled={busy} onClick={() => void getSyllabus(true)} className={link}>{L('दूसरा सिलेबस बनवाएँ', 'Get a different syllabus')}</button> : null}
          </>
        ) : drafts && !ask ? (
          <>
            <Button type="button" loading={busy} onClick={() => void getSyllabus()} className="w-full">{L('सिलेबस पाएँ', 'Get the syllabus')}</Button>
            <p className="mb-3 mt-2 text-xs text-muted">{L('RajyaRank पर न हो तो RajyaRank AI ट्यूटर उसे लिखता है। यह आज का एक सवाल गिना जाता है।', 'If RajyaRank doesn’t have it, RajyaRank AI Tutor writes it. That counts as one of today’s questions.')}</p>
          </>
        ) : null}
        <div className="mt-3 flex gap-2">
          {way('photo', L('नोटिस की फ़ोटो', 'Photo of the notice'))}
          {way('type', L('टॉपिक लिखें', 'Type the topics'))}
        </div>
        <div className="mt-4 empty:hidden">
          {ask === 'age' ? <AskBirthDate locale={locale} /> : ask === 'consent' ? <ParentConsentGate locale={locale} /> : null}
          {mode === 'photo' ? <PhotoTopics locale={locale} gate={gate} onSave={save} onDone={() => setMode(null)} onType={() => setMode('type')} /> : null}
          {mode === 'type' ? <AddTopics locale={locale} voice={false} subjects={[]} onSave={save} onType={() => setMode('type')} /> : null}
        </div>
      </section>

      <section className={box} aria-labelledby="plan-heading">
        <h2 id="plan-heading" className="text-lg font-black text-navy-950">{L('परीक्षा की तारीख और प्लान', 'Exam date and plan')}</h2>
        {!topics ? (
          <p className="mt-1 text-sm text-muted">{L('पहले ऊपर से टॉपिक सेव करें। फिर उनसे प्लान बनेगा।', 'Save some topics above first. Your plan is made from them.')}</p>
        ) : (
          <>
            <p className="mb-3 mt-1 text-sm text-muted">{L('तारीख आधिकारिक नोटिस से देखकर भरें।', 'Take the date from the official notice.')}</p>
            <form noValidate onSubmit={(e) => { e.preventDefault(); void saveDate(date); }}>
              <Field label={L('परीक्षा कब है?', 'When is your exam?')} name="examDate" type="date" min={dayFromNow(1)} value={date} error={dateError ?? undefined} onChange={(e) => { setDate(e.target.value); setDateSaved(false); }} />
              <div className="flex flex-wrap items-center gap-x-4">
                <Button type="submit" loading={savingDate}>{drafts ? L('प्लान बनाएँ', 'Make my plan') : L('तारीख सेव करें', 'Save the date')}</Button>
                {drafts ? <button type="button" disabled={savingDate} onClick={() => void saveDate(null)} className={link}>{L('तारीख अभी नहीं पता', 'I don’t know the date yet')}</button> : null}
              </div>
            </form>
            {drafts && until ? (
              <div className="mt-4">
                {date && date > dayFromNow(LAST_DAY) ? <p className="text-sm text-muted">{L('परीक्षा एक साल से ज़्यादा दूर है, इसलिए यह पहले साल का प्लान है।', 'Your exam is more than a year away, so this plans the first year.')}</p> : null}
                <PlanCard key={until} locale={locale} until={until} minutesPerDay={initial.minutesPerDay} saves={saves} />
              </div>
            ) : null}
            {!drafts ? <p className="mt-3 text-sm">{dateSaved ? <span className="font-bold text-success">{L('तारीख सेव हो गई। ', 'Date saved. ')}</span> : null}<Link href={`/${locale}/study-plan`} className="font-bold text-orange-600 hover:underline">{L('स्टडी प्लान देखें', 'See your study plan')}</Link></p> : null}
          </>
        )}
      </section>

      {ownLinks.length ? (
        <section className={box} aria-labelledby="more-heading">
          <h2 id="more-heading" className="text-lg font-black text-navy-950">{L('RajyaRank पर', 'On RajyaRank')}</h2>
          <ul className="mt-1 divide-y divide-line">
            {ownLinks.map(([href, text]) => <li key={href}><Link href={`/${locale}${href}`} className={link}>{text} →</Link></li>)}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function clamp(day: string): string {
  const last = dayFromNow(LAST_DAY);
  return day > last ? last : day;
}
