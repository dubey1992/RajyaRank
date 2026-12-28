import type { ClientPerformanceOverview } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

function seconds(ms: number | null, hi: boolean): string {
  if (ms === null) return hi ? 'अभी कोई डेटा नहीं' : 'No data yet';
  return `${(ms / 1000).toFixed(1)}s`;
}

/** OL-10 part 4: sign-up time, time to the tutor's first reply, and errors
 *  per screen — the phone-friendliness measures the task asks for, in the
 *  same card style as AnalyticsCards above it. Super Admin only, same as
 *  that section. */
export function PerformanceMetricsCards({ data, locale }: { data: ClientPerformanceOverview; locale: Locale }) {
  const hi = locale === 'hi';
  const cards = [
    { label: hi ? 'साइन-अप का समय (औसत)' : 'Sign-up time (avg)', value: seconds(data.signup.avgMs, hi), sub: `${data.signup.count} ${hi ? 'साइन-अप' : 'sign-ups'}` },
    { label: hi ? 'ट्यूटर का पहला जवाब (औसत)' : 'Tutor’s first reply (avg)', value: seconds(data.tutorFirstAnswer.avgMs, hi), sub: `${data.tutorFirstAnswer.count} ${hi ? 'नई बातचीत' : 'new chats'}` },
  ];
  return (
    <section className="mb-6 rounded-lg border border-line bg-white p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-black text-navy-900">{hi ? 'ऐप परफ़ॉर्मेंस' : 'App performance'}</h2>
        <span className="text-xs font-semibold text-muted">{hi ? `पिछले ${data.days} दिन` : `Last ${data.days} days`}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((c) => (
          <div key={c.label} className="rounded-md border border-line bg-surface-soft p-3">
            <div className="text-xs font-extrabold uppercase text-muted">{c.label}</div>
            <div className="mt-1 text-xl font-black text-navy-950">{c.value}</div>
            <div className="text-xs text-muted">{c.sub}</div>
          </div>
        ))}
      </div>
      {data.errorsByScreen.length ? (
        <div className="mt-4">
          <div className="mb-2 text-xs font-extrabold uppercase text-muted">{hi ? 'स्क्रीन-वार त्रुटियाँ' : 'Errors per screen'}</div>
          <table className="w-full text-sm">
            <tbody>
              {data.errorsByScreen.map((row) => (
                <tr key={row.screen} className="border-t border-line first:border-t-0">
                  <td className="py-1.5 pr-3 font-semibold text-navy-900">{row.screen}</td>
                  <td className="py-1.5 text-right font-black text-danger">{row.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">{hi ? 'इस अवधि में कोई स्क्रीन त्रुटि दर्ज नहीं हुई।' : 'No screen errors recorded in this window.'}</p>
      )}
    </section>
  );
}
