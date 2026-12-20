import type { BatchSessionDerivedStatus } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

const TONE: Record<BatchSessionDerivedStatus, string> = {
  SCHEDULED: 'bg-line text-ink',
  NOT_MARKED: 'bg-warning/10 text-warning',
  LOCKED: 'bg-danger/10 text-danger',
  CANCELLED: 'bg-line text-muted',
};

const LABEL: Record<BatchSessionDerivedStatus, { hi: string; en: string }> = {
  SCHEDULED: { hi: 'निर्धारित', en: 'Scheduled' },
  NOT_MARKED: { hi: 'उपस्थिति बाक़ी', en: 'Not marked' },
  LOCKED: { hi: 'लॉक्ड', en: 'Locked' },
  CANCELLED: { hi: 'रद्द', en: 'Cancelled' },
};

/** Shared across AttendanceToday, MarkAttendance, AttendanceRegister — status
 *  is always derived at read time (never stored, see BatchSession's schema
 *  comment), so this just renders whatever `derivedStatus` the API already
 *  computed. Semantic color only (warning/danger), never the brand accent —
 *  matches the house dataviz convention for state encoding. */
export function AttendanceStatusPill({ status, locale }: { status: BatchSessionDerivedStatus; locale: Locale }) {
  const hi = locale === 'hi';
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-extrabold ${TONE[status]}`}>
      {hi ? LABEL[status].hi : LABEL[status].en}
    </span>
  );
}
