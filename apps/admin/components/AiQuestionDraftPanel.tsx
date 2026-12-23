'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { AgentChatResponse } from '@rajyarank/contracts';

/** Thin chat front-end over the existing /agent/chat STAFF_ASSISTANT path —
 *  no bespoke generation endpoint. draft_questions always creates a DRAFT
 *  row in the normal review queue (QuestionBankService.create); nothing here
 *  publishes anything or bypasses review. */
export function AiQuestionDraftPanel({ locale = 'en' }: { locale?: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();

  const [prompt, setPrompt] = useState('');
  const [chatId, setChatId] = useState<string | undefined>(undefined);
  const [reply, setReply] = useState<string | null>(null);
  const [draftedCount, setDraftedCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask() {
    const text = prompt.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<AgentChatResponse>('/agent/chat', { method: 'POST', body: JSON.stringify({ chatId, message: text }) });
      setChatId(res.chatId);
      setReply(res.reply);
      const created = res.toolCalls.filter((t) => t.toolName === 'draft_questions' && t.allowed).length;
      setDraftedCount((n) => n + created);
      setPrompt('');
      if (created > 0) router.refresh();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-line bg-white p-5">
      <h3 className="mb-1 text-lg font-extrabold text-navy-900">{L('✨ AI से प्रश्न ड्राफ्ट करें', '✨ AI question drafts')}</h3>
      <p className="mb-3 text-xs text-muted">
        {L(
          'विषय/टॉपिक बताएं — AI नीचे की समीक्षा कतार में DRAFT प्रश्न बनाता है। कोई भी प्रश्न बिना आपकी स्वीकृति के छात्रों को नहीं दिखता।',
          'Describe the subject/topic — the assistant creates DRAFT questions in the review queue below. Nothing reaches students without your approval.',
        )}
      </p>
      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
      <form noValidate onSubmit={(e) => { e.preventDefault(); void ask(); }} className="mb-3 flex gap-2">
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={L('जैसे: मुग़ल साम्राज्य पर 5 मध्यम-कठिनाई वाले एकल-चयन प्रश्न बनाएं', 'e.g. Draft 5 medium-difficulty single-choice questions on the Mughal Empire')}
          className="min-h-[70px] flex-1 rounded-md border border-line px-3 py-2 text-sm outline-none focus:border-orange-500"
        />
        <Button type="submit" loading={busy} disabled={!prompt.trim()} className="self-end">{L('भेजें', 'Ask')}</Button>
      </form>
      {reply ? (
        <div className="rounded-md border border-line bg-surface-soft p-3 text-sm text-ink">
          <p className="whitespace-pre-wrap">{reply}</p>
          {draftedCount > 0 ? (
            <p className="mt-2 text-xs font-extrabold text-success">
              {L(`${draftedCount} ड्राफ्ट प्रश्न समीक्षा कतार में बनाए गए।`, `${draftedCount} draft question${draftedCount > 1 ? 's' : ''} created in the review queue below.`)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
