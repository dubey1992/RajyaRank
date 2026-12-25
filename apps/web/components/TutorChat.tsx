'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Alert, Button } from '@rajyarank/ui';
import type { TutorStatusView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { TUTOR_LANGS, TUTOR_MESSAGE_MAX, steerMessage, tutorErrorText, type TutorLang } from '@/lib/tutor';
import { TutorNextSteps, type TutorHelp } from './TutorOff';

interface ChatMessage { role: 'user' | 'assistant'; text: string }

export function TutorChat({ locale, initialStatus, initialDraft, help }: { locale: 'hi' | 'en'; initialStatus: TutorStatusView | null; initialDraft: string; /** Null while the help switch is off. */ help: TutorHelp | null }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [chatId, setChatId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState(initialDraft);
  const [lang, setLang] = useState<TutorLang>(locale);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState(initialStatus);
  const transcript = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // Scroll only the transcript, never the page around it.
  useEffect(() => {
    const el = transcript.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const suggestions = [
    L('मुझे सबसे पहले क्या दोहराना चाहिए?', 'What should I revise first?'),
    L('मौलिक अधिकार आसान भाषा में समझाएँ।', 'Explain Fundamental Rights in simple words.'),
    L('प्रतिशत के सवाल जल्दी हल करने का तरीका बताएँ।', 'Show me a quick way to solve percentage questions.'),
  ];

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || sending) return;
    setDraft('');
    setError(null);
    setSending(true);
    setMessages((m) => [...m, { role: 'user', text }]);
    try {
      const res = await apiFetch<{ chatId: string; reply: string }>('/agent/chat', {
        method: 'POST',
        body: JSON.stringify({ chatId, message: steerMessage(text, lang) }),
      });
      setChatId(res.chatId);
      setMessages((m) => [...m, { role: 'assistant', text: res.reply }]);
    } catch (e) {
      // Put the question back in the box so nothing has to be typed again.
      setMessages((m) => m.slice(0, -1));
      setDraft(text);
      setError(tutorErrorText(e, locale));
    } finally {
      setSending(false);
      input.current?.focus();
    }
    void apiFetch<TutorStatusView>('/agent/tutor-status').then(setStatus).catch(() => undefined);
  }

  function newChat() {
    setChatId(undefined);
    setMessages([]);
    setError(null);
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

      <div ref={transcript} aria-live="polite" className="mb-3 h-[calc(100dvh-430px)] min-h-[200px] overflow-y-auto rounded-xl border border-line bg-surface-soft p-3">
        {messages.length === 0 ? (
          <div className="flex min-h-full flex-col items-center justify-center gap-2 text-center">
            <p className="mb-1 text-sm text-muted">{L('इनमें से कोई सवाल चुनें या अपना लिखें।', 'Pick one of these questions or type your own.')}</p>
            {suggestions.map((s) => (
              <button key={s} type="button" onClick={() => void send(s)} disabled={sending} className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:border-orange-500">
                {s}
              </button>
            ))}
          </div>
        ) : (
          messages.map((m, i) => (
            <div key={i} className={`mb-2 flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'user' ? (
                <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-navy-900 px-3 py-2 text-sm text-white">{m.text}</div>
              ) : (
                <div className="min-w-0 max-w-[90%] break-words rounded-lg bg-white px-3 py-2 text-sm leading-relaxed text-navy-900 [&>*:last-child]:mb-0 [&_a]:text-orange-600 [&_a]:underline [&_h1]:mb-1 [&_h1]:font-black [&_h2]:mb-1 [&_h2]:font-black [&_h3]:mb-1 [&_h3]:font-bold [&_li]:mb-1 [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-2 [&_pre]:overflow-x-auto [&_table]:mb-2 [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:border-line [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-line [&_th]:px-2 [&_th]:py-1 [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-5">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} disallowedElements={['img']}>{m.text}</ReactMarkdown>
                </div>
              )}
            </div>
          ))
        )}
        {sending ? <p className="text-xs text-muted">{L('ट्यूटर लिख रहा है…', 'Tutor is typing…')}</p> : null}
      </div>

      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

      <form noValidate onSubmit={(e) => { e.preventDefault(); void send(draft); }} className="flex items-end gap-2">
        <textarea
          ref={input}
          rows={2}
          maxLength={TUTOR_MESSAGE_MAX}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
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
        <Button type="submit" disabled={sending || !draft.trim()}>{L('भेजें', 'Send')}</Button>
      </form>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {status === null
            ? null
            : status.remainingToday === null
              ? L('आज के लिए असीमित सवाल', 'Unlimited questions today')
              : L(`आज ${status.remainingToday} / ${status.dailyCap} सवाल बचे हैं`, `${status.remainingToday} of ${status.dailyCap} questions left today`)}
          {status?.remainingToday === 0 ? <> · <Link href={`/${locale}/pricing`} className="font-bold text-orange-600 hover:underline">{L('अधिक सवाल पाएँ', 'Get more questions')}</Link></> : null}
        </span>
        <span>{L('AI से गलती हो सकती है। ज़रूरी तथ्य जाँच लें।', 'AI can make mistakes. Check important facts.')}</span>
      </div>
      {/* Below the box, so trying again never needs a scroll. */}
      {error && help ? <TutorNextSteps locale={locale} {...help} /> : null}
    </section>
  );
}
