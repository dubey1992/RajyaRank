'use client';
import type { AiCreditTransactionAdminView, AiCreditUserRole } from '@rajyarank/contracts';

const ROLE: Record<AiCreditUserRole, [hi: string, en: string]> = {
  STUDENT: ['छात्र', 'Student'],
  TEACHER: ['शिक्षक', 'Teacher'],
  ACADEMIC_HEAD: ['अकादमिक प्रमुख', 'Academic Head'],
  OTHER_STAFF: ['अन्य स्टाफ', 'Other staff'],
};

/** dd/mm/yyyy, hh:mm in Indian time. Built by hand so the server, which runs
 *  in another time zone, and the browser always show the same text. */
function istDateTime(iso: string): string {
  const [date, time] = new Date(Date.parse(iso) + 330 * 60_000).toISOString().split('T') as [string, string];
  return `${date.split('-').reverse().join('/')}, ${time.slice(0, 5)}`;
}

/** Super Admin's platform-wide AI-credit ledger (Manage Plans → AI Credits
 *  tab) — every org's CREDIT/DEBIT transactions, newest first. The org-scoped
 *  equivalent an Academic Head sees is their own usage-by-action breakdown
 *  on AiCreditsPanel. Read-only — transactions are an append-only audit
 *  trail, never edited here. */
export function AiCreditTransactionsTable({ rows, locale }: { rows: AiCreditTransactionAdminView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const usedBy = (t: AiCreditTransactionAdminView) => {
    if (t.role) return `${t.userName ?? L('बिना नाम', 'No name')} · ${L(...ROLE[t.role])}`;
    return t.kind === 'DEBIT' ? L('ट्रैकिंग शुरू होने से पहले', 'Before tracking started') : '—';
  };

  return (
    <section className="rounded-lg border border-line bg-white p-5">
      <h2 className="mb-3 text-lg font-extrabold text-navy-900">{L('एआई क्रेडिट लेन-देन', 'AI-credit transactions')} ({rows.length})</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{L('अभी तक कोई लेन-देन नहीं।', 'No transactions yet.')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">{L('संस्थान', 'Institution')}</th>
                <th className="px-3 py-2">{L('प्रकार', 'Kind')}</th>
                <th className="px-3 py-2">{L('कारण', 'Reason')}</th>
                <th className="px-3 py-2">{L('कार्य', 'Action')}</th>
                <th className="px-3 py-2">{L('किसने उपयोग किया', 'Used by')}</th>
                <th className="px-3 py-2 text-right">{L('राशि', 'Amount')}</th>
                <th className="px-3 py-2">{L('दिनांक', 'Date')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2 font-bold text-ink">{t.orgName}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${t.kind === 'CREDIT' ? 'bg-teal-100 text-success' : 'bg-orange-100 text-danger'}`}>
                      {t.kind}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-muted">{t.reason}</td>
                  <td className="px-3 py-2 text-muted">{t.action ?? '—'}</td>
                  <td className="px-3 py-2 text-ink">{usedBy(t)}</td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">{t.kind === 'DEBIT' ? '−' : '+'}{t.amount.toLocaleString('en-IN')}</td>
                  <td className="px-3 py-2 text-muted">{istDateTime(t.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
