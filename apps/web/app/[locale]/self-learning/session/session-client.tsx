'use client';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Alert, Button, Card } from '@rajyarank/ui';
import type { PlanItemView, StudyPlanDay, TutorStatusView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { TUTOR_LANGS, TUTOR_MESSAGE_MAX, limitReached, photoQuestion, steerMessage, tutorErrorText, type AskWays, type TutorLang } from '@/lib/tutor';
import { TutorLeft, TutorLimitCard } from '@/components/TutorLimits';
import { TutorNextSteps, type TutorHelp } from '@/components/TutorOff';
import { ReadAloud } from '@/components/ReadAloud';
import { SentPhoto, TutorAskTools, type AskPhoto } from '@/components/TutorAskTools';
import { TutorReply } from '@/components/TutorReply';

type Step = 'loading' | 'chat' | 'complete' | 'done-for-today' | 'empty';
type ChatMessage = { role: 'user' | 'assistant'; text: string; photo?: AskPhoto | null };

export default function SelfLearningSessionClient({ help, steps, mySubjects, ways }: { help: TutorHelp | null; steps: TutorHelp; mySubjects: boolean; ways: AskWays }) {
  const params = useParams<{ locale: string }>();
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);

  /** Path topics and, with My subjects on, the student's own topics. */
  const isSessionItem = (it: PlanItemView) => it.kind === 'WEAK_TOPIC_DRILL' || (mySubjects && it.kind === 'CUSTOM');

  const [step, setStep] = useState<Step>('loading');
  const [dayItems, setDayItems] = useState<PlanItemView[]>([]);
  const [currentItem, setCurrentItem] = useState<PlanItemView | null>(null);
  const [nextItem, setNextItem] = useState<PlanItemView | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [chatId, setChatId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [photo, setPhoto] = useState<AskPhoto | null>(null);
  const [uploading, setUploading] = useState(false);
  const [chatLang, setChatLang] = useState<TutorLang>(hi ? 'hi' : 'en');
  const [sending, setSending] = useState(false);
  const [tutorFailed, setTutorFailed] = useState(false);
  const [marking, setMarking] = useState(false);
  const [tutorStatus, setTutorStatus] = useState<TutorStatusView | null>(null);
  const transcriptEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void apiFetch<TutorStatusView>('/agent/tutor-status').then(setTutorStatus).catch(() => undefined);
  }, []);

  useEffect(() => {
    void apiFetch<StudyPlanDay>('/student/study-plan/today')
      .then((day) => {
        const items = day?.items ?? [];
        setDayItems(items);
        const pending = items.filter((it) => isSessionItem(it) && it.status === 'PENDING');
        setDoneCount(items.filter((it) => isSessionItem(it) && it.status === 'DONE').length);
        if (items.filter(isSessionItem).length === 0) {
          setStep('empty');
        } else {
          const first = pending[0];
          if (!first) setStep('done-for-today');
          else openTopic(first);
        }
      })
      .catch((e) => {
        setError((e as ApiError).message);
        setStep('empty');
      });
  }, []);

  useEffect(() => {
    transcriptEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  function openTopic(item: PlanItemView) {
    setCurrentItem(item);
    setMessages([]);
    setChatId(undefined);
    setError(null);
    setStep('chat');
    const title = hi ? item.titleHi : item.titleEn;
    const kickoff = L(`मुझे "${title}" में मदद चाहिए। क्या आप इसे समझा सकते हैं?`, `Help me with "${title}". Can you walk me through it?`);
    void sendToAgent(kickoff, undefined, true);
  }

  async function sendToAgent(message: string, existingChatId: string | undefined, silent: boolean, sent: AskPhoto | null = null) {
    setSending(true);
    setTutorFailed(false);
    setError(null);
    try {
      const res = await apiFetch<{ chatId: string; reply: string }>('/agent/chat', {
        method: 'POST',
        body: JSON.stringify({ chatId: existingChatId, message: steerMessage(message, chatLang), ...(sent ? { photoId: sent.id } : {}) }),
      });
      setChatId(res.chatId);
      setMessages((m) => (silent ? [...m, { role: 'assistant', text: res.reply }] : [...m, { role: 'user', text: message, photo: sent }, { role: 'assistant', text: res.reply }]));
    } catch (e) {
      // Back in the box, so nothing has to be typed again.
      setDraft(message);
      setPhoto(sent);
      setTutorFailed(true);
      setError(tutorErrorText(e, locale));
    } finally {
      setSending(false);
    }
    void apiFetch<TutorStatusView>('/agent/tutor-status').then(setTutorStatus).catch(() => undefined);
  }

  function send() {
    const text = draft.trim() || (photo ? photoQuestion(locale) : '');
    if (!text || sending || uploading) return;
    setDraft('');
    setPhoto(null);
    void sendToAgent(text, chatId, false, photo);
  }

  async function markDone() {
    if (!currentItem) return;
    setMarking(true);
    setError(null);
    try {
      await apiFetch(`/student/study-plan/items/${currentItem.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'DONE' }) });
      const refreshed = await apiFetch<StudyPlanDay>('/student/study-plan/today');
      const items = refreshed?.items ?? [];
      setDayItems(items);
      const drillItems = items.filter(isSessionItem);
      setDoneCount(drillItems.filter((it) => it.status === 'DONE').length);
      const pending = drillItems.filter((it) => it.status === 'PENDING');
      setNextItem(pending[0] ?? null);
      setStep('complete');
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setMarking(false);
    }
  }

  const totalDrills = dayItems.filter(isSessionItem).length;

  if (step === 'loading') {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center justify-center py-10">
        <p className="text-sm text-muted">{L('लोड हो रहा है…', 'Loading…')}</p>
      </div>
    );
  }

  if (step === 'empty') {
    return (
      <div className="mx-auto max-w-md py-2">
        {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}
        <h1 className="mb-3 text-xl font-bold text-navy-950">{L('आज के लिए कोई टॉपिक नहीं है', 'No topics scheduled for today')}</h1>
        <p className="mb-6 text-sm text-muted">{L('पहले अपना प्लेसमेंट टेस्ट पूरा करें ताकि आपका रास्ता बन सके।', 'Complete your placement test first so your path can be built.')}</p>
        <Link href={`/${locale}/self-learning/start`}>
          <Button type="button" className="w-full">{L('शुरू करें', 'Get started')}</Button>
        </Link>
        {mySubjects ? (
          <Link href={`/${locale}/my-subjects`} className="mt-3 block">
            <Button type="button" variant="outline" className="w-full">{L('अपने टॉपिक जोड़ें', 'Add your own topics')}</Button>
          </Link>
        ) : null}
      </div>
    );
  }

  if (step === 'done-for-today') {
    return (
      <div className="mx-auto max-w-md py-2">
        <Card className="bg-orange-50">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-orange-600">{L('आज का सेशन पूरा', "Today's session done")}</p>
          <h1 className="mb-2 text-xl font-bold text-navy-950">{L('शानदार काम! कल फिर मिलते हैं।', 'Great work! See you tomorrow.')}</h1>
          <p className="text-sm text-muted">{L(`आपने आज ${doneCount} टॉपिक पूरे किए।`, `You finished ${doneCount} topic${doneCount === 1 ? '' : 's'} today.`)}</p>
        </Card>
        <Link href={`/${locale}/self-learning/path`} className="mt-4 block">
          <Button type="button" variant="outline" className="w-full">{L('अपना रास्ता देखें', 'View your path')}</Button>
        </Link>
      </div>
    );
  }

  if (step === 'complete') {
    return (
      <div className="mx-auto max-w-md py-2">
        <Card className="bg-orange-50">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-orange-600">{L('टॉपिक पूरा हुआ', 'Topic complete')}</p>
          <h1 className="mb-2 text-xl font-bold text-navy-950">{currentItem ? (hi ? currentItem.titleHi : currentItem.titleEn) : ''}</h1>
          <p className="text-sm text-muted">{L(`${doneCount} / ${totalDrills} टॉपिक आज पूरे हुए`, `${doneCount} of ${totalDrills} topics done today`)}</p>
        </Card>

        {nextItem ? (
          <div className="mt-4">
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">{L('अगला', 'Next up')}</p>
            <p className="mb-4 font-semibold text-navy-900">{hi ? nextItem.titleHi : nextItem.titleEn}</p>
            <Button type="button" className="w-full" onClick={() => openTopic(nextItem)}>{L('जारी रखें', 'Continue')}</Button>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-sm text-muted">{L('आज के लिए बस इतना ही। बहुत बढ़िया!', "That's everything for today. Well done!")}</p>
            <Link href={`/${locale}/self-learning/path`}>
              <Button type="button" variant="outline" className="w-full">{L('अपना रास्ता देखें', 'View your path')}</Button>
            </Link>
          </div>
        )}
      </div>
    );
  }

  // step === 'chat'
  return (
    <div className="mx-auto flex max-w-md flex-col py-2">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-orange-600">{L('ट्यूटर', 'Tutor')}</p>
          <h1 className="text-lg font-bold leading-snug text-navy-950">{currentItem ? (hi ? currentItem.titleHi : currentItem.titleEn) : ''}</h1>
        </div>
        <Link href={`/${locale}/self-learning/path`} className="text-xs font-semibold text-muted underline">{L('रास्ता', 'Path')}</Link>
      </div>

      {tutorStatus ? (
        <p className="mb-2 text-xs text-muted">
          <TutorLeft locale={locale} status={tutorStatus} />
        </p>
      ) : null}

      <div className="mb-3 flex gap-2">
        {TUTOR_LANGS.map(({ key: lg, label }) => (
          <button
            key={lg}
            type="button"
            onClick={() => setChatLang(lg)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${chatLang === lg ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-line bg-white text-muted'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}

      <div className="mb-3 flex-1 overflow-y-auto rounded-md border border-line bg-surface-soft p-3" style={{ minHeight: '40vh', maxHeight: '55vh' }}>
        {messages.map((m, i) => (
          <div key={i} className={`mb-2 flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            {m.photo ? <SentPhoto locale={locale} photo={m.photo} onDeleted={() => setMessages((all) => all.map((x) => (x === m ? { ...x, photo: null } : x)))} /> : null}
            {m.role === 'user' ? <div className="max-w-[85%] rounded-lg bg-orange-500 px-3 py-2 text-sm text-white">{m.text}</div> : <TutorReply text={m.text} />}
            {ways.readAloud && m.role === 'assistant' ? <ReadAloud locale={locale} text={m.text} /> : null}
          </div>
        ))}
        {sending ? <p className="text-xs text-muted">{L('ट्यूटर लिख रहा है…', 'Tutor is typing…')}</p> : null}
        <div ref={transcriptEnd} />
      </div>
      {limitReached(tutorStatus) ? <TutorLimitCard locale={locale} status={tutorStatus} {...steps} /> : null}

      {ways.photos || ways.voice ? (
        <TutorAskTools locale={locale} lang={chatLang} photos={ways.photos} voice={ways.voice} photo={photo} onPhoto={setPhoto} onError={setError} uploading={uploading} onUploading={setUploading} disabled={sending} onHeard={(heard) => setDraft((d) => (d.trim() ? `${d.trimEnd()} ${heard}` : heard).slice(0, TUTOR_MESSAGE_MAX))} />
      ) : (
      <div className="mb-2 flex gap-2">
        <button type="button" disabled className="flex-1 rounded-md border border-line bg-white px-2 py-2 text-xs font-semibold text-muted opacity-60">
          📷 {L('नोटबुक फोटो (जल्द आ रहा है)', 'Notebook photo (soon)')}
        </button>
        <button type="button" disabled className="flex-1 rounded-md border border-line bg-white px-2 py-2 text-xs font-semibold text-muted opacity-60">
          🎤 {L('आवाज़ (जल्द आ रहा है)', 'Voice (soon)')}
        </button>
      </div>
      )}

      <form
        noValidate
        onSubmit={(e) => { e.preventDefault(); send(); }}
        className="mb-3 flex gap-2"
      >
        <input
          className="flex-1 rounded-md border border-line bg-white px-3 py-2 outline-none focus:border-orange-500"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={L('अपना सवाल लिखें…', 'Type your question…')}
          disabled={sending}
        />
        <Button type="submit" disabled={sending || uploading || (!draft.trim() && !photo)}>{L('भेजें', 'Send')}</Button>
      </form>

      <Button type="button" loading={marking} className="w-full" onClick={() => void markDone()}>
        {L('मुझे यह समझ आ गया — पूरा करें', 'I understand this now — mark done')}
      </Button>
      {help && tutorFailed && !limitReached(tutorStatus) ? <TutorNextSteps locale={locale} {...help} /> : null}
    </div>
  );
}
