import type { TeacherLeaveRequestStatusValue } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

const TONE: Record<TeacherLeaveRequestStatusValue, string> = {
  PENDING: 'bg-warning/10 text-warning',
  APPROVED: 'bg-teal-100 text-success',
  REJECTED: 'bg-danger/10 text-danger',
  CANCELLED: 'bg-line text-muted',
};

const LABEL: Record<TeacherLeaveRequestStatusValue, { hi: string; en: string }> = {
  PENDING: { hi: 'लंबित', en: 'Pending' },
  APPROVED: { hi: 'स्वीकृत', en: 'Approved' },
  REJECTED: { hi: 'अस्वीकृत', en: 'Rejected' },
  CANCELLED: { hi: 'वापस लिया गया', en: 'Withdrawn' },
};

export function LeaveRequestStatusPill({ status, locale }: { status: TeacherLeaveRequestStatusValue; locale: Locale }) {
  const hi = locale === 'hi';
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-extrabold ${TONE[status]}`}>
      {hi ? LABEL[status].hi : LABEL[status].en}
    </span>
  );
}
