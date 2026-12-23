import { renderEmailLayout } from './layout';

/** Sent through the rajyarank@gmail.com sales mailbox (apps/worker's `sales`
 *  transport), not the no-reply transactional sender — the lead can reply
 *  straight back and it threads in that inbox, so the layout's usual
 *  "please do not reply" footer is overridden here. */

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export interface DemoReplyEmailInput {
  contactName: string;
  bodyText: string;
  /** The lead's own original request message, quoted back for context — null
   *  when they didn't leave one. */
  originalMessage: string | null;
}

export function demoReplyEmail(input: DemoReplyEmailInput): string {
  const greeting = `<p style="margin:0 0 16px;">Hi ${escapeHtml(input.contactName)},</p>`;
  const body = `<p style="margin:0 0 16px;white-space:pre-wrap;">${escapeHtml(input.bodyText)}</p>`;
  const quote = input.originalMessage
    ? `<div style="margin-top:20px;padding:12px 16px;border-left:3px solid #E2E8F0;color:#64748B;font-size:13px;white-space:pre-wrap;">${escapeHtml(input.originalMessage)}</div>`
    : '';
  return renderEmailLayout({
    locale: 'en',
    heading: 'A message from the RajyaRank team',
    preheader: input.bodyText.slice(0, 120),
    bodyHtml: `${greeting}${body}${quote}`,
    footerNote: 'Reply directly to this email — it reaches our team.',
  });
}
