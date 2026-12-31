'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@rajyarank/ui';
import type { StudentPaperQuestion, StudentPaperReadResult, StudentPaperReadStatus, StudentPaperView, UploadIntentResponse } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { tutorErrorText } from '@/lib/tutor';
import { ParentConsentGate } from './ParentConsentGate';

const inputCls = 'mb-3 w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-500';
const MAX_BYTES = 100 * 1024 * 1024;
const PAPER_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

const POLL_MS = 2000;
const POLL_TRIES = 110;

/** Starts the read, then asks until it is done. A dropped connection while
 *  waiting is ignored: the read carries on without this page. */
async function readPaper(assetId: string): Promise<StudentPaperReadResult> {
  const path = `/student/my-papers/assets/${assetId}/reading`;
  await apiFetch<StudentPaperReadStatus>(path, { method: 'POST' });
  for (let i = 0; i < POLL_TRIES; i++) {
    await new Promise((done) => setTimeout(done, i ? POLL_MS : 500));
    const now = await apiFetch<StudentPaperReadStatus>(path).catch((e: unknown) => {
      if (e instanceof TypeError) return null; // fetch itself failed
      throw e;
    });
    if (now?.result) return now.result;
  }
  throw { code: 'TUTOR_BUSY', message: '' } satisfies ApiError;
}

export function MyPapersList({ initial, locale, aiReadOff }: { initial: StudentPaperView[]; locale: 'hi' | 'en'; aiReadOff: boolean }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [papers, setPapers] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [year, setYear] = useState('');
  const [questionCount, setQuestionCount] = useState('');
  const [answerKeyText, setAnswerKeyText] = useState('');
  const [questions, setQuestions] = useState<StudentPaperQuestion[] | null>(null);
  const [droppedForPrivacy, setDroppedForPrivacy] = useState(0);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [askConsent, setAskConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function resetForm() {
    setAssetId(null); setTitle(''); setYear(''); setQuestionCount(''); setAnswerKeyText(''); setQuestions(null); setDroppedForPrivacy(0);
    if (fileRef.current) fileRef.current.value = '';
    setUploading(false);
  }

  /** Step 1: store the file so it can be read or saved — no title needed yet. */
  async function upload() {
    setError(null); setAskConsent(false);
    const file = fileRef.current?.files?.[0];
    if (!file) return setError(L('कृपया एक PDF या फ़ोटो चुनें।', 'Please choose a PDF or a photo.'));
    if (!PAPER_FILE_TYPES.includes(file.type)) return setError(L('केवल PDF, JPEG, PNG या WebP फ़ाइलें समर्थित हैं।', 'Only PDF, JPEG, PNG or WebP files are supported.'));
    if (file.size > MAX_BYTES) return setError(L('फ़ाइल बहुत बड़ी है (अधिकतम 100MB)।', 'File is too large (max 100MB).'));

    setBusy(true);
    try {
      setProgress(L('अपलोड की तैयारी…', 'Preparing upload…'));
      const intent = await apiFetch<UploadIntentResponse>('/student/my-papers/upload-intents', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, mimeType: file.type, sizeBytes: file.size }),
      });

      setProgress(L('अपलोड हो रहा है…', 'Uploading…'));
      const put = await fetch(intent.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
      if (!put.ok) throw new Error(L('अपलोड विफल रहा।', 'Upload failed.'));

      setProgress(L('पूरा किया जा रहा है…', 'Finalizing…'));
      await apiFetch(`/student/my-papers/assets/${intent.assetId}/complete`, { method: 'POST', body: JSON.stringify({}) });
      setAssetId(intent.assetId);
    } catch (e) {
      setError((e as ApiError).message ?? (e as Error).message);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  /** Step 2 (optional): let the tutor read the questions and, where printed,
   *  the answer key out of the file already uploaded above (AU-05) — pre-fills
   *  the details below rather than saving anything itself. */
  async function readWithAi() {
    if (!assetId) return;
    setError(null); setAskConsent(false); setReading(true);
    try {
      const read = await readPaper(assetId);
      if (read.title && !title.trim()) setTitle(read.title);
      if (read.year) setYear(String(read.year));
      if (read.questionCount) setQuestionCount(String(read.questionCount));
      if (read.answerKeyText) setAnswerKeyText(read.answerKeyText);
      setQuestions(read.questions.length ? read.questions : null);
      setDroppedForPrivacy(read.droppedForPrivacy);
    } catch (e) {
      if ((e as ApiError).code === 'PARENT_CONSENT_REQUIRED') setAskConsent(true);
      else setError(tutorErrorText(e, locale));
    } finally {
      setReading(false);
    }
  }

  /** Step 3: save the paper — with whatever the student typed, kept the
   *  tutor's own reading of, or both. */
  async function save() {
    setError(null);
    if (!assetId) return;
    if (!title.trim()) return setError(L('कृपया शीर्षक दर्ज करें।', 'Please enter a title.'));
    setBusy(true);
    try {
      const created = await apiFetch<StudentPaperView>('/student/my-papers', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          assetId,
          year: year ? Number(year) : undefined,
          questionCount: questionCount ? Number(questionCount) : undefined,
          answerKeyText: answerKeyText.trim() || undefined,
          questions: questions ?? undefined,
        }),
      });
      setPapers((prev) => [created, ...prev]);
      resetForm();
    } catch (e) {
      setError((e as ApiError).message ?? (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function updateQuestion(index: number, patch: Partial<StudentPaperQuestion>) {
    setQuestions((prev) => (prev ? prev.map((q, i) => (i === index ? { ...q, ...patch } : q)) : prev));
  }

  function removeQuestion(index: number) {
    setQuestions((prev) => {
      const next = prev ? prev.filter((_, i) => i !== index) : prev;
      return next && next.length ? next : null;
    });
  }

  function updateOption(qIndex: number, oIndex: number, patch: Partial<{ label: string; text: string }>) {
    setQuestions((prev) =>
      prev
        ? prev.map((q, i) => (i === qIndex ? { ...q, options: (q.options ?? []).map((o, j) => (j === oIndex ? { ...o, ...patch } : o)) } : q))
        : prev,
    );
  }

  async function removePaper(id: string) {
    if (!confirm(L('यह पेपर हटाएँ?', 'Remove this paper?'))) return;
    await apiFetch(`/student/my-papers/${id}`, { method: 'DELETE' }).catch((e) => alert((e as ApiError).message));
    setPapers((prev) => prev.filter((p) => p.id !== id));
  }

  return (
    <div className="grid gap-4">
      <div className="rounded-[15px] border border-line bg-white p-4">
        {uploading ? (
          <div>
            <h2 className="mb-3 text-sm font-black text-navy-950">{L('पेपर अपलोड करें', 'Upload a paper')}</h2>
            {!assetId ? (
              <>
                <input ref={fileRef} type="file" accept={PAPER_FILE_TYPES.join(',')} aria-label={L('फ़ाइल चुनें', 'Choose a file')} className={inputCls} />
                <p className="-mt-2 mb-3 text-[10.5px] text-muted">{L('PDF या किसी भी पेज की फ़ोटो चलेगी।', 'A PDF or a photo of the page both work.')}</p>
              </>
            ) : null}
            {assetId && !aiReadOff ? (
              <div className="mb-3 rounded-md border border-dashed border-orange-300 bg-orange-50 p-3">
                <Button type="button" loading={reading} onClick={() => void readWithAi()}>
                  🤖 {L('RajyaRank AI ट्यूटर से पढ़वाएँ', 'Let RajyaRank AI Tutor read it')}
                </Button>
                <p className="mt-2 text-[10.5px] text-muted">
                  {L('यह पेपर में सवाल और, अगर छपी हो, उत्तर कुंजी पढ़कर नीचे भर देगा — आप इसे बदल सकते हैं।', 'This reads the questions and, if printed, the answer key, and fills them in below — you can still change anything.')}
                </p>
                {reading ? (
                  <p role="status" className="mt-2 text-[10.5px] font-bold text-navy-900">
                    {L('पेपर पढ़ा जा रहा है। लंबे पेपर में 2–3 मिनट लग सकते हैं, यह पेज खुला रखें।', 'Reading the paper. A long one can take 2–3 minutes, so keep this page open.')}
                  </p>
                ) : null}
                {questions ? (
                  <p className="mt-2 text-[10.5px] font-bold text-teal-600">
                    {answerKeyText.trim() ? L(`${questions.length} सवाल पढ़े गए। उत्तर कुंजी नीचे है, उसे जाँच लें।`, `${questions.length} questions read. The answer key is below, so check it.`) : L(`${questions.length} सवाल पढ़े गए — कोई उत्तर कुंजी नहीं मिली, तो आपके जवाब RajyaRank AI ट्यूटर द्वारा जाँचे जाएँगे।`, `${questions.length} questions read — no answer key found, so your answers will be marked by RajyaRank AI Tutor.`)}
                  </p>
                ) : null}
                {droppedForPrivacy > 0 ? (
                  <p className="mt-2 text-[10.5px] font-bold text-amber-600">
                    {L(
                      `${droppedForPrivacy} सवाल छोड़ दिए गए क्योंकि उनमें फ़ोन, रोल या आधार जैसा लंबा नंबर दिखा।`,
                      `${droppedForPrivacy} question(s) were skipped because they looked like they had a phone, roll or Aadhaar-style number in them.`,
                    )}
                  </p>
                ) : null}
                {askConsent ? <div className="mt-2"><ParentConsentGate locale={locale} /></div> : null}
              </div>
            ) : null}
            {assetId && questions?.length ? (
              <div className="mb-3 rounded-md border border-line p-3">
                <label className="mb-2 block text-xs font-extrabold text-ink">
                  {L('पढ़े गए सवाल — जाँच लें और जरूरत हो तो ठीक करें', 'Questions read — review and correct if needed')}
                </label>
                <div className="grid gap-2">
                  {questions.map((q, qi) => (
                    <div key={qi} className="rounded border border-line p-2">
                      <div className="flex items-start gap-2">
                        <input
                          className="w-16 shrink-0 rounded border border-line px-2 py-1 text-xs"
                          aria-label={L('सवाल नंबर', 'Question number')}
                          value={q.number}
                          onChange={(e) => updateQuestion(qi, { number: e.target.value })}
                        />
                        <textarea
                          className="h-12 flex-1 rounded border border-line px-2 py-1 text-xs"
                          aria-label={L('सवाल', 'Question text')}
                          value={q.text}
                          onChange={(e) => updateQuestion(qi, { text: e.target.value })}
                        />
                        <button type="button" onClick={() => removeQuestion(qi)} className="shrink-0 text-[10px] font-bold text-danger">
                          {L('हटाएँ', 'Remove')}
                        </button>
                      </div>
                      {q.options?.length ? (
                        <div className="mt-1 grid grid-cols-2 gap-1">
                          {q.options.map((o, oi) => (
                            <div key={oi} className="flex gap-1">
                              <input
                                className="w-10 rounded border border-line px-1 py-0.5 text-[11px]"
                                aria-label={L('विकल्प लेबल', 'Option label')}
                                value={o.label}
                                onChange={(e) => updateOption(qi, oi, { label: e.target.value })}
                              />
                              <input
                                className="flex-1 rounded border border-line px-1 py-0.5 text-[11px]"
                                aria-label={L('विकल्प', 'Option text')}
                                value={o.text}
                                onChange={(e) => updateOption(qi, oi, { text: e.target.value })}
                              />
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {assetId ? (
              <>
                <input className={inputCls} placeholder={L('शीर्षक, जैसे: BPSC 2023 प्रारंभिक पेपर', 'Title, e.g. BPSC 2023 Prelims Paper')} value={title} onChange={(e) => setTitle(e.target.value)} />
                <div className="mb-3 grid grid-cols-2 gap-2">
                  <input type="number" className="rounded-md border border-line bg-white px-3 py-2.5 text-sm" placeholder={L('वर्ष (वैकल्पिक)', 'Year (optional)')} value={year} onChange={(e) => setYear(e.target.value)} />
                  <input type="number" className="rounded-md border border-line bg-white px-3 py-2.5 text-sm" placeholder={L('कुल सवाल (वैकल्पिक)', 'Question count (optional)')} value={questionCount} onChange={(e) => setQuestionCount(e.target.value)} />
                </div>
                <label className="mb-1 block text-xs font-extrabold text-ink">{L('उत्तर कुंजी (वैकल्पिक)', 'Answer key (optional)')}</label>
                <textarea
                  className={`${inputCls} h-20`}
                  placeholder={L('जैसे: 1:A, 2:C, 3:B', 'e.g. 1:A, 2:C, 3:B')}
                  value={answerKeyText}
                  onChange={(e) => setAnswerKeyText(e.target.value)}
                />
                <p className="-mt-2 mb-3 text-[10.5px] text-muted">
                  {L('बिना उत्तर कुंजी के भी आप टाइम देकर अभ्यास कर सकते हैं — बस स्कोर अपने आप नहीं बनेगा।', "Without an answer key you can still practice timed — it just won't auto-score.")}
                </p>
              </>
            ) : null}
            {progress ? <p className="mb-2 text-xs font-bold text-orange-600">{progress}</p> : null}
            {error ? <p className="mb-2 text-xs font-bold text-danger">{error}</p> : null}
            <div className="flex gap-2">
              {!assetId ? (
                <Button type="button" loading={busy} onClick={() => void upload()}>{L('अपलोड करें', 'Upload')}</Button>
              ) : (
                <Button type="button" loading={busy} onClick={() => void save()}>{L('सेव करें', 'Save')}</Button>
              )}
              <button type="button" onClick={resetForm} className="rounded-md px-3 py-2 text-xs font-bold text-muted hover:bg-surface-soft">{L('रद्द करें', 'Cancel')}</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setUploading(true)} className="rounded-md bg-orange-500 px-3 py-2 text-xs font-bold text-white hover:bg-orange-600">
            + {L('पेपर अपलोड करें', 'Upload a paper')}
          </button>
        )}
      </div>

      {papers.length === 0 && !uploading ? (
        <div className="rounded-xl border border-line bg-white p-6 text-center">
          <p className="text-sm font-bold text-ink">
            {L('अभी तक कोई पेपर अपलोड नहीं हुआ', 'No papers yet')}
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-muted">
            {L(
              'अपना कोई भी पिछले वर्ष का पेपर PDF के रूप में अपलोड करें। आप पेपर को उसके अपने व्यूअर में पढ़ते हैं और साथ में एक सरल आंसर-शीट पर अपने जवाब भरते हैं — यह कोई डिजिटाइज़्ड क्वेश्चन बैंक नहीं है। अपलोड करते समय उत्तर कुंजी जोड़ने पर तुरंत स्कोर मिलता है, या बिना उत्तर कुंजी के खुद समीक्षा करें।',
              "Upload a PDF of any previous-year paper you already have. You read the paper in its own viewer and fill in your answers on a simple answer sheet alongside it — this isn't a digitised question bank. Add an answer key when uploading to get an instant score, or skip it and self-review afterwards.",
            )}
          </p>
        </div>
      ) : (
        <div className="grid gap-2.5">
          {papers.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 rounded-[15px] border border-line bg-white p-4">
              <Link href={`/${locale}/my-papers/${p.id}`} className="min-w-0 flex-1 hover:opacity-80">
                <div className="flex items-center gap-2">
                  {p.year ? <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[9px] font-black text-muted">{p.year}</span> : null}
                  {p.hasAnswerKey ? <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[9px] font-black text-teal-600">{L('उत्तर कुंजी है', 'Has answer key')}</span> : null}
                  {!p.hasAnswerKey && p.hasQuestions && !aiReadOff ? (
                    <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[9px] font-black text-teal-600">{L('AI ट्यूटर जाँचेगा', 'AI Tutor will mark it')}</span>
                  ) : null}
                  {p.bestScore !== null ? <span className="rounded-full bg-[#f1e9ff] px-2 py-0.5 text-[9px] font-black text-[#7c3aed]">{Math.round(p.bestScore)}%</span> : null}
                </div>
                <div className="mt-1 truncate text-[14px] font-extrabold text-ink">{p.title}</div>
                {p.questionCount ? <div className="mt-0.5 text-[10.5px] text-muted">{p.questionCount} {L('सवाल', 'questions')}</div> : null}
              </Link>
              <button type="button" onClick={() => void removePaper(p.id)} className="shrink-0 rounded-md px-2 py-1 text-[10px] font-bold text-muted hover:bg-surface-soft">
                {L('हटाएँ', 'Remove')}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
