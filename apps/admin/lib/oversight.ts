import { formatDate, formatDateTime } from '@rajyarank/ui';
import { classLabel, type AccountStatusValue, type AttendanceMark, type ContentStatus, type OversightStudentRow } from '@rajyarank/contracts';

/** Words and small helpers for the All Students and All Tests pages. */
type Label = { hi: string; en: string; tone: string };
const GOOD = 'bg-teal-100 text-success';
const WAIT = 'bg-amber-100 text-amber-900';
const BAD = 'bg-orange-100 text-danger';
const QUIET = 'bg-line text-ink';

export const ACCOUNT_LABEL: Record<AccountStatusValue, Label> = {
  ACTIVE: { hi: 'चालू', en: 'Active', tone: GOOD },
  SUSPENDED: { hi: 'निलंबित', en: 'Suspended', tone: BAD },
  DISABLED: { hi: 'बंद', en: 'Disabled', tone: QUIET },
  INVITED: { hi: 'आमंत्रित', en: 'Invited', tone: WAIT },
  PENDING_SETUP: { hi: 'सेटअप बाकी', en: 'Setup pending', tone: WAIT },
};
export const TEST_STATUS_LABEL: Record<ContentStatus, Label> = {
  DRAFT: { hi: 'ड्राफ़्ट', en: 'Draft', tone: QUIET },
  SUBMITTED: { hi: 'समीक्षा के लिए भेजा', en: 'Sent for review', tone: WAIT },
  UNDER_REVIEW: { hi: 'समीक्षा में', en: 'Under review', tone: WAIT },
  CORRECTION_REQUIRED: { hi: 'सुधार चाहिए', en: 'Needs correction', tone: BAD },
  APPROVED: { hi: 'स्वीकृत', en: 'Approved', tone: GOOD },
  READY_TO_PUBLISH: { hi: 'प्रकाशन के लिए तैयार', en: 'Ready to publish', tone: GOOD },
  SCHEDULED: { hi: 'तय समय पर प्रकाशित होगा', en: 'Scheduled', tone: WAIT },
  PUBLISHED: { hi: 'प्रकाशित', en: 'Published', tone: GOOD },
  UNPUBLISHED: { hi: 'प्रकाशन हटाया', en: 'Unpublished', tone: QUIET },
  ARCHIVED: { hi: 'संग्रहित', en: 'Archived', tone: QUIET },
  REJECTED: { hi: 'अस्वीकृत', en: 'Rejected', tone: BAD },
  SUPERSEDED: { hi: 'नया संस्करण आ गया', en: 'Replaced', tone: QUIET },
};
export const MARK_LABEL: Record<AttendanceMark, Label> = {
  PRESENT: { hi: 'उपस्थित', en: 'Present', tone: GOOD },
  LATE: { hi: 'देर से', en: 'Late', tone: WAIT },
  ABSENT: { hi: 'अनुपस्थित', en: 'Absent', tone: BAD },
  LEAVE: { hi: 'छुट्टी', en: 'Leave', tone: QUIET },
};
export const BATCH_LABEL: Record<'ACTIVE' | 'WAITLISTED' | 'REMOVED', Label> = {
  ACTIVE: { hi: 'चालू', en: 'Active', tone: GOOD },
  WAITLISTED: { hi: 'प्रतीक्षा सूची', en: 'Waitlisted', tone: WAIT },
  REMOVED: { hi: 'हटाया गया', en: 'Removed', tone: QUIET },
};

/** These pages are built on the server, whose clock is not India's. */
const inIndia = (iso: string) => {
  const d = new Date(Date.parse(iso) + 5.5 * 3_600_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
};
export const day = (iso: string | null) => (iso ? formatDate(inIndia(iso)) : '—');
export const dayTime = (iso: string | null) => (iso ? formatDateTime(inIndia(iso)) : '—');

export const studyText = (s: Pick<OversightStudentRow, 'classLevel' | 'exam'>, hi: boolean) =>
  [s.classLevel && classLabel(s.classLevel, hi), s.exam && (hi ? s.exam.nameHi : s.exam.nameEn)].filter(Boolean).join(' · ') || '—';

/** The page address's filters, keeping only the ones this page knows. */
export function filtersFrom(search: Record<string, string | string[] | undefined>, names: string[]): Record<string, string> {
  return Object.fromEntries(names.flatMap((n) => { const v = [search[n]].flat()[0]; return v ? [[n, v]] : []; }));
}
export const queryText = (values: Record<string, string>) => {
  const text = new URLSearchParams(Object.entries(values).filter(([, v]) => v)).toString();
  return text ? `?${text}` : '';
};
