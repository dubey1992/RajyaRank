'use client';
import { useState } from 'react';
import { Button } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { DEMO_CALL_TIMES, DEMO_INTERESTS, DEMO_STUDENT_RANGES, demoLabel, demoRequestReplySchema, type DemoRequestReplyView, type DemoRequestView } from '@rajyarank/contracts';
import { validate } from '@/lib/form';
import { formatLeadSource } from '@/lib/leadSource';

const STATUS_STYLE: Record<DemoRequestView['status'], string> = {
  NEW: 'bg-orange-100 text-orange-600',
  CONTACTED: 'bg-sky-100 text-sky-700',
  RESOLVED: 'bg-teal-100 text-success',
};

const REPLY_STATUS_STYLE: Record<DemoRequestReplyView['status'], string> = {
  QUEUED: 'bg-surface-soft text-muted',
  SENT: 'bg-teal-100 text-success',
  FAILED: 'bg-danger/10 text-danger',
};

export function DemoRequestsManager({ initial, locale }: { initial: DemoRequestView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState<DemoRequestView[]>(initial);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);

  function replaceRow(updated: DemoRequestView) {
    setRows((r) => r.map((x) => (x.id === updated.id ? updated : x)));
  }

  async function resolve(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const updated = await apiFetch<DemoRequestView>(`/staff/demo-requests/${id}/resolve`, { method: 'PATCH' });
      replaceRow(updated);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusyId(null);
    }
  }

  async function retryReply(id: string, replyId: string) {
    setBusyId(replyId);
    setError(null);
    try {
      const updated = await apiFetch<DemoRequestView>(`/staff/demo-requests/${id}/replies/${replyId}/retry`, { method: 'POST' });
      replaceRow(updated);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusyId(null);
    }
  }

  function statusLabel(status: DemoRequestView['status']) {
    if (status === 'RESOLVED') return L('हल हो गया', 'Resolved');
    if (status === 'CONTACTED') return L('संपर्क किया गया', 'Contacted');
    return L('नया', 'New');
  }

  if (rows.length === 0) {
    return <p className="text-sm text-muted">{L('अभी कोई डेमो अनुरोध नहीं है।', 'No demo requests yet.')}</p>;
  }

  return (
    <div className="grid gap-3">
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {rows.map((r) => (
        <div key={r.id} className="rounded-lg border border-line bg-white p-4">
          <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
            <div>
              <strong className="text-navy-900">{r.institutionName}</strong>
              <span className="ml-2 text-xs text-muted">
                {r.contactName}{r.role ? `, ${r.role}` : ''}{r.email ? ` · ${r.email}` : ''} · <a href={`tel:${r.phone.replace(/[^+\d]/g, '')}`} className="font-bold text-navy-900 underline">{r.phone}</a>
              </span>
              {r.city || r.studentCount || r.studentRange ? (
                <div className="mt-0.5 text-xs font-bold text-orange-600">
                  {[
                    r.city,
                    r.studentRange ? L(`${demoLabel(DEMO_STUDENT_RANGES, r.studentRange, true)} छात्र`, `${demoLabel(DEMO_STUDENT_RANGES, r.studentRange, false)} students`) : null,
                    r.studentCount ? L(`~${r.studentCount} छात्र`, `~${r.studentCount} students`) : null,
                  ].filter(Boolean).join(' · ')}
                </div>
              ) : null}
              <ul className="mt-1 grid gap-0.5 text-xs text-ink">
                {r.audience === 'STUDENT' ? <li>{L('छात्र या अभिभावक', 'Student or parent')}</li> : null}
                {r.preferredCallTime ? <li>{L('कॉल का समय', 'Best time to call')}: <b>{demoLabel(DEMO_CALL_TIMES, r.preferredCallTime, hi)}</b></li> : null}
                {r.interests.length ? <li>{L('देखना चाहते हैं', 'Wants to see')}: <b>{r.interests.map((i) => demoLabel(DEMO_INTERESTS, i, hi)).join(', ')}</b></li> : null}
                <li>
                  WhatsApp:{' '}
                  {r.whatsappOptIn ? (
                    <a href={`https://wa.me/${r.phone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="font-bold text-teal-600 underline">{L('हाँ, संदेश भेजें', 'Yes, send a message')}</a>
                  ) : (
                    <b>{L('अनुमति नहीं दी', 'Not agreed to')}</b>
                  )}
                </li>
                {r.email ? null : <li className="font-bold text-warning">{L('ईमेल नहीं दिया, इसलिए फ़ोन करें।', 'No email given, so call them.')}</li>}
              </ul>
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${STATUS_STYLE[r.status]}`}>{statusLabel(r.status)}</span>
              <button
                type="button"
                disabled={!r.email}
                title={r.email ? undefined : L('ईमेल नहीं दिया', 'No email given')}
                onClick={() => setReplyOpenId(replyOpenId === r.id ? null : r.id)}
                className="rounded-md border border-line px-2 py-1 text-xs font-bold hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-50"
              >
                {replyOpenId === r.id ? L('बंद करें', 'Close') : L('उत्तर दें', 'Reply')}
              </button>
              {r.status !== 'RESOLVED' ? (
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => void resolve(r.id)}
                  className="rounded-md border border-line px-2 py-1 text-xs font-bold hover:bg-surface-soft disabled:opacity-50"
                >
                  {L('हल के रूप में चिह्नित करें', 'Mark resolved')}
                </button>
              ) : null}
            </div>
          </div>
          {r.message ? <p className="whitespace-pre-wrap text-sm text-ink">{r.message}</p> : null}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span className="rounded-full bg-surface-soft px-2 py-0.5 font-bold text-navy-700">{formatLeadSource(r, hi)}</span>
            <span>{new Date(r.createdAt).toLocaleString(hi ? 'hi-IN' : 'en-IN')}</span>
          </div>

          {r.replies.length > 0 ? (
            <div className="mt-3 grid gap-2 border-t border-line pt-3">
              {r.replies.map((reply) => (
                <div key={reply.id} className="rounded-md bg-surface-soft p-2.5 text-xs">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-navy-900">{reply.subject}</strong>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 font-extrabold ${REPLY_STATUS_STYLE[reply.status]}`}>
                        {reply.status === 'SENT' ? L('भेजा गया', 'Sent') : reply.status === 'FAILED' ? L('विफल', 'Failed') : L('कतार में', 'Queued')}
                      </span>
                      {reply.status === 'FAILED' ? (
                        <button
                          type="button"
                          disabled={busyId === reply.id}
                          onClick={() => void retryReply(r.id, reply.id)}
                          className="rounded-md border border-line bg-white px-2 py-0.5 font-bold hover:bg-surface-soft disabled:opacity-50"
                        >
                          {L('पुनः प्रयास करें', 'Retry')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <p className="whitespace-pre-wrap text-ink">{reply.bodyText}</p>
                  {reply.ccEmails.length ? <p className="mt-1 text-muted">Cc: {reply.ccEmails.join(', ')}</p> : null}
                  {reply.status === 'FAILED' && reply.error ? <p className="mt-1 text-danger">{reply.error}</p> : null}
                  <p className="mt-1 text-muted">{new Date(reply.createdAt).toLocaleString(hi ? 'hi-IN' : 'en-IN')}</p>
                </div>
              ))}
            </div>
          ) : null}

          {replyOpenId === r.id && r.email ? (
            <DemoRequestReplyForm
              requestId={r.id}
              toEmail={r.email}
              institutionName={r.institutionName}
              locale={locale}
              onSent={(updated) => {
                replaceRow(updated);
                setReplyOpenId(null);
              }}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

function DemoRequestReplyForm({
  requestId,
  toEmail,
  institutionName,
  locale,
  onSent,
}: {
  requestId: string;
  toEmail: string;
  institutionName: string;
  locale: 'hi' | 'en';
  onSent: (updated: DemoRequestView) => void;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [subject, setSubject] = useState(`Re: RajyaRank demo — ${institutionName}`);
  const [bodyText, setBodyText] = useState('');
  const [ccInput, setCcInput] = useState('');
  const [markResolved, setMarkResolved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  async function send() {
    const ccEmails = ccInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const payload = { subject: subject.trim(), bodyText: bodyText.trim(), ccEmails: ccEmails.length ? ccEmails : undefined, markResolved };
    const fieldErrors = validate(demoRequestReplySchema, payload);
    if (Object.keys(fieldErrors).length) {
      setErrors(Object.values(fieldErrors));
      return;
    }
    setErrors([]);
    setBusy(true);
    try {
      const updated = await apiFetch<DemoRequestView>(`/staff/demo-requests/${requestId}/replies`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onSent(updated);
    } catch (e) {
      const err = e as ApiError;
      setErrors(err.fieldErrors?.length ? err.fieldErrors.map((f) => f.message) : [err.message]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="mt-3 rounded-md border border-line bg-surface-soft p-3"
    >
      <p className="mb-2 text-xs text-muted">{L('प्रति', 'To')}: {toEmail}</p>
      <input
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        className="mb-2 w-full rounded-md border border-line px-2 py-1.5 text-sm"
        placeholder={L('विषय', 'Subject')}
      />
      <textarea
        value={bodyText}
        onChange={(e) => setBodyText(e.target.value)}
        className="mb-2 h-24 w-full rounded-md border border-line px-2 py-1.5 text-sm"
        placeholder={L('उत्तर लिखें…', 'Write your reply…')}
      />
      <input
        value={ccInput}
        onChange={(e) => setCcInput(e.target.value)}
        className="mb-2 w-full rounded-md border border-line px-2 py-1.5 text-sm"
        placeholder={L('Cc (वैकल्पिक, अल्पविराम से अलग, अधिकतम 5)', 'Cc (optional, comma-separated, up to 5)')}
      />
      {errors.length ? (
        <ul className="mb-2 list-inside list-disc text-xs text-danger">
          {errors.map((msg, i) => (
            <li key={i}>{msg}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={markResolved} onChange={(e) => setMarkResolved(e.target.checked)} />
          {L('भेजने के बाद हल के रूप में चिह्नित करें', 'Mark resolved after sending')}
        </label>
        <Button type="submit" variant="secondary" loading={busy} className="min-h-[32px] px-3 text-xs">
          {L('उत्तर भेजें', 'Send reply')}
        </Button>
      </div>
    </form>
  );
}
