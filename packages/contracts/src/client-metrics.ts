import { z } from 'zod';

// Keeps the stored "screen" value to a known, bounded set — not a free string
// a client could use to write arbitrary/unbounded rows (OL-10 part 4). Add a
// route here when it gets its own error-tracking need; everything else is
// "other".
export const CLIENT_METRIC_SCREENS = [
  'dashboard', 'tutor', 'my-subjects', 'study-plan', 'tests', 'my-quizzes',
  'my-papers', 'my-courses', 'courses', 'wishlist', 'pyq', 'revision',
  'current-affairs', 'doubts', 'account', 'notifications', 'support',
  'signup', 'login', 'other',
] as const;
export const clientMetricScreenSchema = z.enum(CLIENT_METRIC_SCREENS);
export type ClientMetricScreen = z.infer<typeof clientMetricScreenSchema>;

// No free text anywhere (no error messages, no stack traces): this is a
// product-health signal, not a debugging log, and it can arrive before a
// session exists (sign-up timing), so it's reachable without a login.
export const recordClientMetricSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('SIGNUP'), durationMs: z.number().int().min(0).max(120_000) }),
  z.object({ kind: z.literal('TUTOR_FIRST_ANSWER'), durationMs: z.number().int().min(0).max(120_000) }),
  z.object({ kind: z.literal('SCREEN_ERROR'), screen: clientMetricScreenSchema }),
]);
export type RecordClientMetric = z.infer<typeof recordClientMetricSchema>;

export interface ClientPerformanceOverview {
  signup: { avgMs: number | null; count: number };
  tutorFirstAnswer: { avgMs: number | null; count: number };
  errorsByScreen: { screen: string; count: number }[];
  /** How many trailing days these numbers cover. */
  days: number;
}
