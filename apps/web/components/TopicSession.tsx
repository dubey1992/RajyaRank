'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Alert, Button } from '@rajyarank/ui';
import type { TopicSessionQuestion, TopicSessionView, TopicSessionWrite, TutorOffReason, TutorStatusView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { topicHref, type TopicRef } from '@/lib/topic-session';
import { limitReached, tutorErrorText } from '@/lib/tutor';
import { AskDoubtModal } from './AskDoubtModal';
import { ReadAloud } from './ReadAloud';
import { RevisionSheet } from './RevisionSheet';
import { TutorLeft, TutorLimitCard } from './TutorLimits';
import { TutorNextSteps, type TutorHelp } from './TutorOff';
import { TutorReply } from './TutorReply';

const STEPS = ['learn', 'examples', 'practice', 'check'] as const;
type Step = (typeof STEPS)[number];
type Part = TopicSessionWrite['part'];
/** What the tutor has to have written before a step can be shown. */
const PART: Record<Step, Part> = { learn: 'lesson', examples: 'lesson', practice: 'questions', check: 'questions' };

const startAt = (s: TopicSessionView): Step => (s.retestDue ? 'check' : s.doneAt || !s.practice ? 'learn' : s.practice.questions[0]?.result ? 'check' : 'practice');

/** One topic, start to finish (OL-05, restyled to the Topic board in RV-05).
 *  Everything the tutor writes is kept, so leaving the page loses nothing. */
export function TopicSession({ locale, topic, off, help, readAloud, revisionOff }: { locale: 'hi' | 'en'; topic: TopicRef; off: TutorOffReason | null; help: TutorHelp; readAloud: boolean; revisionOff: boolean }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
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
    ) : <p role="status" className="mx-auto max-w-2xl py-10 text-center text-sm text-site-body">{L('टॉपिक खुल रहा है…', 'Opening the topic…')}</p>;
  }

  const early = session.mode === 'early';
  const names: Record<Step, string> = { learn: L('सीखें', 'Learn'), examples: L('उदाहरण', 'Examples'), practice: L('अभ्यास', 'Practice'), check: L('जाँच', 'Check') };
  const { teaching, lesson, practice, check } = session;
  const practised = !!practice?.questions[0]?.result;
  const date = (iso: string) => new Date(iso).toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long' });
  const sessionHref = topicHref(locale, topic);
  const next = `/${locale}/self-learning/session?skip=${topic.customTopicId ?? encodeURIComponent(topic.topicId!)}`;
  const big = `w-full ${early ? 'min-h-[60px] text-lg' : 'min-h-[48px]'}`;
  // Next to a Back button in a flex row, w-full would fight the row's own
  // width — flex-1 lets Back keep its own size and this fill what's left.
  const bigFlex = `flex-1 ${early ? 'min-h-[60px] text-lg' : 'min-h-[48px]'}`;
  const aiLine = lesson && teaching?.fromLesson
    ? L(`RajyaRank के पाठ "${lesson.title}" के आधार पर AI ट्यूटर ने लिखा है।`, `Written by the AI tutor to go with RajyaRank’s lesson “${lesson.title}”.`)
    : L('यह AI ट्यूटर ने समझाया है। इसे अपनी किताब से मिला लें।', 'This explanation is from the AI tutor. Check it with your textbook.');
  const waiting = writing === PART[step] || (step === 'check' && writing === 'check');
  const missing = !waiting && !(step === 'check' ? check : has(session, PART[step]));
  const expert = help.hasInstitute ? L('अपने शिक्षक से पूछें', 'Ask your teacher') : help.expertsPaused ? null : L('RajyaRank विशेषज्ञ से पूछें', 'Ask a RajyaRank expert');
  const stepIndex = STEPS.indexOf(step);
  const font = hi ? '' : 'font-display';
  const fontBody = hi ? '' : 'font-body';

  return (
    <div className={`mx-auto max-w-2xl ${fontBody}`}>
      <h1 className={`break-words text-[24px] font-black leading-tight tracking-tight text-site-ink md:text-[30px] ${font}`}>{session.title}</h1>
      <p className="mt-1 text-sm text-site-body">
        {[session.subject, left === null || status?.limits ? null : L(`आज ट्यूटर के ${left} सवाल बचे हैं`, `${left} tutor question${left === 1 ? '' : 's'} left today`)].filter(Boolean).join(' · ')}
      </p>
      {status?.limits && !off ? <p className="text-xs text-site-body"><TutorLeft locale={locale} status={status} /></p> : null}

      <nav aria-label={L('सेशन के चरण', 'Steps')} className="my-4">
        <ol className="grid grid-cols-4 gap-1.5 sm:gap-2">
          {STEPS.map((s, i) => {
            const done = s === 'practice' ? practised : s === 'check' ? !!check?.passed : !!teaching && stepIndex > i;
            const current = step === s;
            return (
              <li key={s}>
                <button
                  type="button"
                  aria-current={current ? 'step' : undefined}
                  disabled={!!writing || marking}
                  onClick={() => go(s)}
                  className={`flex min-h-[56px] w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-center font-bold ${current ? 'bg-site-ink text-white' : done ? 'bg-site-mint text-site-mint-ink' : 'bg-site-mist text-site-body hover:bg-site-rule'}`}
                >
                  <span className="text-xs font-black" aria-hidden>{done ? '✓' : i + 1}</span>
                  <span className="text-[12px] sm:text-sm">{names[s]}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="topic-step" className={`rounded-[20px] border border-site-rule bg-white p-4 sm:p-6 ${early ? 'text-lg [&_.tutor-text>div]:text-lg' : ''}`}>
        <h2 id="topic-step" ref={heading} tabIndex={-1} className={`mb-3 text-lg font-black text-site-ink outline-none ${font}`}>{names[step]}</h2>

        {step === 'learn' && lesson ? (
          <Link href={`/${locale}/learn/${lesson.id}`} className="mb-4 block rounded-xl border-2 border-site-saffron bg-site-cream p-4 hover:bg-site-saffron-soft/30">
            <span className="block text-xs font-extrabold text-site-saffron-deep">{L('RajyaRank का पाठ', 'RajyaRank lesson')}</span>
            <span className="block break-words font-bold text-site-ink">{lesson.title}</span>
            {lesson.summary ? <span className="mt-1 block text-sm text-site-body">{lesson.summary}</span> : null}
            <span className="mt-2 inline-block text-sm font-extrabold text-site-saffron-deep">{L('पाठ खोलें', 'Open the lesson')} →</span>
          </Link>
        ) : null}

        {waiting ? (
          <p role="status" className="py-6 text-center text-sm text-site-body">
            {step === 'learn' || step === 'examples' ? L('RajyaRank आपके लिए टॉपिक तैयार कर रहा है। इसमें आधा मिनट लग सकता है।', 'RajyaRank is preparing your topic. This can take half a minute.') : L('RajyaRank आपके सवाल बना रहा है। इसमें आधा मिनट लग सकता है।', 'RajyaRank is making your questions. This can take half a minute.')}
          </p>
        ) : null}
        {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

        {missing && !off && used ? <p className="text-sm text-site-body">{L('नए सवाल मिलने पर आप यहीं से आगे बढ़ सकते हैं।', 'You can carry on from here when you have questions again.')}</p> : null}
        {missing && !off && !used ? (
          <Button type="button" className={big} onClick={() => void write(session.id, PART[step])}>{error ? L('फिर कोशिश करें', 'Try again') : L('शुरू करें', 'Start')}</Button>
        ) : null}
        {missing && off ? (
          <p className="text-sm text-site-body">{off === 'resting' ? L('ट्यूटर सुबह 6 बजे तक आराम कर रहा है।', 'The tutor is resting until 6 AM.') : L('ट्यूटर अभी बंद है।', 'The tutor is off right now.')}{' '}{lesson ? L('ऊपर का पाठ अभी भी खुलेगा।', 'The RajyaRank lesson for this topic, under Learn, still works.') : null}</p>
        ) : null}

        {step === 'learn' && teaching ? (
          <>
            <Words text={teaching.explanation} locale={locale} readAloud={readAloud} />
            <p className="mt-3 rounded-lg bg-site-mist px-3 py-2 text-xs text-site-body">{aiLine}</p>
            <div className="mt-4 flex gap-2">
              <BackButton disabled className={early ? 'min-h-[60px]' : 'min-h-[48px]'} L={L} />
              <Button type="button" className={bigFlex} onClick={() => go('examples')}>{L('आगे: उदाहरण', 'Next: examples')}</Button>
            </div>
          </>
        ) : null}

        {step === 'examples' && teaching ? (
          <>
            <ol className="grid gap-4">
              {teaching.examples.map((e, i) => (
                <li key={i} className="rounded-xl bg-site-mist p-3 sm:p-4">
                  <p className="mb-1 text-xs font-extrabold text-site-saffron-deep">{L(`उदाहरण ${i + 1}`, `Example ${i + 1}`)}</p>
                  <p className="mb-2 break-words font-bold text-site-ink">{e.question}</p>
                  <Words text={e.steps.replace(/\n(?!\n)/g, '\n\n')} locale={locale} readAloud={false} />
                  <p className="mt-2 break-words font-bold text-site-mint-ink">{L('उत्तर', 'Answer')}: {e.answer}</p>
                </li>
              ))}
            </ol>
            <p className="mt-3 rounded-lg bg-site-mist px-3 py-2 text-xs text-site-body">{aiLine}</p>
            <div className="mt-4 flex gap-2">
              <BackButton onClick={() => go('learn')} className={early ? 'min-h-[60px]' : 'min-h-[48px]'} L={L} />
              <Button type="button" className={bigFlex} onClick={() => go('practice')}>{L('आगे: अभ्यास', 'Next: practice')}</Button>
            </div>
          </>
        ) : null}

        {step === 'practice' && practice ? (
          <>
            <Questions questions={practice.questions} answers={answers} onAnswer={(id, key) => setAnswers((a) => ({ ...a, [id]: key }))} early={early} locale={locale} readAloud={readAloud} />
            {practised ? (
              <>
                <p role="status" className="mt-4 font-bold text-site-ink">{L(`${practice.questions.length} में से ${practice.questions.filter((q) => q.result?.correct).length} सही।`, `${practice.questions.filter((q) => q.result?.correct).length} of ${practice.questions.length} right.`)}</p>
                <p className="mb-3 text-sm text-site-body">
                  {L('यह "मेरे प्रैक्टिस टेस्ट" में भी सेव है।', 'It’s also saved in My Practice Tests.')}{' '}
                  <Link href={`/${locale}/my-quizzes/${practice.quizId}`} className="inline-flex min-h-[44px] items-center font-bold text-site-saffron-deep underline">{L('सेव किया टेस्ट और नतीजा देखें', 'See the saved test and your results')}</Link>
                </p>
                <div className="flex gap-2">
                  <BackButton onClick={() => go('examples')} className={early ? 'min-h-[60px]' : 'min-h-[48px]'} L={L} />
                  <Button type="button" className={bigFlex} onClick={() => go('check')}>{L('आगे: जाँच', 'Next: check')}</Button>
                </div>
              </>
            ) : (
              <div className="mt-4 flex gap-2">
                <BackButton onClick={() => go('examples')} className={early ? 'min-h-[60px]' : 'min-h-[48px]'} L={L} />
                <Submit missed={missed} loading={marking} wrapClassName="flex-1" className={big} onClick={() => void submit('practice')} L={L} />
              </div>
            )}
          </>
        ) : null}

        {step === 'check' && check && !waiting ? (
          <>
            {session.retestDue && check.passed !== null ? (
              <>
                <p className="mb-3 text-sm text-site-ink">{L('आपने यह टॉपिक पहले पढ़ा था। देखें कि यह अब भी याद है।', 'You learned this earlier. See if you still remember it.')}</p>
                {off ? null : <Button type="button" className={big} onClick={() => void write(session.id, 'check')}>{L('दोबारा जाँच शुरू करें', 'Start the re-test')}</Button>}
              </>
            ) : (
              <>
                {check.passed === null ? <p className="mb-3 text-sm text-site-body">{L('सब सही होने पर टॉपिक पूरा हो जाएगा।', 'Get these right and the topic is done.')}</p> : null}
                {check.passed !== null ? (
                  <div role="status" className={`mb-4 rounded-xl p-4 ${check.passed ? 'bg-site-mint' : 'bg-site-cream'}`}>
                    <p className="font-black text-site-ink">{check.passed ? L('टॉपिक पूरा हुआ। बहुत बढ़िया!', 'Topic done. Well done!') : L('अभी पूरा नहीं हुआ। कोई बात नहीं।', 'Not there yet, and that’s fine.')}</p>
                    {session.retestAt ? <p className="mt-1 text-sm text-site-ink">{L(`याद पक्की करने के लिए यह टॉपिक ${date(session.retestAt)} को फिर आएगा।`, `This topic comes back on ${date(session.retestAt)}, to help you remember it.`)}</p> : null}
                  </div>
                ) : null}
                <Questions questions={check.questions} answers={answers} onAnswer={(id, key) => setAnswers((a) => ({ ...a, [id]: key }))} early={early} locale={locale} readAloud={readAloud} />
                {check.passed === null ? (
                  <div className="mt-4 flex gap-2">
                    <BackButton onClick={() => go('practice')} className={early ? 'min-h-[60px]' : 'min-h-[48px]'} L={L} />
                    <Submit missed={missed} loading={marking} wrapClassName="flex-1" className={big} onClick={() => void submit('check')} L={L} />
                  </div>
                ) : null}
                {check.passed === false ? (
                  <div className="mt-4 grid gap-2">
                    <Button type="button" className={big} onClick={() => go('learn')}>{L('फिर से सीखें', 'Learn it again')}</Button>
                    {off ? null : <Button type="button" variant="outline" className={big} onClick={() => void write(session.id, 'check')}>{L('नए सवालों से फिर जाँचें', 'Check again with new questions')}</Button>}
                  </div>
                ) : null}
                {check.passed !== null ? (
                  <Link href={next} className={`mt-3 flex min-h-[48px] items-center justify-center rounded-full px-4 font-extrabold ${check.passed ? 'bg-site-saffron text-site-ink hover:bg-site-saffron-soft' : 'border border-site-rule bg-white text-site-ink hover:bg-site-mist'}`}>{L('अगला टॉपिक', 'Next topic')}</Link>
                ) : null}
                {check.passed && !revisionOff ? <RevisionSheet sessionId={session.id} locale={locale} /> : null}
              </>
            )}
          </>
        ) : null}
      </section>

      {!off || expert ? (
        <div className="mt-4 flex flex-col gap-1">
          {/* A plain div, not a link: it holds two separate actions (the
           *  tutor link and the expert modal's own button), never one
           *  interactive element nested in another. */}
          <div className="flex items-center gap-3 rounded-2xl bg-site-sky p-3.5">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#2B4BB8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>
            <span className="min-w-0">
              <span className="block text-[15px] font-bold text-site-ink">{L('समझ नहीं आया?', 'Didn’t get it?')}</span>
              <span className="block text-sm text-site-sky-ink">
                {off ? null : <Link href={`/${locale}/tutor?back=${encodeURIComponent(sessionHref)}`} className="inline-flex min-h-[44px] items-center underline hover:no-underline">{L('ट्यूटर से पूछें', 'Ask the tutor')}</Link>}
                {!off && expert ? L(', या ', ', or ') : null}
                {expert ? <AskDoubtModal lessonId={lesson?.id} start={`${session.title}${session.subject ? ` (${session.subject})` : ''}: `} locale={locale} triggerClassName="inline-flex min-h-[44px] items-center underline hover:no-underline">{expert}</AskDoubtModal> : null}
              </span>
            </span>
          </div>
          {off || left === null || status?.limits ? null : <span className="text-center text-xs text-site-body">{L(`आज ट्यूटर के ${left} सवाल बचे हैं`, `${left} tutor question${left === 1 ? '' : 's'} left today`)}</span>}
        </div>
      ) : null}
      {used && !off ? <TutorLimitCard locale={locale} status={status} {...help} /> : null}
      {(error && !used) || off ? <TutorNextSteps locale={locale} {...help} /> : null}
    </div>
  );
}

function BackButton({ onClick, disabled, className, L }: { onClick?: () => void; disabled?: boolean; className: string; L: (h: string, e: string) => string }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={`flex flex-none items-center justify-center rounded-full border border-site-rule bg-white px-5 font-bold text-site-ink hover:bg-site-mist disabled:opacity-40 ${className}`}>
      {L('पीछे', 'Back')}
    </button>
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

function Submit({ missed, loading, className, wrapClassName = 'mt-4', onClick, L }: { missed: boolean; loading: boolean; className: string; /** Set to "flex-1" when this sits beside a Back button in a flex row. */ wrapClassName?: string; onClick: () => void; L: (h: string, e: string) => string }) {
  return (
    <div className={wrapClassName}>
      {missed ? <p role="alert" className="mb-2 text-sm font-bold text-site-error">{L('हर सवाल का एक जवाब चुनें।', 'Choose an answer for every question.')}</p> : null}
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
            <legend className="mb-2 break-words font-bold text-site-ink">{i + 1}. {q.text}</legend>
            {!q.checked ? <p className="mb-2 text-xs font-semibold text-site-body">{L('अभी जाँचा नहीं गया', 'Not checked yet')}</p> : null}
            {early && readAloud ? <ReadAloud locale={locale} text={`${q.text}\n${q.options.map((o) => o.text).join('\n')}`} /> : null}
            <div className="grid gap-2">
              {q.options.map((o) => {
                const picked = (q.result ? q.result.given : answers[q.id]) === o.key;
                const right = q.result?.correctKey === o.key;
                const tone = right ? 'border-site-mint-ink bg-site-mint' : q.result && picked ? 'border-site-error bg-white' : picked ? 'border-site-saffron bg-site-cream' : 'border-site-rule bg-white';
                return (
                  <label key={o.key} className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 px-3 py-2 ${early ? 'min-h-[60px] text-lg' : 'min-h-[48px] text-[15px]'} ${tone} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-site-ink`}>
                    <input type="radio" name={q.id} checked={picked} disabled={!!q.result} onChange={() => onAnswer(q.id, o.key)} className="h-5 w-5 shrink-0 accent-site-saffron-deep" />
                    <span className="min-w-0 break-words text-site-ink">{o.text}</span>
                    {right ? <span className="ml-auto shrink-0 text-sm font-extrabold text-site-mint-ink">✓ {L('सही', 'Right')}</span> : q.result && picked ? <span className="ml-auto shrink-0 text-sm font-extrabold text-site-error">{L('आपका जवाब', 'Your answer')}</span> : null}
                  </label>
                );
              })}
            </div>
            {q.result?.explanation ? <p className="mt-2 break-words text-sm text-site-ink">{q.result.explanation}</p> : null}
          </fieldset>
        </li>
      ))}
    </ol>
  );
}
