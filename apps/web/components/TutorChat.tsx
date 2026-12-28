'use client';
import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Alert, Button } from '@rajyarank/ui';
import type { SyllabusDraftView, TutorCard, TutorStatusView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { reportClientMetric } from '@/lib/metrics';
import { TUTOR_LANGS, TUTOR_MESSAGE_MAX, clearDraft, limitReached, photoQuestion, readDraft, saveDraft, steerMessage, tutorErrorText, type AskWays, type TutorLang } from '@/lib/tutor';
import { PlanCard } from './PlanCard';
import { ReadAloud } from './ReadAloud';
import { SyllabusCard } from './SyllabusCard';
import { MyTutorPhotos, SentPhoto, TutorAskTools, type AskPhoto } from './TutorAskTools';
import { TutorLeft, TutorLimitCard } from './TutorLimits';
import { TutorNextSteps, type TutorHelp } from './TutorOff';

// react-markdown + remark-gfm pull in the whole micromark/mdast toolchain —
// by far the heaviest thing this page imports (OL-10 part 2) — and nothing
// needs it rendered before the tutor's first reply exists. Loaded as its own
// chunk, kept out of this screen's own JS weight; the textarea's onFocus
// below gives it a head start once a question actually looks likely.
const TutorReply = dynamic(() => import('./TutorReply').then((m) => m.TutorReply));

interface ChatMessage { role: 'user' | 'assistant'; text: string; messageId?: string; cards?: TutorCard[]; photo?: AskPhoto | null }

/** The API throws a plain object with `code` for a refusal it understands
 *  (busy, plan ended, limit hit…); a browser `fetch` rejection for no
 *  connection at all has no such shape. Only the second should auto-retry —
 *  retrying a refusal the student has to act on (choose a plan, wait out a
 *  limit) would just fail again the moment the network comes back. */
const isNetworkFailure = (e: unknown): boolean => !(e && typeof e === 'object' && 'code' in e);

export function TutorChat({ locale, userId, initialStatus, initialDraft, help, steps, canCheck, canFlag, plans, unsaved, ways, draftRetry }: { locale: 'hi' | 'en'; /** The signed-in student, so a draft never follows the device to someone else's account (FX-02). */ userId: string; initialStatus: TutorStatusView | null; initialDraft: string; /** Null while the help switch is off. */ help: TutorHelp | null; /** What to offer once today's questions are used. */ steps: TutorHelp; /** Whether "Check this" is offered. */ canCheck: boolean; /** Whether "This looks wrong" is offered (OL-13 part 6). */ canFlag: boolean; /** Whether the tutor may show syllabuses and plans (OL-12). */ plans: boolean; /** A syllabus from an earlier visit, not saved yet. */ unsaved: SyllabusDraftView | null; ways: AskWays; /** Keep a failed question as a draft and resend it once back online (OL-10). */ draftRetry: boolean }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [chatId, setChatId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState(initialDraft);
  const [lang, setLang] = useState<TutorLang>(locale);
  const [check, setCheck] = useState(false);
  const [photo, setPhoto] = useState<AskPhoto | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState(initialStatus);
  const [offer, setOffer] = useState(unsaved);
  /** Goes up when a syllabus is saved, so a plan in the chat counts its topics. */
  const [saves, setSaves] = useState(0);
  /** A question that failed to send because of no connection, waiting to be
   *  resent automatically once the browser says it's back online. */
  const [waitingToSend, setWaitingToSend] = useState(false);
  const transcript = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // Set on the first attempt in a new chat, kept across a failed retry so the
  // measure covers however long it actually took to get a first real reply
  // — not just the final, successful round trip (OL-10 part 4).
  const firstAskAt = useRef<number | null>(null);
  const pending = useRef<string | null>(null);

  // A question left unsent on this device from an earlier visit — put it
  // back in the box so nothing has to be retyped, but never resend it by
  // itself: that only happens within the same visit it failed in (FX-02),
  // so a reload (let alone a different student signing in) always needs a
  // tap on Send.
  useEffect(() => {
    if (!draftRetry || initialDraft) return;
    const saved = readDraft(userId);
    if (saved) setDraft(saved);
    // Runs once: a reload or a new visit is the only time this restores.
  }, []);

  // Fire the moment the browser regains a connection, not on a fixed timer —
  // a slow 4G reconnect can take anywhere from seconds to minutes. `send` is
  // read fresh from `pending.current` rather than closed over, so this
  // listener never needs to be torn down and re-added as the draft changes.
  useEffect(() => {
    if (!draftRetry) return;
    const onOnline = () => { if (pending.current) void send(pending.current); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [draftRetry]);

  // Scroll only the transcript, never the page around it.
  useEffect(() => {
    const el = transcript.current;
    if (!el) return;
    // Cards are tall: start reading at the top of that reply, not its end.
    const last = messages.at(-1)?.cards ? (el.lastElementChild as HTMLElement | null) : null;
    el.scrollTo({ top: last ? last.offsetTop - el.offsetTop - 8 : el.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const suggestions = [
    L('मुझे सबसे पहले क्या दोहराना चाहिए?', 'What should I revise first?'),
    L('मौलिक अधिकार आसान भाषा में समझाएँ।', 'Explain Fundamental Rights in simple words.'),
    plans
      ? L('मेरा पूरा सिलेबस दिखाएँ और स्टडी प्लान बनाएँ।', 'Show me my full syllabus and make a study plan.')
      : L('प्रतिशत के सवाल जल्दी हल करने का तरीका बताएँ।', 'Show me a quick way to solve percentage questions.'),
  ];

  async function send(raw: string) {
    const text = raw.trim() || (photo ? photoQuestion(locale) : '');
    if (!text || sending || uploading) return;
    const sent = photo;
    if (chatId === undefined) firstAskAt.current ??= Date.now();
    setDraft('');
    setPhoto(null);
    setError(null);
    setSending(true);
    setMessages((m) => [...m, { role: 'user', text, photo: sent }]);
    try {
      const res = await apiFetch<{ chatId: string; reply: string; messageId: string; cards?: TutorCard[] }>('/agent/chat', {
        method: 'POST',
        body: JSON.stringify({ chatId, message: steerMessage(text, lang), ...(check ? { check } : {}), ...(plans ? { cards: true } : {}), ...(sent ? { photoId: sent.id } : {}) }),
      });
      setChatId(res.chatId);
      setMessages((m) => [...m, { role: 'assistant', text: res.reply, messageId: res.messageId, cards: res.cards }]);
      setCheck(false);
      if (firstAskAt.current !== null) {
        reportClientMetric({ kind: 'TUTOR_FIRST_ANSWER', durationMs: Math.min(120_000, Date.now() - firstAskAt.current) });
        firstAskAt.current = null;
      }
      clearPending();
    } catch (e) {
      // Put the question back in the box so nothing has to be typed again.
      setMessages((m) => m.slice(0, -1));
      setDraft(raw.trim());
      setPhoto(sent);
      setError(tutorErrorText(e, locale));
      if (draftRetry && isNetworkFailure(e)) {
        pending.current = text;
        setWaitingToSend(true);
        saveDraft(userId, text);
      } else {
        // An API refusal, not a dropped connection: the session may have
        // ended, so any draft already on the device is cleared rather than
        // left for whoever uses this device next (FX-02).
        clearPending();
      }
    } finally {
      setSending(false);
      input.current?.focus();
    }
    void apiFetch<TutorStatusView>('/agent/tutor-status').then(setStatus).catch(() => undefined);
  }

  function clearPending() {
    pending.current = null;
    setWaitingToSend(false);
    if (draftRetry) clearDraft(userId);
  }

  function saved(draftId: string) {
    setSaves((n) => n + 1);
    setOffer((o) => (o?.id === draftId ? null : o));
  }

  async function flag(messageId: string) {
    setFlagged((f) => new Set(f).add(messageId));
    try {
      await apiFetch(`/agent/chat/${messageId}/feedback`, { method: 'POST', body: JSON.stringify({ rating: 'DOWN' }) });
    } catch {
      setFlagged((f) => { const next = new Set(f); next.delete(messageId); return next; });
    }
  }

  function photoDeleted(id: string) {
    setMessages((all) => all.map((m) => (m.photo?.id === id ? { ...m, photo: null } : m)));
    setPhoto((p) => (p?.id === id ? null : p));
  }

  function newChat() {
    setChatId(undefined);
    setMessages([]);
    setError(null);
    firstAskAt.current = null;
    clearPending();
    input.current?.focus();
  }

  return (
    // Transcript height leaves the question box visible above the phone's bottom menu.
    <section className="rounded-[18px] border border-line bg-white p-4 shadow-[0_7px_22px_rgba(6,29,49,0.04)] sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2" role="group" aria-label={L('जवाब की भाषा', 'Answer language')}>
          {TUTOR_LANGS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={lang === key}
              onClick={() => setLang(key)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${lang === key ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-line bg-white text-muted'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {messages.length > 0 ? (
          <button type="button" onClick={newChat} disabled={sending} className="text-xs font-bold text-orange-600 hover:underline disabled:opacity-50">{L('नई बातचीत', 'New chat')}</button>
        ) : null}
      </div>

      {/* Nothing can be asked now, so an empty chat gives way to what can be done. */}
      {limitReached(status) && !messages.length ? <TutorLimitCard locale={locale} status={status} {...steps} /> : (
      <div ref={transcript} aria-live="polite" className={`mb-3 min-h-[200px] overflow-y-auto rounded-xl border border-line bg-surface-soft p-3 ${ways.photos || ways.voice ? 'h-[calc(100dvh-560px)]' : canCheck ? 'h-[calc(100dvh-482px)]' : 'h-[calc(100dvh-430px)]'}`}>
        {messages.length === 0 ? (
          <div className="flex min-h-full flex-col items-center justify-center gap-2 text-center">
            <p className="mb-1 text-sm text-muted">{L('इनमें से कोई सवाल चुनें या अपना लिखें।', 'Pick one of these questions or type your own.')}</p>
            {suggestions.map((s) => (
              <button key={s} type="button" onClick={() => void send(s)} disabled={sending || uploading} className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:border-orange-500">
                {s}
              </button>
            ))}
            {offer ? (
              <button type="button" onClick={() => setMessages([{ role: 'assistant', text: L('यह सिलेबस अभी सेव नहीं हुआ है।', 'You haven’t saved this syllabus yet.'), cards: [{ type: 'syllabus', draftId: offer.id }] }])} disabled={sending} className="rounded-xl border-2 border-orange-500 bg-orange-50 px-4 py-2 text-sm font-bold text-navy-900">
                {L(`${offer.title} का सिलेबस देखें और सेव करें`, `Look at your ${offer.title} syllabus and save it`)}
              </button>
            ) : null}
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={i} className="mb-2">
            <div className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'user' ? (
                <div className="flex max-w-[85%] flex-col items-end">
                  {m.photo ? <SentPhoto locale={locale} photo={m.photo} onDeleted={() => photoDeleted(m.photo!.id)} /> : null}
                  <div className="whitespace-pre-wrap break-words rounded-lg bg-navy-900 px-3 py-2 text-sm text-white">{m.text}</div>
                </div>
              ) : (
                <TutorReply text={m.text} />
              )}
            </div>
              {ways.readAloud && m.role === 'assistant' ? <ReadAloud locale={locale} text={m.text} /> : null}
              {canFlag && m.role === 'assistant' && m.messageId ? (
                <button type="button" onClick={() => void flag(m.messageId!)} disabled={flagged.has(m.messageId)} className="mt-1 text-xs font-semibold text-muted hover:text-orange-600 disabled:text-emerald-600">
                  {flagged.has(m.messageId) ? L('रिपोर्ट भेज दी गई — धन्यवाद', 'Reported — thank you') : L('यह ग़लत लगा', 'This looks wrong')}
                </button>
              ) : null}
              {m.cards?.map((c) =>
                c.type === 'syllabus' ? (
                  <SyllabusCard key={c.draftId} locale={locale} draftId={c.draftId} onSaved={() => saved(c.draftId)} onAsk={(text) => void send(text)} />
                ) : (
                  <PlanCard key={`${c.until}-${c.minutesPerDay}`} locale={locale} until={c.until} minutesPerDay={c.minutesPerDay} saves={saves} />
                ),
              )}
            </div>
          ))
        )}
        {sending ? <p className="text-xs text-muted">{check ? L('ट्यूटर जाँच रहा है। इसमें एक मिनट तक लग सकता है…', 'Tutor is checking. This can take up to a minute…') : L('ट्यूटर लिख रहा है…', 'Tutor is typing…')}</p> : null}
      </div>
      )}
      {limitReached(status) && messages.length ? <TutorLimitCard locale={locale} status={status} {...steps} /> : null}

      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
      {waitingToSend && !sending ? (
        <div className="mb-3"><Alert>{L('आपका सवाल सेव कर लिया गया है और इंटरनेट लौटते ही अपने आप भेजा जाएगा।', 'Your question is saved. It’ll send itself as soon as you’re back online.')}</Alert></div>
      ) : null}

      {ways.photos || ways.voice ? (
        <TutorAskTools locale={locale} lang={lang} photos={ways.photos} voice={ways.voice} photo={photo} onPhoto={setPhoto} onError={setError} uploading={uploading} onUploading={setUploading} disabled={sending} onHeard={(heard) => setDraft((d) => (d.trim() ? `${d.trimEnd()} ${heard}` : heard).slice(0, TUTOR_MESSAGE_MAX))} />
      ) : null}
      <form noValidate onSubmit={(e) => { e.preventDefault(); void send(draft); }} className="flex items-end gap-2">
        <textarea
          ref={input}
          rows={2}
          maxLength={TUTOR_MESSAGE_MAX}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          // Fetch the reply renderer's chunk as soon as there's a real sign a
          // question is coming, not on every page view — Lighthouse's own
          // (non-interactive) page-load measurement never fires this, so it
          // doesn't count against the screen's own JS budget, but a student
          // who does type gets a head start on it before their reply arrives.
          onFocus={() => void import('./TutorReply')}
          onKeyDown={(e) => {
            // isComposing: Enter also confirms a word in Hindi typing keyboards.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(draft);
            }
          }}
          aria-label={L('आपका सवाल', 'Your question')}
          placeholder={L('अपना सवाल लिखें…', 'Type your question…')}
          className="min-w-0 flex-1 resize-none rounded-md border border-line bg-white px-3 py-2 text-sm outline-none focus:border-orange-500"
        />
        <Button type="submit" disabled={sending || uploading || (!draft.trim() && !photo)}>{L('भेजें', 'Send')}</Button>
      </form>
      {canCheck ? (
        <label className="mt-2 flex min-h-[44px] items-center gap-2 text-sm text-navy-900">
          <input type="checkbox" checked={check} disabled={sending} onChange={(e) => setCheck(e.target.checked)} className="h-4 w-4 flex-none accent-orange-500" />
          <span><b>{L('इसे जाँचें', 'Check this')}</b> <span className="text-muted">{L('गणित या विज्ञान का सवाल दोबारा जाँचकर जवाब मिलेगा। दिन में 3 बार।', 'The tutor double-checks a maths or science question. 3 a day.')}</span></span>
        </label>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {status === null
            ? null
            : <TutorLeft locale={locale} status={status} details />}
          {status?.remainingToday === 0 && !status.limits ? <> · <Link href={`/${locale}/pricing`} className="font-bold text-orange-600 hover:underline">{L('अधिक सवाल पाएँ', 'Get more questions')}</Link></> : null}
        </span>
        <span>{L('AI से गलती हो सकती है। ज़रूरी तथ्य जाँच लें।', 'AI can make mistakes. Check important facts.')}</span>
      </div>
      {ways.photos ? <MyTutorPhotos locale={locale} onDeleted={photoDeleted} /> : null}
      {/* Below the box, so trying again never needs a scroll. */}
      {error && help && !limitReached(status) ? <TutorNextSteps locale={locale} {...help} /> : null}
    </section>
  );
}
