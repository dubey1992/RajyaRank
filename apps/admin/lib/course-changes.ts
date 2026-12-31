import type { CourseChangeField, CourseChangeStatus } from '@rajyarank/contracts';

export const CHANGE_FIELD_LABEL: Record<CourseChangeField, { hi: string; en: string }> = {
  titleHi: { hi: 'शीर्षक (हिन्दी)', en: 'Title (Hindi)' },
  titleEn: { hi: 'शीर्षक (English)', en: 'Title (English)' },
  descHi: { hi: 'विवरण (हिन्दी)', en: 'Description (Hindi)' },
  descEn: { hi: 'विवरण (English)', en: 'Description (English)' },
  coursePromiseHi: { hi: 'कोर्स वादा (हिन्दी)', en: 'Course promise (Hindi)' },
  coursePromiseEn: { hi: 'कोर्स वादा (English)', en: 'Course promise (English)' },
};

export const CHANGE_STATUS_LABEL: Record<CourseChangeStatus, { hi: string; en: string; tone: string }> = {
  PENDING: { hi: 'जवाब का इंतज़ार', en: 'Waiting for an answer', tone: 'bg-orange-100 text-orange-700' },
  APPROVED: { hi: 'मंज़ूर', en: 'Approved', tone: 'bg-teal-100 text-success' },
  DECLINED: { hi: 'अस्वीकार', en: 'Declined', tone: 'bg-line text-ink' },
};
