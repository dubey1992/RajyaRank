'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, formatDate } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { serverFieldErrors } from '@/lib/form';
import type { TicketView } from '@rajyarank/contracts';
import { TICKET_CATEGORY_LABEL } from './composer';

const STATUS_TONE: Record<string, string> = {
  OPEN: 'bg-[#fff7d6] text-[#966700]',
  IN_PROGRESS: 'bg-orange-100 text-warning',
  WAITING_ON_STUDENT: 'bg-orange-100 text-orange-700',
  RESOLVED: 'bg-teal-100 text-success',
  CLOSED: 'bg-[#eef2f4] text-muted',
};

const STATUS_LABEL: Record<string, { hi: string; en: string }> = {
  OPEN: { hi: 'खुला', en: 'Open' },
  IN_PROGRESS: { hi: 'काम जारी', en: 'In progress' },
  WAITING_ON_STUDENT: { hi: 'आपके उत्तर का इंतज़ार', en: 'Waiting for your reply' },
  RESOLVED: { hi: 'हल हो गया', en: 'Resolved' },
  CLOSED: { hi: 'बंद', en: 'Closed' },
};

export function TicketCard({ ticket, locale, meId }: { ticket: TicketView; locale: string; meId: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const closed = ticket.status === 'CLOSED' || ticket.status === 'RESOLVED';
  const status = STATUS_LABEL[ticket.status];
  const messages = [
    ...(ticket.bodyText ? [{ id: 'first', mine: true, bodyText: ticket.bodyText, createdAt: ticket.createdAt }] : []),
    ...ticket.replies.map((r) => ({ id: r.id, mine: r.authorUserId === meId, bodyText: r.bodyText, createdAt: r.createdAt })),
  ];
  const categoryLabel = TICKET_CATEGORY_LABEL[ticket.category];

  async function reply() {
    if (!body.trim()) return setErrors({ bodyText: L('कृपया एक संदेश दर्ज करें।', 'Please enter a message.') });
    setErrors({});
    setBusy(true);
    try {
      await apiFetch(`/student/support-tickets/${ticket.id}/replies`, { method: 'POST', body: JSON.stringify({ bodyText: body }) });
      setBody('');
      router.refresh();
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="rounded-[16px] border border-line bg-white p-4">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-sm font-black text-navy-900">{ticket.subject}</h3>
          <div className="mt-0.5 text-xs text-muted">
            {categoryLabel ? (hi ? categoryLabel.hi : categoryLabel.en) : ticket.category} • {formatDate(ticket.createdAt)}
          </div>
        </div>
        <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-extrabold ${STATUS_TONE[ticket.status] ?? 'bg-line'}`}>{status ? (hi ? status.hi : status.en) : ticket.status}</span>
      </div>

      {messages.length ? (
        <ul className="my-3 grid gap-2">
          {messages.map((m) => (
            <li key={m.id} className={`rounded-xl px-3 py-2.5 ${m.mine ? 'bg-surface-soft' : 'bg-navy-100'}`}>
              <div className="flex items-baseline justify-between gap-3 text-[11px] text-muted">
                <span className="font-extrabold text-navy-900">{m.mine ? L('आप', 'You') : L('सपोर्ट टीम', 'Support team')}</span>
                <span className="whitespace-nowrap">{formatDate(m.createdAt)}</span>
              </div>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] text-ink">{m.bodyText}</p>
            </li>
          ))}
        </ul>
      ) : null}

      {!closed ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void reply(); }} className="mt-2">
          {errors._form ? <div className="mb-2"><Alert tone="error">{errors._form}</Alert></div> : null}
          <textarea
            aria-invalid={errors.bodyText ? true : undefined}
            aria-label={L('संदेश जोड़ें', 'Add a message')}
            className="block h-16 w-full rounded-md border border-line p-2.5 text-sm outline-none focus:border-orange-500"
            placeholder={L('संदेश जोड़ें…', 'Add a message…')}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          {errors.bodyText ? <p role="alert" className="mt-1 text-sm text-danger">{errors.bodyText}</p> : null}
          <div className="mt-2 flex justify-end">
            <Button type="submit" variant="secondary" loading={busy} className="min-h-[34px] px-3 text-xs">
              {L('भेजें', 'Send')}
            </Button>
          </div>
        </form>
      ) : null}
    </article>
  );
}
