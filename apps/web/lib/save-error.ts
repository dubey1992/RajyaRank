/** The API explains its refusals. No connection or a server fault gets our
 *  own words. Kept out of `MySubjects.tsx` (OL-10 part 2) — the tutor's
 *  syllabus/plan cards need this one function, and importing it from the
 *  full My Subjects screen dragged that whole screen's own code (photo and
 *  voice topic entry included) into the tutor chat's bundle too. */
export function saveErrorText(e: unknown, hi: boolean): string {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  if (code && code !== 'INTERNAL_ERROR' && code !== 'VALIDATION_FAILED' && message) return message;
  return hi ? 'सेव नहीं हुआ। अपना इंटरनेट जाँचें और फिर कोशिश करें।' : 'That wasn’t saved. Check your internet and try again.';
}
