'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Alert, Button } from '@rajyarank/ui';
import type { TopicSessionQuestion, TopicSessionView, TopicSessionWrite, TutorOffReason, TutorStatusView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import type { TopicRef } from '@/lib/topic-session';
import { limitReached, tutorErrorText } from '@/lib/tutor';
import { AskDoubtModal } from './AskDoubtModal';
import { ReadAloud } from './ReadAloud';
import { TutorLeft, TutorLimitCard } from './TutorLimits';
import { TutorNextSteps, type TutorHelp } from './TutorOff';
import { TutorReply } from './TutorReply';

const STEPS = ['learn', 'examples', 'practice', 'check'] as const;
type Step = (typeof STEPS)[number];
type Part = TopicSessionWrite['part'];
/** What the tutor has to have written before a step can be shown. */
const PART: Record<Step, Part> = { learn: 'lesson', examples: 'lesson', practice: 'questions', check: 'questions' };

const startAt = (s: TopicSessionView): Step => (s.retestDue ? 'check' : s.doneAt || !s.practice ? 'learn' : s.practice.questions[0]?.result ? 'check' : 'practice');

/** One topic, start to finish (OL-05). Everything the tutor writes is kept, so
 *  leaving the page loses nothing. */
export function TopicSession({ locale, topic, off, help, readAloud }: { locale: 'hi' | 'en'; topic: TopicRef; off: TutorOffReason | null; help: TutorHelp; readAloud: boolean }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [session, setSession] = useState<TopicSessionView | null>(null);
  const [step, setStep] = useState<Step>('learn');
  const [writing, setWriting] = useState<Part | null>(null);
  const [marking, setMarking] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [missed, setMissed] = useState(false);
  const [status, setStatus] = useState<TutorStatusView | null>(null);
  const left = status?.remainingToday ?? null;
  const used = limitReached(status);
  const heading = useRef<HTMLHeadingElement>(null);

  async function countLeft() {
    setStatus(await apiFetch<TutorStatusView>('/agent/tutor-status').catch(() => null));
  }

  async function write(id: string, part: Part) {
    setWriting(part);
    setError(null);
    try {
      setSession(await apiFetch<TopicSessionView>(`/student/topic-sessions/${id}/write`, { method: 'POST', body: JSON.stringify({ part, locale }) }));
      setAnswers({});
    } catch (e) {
      setError(tutorErrorText(e, locale));
    } finally {
      setWriting(null);
      void countLeft();
    }
  }

  const has = (s: TopicSessionView, part: Part) => (part === 'lesson' ? !!s.teaching : !!s.practice);

  function go(to: Step, s = session) {
    if (!s) return;
    setStep(to);
    setMissed(false);
    setError(null);
    // A re-test needs only its check, not a new practice set.
    if (!off && !used && !writing && !has(s, PART[to]) && !(to === 'check' && s.check)) void write(s.id, PART[to]);
  }

  async function open() {
    setError(null);
    try {
      const s = await apiFetch<TopicSessionView>('/student/topic-sessions', { method: 'POST', body: JSON.stringify({ ...topic, locale }) });
      setSession(s);
      void countLeft();
      go(startAt(s), s);
    } catch (e) {
      setError(tutorErrorText(e, locale));
    }
  }
  useEffect(() => void open(), [topic.customTopicId, topic.topicId, locale]);

  // A new step starts at the top, and a screen reader hears its name.
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) { heading.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }
    shown.current = !!session;
  }, [step, session?.id]);

  async function submit(part: 'practice' | 'check') {
    if (!session) return;
    if (session[part]!.questions.some((q) => !answers[q.id])) return setMissed(true);
    setMissed(false);
    setMarking(true);
    setError(null);
    try {
      setSession(await apiFetch<TopicSessionView>(`/student/topic-sessions/${session.id}/answers`, { method: 'POST', body: JSON.stringify({ part, locale, answers }) }));
    } catch (e) {
      setError(tutorErrorText(e, locale));
    } finally {
      setMarking(false);
    }
  }

  if (!session) {
    return error ? (
      <div className="mx-auto max-w-2xl">
        <Alert tone="error">{error}</Alert>
        <Button type="button" className="mt-3" onClick={() => void open()}>{L('फिर कोशिश करें', 'Try again')}</Button>
        <TutorNextSteps locale={locale} {...help} />
      </div>
    ) : <p role="status" className="mx-auto max-w-2xl py-10 text-center text-sm text-muted">{L('टॉपिक खुल रहा है…', 'Opening the topic…')}</p>;
  }

  const early = session.mode === 'early';
  const names: Record<Step, string> = { learn: L('सीखें', 'Learn'), examples: L('उदाहरण', 'Examples'), practice: L('अभ्यास', 'Practice'), check: L('जाँच', 'Check') };
  const { teaching, lesson, practice, check } = session;
  const practised = !!practice?.questions[0]?.result;
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long' });
  const next = `/${locale}/self-learning/session?skip=${topic.customTopicId ?? encodeURIComponent(topic.topicId!)}`;
  const big = `w-full ${early ? 'min-h-[60px] text-lg' : 'min-h-[48px]'}`;
  const aiLine = lesson && teaching?.fromLesson
    ? L(`RajyaRank के पाठ "${lesson.title}" के आधार पर AI ट्यूटर ने लिखा है।`, `Written by the AI tutor to go with RajyaRank’s lesson “${lesson.title}”.`)
    : L('यह AI ट्यूटर ने समझाया है। इसे अपनी किताब से मिला लें।', 'This explanation is from the AI tutor. Check it with your textbook.');
  const waiting = writing === PART[step] || (step === 'check' && writing === 'check');
  const missing = !waiting && !(step === 'check' ? check : has(session, PART[step]));
  const expert = help.hasInstitute ? L('अपने शिक्षक से पूछें', 'Ask your teacher') : help.expertsPaused ? null : L('RajyaRank विशेषज्ञ से पूछें', 'Ask a RajyaRank expert');

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="break-words text-[24px] font-black leading-tight tracking-tight text-navy-950 md:text-[30px]">{session.title}</h1>
      <p className="mt-1 text-sm text-muted">
        {[session.subject, left === null || status?.limits ? null : L(`आज ट्यूटर के ${left} सवाल बचे हैं`, `${left} tutor question${left === 1 ? '' : 's'} left today`)].filter(Boolean).join(' · ')}
      </p>
      {status?.limits && !off ? <p className="text-xs text-muted"><TutorLeft locale={locale} status={status} /></p> : null}

      <nav aria-label={L('सेशन के चरण', 'Steps')} className="my-4">
        <ol className="grid grid-cols-4 gap-1.5 sm:gap-2">
          {STEPS.map((s, i) => {
            const done = s === 'practice' ? practised : s === 'check' ? !!check?.passed : !!teaching && STEPS.indexOf(step) > i;
            return (
              <li key={s}>
                <button type="button" aria-current={step === s ? 'step' : undefined} disabled={!!writing || marking} onClick={() => go(s)} className={`flex min-h-[56px] w-full flex-col items-center justify-center rounded-xl border-2 px-1 text-center ${step === s ? 'border-orange-500 bg-orange-50 text-navy-950' : 'border-line bg-white text-muted hover:border-orange-500'}`}>
                  <span className="text-xs font-black" aria-hidden>{done ? '✓' : i + 1}</span>
                  <span className="text-[12px] font-bold sm:text-sm">{names[s]}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="topic-step" className={`rounded-2xl border border-line bg-white p-4 sm:p-6 ${early ? 'text-lg [&_.tutor-text>div]:text-lg' : ''}`}>
        <h2 id="topic-step" ref={heading} tabIndex={-1} className="mb-3 text-lg font-black text-navy-950 outline-none">{names[step]}</h2>

        {step === 'learn' && lesson ? (
          <Link href={`/${locale}/learn/${lesson.id}`} className="mb-4 block rounded-xl border-2 border-orange-500 bg-orange-50 p-4 hover:bg-orange-100">
            <span className="block text-xs font-extrabold text-orange-700">{L('RajyaRank का पाठ', 'RajyaRank lesson')}</span>
            <span className="block break-words font-bold text-navy-950">{lesson.title}</span>
            {lesson.summary ? <span className="mt-1 block text-sm text-muted">{lesson.summary}</span> : null}
            <span className="mt-2 inline-block text-sm font-extrabold text-orange-700">{L('पाठ खोलें', 'Open the lesson')} →</span>
          </Link>
        ) : null}

        {waiting ? (
          <p role="status" className="py-6 text-center text-sm text-muted">
            {step === 'learn' || step === 'examples' ? L('RajyaRank आपके लिए टॉपिक तैयार कर रहा है। इसमें आधा मिनट लग सकता है।', 'RajyaRank is preparing your topic. This can take half a minute.') : L('RajyaRank आपके सवाल बना रहा है। इसमें आधा मिनट लग सकता है।', 'RajyaRank is making your questions. This can take half a minute.')}
          </p>
        ) : null}
        {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

        {missing && !off && used ? <p className="text-sm text-muted">{L('नए सवाल मिलने पर आप यहीं से आगे बढ़ सकते हैं।', 'You can carry on from here when you have questions again.')}</p> : null}
        {missing && !off && !used ? (
          <Button type="button" className={big} onClick={() => void write(session.id, PART[step])}>{error ? L('फिर कोशिश करें', 'Try again') : L('शुरू करें', 'Start')}</Button>
        ) : null}
        {missing && off ? (
          <p className="text-sm text-muted">{off === 'resting' ? L('ट्यूटर सुबह 6 बजे तक आराम कर रहा है।', 'The tutor is resting until 6 AM.') : L('ट्यूटर अभी बंद है।', 'The tutor is off right now.')}{' '}{lesson ? L('ऊपर का पाठ अभी भी खुलेगा।', 'The RajyaRank lesson for this topic, under Learn, still works.') : null}</p>
        ) : null}

        {step === 'learn' && teaching ? (
          <>
            <Words text={teaching.explanation} locale={locale} readAloud={readAloud} />
            <p className="mt-3 rounded-lg bg-surface-soft px-3 py-2 text-xs text-muted">{aiLine}</p>
            <Button type="button" className={`mt-4 ${big}`} onClick={() => go('examples')}>{L('आगे: उदाहरण', 'Next: examples')}</Button>
          </>
        ) : null}

        {step === 'examples' && teaching ? (
          <>
            <ol className="grid gap-4">
              {teaching.examples.map((e, i) => (
                <li key={i} className="rounded-xl bg-surface-soft p-3 sm:p-4">
                  <p className="mb-1 text-xs font-extrabold text-orange-700">{L(`उदाहरण ${i + 1}`, `Example ${i + 1}`)}</p>
                  <p className="mb-2 break-words font-bold text-navy-950">{e.question}</p>
                  <Words text={e.steps.replace(/\n(?!\n)/g, '\n\n')} locale={locale} readAloud={false} />
                  <p className="mt-2 break-words font-bold text-success">{L('उत्तर', 'Answer')}: {e.answer}</p>
                </li>
              ))}
            </ol>
            <p className="mt-3 rounded-lg bg-surface-soft px-3 py-2 text-xs text-muted">{aiLine}</p>
            <Button type="button" className={`mt-4 ${big}`} onClick={() => go('practice')}>{L('आगे: अभ्यास', 'Next: practice')}</Button>
          </>
        ) : null}

        {step === 'practice' && practice ? (
          <>
            <Questions questions={practice.questions} answers={answers} onAnswer={(id, key) => setAnswers((a) => ({ ...a, [id]: key }))} early={early} locale={locale} readAloud={readAloud} />
            {practised ? (
              <>
                <p role="status" className="mt-4 font-bold text-navy-950">{L(`${practice.questions.length} में से ${practice.questions.filter((q) => q.result?.correct).length} सही।`, `${practice.questions.filter((q) => q.result?.correct).length} of ${practice.questions.length} right.`)}</p>
                <p className="mb-3 text-sm text-muted">
                  {L('यह "मेरे प्रैक्टिस टेस्ट" में भी सेव है।', 'It’s also saved in My Practice Tests.')}{' '}
                  <Link href={`/${locale}/my-quizzes/${practice.quizId}`} className="inline-flex min-h-[44px] items-center font-bold text-orange-600 underline">{L('सेव किया टेस्ट और नतीजा देखें', 'See the saved test and your results')}</Link>
                </p>
                <Button type="button" className={big} onClick={() => go('check')}>{L('आगे: जाँच', 'Next: check')}</Button>
              </>
            ) : <Submit missed={missed} loading={marking} className={big} onClick={() => void submit('practice')} L={L} />}
          </>
        ) : null}

        {step === 'check' && check && !waiting ? (
          <>
            {session.retestDue && check.passed !== null ? (
              <>
                <p className="mb-3 text-sm text-ink">{L('आपने यह टॉपिक पहले पढ़ा था। देखें कि यह अब भी याद है।', 'You learned this earlier. See if you still remember it.')}</p>
                {off ? null : <Button type="button" className={big} onClick={() => void write(session.id, 'check')}>{L('दोबारा जाँच शुरू करें', 'Start the re-test')}</Button>}
              </>
            ) : (
              <>
                {check.passed === null ? <p className="mb-3 text-sm text-muted">{L('सब सही होने पर टॉपिक पूरा हो जाएगा।', 'Get these right and the topic is done.')}</p> : null}
                {check.passed !== null ? (
                  <div role="status" className={`mb-4 rounded-xl p-4 ${check.passed ? 'bg-teal-50' : 'bg-orange-50'}`}>
                    <p className="font-black text-navy-950">{check.passed ? L('टॉपिक पूरा हुआ। बहुत बढ़िया!', 'Topic done. Well done!') : L('अभी पूरा नहीं हुआ। कोई बात नहीं।', 'Not there yet, and that’s fine.')}</p>
                    {session.retestAt ? <p className="mt-1 text-sm text-ink">{L(`याद पक्की करने के लिए यह टॉपिक ${date(session.retestAt)} को फिर आएगा।`, `This topic comes back on ${date(session.retestAt)}, to help you remember it.`)}</p> : null}
                  </div>
                ) : null}
                <Questions questions={check.questions} answers={answers} onAnswer={(id, key) => setAnswers((a) => ({ ...a, [id]: key }))} early={early} locale={locale} readAloud={readAloud} />
                {check.passed === null ? <Submit missed={missed} loading={marking} className={big} onClick={() => void submit('check')} L={L} /> : null}
                {check.passed === false ? (
                  <div className="mt-4 grid gap-2">
                    <Button type="button" className={big} onClick={() => go('learn')}>{L('फिर से सीखें', 'Learn it again')}</Button>
                    {off ? null : <Button type="button" variant="outline" className={big} onClick={() => void write(session.id, 'check')}>{L('नए सवालों से फिर जाँचें', 'Check again with new questions')}</Button>}
                  </div>
                ) : null}
                {check.passed !== null ? (
                  <Link href={next} className={`mt-3 flex min-h-[48px] items-center justify-center rounded-md px-4 font-extrabold ${check.passed ? 'bg-orange-500 text-white hover:bg-orange-600' : 'border border-line bg-white text-navy-900 hover:bg-surface-soft'}`}>{L('अगला टॉपिक', 'Next topic')}</Link>
                ) : null}
              </>
            )}
          </>
        ) : null}
      </section>

      <div className="mt-3 flex flex-col items-center gap-x-6 sm:flex-row sm:justify-center">
        {expert ? <AskDoubtModal lessonId={lesson?.id} start={`${session.title}${session.subject ? ` (${session.subject})` : ''}: `} locale={locale} triggerClassName="inline-flex min-h-[48px] items-center text-sm font-extrabold text-orange-700 hover:underline">{expert}</AskDoubtModal> : null}
        {off ? null : <Link href={`/${locale}/tutor`} className="inline-flex min-h-[48px] items-center text-sm font-extrabold text-navy-900 hover:underline">{L('ट्यूटर से सवाल पूछें', 'Ask the tutor a question')}</Link>}
      </div>
      {used && !off ? <TutorLimitCard locale={locale} status={status} {...help} /> : null}
      {(error && !used) || off ? <TutorNextSteps locale={locale} {...help} /> : null}
    </div>
  );
}

function Words({ text, locale, readAloud }: { text: string; locale: 'hi' | 'en'; readAloud: boolean }) {
  return (
    <div className="tutor-text [&>div]:max-w-none [&>div]:bg-transparent [&>div]:p-0 [&>div]:text-[15px]">
      <TutorReply text={text} />
      {readAloud ? <ReadAloud locale={locale} text={text} /> : null}
    </div>
  );
}

function Submit({ missed, loading, className, onClick, L }: { missed: boolean; loading: boolean; className: string; onClick: () => void; L: (h: string, e: string) => string }) {
  return (
    <div className="mt-4">
      {missed ? <p role="alert" className="mb-2 text-sm font-bold text-danger">{L('हर सवाल का एक जवाब चुनें।', 'Choose an answer for every question.')}</p> : null}
      <Button type="button" loading={loading} className={className} onClick={onClick}>{L('जवाब जाँचें', 'Check my answers')}</Button>
    </div>
  );
}

function Questions({ questions, answers, onAnswer, early, locale, readAloud }: { questions: TopicSessionQuestion[]; answers: Record<string, string>; onAnswer: (id: string, key: string) => void; early: boolean; locale: 'hi' | 'en'; readAloud: boolean }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  return (
    <ol className="grid gap-6">
      {questions.map((q, i) => (
        <li key={q.id}>
          <fieldset>
            <legend className="mb-2 break-words font-bold text-navy-950">{i + 1}. {q.text}</legend>
            {!q.checked ? <p className="mb-2 text-xs font-semibold text-muted">{L('अभी जाँचा नहीं गया', 'Not checked yet')}</p> : null}
            {early && readAloud ? <ReadAloud locale={locale} text={`${q.text}\n${q.options.map((o) => o.text).join('\n')}`} /> : null}
            <div className="grid gap-2">
              {q.options.map((o) => {
                const picked = (q.result ? q.result.given : answers[q.id]) === o.key;
                const right = q.result?.correctKey === o.key;
                const tone = right ? 'border-teal-600 bg-teal-50' : q.result && picked ? 'border-danger bg-white' : picked ? 'border-orange-500 bg-orange-50' : 'border-line bg-white';
                return (
                  <label key={o.key} className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 px-3 py-2 ${early ? 'min-h-[60px] text-lg' : 'min-h-[48px] text-[15px]'} ${tone} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-navy-900`}>
                    <input type="radio" name={q.id} checked={picked} disabled={!!q.result} onChange={() => onAnswer(q.id, o.key)} className="h-5 w-5 shrink-0 accent-orange-600" />
                    <span className="min-w-0 break-words text-ink">{o.text}</span>
                    {right ? <span className="ml-auto shrink-0 text-sm font-extrabold text-success">✓ {L('सही', 'Right')}</span> : q.result && picked ? <span className="ml-auto shrink-0 text-sm font-extrabold text-danger">{L('आपका जवाब', 'Your answer')}</span> : null}
                  </label>
                );
              })}
            </div>
            {q.result?.explanation ? <p className="mt-2 break-words text-sm text-ink">{q.result.explanation}</p> : null}
          </fieldset>
        </li>
      ))}
    </ol>
  );
}
