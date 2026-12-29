/** "https://www.sbi.co.in/notice" → "sbi.co.in" — for showing a notice's
 *  source as a short, readable name (RV-04's Updates list). null on a
 *  missing or unparsable URL, never a thrown error. */
export function hostnameOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}
