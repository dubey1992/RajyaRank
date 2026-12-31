'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Alert, Button } from '@rajyarank/ui';
import { COURSE_CHANGE_FIELDS, type CourseChangeView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { CHANGE_FIELD_LABEL, CHANGE_STATUS_LABEL } from '@/lib/course-changes';

/** RajyaRank's side: every suggestion, the waiting ones first. */
export function CourseSuggestions({ initial, locale }: { initial: CourseChangeView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState(initial);
  const waiting = rows.filter((r) => r.status === 'PENDING');
  const answered = rows.filter((r) => r.status !== 'PENDING');
  const replace = (row: CourseChangeView) => setRows((all) => all.map((r) => (r.id === row.id ? row : r)));

  return (
    <div className="grid max-w-4xl gap-6">
      <section>
        <h2 className="mb-2 text-base font-black text-navy-900">{L('जवाब के इंतज़ार में', 'Waiting for an answer')} ({waiting.length})</h2>
        {waiting.length ? <ul className="grid gap-3">{waiting.map((r) => <Suggestion key={r.id} row={r} locale={locale} onAnswered={replace} />)}</ul>
          : <p className="rounded-lg border border-line bg-white p-4 text-sm text-muted">{L('अभी कोई सुझाव जवाब के इंतज़ार में नहीं है।', 'No suggestions are waiting.')}</p>}
      </section>
      {answered.length ? (
        <section>
          <h2 className="mb-2 text-base font-black text-navy-900">{L('जवाब दिए गए', 'Answered')}</h2>
          <ul className="grid gap-3">{answered.map((r) => <Suggestion key={r.id} row={r} locale={locale} onAnswered={replace} />)}</ul>
        </section>
      ) : null}
    </div>
  );
}

function Suggestion({ row, locale, onAnswered }: { row: CourseChangeView; locale: 'hi' | 'en'; onAnswered: (row: CourseChangeView) => void }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState<'approve' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waiting = row.status === 'PENDING';
  const fields = COURSE_CHANGE_FIELDS.filter((f) => row.changes[f] !== undefined);
  const name = hi ? row.course.titleHi : row.course.titleEn;

  async function answer(how: 'approve' | 'decline') {
    if (how === 'decline' && !reply.trim()) return setError(L('अस्वीकार करने का कारण लिखें, ताकि संस्थान को पता चले।', 'Write a reason for declining, so the institute knows why.'));
    setBusy(how); setError(null);
    try {
      onAnswered(await apiFetch<CourseChangeView>(`/admin/course-suggestions/${row.id}/${how}`, { method: 'POST', body: JSON.stringify({ reply: reply.trim() }) }));
    } catch (e) {
      setError((e as ApiError)?.code === 'CONFLICT'
        ? L('इस सुझाव का जवाब दिया जा चुका है, या कोर्स अब साझा नहीं है। पेज रिफ़्रेश करें।', 'This suggestion was already answered, or the course is no longer shared. Refresh the page.')
        : L('जवाब सेव नहीं हुआ। फिर कोशिश करें।', 'The answer wasn’t saved. Please try again.'));
      setBusy(null);
    }
  }

  return (
    <li className="rounded-lg border border-line bg-white p-4 text-sm text-ink">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link prefetch={false} href={`/${locale}/admin/courses/studio/${row.course.id}`} className="font-black text-navy-900 underline-offset-2 hover:underline">{name}</Link>
        <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${CHANGE_STATUS_LABEL[row.status].tone}`}>{CHANGE_STATUS_LABEL[row.status][locale]}</span>
      </div>
      <p className="mt-0.5 text-xs text-muted">{row.instituteName} · {row.requestedByName} · {new Date(row.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>

      {fields.length ? (
        <dl className="mt-3 grid gap-3">
          {fields.map((f) => (
            <div key={f}>
              <dt className="text-xs font-bold text-muted">{CHANGE_FIELD_LABEL[f][locale]}</dt>
              <dd className="mt-1 grid gap-2 sm:grid-cols-2">
                {waiting ? <Text label={L('अभी', 'Now')}>{row.current[f] || L('खाली', 'Empty')}</Text> : null}
                <Text label={L('सुझाव', 'Suggested')} strong>{row.changes[f]}</Text>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {row.note ? <div className="mt-3"><Text label={L('संदेश', 'Message')}>{row.note}</Text></div> : null}
      {row.reply ? <div className="mt-3"><Text label={L('आपका जवाब', 'Your reply')}>{row.reply}</Text></div> : null}

      {waiting ? (
        <div className="mt-4 grid gap-2 border-t border-line pt-3">
          <p className="text-xs text-muted">
            {fields.length ? L('मंज़ूर करते ही सुझाया गया टेक्स्ट कोर्स में लग जाएगा।', 'Approving puts the suggested text on the course straight away.') : null}{' '}
            {row.note ? L('संदेश में माँगे गए बदलाव आपको कोर्स में खुद करने होंगे।', 'Changes asked for in the message you make yourself in the course.') : null}
          </p>
          <label className="block">
            <span className="mb-1 block font-extrabold">{L('संस्थान को जवाब (अस्वीकार करने पर ज़रूरी)', 'Reply to the institute (needed to decline)')}</span>
            <textarea rows={2} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} className="w-full rounded-md border border-line px-3 py-2" />
          </label>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void answer('approve')} loading={busy === 'approve'} disabled={!!busy} className="text-sm">{L('मंज़ूर करें', 'Approve')}</Button>
            <Button variant="outline" onClick={() => void answer('decline')} loading={busy === 'decline'} disabled={!!busy} className="text-sm">{L('अस्वीकार करें', 'Decline')}</Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function Text({ label, strong, children }: { label: string; strong?: boolean; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 rounded-md border p-2 ${strong ? 'border-teal-600 bg-teal-50' : 'border-line bg-surface-soft'}`}>
      <span className="block text-xs font-bold text-muted">{label}</span>
      <span className="whitespace-pre-wrap break-words">{children}</span>
    </div>
  );
}
