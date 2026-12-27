'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Field } from '@rajyarank/ui';
import { BOARDS, CLASS_LEVELS, boardLabel, classLabel, examTitle, studyLabel, type Board, type ClassLevel, type StudentStartView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { isUnder18, stopTracking } from '@/lib/analytics';

type Path = 'school' | 'exam' | 'doubt';
export type StartStep = 'choose' | Path | 'next';
interface Named { id: string; nameHi: string; nameEn: string; code?: string; examBody?: { code: string; nameHi: string; nameEn: string } }

const inputCls = 'mb-4 w-full rounded-md border border-line bg-white px-3 py-3 outline-none focus:border-orange-500';
const YOUNG: ClassLevel[] = ['NURSERY', 'LKG', 'UKG', '1', '2'];

export function StartClient({ locale, first, initial, placementOpen, tutorOpen, mySubjects, anyExam, hasInstitute }: {
  locale: 'hi' | 'en';
  first: StartStep;
  initial: StudentStartView;
  placementOpen: boolean;
  tutorOpen: boolean;
  mySubjects: boolean;
  /** "My exam" (OL-09). */
  anyExam: boolean;
  hasInstitute: boolean;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [step, setStep] = useState<StartStep>(first);
  const [saved, setSaved] = useState(initial);
  const [classLevel, setClassLevel] = useState<ClassLevel | null>(initial.classLevel);
  const [board, setBoard] = useState<Board>(initial.board ?? 'CBSE');
  const [stateId, setStateId] = useState(initial.stateId ?? '');
  const [course, setCourse] = useState(initial.collegeCourse ?? '');
  const [examId, setExamId] = useState(initial.exam?.id ?? '');
  const [ownExam, setOwnExam] = useState(initial.exam && !initial.exam.id ? initial.exam.nameEn : '');
  const [typing, setTyping] = useState(Boolean(initial.exam && !initial.exam.id));
  const [dob, setDob] = useState(initial.dateOfBirth ?? '');
  const [exams, setExams] = useState<Named[]>([]);
  const [states, setStates] = useState<Named[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    if (step === 'exam') void apiFetch<Named[]>('/exams').then((list) => { setExams(list); if (!list.length) setTyping(true); }).catch(() => setTyping(true));
  }, [step]);
  useEffect(() => {
    if (board === 'STATE') void apiFetch<Named[]>('/states').then((list) => setStates(list.filter((s) => s.code !== 'ALL_INDIA'))).catch(() => undefined);
  }, [board]);

  // A full page load, so the server reads the answers just saved.
  const go = (path: string) => { window.location.href = `/${locale}${path}`; };
  const open = (s: StartStep) => { setErrors({}); setStep(s); window.scrollTo(0, 0); };

  async function skip() {
    if (saved.onboarded) return go('/dashboard');
    setBusy(true);
    try {
      await apiFetch('/student/onboarding/skip', { method: 'POST' });
      go('/dashboard');
    } catch (e) {
      setErrors({ form: (e as ApiError).message });
      setBusy(false);
    }
  }

  async function save(path: Path) {
    const errs: Record<string, string> = {};
    if (path === 'school' && !classLevel) errs.classLevel = L('अपनी कक्षा चुनें।', 'Choose your class.');
    if (path === 'exam' && (typing ? ownExam.trim().length < 2 : !examId)) errs.exam = L('परीक्षा चुनें या उसका नाम लिखें।', 'Choose an exam or type its name.');
    if (!dob || dob > today || dob < '1920-01-01') errs.dob = L('सही जन्मतिथि भरें।', 'Enter the correct date of birth.');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    const answers =
      path === 'school'
        ? { classLevel, ...(classLevel === 'COLLEGE' ? { collegeCourse: course.trim() || undefined } : { board, stateId: board === 'STATE' && stateId ? stateId : undefined }) }
        : path === 'exam'
          ? typing ? { customExamName: ownExam.trim() } : { targetExamId: examId }
          : {};
    try {
      const view = await apiFetch<StudentStartView>('/student/start', { method: 'POST', body: JSON.stringify({ path, dateOfBirth: dob, locale, ...answers }) });
      if (isUnder18(dob)) stopTracking();
      if (path === 'doubt') return go('/tutor');
      setSaved(view);
      open('next');
    } catch (e) {
      setErrors({ form: (e as ApiError).message });
    }
    setBusy(false);
  }

  const title = (text: string, sub?: string) => (
    <>
      <h1 className="text-2xl font-black text-navy-950">{text}</h1>
      {sub ? <p className="mt-1 text-sm text-muted">{sub}</p> : null}
      <div className="mb-5" />
      {errors.form ? <div className="mb-4"><Alert tone="error">{errors.form}</Alert></div> : null}
    </>
  );
  const problem = (key: string) => (errors[key] ? <p role="alert" className="-mt-2 mb-4 text-xs font-bold text-danger">{errors[key]}</p> : null);
  const footer = (path: Path, label: string) => (
    <>
      <Field label={L('जन्मतिथि', 'Date of birth')} name="dateOfBirth" type="date" min="1920-01-01" max={today} value={dob} error={errors.dob} onChange={(e) => setDob(e.target.value)} />
      <p className="-mt-2 mb-5 text-xs text-muted">
        {L('अभिभावक: बच्चे की जन्मतिथि भरें। 18 साल से कम उम्र हो तो RajyaRank AI ट्यूटर से पहले माता-पिता की सहमति चाहिए।', 'Parents: enter your child’s. Under 18, a parent agrees before RajyaRank AI Tutor answers.')}
      </p>
      <Button type="submit" loading={busy} className="w-full">{label}</Button>
      <div className="mt-3 flex justify-between text-sm font-bold text-muted">
        <button type="button" className="px-2 py-2 hover:underline" onClick={() => (first === path && saved.onboarded ? go('/account') : open('choose'))}>{L('← वापस', '← Back')}</button>
        {saved.onboarded ? null : <button type="button" disabled={busy} className="px-2 py-2 hover:underline" onClick={() => void skip()}>{L('अभी छोड़ें', 'Skip for now')}</button>}
      </div>
    </>
  );
  const form = (path: Path, children: React.ReactNode) => (
    <form noValidate className="mx-auto max-w-md" onSubmit={(e) => { e.preventDefault(); void save(path); }}>{children}</form>
  );

  if (step === 'choose') {
    const cards: [Path, string, string, string][] = [
      ['school', '📚', L('अपने स्कूल के विषय पढ़ना', 'Study my school subjects'), L('नर्सरी से कक्षा 12 और कॉलेज', 'Nursery to Class 12, and college')],
      ['exam', '🎯', L('परीक्षा की तैयारी करना', 'Prepare for an exam'), L('सरकारी नौकरी या कोई भी परीक्षा', 'A government job or any other exam')],
      ['doubt', '💬', L('बस एक सवाल पूछना', 'Just ask a doubt'), L('सीधे RajyaRank AI ट्यूटर पर जाएँ', 'Go straight to RajyaRank AI Tutor')],
    ];
    return (
      <div className="mx-auto max-w-md">
        {title(L('आप क्या करना चाहते हैं?', 'What do you want to do?'), L('आप इसे बाद में प्रोफ़ाइल से बदल सकते हैं।', 'You can change this later in your profile.'))}
        <div className="grid gap-3">
          {cards.map(([path, icon, name, sub]) => (
            <button
              key={path}
              type="button"
              disabled={busy}
              // Already told us their age: nothing left to ask.
              onClick={() => (path === 'doubt' && initial.dateOfBirth ? void save('doubt') : open(path))}
              className="flex w-full items-center gap-4 rounded-lg border-2 border-line bg-white px-4 py-4 text-left hover:border-orange-500 focus-visible:border-orange-500"
            >
              <span aria-hidden className="text-2xl">{icon}</span>
              <span>
                <span className="block font-extrabold text-navy-950">{name}</span>
                <span className="block text-sm text-muted">{sub}</span>
              </span>
            </button>
          ))}
        </div>
        <button type="button" disabled={busy} onClick={() => void skip()} className="mt-4 w-full rounded-md px-3 py-3 text-sm font-bold text-muted hover:bg-surface-soft">
          {saved.onboarded ? L('डैशबोर्ड पर जाएँ', 'Go to dashboard') : L('अभी छोड़ें', 'Skip for now')}
        </button>
        {hasInstitute ? null : (
          <p className="mt-2 text-center text-xs text-muted">
            {L('संस्थान का कोड है?', 'Have a code from your institute?')}{' '}
            <Link href={`/${locale}/account`} className="font-bold text-orange-600 hover:underline">{L('प्रोफ़ाइल में डालें', 'Add it in your profile')}</Link>
          </p>
        )}
      </div>
    );
  }

  if (step === 'school') {
    return form('school', (
      <>
        {title(L('आप किस कक्षा में हैं?', 'Which class are you in?'), L('हर कक्षा खुली है।', 'Every class is open.'))}
        <div role="group" aria-label={L('कक्षा', 'Class')} className="mb-4 grid grid-cols-4 gap-2">
          {CLASS_LEVELS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={classLevel === c}
              aria-label={classLabel(c, hi)}
              onClick={() => setClassLevel(c)}
              className={`min-h-[44px] rounded-md border px-1 py-2 text-sm font-bold ${classLevel === c ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-line bg-white text-navy-900'}`}
            >
              {/^\d/.test(c) ? c : classLabel(c, hi)}
            </button>
          ))}
        </div>
        {problem('classLevel')}
        {classLevel && YOUNG.includes(classLevel) ? (
          <p className="mb-4 rounded-md bg-orange-50 p-3 text-xs text-ink">{L('कक्षा 2 तक माता-पिता बच्चे के साथ बैठकर पढ़ाएँ।', 'Up to Class 2, a parent sits with the child while they learn.')}</p>
        ) : null}
        {classLevel === 'COLLEGE' ? (
          <Field label={L('आप क्या पढ़ रहे हैं? (वैकल्पिक)', 'What are you studying? (optional)')} name="collegeCourse" maxLength={120} placeholder={L('जैसे: B.Sc. भौतिकी, दूसरा साल', 'e.g. B.Sc. Physics, second year')} value={course} onChange={(e) => setCourse(e.target.value)} />
        ) : (
          <label className="block">
            <span className="mb-1 block text-sm font-extrabold text-ink">{L('बोर्ड', 'Board')}</span>
            <select className={inputCls} value={board} onChange={(e) => setBoard(e.target.value as Board)}>
              {BOARDS.map((b) => <option key={b} value={b}>{boardLabel(b, hi)}</option>)}
            </select>
          </label>
        )}
        {classLevel !== 'COLLEGE' && board === 'STATE' && states.length ? (
          <label className="block">
            <span className="mb-1 block text-sm font-extrabold text-ink">{L('राज्य (वैकल्पिक)', 'State (optional)')}</span>
            <select className={inputCls} value={stateId} onChange={(e) => setStateId(e.target.value)}>
              <option value="">{L('चुनें', 'Select')}</option>
              {states.map((s) => <option key={s.id} value={s.id}>{hi ? s.nameHi : s.nameEn}</option>)}
            </select>
          </label>
        ) : null}
        {footer('school', L('आगे बढ़ें', 'Continue'))}
      </>
    ));
  }

  if (step === 'exam') {
    return form('exam', (
      <>
        {title(L('किस परीक्षा की तैयारी है?', 'Which exam are you preparing for?'))}
        {typing ? (
          <Field label={L('परीक्षा का नाम', 'Exam name')} name="ownExam" maxLength={200} placeholder={L('जैसे: SBI PO', 'e.g. SBI PO')} value={ownExam} onChange={(e) => setOwnExam(e.target.value)} />
        ) : (
          <label className="block">
            <span className="mb-1 block text-sm font-extrabold text-ink">{L('परीक्षा', 'Exam')}</span>
            <select className={inputCls} value={examId} onChange={(e) => setExamId(e.target.value)}>
              <option value="">{L('चुनें', 'Select')}</option>
              {exams.map((x) => <option key={x.id} value={x.id}>{anyExam ? examTitle(x, hi) : hi ? x.nameHi : x.nameEn}</option>)}
            </select>
          </label>
        )}
        {problem('exam')}
        {typing && !exams.length ? null : (
          <button type="button" onClick={() => { setErrors({}); setTyping((v) => !v); }} className="-mt-2 mb-4 block py-1 text-xs font-bold text-orange-600 hover:underline">
            {typing ? L('← सूची में से चुनें', '← Pick from the list') : L('मेरी परीक्षा सूची में नहीं है', 'My exam isn’t in the list')}
          </button>
        )}
        {footer('exam', L('आगे बढ़ें', 'Continue'))}
      </>
    ));
  }

  if (step === 'doubt') {
    return form('doubt', (
      <>
        {title(L('आपकी जन्मतिथि क्या है?', 'When were you born?'), L('बस यही एक सवाल, फिर ट्यूटर खुल जाएगा।', 'Just this one question, then the tutor opens.'))}
        {footer('doubt', L('ट्यूटर खोलें', 'Open the tutor'))}
      </>
    ));
  }

  const study = studyLabel(saved, hi);
  const exam = saved.exam ? (hi ? saved.exam.nameHi : saved.exam.nameEn) : null;
  const child = Boolean(saved.dateOfBirth && isUnder18(saved.dateOfBirth));
  const placement = placementOpen && saved.placementExamId && !saved.hasPath;
  const next: [string, string, string][] = [
    ...(anyExam && exam ? [['/my-exam', L(`${exam}: सिलेबस और प्लान`, `${exam}: syllabus and plan`), L('टॉपिक की सूची और परीक्षा की तारीख तक का स्टडी प्लान पाएँ।', 'Get a list of topics, and a study plan up to your exam date.')] as [string, string, string]] : []),
    ...(tutorOpen ? [['/tutor', L('RajyaRank AI ट्यूटर से पढ़ें', 'Learn with RajyaRank AI Tutor'), child ? L('कोई भी टॉपिक पूछें। पहले एक बार माता-पिता की सहमति चाहिए।', 'Ask about any topic. A parent agrees once first.') : L('कोई भी टॉपिक पूछें और तुरंत जवाब पाएँ।', 'Ask about any topic and get an answer right away.')] as [string, string, string]] : []),
    ...(placementOpen && saved.hasPath ? [['/self-learning/path', L('अपना रास्ता जारी रखें', 'Carry on with your path'), L('प्लेसमेंट टेस्ट से बने टॉपिक।', 'The topics from your placement test.')] as [string, string, string]] : []),
    mySubjects
      ? ['/my-subjects', L('अपना सिलेबस जोड़ें', 'Add your syllabus'), L('फ़ोटो लें या टॉपिक लिखें, और स्टडी प्लान पाएँ।', 'Take a photo or type the topics, and get a study plan.')]
      : ['/study-plan', L('अपने टॉपिक जोड़ें', 'Add your own topics'), L('टॉपिक लिखें या सूची पेस्ट करें, और स्टडी प्लान बनाएँ।', 'Type them or paste a list, and get a study plan.')],
    ...(placement ? [['/self-learning/start?test=1', L('गणित का प्लेसमेंट टेस्ट दें (वैकल्पिक)', 'Take a Maths placement test (optional)'), L('15 मिनट में पता चलेगा कि कहाँ से शुरू करें।', '15 minutes to find where to begin.')] as [string, string, string]] : []),
  ];
  return (
    <div className="mx-auto max-w-md">
      {title(L('अब क्या करें?', 'What’s next?'))}
      <div className="mb-5 grid gap-1 rounded-lg border border-line bg-white p-4 text-sm">
        {study ? <Answer label={L('कक्षा', 'Class')} value={study} onChange={() => open('school')} change={L('बदलें', 'Change')} /> : null}
        {exam ? <Answer label={L('परीक्षा', 'Exam')} value={exam} onChange={() => open('exam')} change={L('बदलें', 'Change')} /> : null}
      </div>
      <div className="grid gap-3">
        {next.map(([href, name, sub], i) => (
          <a key={href} href={`/${locale}${href}`} className={`block rounded-lg border-2 px-4 py-4 ${i === 0 ? 'border-orange-500 bg-orange-50' : 'border-line bg-white hover:border-orange-500'}`}>
            <span className="block font-extrabold text-navy-950">{name}</span>
            <span className="block text-sm text-muted">{sub}</span>
          </a>
        ))}
      </div>
      <a href={`/${locale}/dashboard`} className="mt-4 block rounded-md px-3 py-3 text-center text-sm font-bold text-muted hover:bg-surface-soft">{L('डैशबोर्ड पर जाएँ', 'Go to dashboard')}</a>
    </div>
  );
}

function Answer({ label, value, change, onChange }: { label: string; value: string; change: string; onChange: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="min-w-0 break-words"><span className="text-muted">{label}: </span><strong className="text-navy-950">{value}</strong></span>
      <button type="button" onClick={onChange} aria-label={`${change}: ${label}`} className="shrink-0 px-2 py-2 text-xs font-bold text-orange-600 hover:underline">{change}</button>
    </div>
  );
}
