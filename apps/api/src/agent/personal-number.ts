const PATTERNS = [
  // Ten or more digits in one piece: a phone, roll, Aadhaar or account number.
  /\d{10,}/,
  // An Indian mobile number, written 98765 43210, with or without +91 or 0.
  /(?<!\d)[6-9]\d{4}[ -]\d{5}(?!\d)/,
  // The same, written 987 654 3210 or 9876 543 210.
  /(?<!\d|\d[ -])(?:\+?91[ -]|0)?(?:[6-9]\d{2}[ -]\d{3}[ -]\d{4}|[6-9]\d{3}[ -]\d{3}[ -]\d{3})(?!\d|[ -]\d)/,
];
/** Aadhaar as it is printed, 2345 6789 0123, but not part of a longer list. */
const AADHAAR = /(?<!\d|\d[ -])([2-9]\d{3})[ -](\d{4})[ -](\d{4})(?!\d|[ -]\d)/g;
const isYear = (s: string) => Number(s) >= 1500 && Number(s) < 2100;

/** Every script's digits as 0-9. Each script's ten digits sit in a row, so the
 *  distance back to the first one is the digit. */
const westernDigits = (s: string) =>
  s.replace(/\p{Nd}/gu, (d) => {
    const cp = d.codePointAt(0)!;
    let n = 0;
    while (n < 9 && /\p{Nd}/u.test(String.fromCodePoint(cp - n - 1))) n += 1;
    return String(n);
  });

/** Whether the text has a phone, Aadhaar, roll or account number in it, by the
 *  way such numbers are written. Digits are not simply counted across spaces
 *  and hyphens: that also caught "2 4 8 16 32 64 128" and "1200000 - 345000",
 *  and lost ordinary maths questions. */
export function hasPersonalNumber(text: string): boolean {
  const s = westernDigits(text).replace(/\s/g, ' ').replace(/[\u2010-\u2015]/g, '-');
  if (PATTERNS.some((p) => p.test(s))) return true;
  return [...s.matchAll(AADHAAR)].some((m) => !m.slice(1).every(isYear));
}
