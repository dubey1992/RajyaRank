'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ConfirmDialog } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { CustomTopicView, StudyGoals, StudyPlanAccessStatus, StudyPlanDay } from '@rajyarank/contracts';
import { trackEvent } from '@/lib/analytics';
import { topicHref } from '@/lib/topic-session';
import { StudyPlanSetup } from './StudyPlanSetup';

const STATUS_TONE: Record<string, string> = {
  DONE: 'bg-site-mint text-site-mint-ink',
  SKIPPED: 'bg-site-rule text-site-body',
  MISSED: 'bg-[#FBE7E2] text-site-error',
  RESCHEDULED: 'bg-site-rule text-site-body',
  PENDING: 'bg-site-cream text-site-saffron-deep',
};

const STATUS_LABEL: Record<string, { hi: string; en: string }> = {
  DONE: { hi: 'पूरा हुआ', en: 'Done' },
  SKIPPED: { hi: 'छोड़ा गया', en: 'Skipped' },
  MISSED: { hi: 'छूट गया', en: 'Missed' },
  RESCHEDULED: { hi: 'टाला गया', en: 'Rescheduled' },
  PENDING: { hi: 'बाकी', en: 'Pending' },
};

const MISTAKE_TONE: Record<string, { hi: string; en: string; tone: string }> = {
  CONCEPT_GAP: { hi: 'कॉन्सेप्ट गैप ठीक करें', en: 'Concept-gap fix', tone: 'bg-[#FBE7E2] text-site-error' },
  SLOW_CALCULATION: { hi: 'धीमी गणना ड्रिल', en: 'Slow-calc drill', tone: 'bg-site-cream text-site-saffron-deep' },
  GUESSING: { hi: 'अंदाज़ा जाँच', en: 'Guessing check', tone: 'bg-site-lilac text-[#5B3AA8]' },
  MISREAD: { hi: 'लापरवाही सुधार', en: 'Careless-mistake fix', tone: 'bg-site-mint text-site-mint-ink' },
};

export function StudyPlanWeekView({
  initial,
  initialGoals,
  initialTopics,
  initialAccessStatus,
  mySubjects,
  sessions,
  locale,
}: {
  initial: StudyPlanDay[];
  initialGoals: StudyGoals | null;
  initialTopics: CustomTopicView[];
  initialAccessStatus: StudyPlanAccessStatus | null;
  mySubjects: boolean;
  /** Topics open in a session (OL-05). */
  sessions: boolean;
  locale: 'hi' | 'en';
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [days, setDays] = useState(initial);
  const [selected, setSelected] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [accessStatus, setAccessStatus] = useState(initialAccessStatus);
  const [showPaywall, setShowPaywall] = useState(false);
  // First-task-completed fires once per session, the first time any DONE
  // mark succeeds — not on every completion. Seeded from the server-fetched
  // initial state so a student who already has history never re-fires it.
  const hasCompletedBefore = useRef(initial.some((d) => d.items.some((it) => it.status === 'DONE')));

  // A student's own custom topics only, beyond the free limit — catalog
  // lessons/drills are paid for via course entitlement already and are never
  // gated here. Mirrors assertCustomActionAllowed() server-side exactly, so
  // the UI shows the locked state upfront instead of waiting for a 409.
  const customActionsLocked = !!accessStatus && accessStatus.customTopicCount >= accessStatus.freeTopicLimit && !accessStatus.hasActiveSubscription;

  const day = days[selected];
  const weekdayFmt = new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { weekday: 'short' });
  const dateFmt = new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' });

  async function refetchWeek() {
    const [week, status] = await Promise.all([
      apiFetch<StudyPlanDay[]>('/student/study-plan/week').catch(() => null),
      apiFetch<StudyPlanAccessStatus>('/student/study-plan/access-status').catch(() => null),
    ]);
    if (week) setDays(week);
    if (status) setAccessStatus(status);
  }

  function handleError(e: unknown) {
    const err = e as ApiError;
    if (err.code === 'SUBSCRIPTION_REQUIRED') setShowPaywall(true);
    else alert(err.message);
  }

  async function mark(itemId: string, status: 'DONE' | 'SKIPPED') {
    setBusyId(itemId);
    try {
      await apiFetch(`/student/study-plan/items/${itemId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setDays((prev) => prev.map((d, i) => (i !== selected ? d : { ...d, items: d.items.map((it) => (it.id === itemId ? { ...it, status } : it)) })));
      if (status === 'DONE' && !hasCompletedBefore.current) {
        hasCompletedBefore.current = true;
        trackEvent('first_task_completed');
      }
    } catch (e) {
      handleError(e);
    } finally {
      setBusyId(null);
    }
  }

  async function reschedule(itemId: string, toDate: string) {
    if (!toDate) return;
    setBusyId(itemId);
    try {
      await apiFetch(`/student/study-plan/items/${itemId}/reschedule`, { method: 'POST', body: JSON.stringify({ toDate: new Date(toDate).toISOString() }) });
      setReschedulingId(null);
      await refetchWeek();
    } catch (e) {
      handleError(e);
    } finally {
      setBusyId(null);
    }
  }

  async function regenerate() {
    setRegenerating(true);
    try {
      await apiFetch('/student/study-plan/regenerate', { method: 'POST' });
      await refetchWeek();
      setSelected(0);
    } catch (e) {
      alert((e as ApiError).message);
    } finally {
      setRegenerating(false);
    }
  }

  return (
    <div className={hi ? '' : 'font-body'}>
      <StudyPlanSetup
        initialGoals={initialGoals}
        initialTopics={initialTopics}
        accessStatus={accessStatus}
        mySubjects={mySubjects}
        locale={locale}
        onChanged={() => void refetchWeek()}
        onPaywall={() => setShowPaywall(true)}
      />

      <div className="mb-3 flex justify-end">
        <button type="button" disabled={regenerating} onClick={() => void regenerate()} className="min-h-[44px] rounded-xl border border-site-rule bg-white px-3 text-sm font-bold text-site-ink hover:bg-site-mist disabled:opacity-50">
          {regenerating ? L('पुनर्निर्मित हो रहा है…', 'Regenerating…') : `↻ ${L('योजना पुनर्निर्मित करें', 'Regenerate plan')}`}
        </button>
      </div>
      <div className="mb-5 grid grid-cols-7 gap-1.5">
        {days.map((d, i) => {
          const date = new Date(`${d.date}T00:00:00Z`);
          const doneCount = d.items.filter((it) => it.status === 'DONE').length;
          const isToday = i === 0;
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => setSelected(i)}
              className={`min-h-[56px] rounded-2xl p-2 text-center transition ${i === selected ? 'bg-site-ink text-white' : isToday ? 'bg-site-mint text-site-ink' : 'bg-white border border-site-rule text-site-ink hover:bg-site-mist'}`}
            >
              <div className={`text-[12px] font-semibold ${i === selected ? 'text-white/80' : 'text-site-body'}`}>{isToday ? L('आज', 'Today') : weekdayFmt.format(date)}</div>
              <div className="mt-0.5 text-base font-extrabold">{dateFmt.format(date)}</div>
              {d.items.length ? <div className={`mt-0.5 text-[11px] ${i === selected ? 'text-white/80' : 'text-site-body'}`}>{doneCount}/{d.items.length}</div> : null}
            </button>
          );
        })}
      </div>

      {!day || day.items.length === 0 ? (
        <p className="rounded-[20px] border border-site-rule bg-white p-6 text-center text-sm text-site-body">
          {L('इस दिन के लिए कोई अध्ययन योजना आइटम नहीं। ऊपर अपने विषय जोड़ें।', 'No study plan items for this day — add your topics above.')}
        </p>
      ) : (
        <div className="grid gap-2.5">
          {day.items.map((item) => (
            <div key={item.id} className="grid grid-cols-1 gap-3 rounded-[20px] border border-site-rule bg-white p-4 sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {item.kind === 'WEAK_TOPIC_DRILL' ? (
                    <span className="rounded-full bg-site-lilac px-2 py-0.5 text-[12px] font-bold text-[#5B3AA8]">{L('फोकस क्षेत्र', 'Focus area')}</span>
                  ) : null}
                  {item.kind === 'MISTAKE_DRILL' && item.triggerMistakeType ? (
                    <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${MISTAKE_TONE[item.triggerMistakeType]!.tone}`}>
                      {hi ? MISTAKE_TONE[item.triggerMistakeType]!.hi : MISTAKE_TONE[item.triggerMistakeType]!.en}
                    </span>
                  ) : null}
                  {item.kind === 'CUSTOM' ? (
                    <span className="rounded-full bg-site-mint px-2 py-0.5 text-[12px] font-bold text-site-mint-ink">{L('मेरा विषय', 'My topic')}</span>
                  ) : null}
                  {item.revision ? <span className="rounded-full bg-site-sky px-2 py-0.5 text-[12px] font-bold text-site-sky-ink">{L('दोहराएँ', 'Revise')}</span> : null}
                  {item.testVersionId ? <span className="rounded-full bg-site-sky px-2 py-0.5 text-[12px] font-bold text-site-sky-ink">{L('टेस्ट', 'Test')}</span> : null}
                  <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${STATUS_TONE[item.status] ?? STATUS_TONE.PENDING}`}>{hi ? STATUS_LABEL[item.status]?.hi ?? item.status : STATUS_LABEL[item.status]?.en ?? item.status}</span>
                </div>
                <div className="mt-1 truncate text-[15px] font-semibold text-site-ink">{hi ? item.titleHi : item.titleEn}</div>
                {item.noteText ? <div className="mt-0.5 truncate text-[13px] text-site-body" title={item.noteText}>{item.noteText}</div> : null}
                <div className="mt-0.5 text-[13px] text-site-body">{item.estimatedMinutes} {L('मिनट', 'min')}</div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {item.status === 'PENDING' && item.kind === 'CUSTOM' && customActionsLocked ? (
                  <button type="button" onClick={() => setShowPaywall(true)} className="min-h-[44px] rounded-xl border border-site-saffron bg-site-cream px-3 text-[13px] font-bold text-site-saffron-deep hover:bg-site-cream/70">
                    🔒 {L('सब्सक्राइब करें', 'Subscribe to continue')}
                  </button>
                ) : item.status === 'PENDING' && reschedulingId === item.id ? (
                  <input
                    type="date"
                    autoFocus
                    className="min-h-[44px] rounded-xl border border-site-rule px-2 text-[13px]"
                    onChange={(e) => void reschedule(item.id, e.target.value)}
                    onBlur={() => setReschedulingId(null)}
                  />
                ) : item.status === 'PENDING' ? (
                  <>
                    <button type="button" disabled={busyId === item.id} onClick={() => setReschedulingId(item.id)} className="min-h-[44px] rounded-xl border border-site-rule px-3 text-[13px] font-bold text-site-body hover:bg-site-mist disabled:opacity-50">
                      {L('टालें', 'Reschedule')}
                    </button>
                    <button type="button" disabled={busyId === item.id} onClick={() => void mark(item.id, 'SKIPPED')} className="min-h-[44px] rounded-xl border border-site-rule px-3 text-[13px] font-bold text-site-body hover:bg-site-mist disabled:opacity-50">
                      {L('छोड़ें', 'Skip')}
                    </button>
                    <button type="button" disabled={busyId === item.id} onClick={() => void mark(item.id, 'DONE')} className="min-h-[44px] rounded-xl bg-site-mint-ink px-3 text-[13px] font-bold text-white hover:opacity-90 disabled:opacity-50">
                      ✓ {L('पूर्ण', 'Done')}
                    </button>
                  </>
                ) : null}
                {sessions && item.kind === 'WEAK_TOPIC_DRILL' && item.topicId ? (
                  <Link href={topicHref(locale, { topicId: item.topicId })} className="inline-flex min-h-[44px] items-center text-[13px] font-bold text-site-sky-ink">{L('सीखें', 'Learn')} →</Link>
                ) : sessions && mySubjects && item.kind === 'CUSTOM' && item.customTopicId ? (
                  <Link href={topicHref(locale, { customTopicId: item.customTopicId })} className="inline-flex min-h-[44px] items-center text-[13px] font-bold text-site-sky-ink">{L('सीखें', 'Learn')} →</Link>
                ) : null}
                {item.lessonId ? (
                  <Link href={`/${locale}/learn/${item.lessonId}`} className="inline-flex min-h-[44px] items-center text-[13px] font-bold text-site-sky-ink">
                    {item.freePreview ? L('खोलें', 'Open') : L('अनलॉक', 'Unlock')} →
                  </Link>
                ) : null}
                {item.testVersionId ? (
                  <Link href={`/${locale}/tests/${item.testVersionId}`} className="inline-flex min-h-[44px] items-center text-[13px] font-bold text-site-sky-ink">{L('टेस्ट दें', 'Take test')} →</Link>
                ) : null}
                {item.resourceUrl ? (
                  <a href={item.resourceUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center text-[13px] font-bold text-site-sky-ink">
                    {item.resourceLabel || L('रिसोर्स', 'Resource')} →
                  </a>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-4 text-sm leading-relaxed text-site-body">
        {L('छूटा हुआ दिन अपने आप आगे खिसक जाता है। अपनी परीक्षा तिथि या पढ़ाई का समय प्रोफ़ाइल में बदलें।', 'The plan moves a missed day forward by itself. Change your exam date or study time in Profile.')}
      </p>

      <ConfirmDialog
        open={showPaywall}
        title={L('सदस्यता योजना चाहिए', 'A subscription plan is needed')}
        message={L(
          `आपने मुफ़्त योजना की सीमा (${accessStatus?.freeTopicLimit ?? 3} विषय) का उपयोग कर लिया है। अपनी व्यक्तिगत स्टडी प्लान पर काम जारी रखने के लिए सदस्यता लें।`,
          `You've used up the free plan's limit (${accessStatus?.freeTopicLimit ?? 3} topics). Subscribe to keep working on your personal study plan.`,
        )}
        confirmLabel={L('योजनाएं देखें', 'View plans')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        onCancel={() => setShowPaywall(false)}
        onConfirm={() => router.push(`/${locale}/pricing`)}
      />
    </div>
  );
}
