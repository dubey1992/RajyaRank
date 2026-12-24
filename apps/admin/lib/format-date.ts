import type { Locale } from './i18n';

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_HI = ['जन', 'फ़र', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुल', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_HI = ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'];

/** Deterministic "20 Dec 2026"-style formatter. `toLocaleDateString('en-IN',
 *  { dateStyle: 'medium' })` renders differently under Node's bundled ICU
 *  than under a browser's (e.g. "20-Dec-2026" vs "20 Dec 2026"), which broke
 *  SSR hydration for every date rendered in the initial server paint
 *  (observed on MarkAttendanceForm — a real, reproducible
 *  "Text content does not match server-rendered HTML" error, not a
 *  hypothetical one). This never touches Intl, so server and client always
 *  agree. */
export function formatDateMedium(iso: string | Date, locale: Locale): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const months = locale === 'hi' ? MONTHS_HI : MONTHS_EN;
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/** "Sun, 20 Dec" — same determinism rationale as formatDateMedium. */
export function formatDateWeekdayShort(iso: string | Date, locale: Locale): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const weekdays = locale === 'hi' ? WEEKDAYS_HI : WEEKDAYS_EN;
  const months = locale === 'hi' ? MONTHS_HI : MONTHS_EN;
  return `${weekdays[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]}`;
}

/** dd/mm/yyyy, hh:mm in Indian time. Built by hand so the server, which runs
 *  in another time zone, and the browser always show the same text. */
export function istDateTime(iso: string): string {
  const [date, time] = new Date(Date.parse(iso) + 330 * 60_000).toISOString().split('T') as [string, string];
  return `${date.split('-').reverse().join('/')}, ${time.slice(0, 5)}`;
}
