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
  WAITING_ON_STUDENT: 'bg-orange-100 text-danger',
  RESOLVED: 'bg-teal-100 text-success',
  CLOSED: 'bg-[#eef2f4] text-muted',
};

export function TicketCard({ ticket, locale, meId }: { ticket: TicketView; locale: string; meId: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const closed = ticket.status === 'CLOSED' || ticket.status === 'RESOLVED';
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
          <h3 className="text-[12.5px] font-black text-navy-900">{ticket.subject}</h3>
          <div className="mt-0.5 text-[10px] text-muted">
            {categoryLabel ? (hi ? categoryLabel.hi : categoryLabel.en) : ticket.category} • {formatDate(ticket.createdAt)}
          </div>
        </div>
        <span className={`whitespace-nowrap rounded-full px-2 py-1 text-[8.5px] font-black ${STATUS_TONE[ticket.status] ?? 'bg-line'}`}>{ticket.status}</span>
      </div>

      {ticket.replies.length ? (
        <div className="mb-2 grid gap-1.5">
          {ticket.replies.map((r) => (
            <p key={r.id} className={`rounded-md p-2 text-[11px] ${r.authorUserId === meId ? 'bg-surface-soft text-ink' : 'bg-navy-50 text-ink'}`}>
              {r.authorUserId === meId ? '' : '↳ '}{r.bodyText}
            </p>
          ))}
        </div>
      ) : null}

      {!closed ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void reply(); }} className="mt-2">
          {errors._form ? <div className="mb-2"><Alert tone="error">{errors._form}</Alert></div> : null}
          <textarea
            aria-invalid={errors.bodyText ? true : undefined}
            className="h-16 w-full rounded-md border border-line p-2 text-sm outline-none focus:border-orange-500"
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
