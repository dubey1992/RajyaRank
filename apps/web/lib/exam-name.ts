import type { Locale } from '@/lib/i18n';

interface Names { nameHi: string; nameEn: string }
export interface NamedExam extends Names { code: string; stateId?: string | null; examBody?: (Names & { code: string }) | null }

const has = (text: string, part: string) => text.normalize('NFC').includes(part.normalize('NFC'));

/** The name an exam goes by on a page of its own. In the catalogue it is only
 *  "Clerk" or "PCS (…) Examination", which is clear in a list under its body
 *  or state but not as a page title, and several exams share one name.
 *
 *  - An exam filed under its body's short name gets that name in front, and
 *    its own short form first: "IBPS Clerk", "SSC CGL (Combined Graduate Level)".
 *  - Any other state exam gets its state, unless the name already says it.
 *  - The rest (Agniveer, AFCAT, CTET) are known by their own names. */
export function examName(exam: NamedExam, state: Names | null | undefined, locale: Locale): string {
  const nm = (o: Names) => (locale === 'hi' ? o.nameHi : o.nameEn);
  const name = nm(exam);
  if (state && has(name, nm(state))) return name;

  const body = exam.examBody?.code ?? '';
  if (/^[A-Z]+$/.test(body) && exam.code.startsWith(`${body}_`)) {
    if (new RegExp(`(^|[^A-Z])${body}([^A-Z]|$)`).test(name)) return name;
    // Only when the code is one short form ("SSC_CGL"). "IBPS_RRB_PO" isn't:
    // shortened to "IBPS PO" it would be a different exam.
    const parts = /^[A-Z]+$/.test(exam.code.slice(body.length + 1)) ? name.match(/^(.+?) \(([^\s()]+)\)(.*)$/) : null;
    return parts ? `${body} ${parts[2]} (${parts[1]})${parts[3]}` : `${body} ${name}`;
  }
  return state ? `${nm(state)} ${name}` : name;
}

export function examTitle(name: string, locale: Locale): string {
  if (locale === 'hi') return `${name}${has(name, 'परीक्षा') ? '' : ' परीक्षा'}: गाइड और अभ्यास`;
  return `${name}${/\b(exam|examination|test)\b/i.test(name) ? '' : ' Exam'}: Guides and Practice`;
}

/** One sentence on what the exam's page has. It names courses and a syllabus
 *  only when they are there. */
export function examPageHas({ courses, syllabus }: { courses: boolean; syllabus: boolean }, locale: Locale): string {
  const hi = locale === 'hi';
  if (courses && syllabus) return hi ? 'इस पेज पर इसके कोर्स, सिलेबस और तैयारी के साधन हैं।' : 'This page brings together its courses, syllabus and ways to prepare.';
  if (courses) return hi ? 'इस पेज पर इसके कोर्स और तैयारी के साधन हैं।' : 'This page brings together its courses and ways to prepare.';
  if (syllabus) return hi ? 'इस पेज पर इसका सिलेबस और तैयारी के साधन हैं।' : 'This page brings together its syllabus and ways to prepare.';
  return hi ? 'इस पेज पर तैयारी के गाइड और पढ़ाई शुरू करने के तरीके हैं।' : 'This page has preparation guides and ways to start studying.';
}
