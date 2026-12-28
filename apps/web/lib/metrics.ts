import { CLIENT_METRIC_SCREENS, type ClientMetricScreen, type RecordClientMetric } from '@rajyarank/contracts';
import { apiFetch } from './api';

/** Fire-and-forget: a product-health signal must never disrupt the flow it's
 *  measuring (OL-10 part 4). The switch it's gated behind is checked
 *  server-side, not here — a call made while it's off is simply dropped, so
 *  there's nothing for this to skip. */
export function reportClientMetric(metric: RecordClientMetric): void {
  void apiFetch('/client-metrics', { method: 'POST', body: JSON.stringify(metric) }).catch(() => undefined);
}

/** The first path segment after the locale, matched against the known
 *  screens a build understands — anything else (including the marketing
 *  site) reports as "other" rather than widening what gets stored. */
export function screenFromPathname(pathname: string): ClientMetricScreen {
  const segment = pathname.replace(/^\/(hi|en)(?=\/|$)/, '').split('/').filter(Boolean)[0] ?? '';
  return (CLIENT_METRIC_SCREENS as readonly string[]).includes(segment) ? (segment as ClientMetricScreen) : 'other';
}
