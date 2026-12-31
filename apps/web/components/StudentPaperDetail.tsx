'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@rajyarank/ui';
import type {
  PyqPaperDownload,
  StartStudentPaperAttempt,
  StudentPaperAttemptResult,
  StudentPaperQuestion,
  StudentPaperView,
  StudentWrittenAnswerView,
  UploadIntentResponse,
} from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { SeePlans } from './PlanPaused';

const ANSWER_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_ANSWER_PHOTO_BYTES = 30 * 1024 * 1024;

export function StudentPaperDetail({ initial, locale, aiReadOff, writingPracticeOff }: { initial: StudentPaperView; locale: 'hi' | 'en'; aiReadOff: boolean; writingPracticeOff: boolean }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const aiWillMark = !initial.hasAnswerKey && initial.hasQuestions && !aiReadOff;

  const [downloading, setDownloading] = useState(false);
  const [mode, setMode] = useState<'view' | 'take' | 'result'>('view');
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<StudentPaperQuestion[] | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planEnded, setPlanEnded] = useState(false);
  const [result, setResult] = useState<StudentPaperAttemptResult | null>(null);

  const [waList, setWaList] = useState<StudentWrittenAnswerView[]>([]);
  const [waOpen, setWaOpen] = useState(false);
  const [waQuestionNumber, setWaQuestionNumber] = useState('');
  const [waQuestionText, setWaQuestionText] = useState('');
  const [waMaxMarks, setWaMaxMarks] = useState('');
  const [waAnswerText, setWaAnswerText] = useState('');
  const [waBusy, setWaBusy] = useState(false);
  const [waError, setWaError] = useState<string | null>(null);
  const [waPlanEnded, setWaPlanEnded] = useState(false);
  const [waRetryingId, setWaRetryingId] = useState<string | null>(null);
  const waFileRef = useRef<HTMLInputElement>(null);
  const waFileRef2 = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (writingPracticeOff) return;
    apiFetch<StudentWrittenAnswerView[]>(`/student/my-papers/${initial.id}/written-answers`)
      .then(setWaList)
      .catch(() => {});
  }, [initial.id, writingPracticeOff]);

  function resetWaForm() {
    setWaQuestionNumber(''); setWaQuestionText(''); setWaMaxMarks(''); setWaAnswerText(''); setWaError(null); setWaPlanEnded(false);
    if (waFileRef.current) waFileRef.current.value = '';
    if (waFileRef2.current) waFileRef2.current.value = '';
  }

  async function uploadPhoto(file: File): Promise<string> {
    const intent = await apiFetch<UploadIntentResponse>('/student/my-papers/upload-intents', {
      method: 'POST',
      body: JSON.stringify({ fileName: file.name, mimeType: file.type, sizeBytes: file.size }),
    });
    const put = await fetch(intent.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
    if (!put.ok) throw new Error(L('अपलोड विफल रहा।', 'Upload failed.'));
    await apiFetch(`/student/my-papers/assets/${intent.assetId}/complete`, { method: 'POST', body: JSON.stringify({}) });
    return intent.assetId;
  }

  /** Types or photographs one written answer and sends it for marking
   *  against a rubric (AU-06) — a photo goes through the same
   *  upload-intent/complete flow MyPapersList already uses for a whole
   *  paper file, then the new assetId is passed instead of answerText. A
   *  second photo is only for a long answer that doesn't fit in one shot. */
  async function submitWrittenAnswer() {
    setWaError(null); setWaPlanEnded(false);
    if (!waQuestionNumber.trim() || !waQuestionText.trim()) return setWaError(L('कृपया सवाल नंबर और सवाल दोनों लिखें।', 'Please fill in both the question number and the question.'));
    const file = waFileRef.current?.files?.[0];
    const file2 = waFileRef2.current?.files?.[0];
    if (!waAnswerText.trim() && !file) return setWaError(L('अपना जवाब टाइप करें, या उसकी फ़ोटो चुनें।', 'Type your answer, or choose a photo of it.'));
    if (waAnswerText.trim() && file) return setWaError(L('या तो टाइप करें या फ़ोटो चुनें — दोनों नहीं।', 'Either type it or photograph it — not both.'));
    if (file2 && !file) return setWaError(L('दूसरी फ़ोटो से पहले पहली फ़ोटो चुनें।', 'Choose the first photo before a second one.'));
    for (const f of [file, file2]) {
      if (!f) continue;
      if (!ANSWER_PHOTO_TYPES.includes(f.type)) return setWaError(L('केवल JPEG, PNG या WebP फ़ोटो चलेगी।', 'Only a JPEG, PNG or WebP photo works.'));
      if (f.size > MAX_ANSWER_PHOTO_BYTES) return setWaError(L('यह फ़ोटो बहुत बड़ी है।', 'This photo is too large.'));
    }

    setWaBusy(true);
    try {
      const answerImageAssetId = file ? await uploadPhoto(file) : undefined;
      const answerImageAssetId2 = file2 ? await uploadPhoto(file2) : undefined;
      const saved = await apiFetch<StudentWrittenAnswerView>(`/student/my-papers/${initial.id}/written-answers`, {
        method: 'POST',
        body: JSON.stringify({
          questionNumber: waQuestionNumber.trim(),
          questionText: waQuestionText.trim(),
          maxMarks: waMaxMarks ? Number(waMaxMarks) : undefined,
          answerText: waAnswerText.trim() || undefined,
          answerImageAssetId,
          answerImageAssetId2,
        }),
      });
      setWaList((prev) => [saved, ...prev]);
      resetWaForm();
      setWaOpen(false);
    } catch (e) {
      setWaPlanEnded((e as ApiError).code === 'PLAN_ENDED');
      setWaError((e as ApiError).message ?? (e as Error).message);
    } finally {
      setWaBusy(false);
    }
  }

  /** AU-06 fix: re-marks the same saved answer after a failed attempt —
   *  never charged twice, never a new row. */
  async function retryWrittenAnswer(id: string) {
    setWaRetryingId(id);
    try {
      const updated = await apiFetch<StudentWrittenAnswerView>(`/student/my-papers/${initial.id}/written-answers/${id}/retry`, { method: 'POST' });
      setWaList((prev) => prev.map((w) => (w.id === id ? updated : w)));
    } catch (e) {
      alert((e as ApiError).message ?? (e as Error).message);
    } finally {
      setWaRetryingId(null);
    }
  }

  async function deleteWrittenAnswer(id: string) {
    if (!confirm(L('यह जवाब हटाएँ?', 'Remove this answer?'))) return;
    await apiFetch(`/student/my-papers/${initial.id}/written-answers/${id}`, { method: 'DELETE' }).catch((e) => alert((e as ApiError).message));
    setWaList((prev) => prev.filter((w) => w.id !== id));
  }

  async function openPdf() {
    setDownloading(true);
    try {
      const dl = await apiFetch<PyqPaperDownload>(`/student/my-papers/${initial.id}/download`);
      window.open(dl.url, '_blank', 'noreferrer');
    } catch (e) {
      alert((e as ApiError).message);
    } finally {
      setDownloading(false);
    }
  }

  async function startPractice() {
    setError(null);
    setBusy(true);
    try {
      const started = await apiFetch<StartStudentPaperAttempt>(`/student/my-papers/${initial.id}/attempts`, { method: 'POST' });
      setAttemptId(started.attemptId);
      setQuestions(started.questions);
      setAnswers({});
      setMode('take');
    } catch (e) {
      setPlanEnded((e as ApiError).code === 'PLAN_ENDED');
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!attemptId) return;
    setBusy(true);
    try {
      const res = await apiFetch<StudentPaperAttemptResult>(`/student/my-papers/attempts/${attemptId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      setResult(res);
      setMode('result');
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  if (mode === 'result' && result) {
    return (
      <div className="grid gap-4">
        <div className="rounded-[15px] border border-line bg-white p-5 text-center">
          {result.score !== null ? (
            <>
              <div className="text-[10px] font-black uppercase text-muted">{L('आपका स्कोर', 'Your score')}</div>
              <div className="mt-1 text-3xl font-black text-navy-950">{result.score}/{result.maxScore}</div>
              {result.aiMarked ? <div className="mt-2 text-[10.5px] font-bold text-teal-600">{L('RajyaRank AI ट्यूटर द्वारा जाँचा गया', 'Marked by RajyaRank AI Tutor')}</div> : null}
            </>
          ) : (
            <div className="text-sm font-bold text-ink">{L('जमा हो गया — कोई उत्तर कुंजी नहीं थी, इसलिए इसे खुद जाँचें।', 'Submitted — no answer key was set, so review it yourself against the paper.')}</div>
          )}
        </div>
        {result.markNotes?.length ? (
          <div className="rounded-[15px] border border-line bg-white p-4">
            <div className="mb-2 text-[10px] font-black uppercase text-muted">{L('सवाल-दर-सवाल', 'Question by question')}</div>
            <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
              {result.markNotes.map((n) => (
                <div
                  key={n.number}
                  title={n.status === 'not_marked' ? L('जाँचा नहीं गया', 'Not marked') : undefined}
                  className={`rounded-md p-2 text-center text-[11px] font-black ${
                    n.status === 'correct' ? 'bg-teal-100 text-teal-700' : n.status === 'incorrect' ? 'bg-rose-100 text-rose-700' : 'bg-surface-soft text-muted'
                  }`}
                >
                  {n.number}
                </div>
              ))}
            </div>
            {result.markNotes.some((n) => n.status === 'not_marked') ? (
              <p className="mt-2 text-[10.5px] text-muted">{L('धूसर बॉक्स वाले सवाल जाँचे नहीं जा सके।', 'Questions in grey could not be marked.')}</p>
            ) : null}
          </div>
        ) : null}
        <Button type="button" onClick={() => setMode('view')}>{L('वापस जाएँ', 'Back')}</Button>
      </div>
    );
  }

  if (mode === 'take') {
    const count = initial.questionCount ?? 0;
    const numbers = questions?.length ? questions.map((q) => q.number) : Array.from({ length: count }, (_, i) => String(i + 1));
    const optionsByNumber = new Map((questions ?? []).map((q) => [q.number, q.options ?? []]));
    return (
      <div className="grid gap-4">
        <p className="text-xs text-muted">{L('पेपर खोलें और हर सवाल का जवाब नीचे भरें।', 'Open the paper and fill your answer for each question below.')}</p>
        <button type="button" onClick={() => void openPdf()} disabled={downloading} className="justify-self-start rounded-md border border-line bg-white px-3 py-2 text-xs font-bold text-navy-900 hover:bg-surface-soft">
          📄 {L('पेपर खोलें', 'Open paper')}
        </button>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {numbers.map((n) => {
            const opts = optionsByNumber.get(n) ?? [];
            return (
              <label key={n} className="rounded-md border border-line bg-white p-2 text-center">
                <div className="text-[9px] font-black text-muted">{n}</div>
                {opts.length ? (
                  <div className="mt-1 text-[8.5px] leading-tight text-muted">
                    {opts.map((o) => `${o.label}. ${o.text}`).join(' · ')}
                  </div>
                ) : null}
                <input
                  className="mt-1 w-full rounded border border-line px-1 py-1 text-center text-xs"
                  maxLength={5}
                  aria-label={L(`सवाल ${n}`, `Question ${n}`)}
                  value={answers[n] ?? ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [n]: e.target.value.toUpperCase() }))}
                />
              </label>
            );
          })}
        </div>
        {error ? <p className="text-xs font-bold text-danger">{error}</p> : null}
        <div className="flex gap-2">
          <Button type="button" loading={busy} onClick={() => void submit()}>{L('जमा करें', 'Submit')}</Button>
          <button type="button" onClick={() => setMode('view')} className="rounded-md px-3 py-2 text-xs font-bold text-muted hover:bg-surface-soft">{L('रद्द करें', 'Cancel')}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="rounded-[15px] border border-line bg-white p-4">
        <div className="flex items-center gap-2">
          {initial.year ? <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[9px] font-black text-muted">{initial.year}</span> : null}
          {initial.hasAnswerKey ? <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[9px] font-black text-teal-600">{L('उत्तर कुंजी है', 'Has answer key')}</span> : null}
          {aiWillMark ? <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[9px] font-black text-teal-600">{L('AI ट्यूटर जाँचेगा', 'AI Tutor will mark it')}</span> : null}
        </div>
        {initial.questionCount ? <p className="mt-2 text-sm text-muted">{initial.questionCount} {L('सवाल', 'questions')}</p> : null}
        <p className="mt-3 text-xs leading-relaxed text-muted">
          {L(
            `पेपर खोलकर पढ़ें, फिर साथ-साथ जवाब देने के लिए अभ्यास शुरू करें — गति आपकी अपनी है, कोई उल्टी गिनती नहीं है। ${
              initial.hasAnswerKey
                ? 'इस पेपर में उत्तर कुंजी है, तो आपको तुरंत स्कोर मिलेगा।'
                : aiWillMark
                  ? 'RajyaRank AI ट्यूटर खुद हल करके आपके जवाब जाँचेगा।'
                  : 'इस पेपर में उत्तर कुंजी नहीं है, तो यह आपकी खुद की समीक्षा के लिए चिह्नित होगा।'
            }`,
            `Open the paper to read it, then start practice to answer alongside it — you set your own pace, there's no countdown. ${
              initial.hasAnswerKey
                ? "This paper has an answer key, so you'll get an instant score."
                : aiWillMark
                  ? 'RajyaRank AI Tutor will solve it itself and mark your answers.'
                  : "This paper has no answer key, so it's marked for your own review."
            }`,
          )}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void openPdf()} disabled={downloading} className="rounded-md border border-line bg-white px-3 py-2 text-xs font-bold text-navy-900 hover:bg-surface-soft">
            📄 {L('पेपर खोलें', 'Open paper')}
          </button>
          {initial.questionCount ? (
            <Button type="button" loading={busy} onClick={() => void startPractice()}>
              ⏱ {L('समयबद्ध अभ्यास शुरू करें', 'Start timed practice')}
            </Button>
          ) : (
            <p className="text-[10.5px] text-muted">{L('अभ्यास शुरू करने के लिए पहले सवालों की संख्या या उत्तर कुंजी सेट करें।', 'Set a question count or answer key before you can practice.')}</p>
          )}
        </div>
        {error ? <div role="alert" className="mt-2 grid justify-items-start gap-2"><p className="text-xs font-bold text-danger">{error}</p>{planEnded ? <SeePlans locale={hi ? 'hi' : 'en'} /> : null}</div> : null}
      </div>

      {!writingPracticeOff ? (
        <div data-testid="written-answer-practice" className="rounded-[15px] border border-line bg-white p-4">
          <h2 className="text-sm font-black text-navy-950">{L('लिखित उत्तर अभ्यास', 'Answer writing practice')}</h2>
          <p className="mt-1 text-[10.5px] leading-relaxed text-muted">
            {L(
              'किसी भी सवाल का जवाब टाइप करें या उसकी फ़ोटो खींचें — RajyaRank AI ट्यूटर एक परीक्षक जैसी रूब्रिक से अंक और सुधार के सुझाव देगा। यह सिर्फ़ एक मार्गदर्शक है, आधिकारिक अंक नहीं।',
              "Type or photograph your answer to any question — RajyaRank AI Tutor gives marks and what to add, against an examiner's rubric. This is a guide, never an official mark.",
            )}
          </p>

          {!waOpen ? (
            <button type="button" onClick={() => setWaOpen(true)} className="mt-3 rounded-md border-2 border-orange-600 bg-white px-3 py-2 text-xs font-bold text-orange-700 hover:bg-orange-50">
              + {L('जवाब जाँच के लिए भेजें', 'Submit an answer for marking')}
            </button>
          ) : (
            <div className="mt-3 rounded-md border border-dashed border-line p-3">
              <div className="mb-3 grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="wa-question-number" className="mb-1 block text-xs font-extrabold text-ink">{L('सवाल नंबर', 'Question number')}</label>
                  <input
                    id="wa-question-number"
                    className="w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm"
                    placeholder={L('जैसे: 3', 'e.g. 3')}
                    value={waQuestionNumber}
                    onChange={(e) => setWaQuestionNumber(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="wa-max-marks" className="mb-1 block text-xs font-extrabold text-ink">{L('कुल अंक (वैकल्पिक)', 'Marks available (optional)')}</label>
                  <input
                    id="wa-max-marks"
                    type="number"
                    min={1}
                    className="w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm"
                    placeholder={L('जैसे: 5', 'e.g. 5')}
                    value={waMaxMarks}
                    onChange={(e) => setWaMaxMarks(e.target.value)}
                  />
                </div>
              </div>
              <label htmlFor="wa-question-text" className="mb-1 block text-xs font-extrabold text-ink">{L('सवाल', 'Question')}</label>
              <textarea
                id="wa-question-text"
                className="mb-3 h-16 w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm"
                placeholder={L('सवाल यहाँ टाइप करें', 'Type the question here')}
                value={waQuestionText}
                onChange={(e) => setWaQuestionText(e.target.value)}
              />
              <label htmlFor="wa-answer-text" className="mb-1 block text-xs font-extrabold text-ink">{L('आपका जवाब', 'Your answer')}</label>
              <textarea
                id="wa-answer-text"
                className="mb-2 h-28 w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm"
                placeholder={L('यहाँ टाइप करें…', 'Type it here…')}
                value={waAnswerText}
                onChange={(e) => setWaAnswerText(e.target.value)}
              />
              <p className="mb-2 text-center text-[10px] font-black uppercase text-muted">{L('या', 'or')}</p>
              <label className="mb-1 block text-xs font-extrabold text-ink">{L('जवाब की फ़ोटो', 'Photo of the answer')}</label>
              <input
                ref={waFileRef}
                type="file"
                accept={ANSWER_PHOTO_TYPES.join(',')}
                aria-label={L('अपने जवाब की फ़ोटो चुनें', 'Choose a photo of your answer')}
                className="mb-2 w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm"
              />
              <label className="mb-1 block text-xs font-extrabold text-ink">{L('दूसरी फ़ोटो (लंबे जवाब के लिए, वैकल्पिक)', 'Second photo (for a long answer, optional)')}</label>
              <input
                ref={waFileRef2}
                type="file"
                accept={ANSWER_PHOTO_TYPES.join(',')}
                aria-label={L('अपने जवाब की दूसरी फ़ोटो चुनें', 'Choose a second photo of your answer')}
                className="mb-3 w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm"
              />
              {waError ? (
                <div role="alert" className="mb-2 grid justify-items-start gap-2">
                  <p className="text-xs font-bold text-danger">{waError}</p>
                  {waPlanEnded ? <SeePlans locale={hi ? 'hi' : 'en'} /> : null}
                </div>
              ) : null}
              <div className="flex gap-2">
                <Button type="button" loading={waBusy} onClick={() => void submitWrittenAnswer()}>{L('जाँच के लिए भेजें', 'Send for marking')}</Button>
                <button
                  type="button"
                  onClick={() => {
                    setWaOpen(false);
                    resetWaForm();
                  }}
                  className="rounded-md px-3 py-2 text-xs font-bold text-muted hover:bg-surface-soft"
                >
                  {L('रद्द करें', 'Cancel')}
                </button>
              </div>
            </div>
          )}

          {waList.length ? (
            <div className="mt-4 grid gap-2.5">
              {waList.map((w) => (
                <div key={w.id} className="rounded-md border border-line p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-extrabold text-ink">{L('सवाल', 'Question')} {w.questionNumber}</div>
                    <div className="flex items-center gap-1.5">
                      {w.marksAwarded !== null ? (
                        <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-600">{w.marksAwarded}/{w.maxMarks}</span>
                      ) : (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-black text-rose-700">{L('जाँच नहीं हो सकी', 'Marking failed')}</span>
                      )}
                      <button type="button" onClick={() => void deleteWrittenAnswer(w.id)} className="rounded-md px-1.5 py-0.5 text-[10px] font-bold text-muted hover:bg-surface-soft">
                        {L('हटाएँ', 'Remove')}
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-muted">{w.questionText}</p>
                  {w.answerText ? <p className="mt-2 rounded-md bg-surface-soft p-2 text-xs text-ink">{w.answerText}</p> : null}
                  {w.answerImageUrl ? (
                    <a href={w.answerImageUrl} target="_blank" rel="noreferrer" className="mt-2 block">
                      <img src={w.answerImageUrl} alt={L('आपके जवाब की फ़ोटो', "Your answer's photo")} className="max-h-40 rounded-md border border-line object-contain" />
                    </a>
                  ) : null}
                  {w.answerImageUrl2 ? (
                    <a href={w.answerImageUrl2} target="_blank" rel="noreferrer" className="mt-2 block">
                      <img src={w.answerImageUrl2} alt={L('आपके जवाब की दूसरी फ़ोटो', "Your answer's second photo")} className="max-h-40 rounded-md border border-line object-contain" />
                    </a>
                  ) : null}
                  {w.feedback ? (
                    <div className="mt-2 rounded-md bg-surface-soft p-2">
                      <p className="text-[11px] leading-relaxed text-ink">{w.feedback}</p>
                      {w.markedByAi ? (
                        <p className="mt-1 text-[10px] font-bold text-teal-600">
                          {L('RajyaRank AI ट्यूटर द्वारा — यह एक मार्गदर्शक है, आधिकारिक अंक नहीं।', 'By RajyaRank AI Tutor — a guide, not an official mark.')}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {w.markingFailed ? (
                    <button
                      type="button"
                      onClick={() => void retryWrittenAnswer(w.id)}
                      disabled={waRetryingId === w.id}
                      className="mt-2 rounded-md border border-line bg-white px-3 py-1.5 text-[11px] font-bold text-navy-900 hover:bg-surface-soft disabled:opacity-60"
                    >
                      {waRetryingId === w.id ? '…' : L('फिर से जाँचें', 'Try marking again')}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-[10.5px] text-muted">{L('अभी तक कोई जवाब नहीं भेजा गया।', 'No answers submitted yet.')}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
