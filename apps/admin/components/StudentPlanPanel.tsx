'use client';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, formatDate, formatDateTime } from '@rajyarank/ui';
import { FAMILY_PLACE_DAYS, PLAN_SUBJECTS, type PlanExamChoice, type PlanStudentDetail, type PlanStudentFamily, type PlanStudentRow, type PlanSubject, type ResendPlanReminderResult, type StudentSubscriptionPlanView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { auditLabel } from '@/lib/labels';
import { PLAN_STATUS, eventFacts, inr, whoText } from '@/lib/plan-words';

type Action = 'free-days' | 'plan' | 'reminder' | 'refund';
const SHOWN = 12;
const input = 'mt-1 w-full rounded-md border border-line bg-white px-3 py-2 text-sm font-normal text-ink outline-none focus:border-orange-500';

interface Props { userId: string; plans: StudentSubscriptionPlanView[]; exams: PlanExamChoice[]; locale: 'hi' | 'en'; switchedOn: boolean; familyOn: boolean; /** Shows another child of the same family. */ onOpen: (userId: string) => void; onChanged: (row: PlanStudentRow) => void; onClose: () => void }

/** One student: the four actions and everything that happened to their plan. */
export function StudentPlanPanel({ userId, plans, exams, locale, switchedOn, familyOn, onOpen, onChanged, onClose }: Props) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [data, setData] = useState<PlanStudentDetail | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    setFailed(null);
    try {
      const got = await apiFetch<PlanStudentDetail>(`/admin/plan-students/${userId}`);
      setData(got);
      return got;
    } catch (e) {
      setFailed((e as ApiError).message ?? 'Could not load.');
      return null;
    }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  const box = 'rounded-lg border border-line bg-white p-4';
  if (!data) {
    return (
      <aside className={box}>
        {failed ? <><Alert tone="error">{failed}</Alert><button type="button" onClick={() => void load()} className="mt-3 min-h-[40px] rounded-md border border-line px-4 text-sm font-bold">{L('फिर कोशिश करें', 'Try again')}</button></> : <p role="status" className="text-sm text-muted">{L('लोड हो रहा है…', 'Loading…')}</p>}
      </aside>
    );
  }
  const s = data.student;
  const planName = (code: string) => { const p = plans.find((x) => x.code === code); return p ? (hi ? p.nameHi : p.nameEn) : code; };
  const actions: { key: Action; label: string; off: string | null }[] = [
    { key: 'free-days', label: L('मुफ़्त दिन जोड़ें', 'Add free days'), off: !switchedOn ? L('पहले "One student plan" स्विच चालू करें।', 'Turn on the “One student plan” switch first.') : null },
    { key: 'plan', label: L('प्लान बदलें', 'Change plan'), off: !switchedOn ? L('पहले "One student plan" स्विच चालू करें।', 'Turn on the “One student plan” switch first.') : null },
    { key: 'reminder', label: L('रिमाइंडर फिर भेजें', 'Resend reminder'), off: !switchedOn ? L('पहले "One student plan" स्विच चालू करें।', 'Turn on the “One student plan” switch first.') : null },
    { key: 'refund', label: L('धनवापसी', 'Refund'), off: data.refundable.length ? null : L('वापस करने के लिए कोई भुगतान नहीं है।', 'There is no payment to refund.') },
  ];
  const events = all ? data.events : data.events.slice(0, SHOWN);
  const family = data.family;
  // The holder's row counts the whole family; this part is about one child.
  const week = family?.children.find((c) => c.userId === s.userId)?.tutor ?? s.tutor;
  const month = data.usage.reduce((sum, d) => ({ questions: sum.questions + d.questions, costMinor: sum.costMinor + d.costMinor }), { questions: 0, costMinor: 0 });

  return (
    <aside aria-label={s.name ?? L('छात्र', 'Student')} className={`${box} grid gap-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-lg font-extrabold text-navy-950">{s.name || L('नाम नहीं दिया', 'No name yet')}</h2>
          <p className="break-words text-xs text-muted">{[s.plan ? (hi ? s.plan.nameHi : s.plan.nameEn) : L('मुफ़्त', 'Free'), PLAN_STATUS[s.status][locale], s.phone, s.email].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={L('बंद करें', 'Close')} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line text-lg leading-none text-ink hover:bg-surface-soft">×</button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {actions.map((a) => (
          <button key={a.key} type="button" disabled={Boolean(a.off)} title={a.off ?? undefined} aria-expanded={action === a.key} onClick={() => { setAction(action === a.key ? null : a.key); setDone(null); }}
            className={`min-h-[44px] rounded-md border px-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50 ${action === a.key ? 'border-navy-900 bg-surface-soft' : 'border-line bg-white hover:bg-surface-soft'} ${a.key === 'refund' ? 'text-danger' : 'text-ink'}`}>{a.label}</button>
        ))}
      </div>
      {action ? (
        <ActionForm key={action} action={action} data={data} familyOn={familyOn} plans={plans} exams={exams} locale={locale} onCancel={() => setAction(null)}
          onDone={async (text) => { setAction(null); setDone(text); const got = await load(); if (got) onChanged(got.student); }} />
      ) : <p className="text-xs text-muted">{L('हर कार्रवाई का कारण पूछा जाता है और वह "हाल की गतिविधियाँ" में दर्ज होती है।', 'Each action asks for a reason and is saved in Recent Activities.')}</p>}
      {done ? <Alert tone="success">{done}</Alert> : null}
      {failed ? <Alert tone="error">{failed}</Alert> : null}

      {family ? <FamilyBlock key={family.children.length} family={family} userId={s.userId} locale={locale} onOpen={onOpen} onDone={async (text) => { setDone(text); const got = await load(); if (got) onChanged(got.student); }} /> : null}

      <section>
        <h3 className="text-sm font-extrabold text-navy-950">RajyaRank AI Tutor{family ? L(': सिर्फ़ यह बच्चा', ': this child only') : ''}</h3>
        <p className="mt-1 text-sm text-ink">{L(`7 दिन: ${week.questions} सवाल, ${inr(week.costMinor)}`, `7 days: ${week.questions} questions, ${inr(week.costMinor)}`)}<br />{L(`30 दिन: ${month.questions} सवाल, ${inr(month.costMinor)}`, `30 days: ${month.questions} questions, ${inr(month.costMinor)}`)}</p>
        {data.usage.length ? (
          <details className="mt-1 text-xs">
            <summary className="cursor-pointer py-1 font-bold text-teal-600">{L('हर दिन देखें', 'See each day')}</summary>
            <table className="w-full"><tbody>{data.usage.map((d) => <tr key={d.day} className="border-t border-line"><td className="py-1.5">{formatDate(`${d.day}T12:00:00+05:30`)}</td><td className="py-1.5 text-right tabular-nums">{d.questions}</td><td className="py-1.5 text-right tabular-nums">{inr(d.costMinor)}</td></tr>)}</tbody></table>
          </details>
        ) : null}
      </section>

      <section>
        <h3 className="mb-1 text-sm font-extrabold text-navy-950">{L('अब तक क्या हुआ', 'Everything that happened')}</h3>
        <ol>
          {events.map((e, i) => (
            <li key={`${e.at}-${i}`} className="border-t border-line py-2.5">
              <p className={`text-sm font-bold ${e.ok ? 'text-ink' : 'text-danger'}`}>{auditLabel(e.action, locale)}</p>
              {eventFacts(e, planName, hi).length ? <p className="break-words text-xs text-ink">{eventFacts(e, planName, hi).join(' · ')}</p> : null}
              <p className="text-xs text-muted">{formatDateTime(e.at)} · {whoText(e, hi)}</p>
            </li>
          ))}
        </ol>
        {data.events.length > SHOWN && !all ? <button type="button" onClick={() => setAll(true)} className="mt-1 min-h-[36px] text-xs font-bold text-teal-600 underline">{L(`सभी ${data.events.length} दिखाएँ`, `Show all ${data.events.length}`)}</button> : null}
      </section>
    </aside>
  );
}

/** One plan, its children, and what they use together (SS-03). */
function FamilyBlock({ family, userId, locale, onOpen, onDone }: { family: PlanStudentFamily; userId: string; locale: 'hi' | 'en'; onOpen: (userId: string) => void; onDone: (text: string) => Promise<void> }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [removing, setRemoving] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = family.children.reduce((sum, c) => ({ questions: sum.questions + c.tutor.questions, costMinor: sum.costMinor + c.tutor.costMinor }), { questions: 0, costMinor: 0 });

  async function remove({ memberId, holder }: PlanStudentFamily['children'][number]) {
    if (reason.trim().length < 5) return setError(L('कारण लिखें (कम से कम 5 अक्षर)।', 'Write a reason of at least 5 characters.'));
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/admin/plan-students/${userId}/family/remove`, { method: 'POST', body: JSON.stringify({ memberId, reason: reason.trim() }) });
      await onDone(holder
        ? L('बच्चा हटा दिया गया, और प्लान परिवार के दूसरे बच्चे के खाते पर चला गया। दोनों को बता दिया गया है।', 'The child was removed, and the plan moved to another child in the family. Both have been told.')
        : L('बच्चा प्लान से हटा दिया गया। उन्हें बता दिया गया है।', 'The child was removed from the plan. They have been told.'));
    } catch (e) {
      setError(actionError(e as ApiError, L));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={L('परिवार', 'Family')} className="rounded-lg border border-line p-3">
      <h3 className="text-sm font-extrabold text-navy-950">{L(`परिवार: ${family.max} में से ${family.children.length} बच्चे`, `Family: ${family.children.length} of ${family.max} children`)}</h3>
      <p className="mt-1 text-sm text-ink">
        {L(`कुल, 7 दिन: ${total.questions} सवाल, ${inr(total.costMinor)}`, `Total, 7 days: ${total.questions} questions, ${inr(total.costMinor)}`)}<br />
        {family.questionsADay === null ? L('सवालों की कोई सीमा नहीं', 'No limit on questions') : L(`अभी के बच्चे एक दिन में ज़्यादा से ज़्यादा ${family.questionsADay} सवाल पूछ सकते हैं`, `The children on it now could ask up to ${family.questionsADay} questions a day`)}
      </p>
      <ul className="mt-2 divide-y divide-line">
        {family.children.map((c) => (
          <li key={c.memberId} className="py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                {c.userId === userId ? <p className="break-words text-sm font-bold text-ink">{c.name || L('नाम नहीं दिया', 'No name yet')}</p>
                  : <button type="button" onClick={() => onOpen(c.userId)} className="break-words text-left text-sm font-bold text-teal-600 underline">{c.name || L('नाम नहीं दिया', 'No name yet')}</button>}
                <p className="text-xs text-muted">{c.holder ? L('प्लान इनके खाते पर है', 'The plan is on this account') : L(`${formatDate(c.joinedAt)} से`, `Since ${formatDate(c.joinedAt)}`)} · {L(`7 दिन: ${c.tutor.questions}, ${inr(c.tutor.costMinor)}`, `7 days: ${c.tutor.questions}, ${inr(c.tutor.costMinor)}`)}</p>
              </div>
              {c.holder && family.children.length < 2 ? null : <button type="button" aria-expanded={removing === c.memberId} onClick={() => { setRemoving(removing === c.memberId ? null : c.memberId); setError(null); }} className="min-h-[36px] shrink-0 rounded-md border border-line bg-white px-3 text-xs font-bold text-danger hover:bg-surface-soft">{L('हटाएँ', 'Remove')}</button>}
            </div>
            {removing === c.memberId ? (
              <form noValidate onSubmit={(e) => { e.preventDefault(); void remove(c); }} className="mt-2 grid gap-2 rounded-lg bg-surface-soft p-3">
                <p className="text-xs text-ink">{L(`प्लान इनके लिए आज ही बंद हो जाएगा। इनकी जगह ${FAMILY_PLACE_DAYS} दिन तक किसी और को नहीं मिलेगी।`, `The plan stops for them today. Nobody can take their place for ${FAMILY_PLACE_DAYS} days.`)}</p>
                {c.holder ? <p className="text-xs text-ink">{L('प्लान इनके खाते पर है, इसलिए यह बचे हुए समय के साथ उस बच्चे के खाते पर जाएगा जो इनके बाद सबसे पहले जुड़ा। जिनका अपना प्लान चल रहा है, उन्हें नहीं मिलेगा। ऑटोपे चालू हो तो बंद हो जाएगा।', 'The plan is on this account, so it moves, with the time left on it, to the child who joined next. A child with a plan of their own is skipped. Autopay is turned off if it is on.')}</p> : null}
                <label className="block text-xs font-bold text-muted">{L('कारण', 'Reason')}<textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={input} /></label>
                {error ? <Alert tone="error">{error}</Alert> : null}
                <Button type="submit" loading={busy} className="text-sm">{L('प्लान से हटाएँ', 'Remove from the plan')}</Button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

const actionError = (err: ApiError, L: (h: string, e: string) => string) => (err.code === 'MFA_REQUIRED' || err.code === 'AUTH_MFA_REQUIRED' ? L('इसके लिए ऑथेंटिकेटर कोड से साइन इन करना ज़रूरी है। साइन आउट करके फिर साइन इन करें।', 'This needs a sign-in with your authenticator code. Sign out and sign in again.') : (err.message ?? L('नहीं हो सका। फिर कोशिश करें।', 'That didn’t work. Try again.')));

function ActionForm({ action, data, familyOn, plans, exams, locale, onCancel, onDone }: { action: Action; data: PlanStudentDetail; familyOn: boolean; plans: StudentSubscriptionPlanView[]; exams: PlanExamChoice[]; locale: 'hi' | 'en'; onCancel: () => void; onDone: (text: string) => Promise<void> }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const now = data.subscription;
  // A student already on Family can still have its end date changed.
  const onSale = plans.filter((p) => p.active && p.priceMonthlyMinor > 0 && (!p.maxChildren || familyOn || p.id === now?.planId));
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('7');
  const [planId, setPlanId] = useState(onSale.find((p) => p.id === now?.planId)?.id ?? onSale[0]?.id ?? '');
  const [choice, setChoice] = useState(now?.examId ? `exam:${now.examId}` : now?.subject ? `subject:${now.subject}` : '');
  const [endsOn, setEndsOn] = useState(() => indiaDay(now?.endsAt && Date.parse(now.endsAt) > Date.now() + 86_400_000 ? new Date(now.endsAt) : new Date(Date.now() + 30 * 86_400_000)));
  const [paymentId, setPaymentId] = useState(data.refundable[0]?.paymentId ?? '');
  const payment = data.refundable.find((p) => p.paymentId === paymentId);
  const [amount, setAmount] = useState(String((payment?.leftMinor ?? 0) / 100));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const oneExam = plans.find((p) => p.id === planId)?.examAccess === 'ONE_EXAM';

  function body(): object | string {
    if (reason.trim().length < 5) return L('कारण लिखें (कम से कम 5 अक्षर)।', 'Write a reason of at least 5 characters.');
    const why = { reason: reason.trim() };
    if (action === 'free-days') return Number(days) >= 1 && Number(days) <= 90 ? { days: Number(days), ...why } : L('1 से 90 दिन लिखें।', 'Enter 1 to 90 days.');
    if (action === 'plan') {
      const [kind, value] = choice.split(':');
      if (oneExam && !value) return L('परीक्षा या विषय चुनें।', 'Choose an exam or a subject.');
      if (!endsOn) return L('आखिरी दिन चुनें।', 'Choose the last day.');
      return { planId, endsOn, ...(oneExam ? (kind === 'exam' ? { examId: value } : { subject: value }) : {}), ...why };
    }
    if (action === 'refund') {
      const amountMinor = Math.round(Number(amount) * 100);
      if (!payment || !(amountMinor >= 100) || amountMinor > payment.leftMinor) return L(`₹1 से ${inr(payment?.leftMinor ?? 0)} तक की रकम लिखें।`, `Enter an amount from ₹1 to ${inr(payment?.leftMinor ?? 0)}.`);
      return { paymentId, amountMinor, ...why };
    }
    return why;
  }

  async function submit() {
    const wanted = body();
    if (typeof wanted === 'string') return setError(wanted);
    setBusy(true);
    setError(null);
    try {
      const got = await apiFetch<unknown>(`/admin/plan-students/${data.student.userId}/${action}`, { method: 'POST', body: JSON.stringify(wanted) });
      const sent = got as ResendPlanReminderResult;
      await onDone(
        action === 'free-days' ? L('मुफ़्त दिन जोड़ दिए गए। छात्र को बता दिया गया है।', 'Free days added. The student has been told.')
          : action === 'plan' ? L('प्लान बदल दिया गया। छात्र को बता दिया गया है।', 'Plan changed. The student has been told.')
            : action === 'refund' ? L('धनवापसी दर्ज हो गई। अब Razorpay में पैसा भेजें और धनवापसी प्रबंधन में रिफ़ंड आईडी सहेजें।', 'Refund recorded. Now send the money in Razorpay and save the refund id in Refund Management.')
              : sent.email === 'QUEUED' ? L(sent.inApp ? 'रिमाइंडर ऐप में और ईमेल पर भेजा गया।' : 'रिमाइंडर ईमेल पर भेजा गया।', sent.inApp ? 'Reminder sent in the app and by email.' : 'Reminder sent by email.')
                : sent.inApp ? L('रिमाइंडर सिर्फ़ ऐप में भेजा गया। ईमेल नहीं गया।', 'Reminder sent in the app only. No email went out.')
                  : L('रिमाइंडर नहीं पहुँचा: छात्र ने ये सूचनाएँ बंद की हैं।', 'Nothing was sent: the student has turned these messages off.'),
      );
    } catch (e) {
      setError(actionError(e as ApiError, L));
    } finally {
      setBusy(false);
    }
  }

  const label = 'block text-xs font-bold text-muted';
  const note = {
    'free-days': L('बचे हुए मुफ़्त दिनों में जुड़ते हैं। अगर वे पूरे हो गए हैं तो आज से गिने जाते हैं।', 'Added after the free days left. If they are over, counted from now.'),
    plan: L('कोई पैसा नहीं लिया जाता। ऑटोपे चालू हो तो बंद हो जाएगा।', 'No money is taken. Autopay, if on, is turned off.'),
    reminder: L('छात्र की अभी की स्थिति के हिसाब से ऐप में और ईमेल पर जाता है।', 'Goes to the app and email, worded for where the student stands now.'),
    refund: L('यह सिर्फ़ धनवापसी दर्ज करता है और छात्र को बताता है। पैसा आपको Razorpay में खुद भेजना होगा। पूरी रकम लौटाने पर उस भुगतान का समय हट जाता है।', 'This only records the refund and tells the student. You still send the money in Razorpay. A full refund takes back the time that payment bought.'),
  }[action];
  return (
    <form noValidate onChange={() => setError(null)} onSubmit={(e) => { e.preventDefault(); void submit(); }} className="grid gap-3 rounded-lg border border-line bg-surface-soft p-3">
      <p className="text-xs text-ink">{note}</p>
      {action === 'free-days' ? <label className={label}>{L('कितने दिन', 'How many days')}<input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 2))} className={input} /></label> : null}
      {action === 'plan' ? (
        <>
          <label className={label}>{L('प्लान', 'Plan')}<select value={planId} onChange={(e) => setPlanId(e.target.value)} className={input}>{onSale.map((p) => <option key={p.id} value={p.id}>{hi ? p.nameHi : p.nameEn}</option>)}</select></label>
          {oneExam ? (
            <label className={label}>{L('परीक्षा या विषय', 'Exam or subject')}
              <select value={choice} onChange={(e) => setChoice(e.target.value)} className={input}>
                <option value="">{L('चुनें', 'Choose')}</option>
                <optgroup label={L('परीक्षा', 'Exams')}>{exams.map((x) => <option key={x.id} value={`exam:${x.id}`}>{hi ? x.nameHi : x.nameEn}</option>)}</optgroup>
                <optgroup label={L('स्कूल विषय', 'School subjects')}>{(Object.keys(PLAN_SUBJECTS) as PlanSubject[]).map((k) => <option key={k} value={`subject:${k}`}>{PLAN_SUBJECTS[k][locale]}</option>)}</optgroup>
              </select>
            </label>
          ) : null}
          {data.family?.holderId === data.student.userId && data.family.children.length > 1 && planId !== now?.planId ? <Alert tone="warning">{L('परिवार के दूसरे बच्चों का प्लान भी बंद हो जाएगा।', 'The other children in the family lose their plan too.')}</Alert> : null}
          <label className={label}>{L('आखिरी दिन', 'Last day')}<input type="date" value={endsOn} min={indiaDay(new Date(Date.now() + 86_400_000))} onChange={(e) => setEndsOn(e.target.value)} className={input} /></label>
        </>
      ) : null}
      {action === 'refund' ? (
        <>
          <label className={label}>{L('भुगतान', 'Payment')}<select value={paymentId} onChange={(e) => { setPaymentId(e.target.value); setAmount(String((data.refundable.find((p) => p.paymentId === e.target.value)?.leftMinor ?? 0) / 100)); }} className={input}>{data.refundable.map((p) => <option key={p.paymentId} value={p.paymentId}>{`${hi ? p.titleHi : p.titleEn} · ${inr(p.amountMinor)} · ${formatDate(p.paidAt)}`}</option>)}</select></label>
          <label className={label}>{L('रकम (₹)', 'Amount (₹)')}<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} className={input} /></label>
        </>
      ) : null}
      <label className={label}>{L('कारण', 'Reason')}<textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className={input} /></label>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy} className="text-sm">{{ 'free-days': L('मुफ़्त दिन जोड़ें', 'Add free days'), plan: L('प्लान बदलें', 'Change plan'), reminder: L('रिमाइंडर भेजें', 'Send reminder'), refund: L('धनवापसी दर्ज करें', 'Record refund') }[action]}</Button>
        <button type="button" onClick={onCancel} className="min-h-[40px] rounded-md border border-line bg-white px-4 text-sm font-bold text-ink">{L('रद्द करें', 'Cancel')}</button>
      </div>
    </form>
  );
}

const indiaDay = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
