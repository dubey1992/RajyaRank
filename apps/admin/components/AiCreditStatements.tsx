'use client';
import { useState } from 'react';
import { creditMonthLabel, type AiCreditNoticesView, type AiCreditStatementView } from '@rajyarank/contracts';
import { Alert } from '@rajyarank/ui';
import { apiDownload, type ApiError } from '@/lib/api';
import { istDateTime } from '@/lib/format-date';

/** The last credit alert and the monthly statements (UF-06). The statement
 *  email links to #statements. */
export function AiCreditStatements({ notices, locale }: { notices: AiCreditNoticesView; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { lastAlert, statements } = notices;
  const num = (n: number) => n.toLocaleString('en-IN');
  const wide = 'hidden sm:table-cell';

  async function download({ id, month }: AiCreditStatementView) {
    setBusy(id);
    setError(null);
    try {
      await apiDownload(`/academic/ai-credits/statements/${id}/pdf?locale=${locale}`, `ai-credits-${month}.pdf`);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="statements" aria-labelledby="statements-title" className="mt-4 scroll-mt-24 rounded-lg border border-line bg-white p-5">
      <h2 id="statements-title" className="text-sm font-bold text-navy-900">{L('चेतावनी और मासिक विवरण', 'Alerts and monthly statements')}</h2>
      <p className="mt-1 text-xs text-muted">
        {L(
          '80% क्रेडिट इस्तेमाल होने पर और क्रेडिट खत्म होने पर हम आपको ईमेल करते हैं, महीने में एक-एक बार। हर महीने की 1 तारीख़ को पिछले महीने का विवरण आता है।',
          'We email you when 80% of your credits are used and when they run out, once a month each. A statement for the month before comes on the 1st.',
        )}
      </p>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-bold text-muted">{L('पिछली चेतावनी', 'Last alert')}</dt>
          <dd className="text-navy-900">
            {lastAlert
              ? `${lastAlert.threshold >= 100 ? L('क्रेडिट खत्म', 'Credits used up') : L(`${lastAlert.threshold}% इस्तेमाल`, `${lastAlert.threshold}% used`)} · ${istDateTime(lastAlert.sentAt)}`
              : L('अभी तक कोई नहीं', 'None yet')}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-bold text-muted">{L('पिछला विवरण', 'Last statement')}</dt>
          <dd className="text-navy-900">{statements[0] ? `${creditMonthLabel(statements[0].month, locale)} · ${istDateTime(statements[0].createdAt)}` : L('अभी तक कोई नहीं', 'None yet')}</dd>
        </div>
      </dl>
      {error ? <div className="mt-3"><Alert tone="error">{error}</Alert></div> : null}
      {statements.length ? (
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="text-left text-xs font-bold text-muted">
              <th className="py-1">{L('महीना', 'Month')}</th>
              <th className={`py-1 text-right ${wide}`}>{L('शुरुआत में', 'At the start')}</th>
              <th className={`py-1 text-right ${wide}`}>{L('जोड़े गए', 'Added')}</th>
              <th className="py-1 text-right">{L('इस्तेमाल', 'Used')}</th>
              <th className="py-1 text-right">{L('अंत में', 'At the end')}</th>
              <th className="py-1 text-right">{L('विवरण', 'Statement')}</th>
            </tr>
          </thead>
          <tbody>
            {statements.map((s) => (
              <tr key={s.id} className="border-t border-line tabular-nums">
                <td className="py-1.5">{creditMonthLabel(s.month, locale)}</td>
                <td className={`py-1.5 text-right ${wide}`}>{num(s.opening)}</td>
                <td className={`py-1.5 text-right ${wide}`}>{num(s.granted + s.toppedUp + s.otherAdded)}</td>
                <td className="py-1.5 text-right">{num(s.used)}</td>
                <td className="py-1.5 text-right font-bold">{num(s.closing)}</td>
                <td className="py-1.5 text-right">
                  <button
                    type="button"
                    disabled={busy === s.id}
                    aria-label={L(`${creditMonthLabel(s.month, locale)} का PDF डाउनलोड करें`, `Download the PDF for ${creditMonthLabel(s.month, locale)}`)}
                    className="rounded-md border border-line px-3 py-1.5 text-xs font-bold hover:bg-surface-soft disabled:opacity-50"
                    onClick={() => void download(s)}
                  >
                    PDF
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}
