import { planSubjectName, type MyStudentSubscriptionView, type PlanAccessView, type PlanLimits, type StudentSubscriptionPlanView } from '@rajyarank/contracts';

export const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN')}`;

/** Hindi before a word like "के लिए" always takes "महीने". */
export const monthsLabel = (months: number, hi: boolean, beforeWord = false) => (hi ? `${months} ${months === 1 && !beforeWord ? 'महीना' : 'महीने'}` : `${months} ${months === 1 ? 'month' : 'months'}`);

/** "28 December 2026", always the date in India, as in the reminders. */
export const planDate = (iso: string, hi: boolean) => new Date(iso).toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** From the first reminder on: 3 days for free days, 7 for a paid plan. */
export function planEndsSoon({ state, endsAt, renews }: PlanAccessView): boolean {
  if (!endsAt || renews || (state !== 'FREE' && state !== 'ACTIVE')) return false;
  return new Date(endsAt).getTime() - Date.now() < (state === 'FREE' ? 4 : 8) * 86_400_000;
}

/** What a plan allows besides questions. Empty while `fair_limits` is off. */
export function planExtras(p: PlanLimits, hi: boolean): string[] {
  const L = (h: string, e: string) => (hi ? h : e);
  return [
    ...(p.photosPerDay ? [L(`रोज़ ${p.photosPerDay} सवाल फ़ोटो से`, `${p.photosPerDay} of them with a photo`)] : []),
    ...(p.lookupsPerDay ? [L(`रोज़ ${p.lookupsPerDay} बार आधिकारिक साइटों पर खोज`, `${p.lookupsPerDay} look-up${p.lookupsPerDay === 1 ? '' : 's'} on official sites a day`)] : []),
    ...(p.syllabusesPerMonth ? [L(`महीने में ${p.syllabusesPerMonth} नए सिलेबस`, `${p.syllabusesPerMonth} new syllabus${p.syllabusesPerMonth === 1 ? '' : 'es'} a month`)] : []),
  ];
}

/** What a plan card lists. Exam courses are left out while there are none. */
export function planIncludes(p: Pick<StudentSubscriptionPlanView, 'code' | 'priceMonthlyMinor' | 'examAccess' | 'dailyTutorQuestionCap'> & PlanLimits & { freeDays?: number | null }, hasExams: boolean, hi: boolean): string[] {
  const L = (h: string, e: string) => (hi ? h : e);
  const cap = p.dailyTutorQuestionCap;
  const subject = p.schoolLessons ? L('स्कूल का एक विषय, RajyaRank के पाठ और टेस्ट के साथ', 'One school subject, with RajyaRank’s lessons and tests') : L('स्कूल का एक विषय', 'One school subject');
  return [
    ...(p.priceMonthlyMinor === 0 ? [...(p.freeDays ? [L(`${p.freeDays} दिन मुफ़्त। उसके बाद पाठ, टेस्ट और ट्यूटर के लिए प्लान चाहिए`, `Free for ${p.freeDays} day${p.freeDays === 1 ? '' : 's'}. After that, lessons, tests and the tutor need a plan`)] : []), L('सेल्फ़-लर्निंग, स्टडी प्लान और मेरे विषय', 'Self-learning, study plan and My subjects'), L('मुफ़्त प्रीव्यू और डेमो टेस्ट', 'Free previews and demo tests')] : []),
    ...(p.code === 'EARLY_YEARS' ? [L('नर्सरी से UKG, अभिभावक के साथ', 'Nursery to UKG, with a parent')] : []),
    ...(p.examAccess === 'ONE_EXAM' ? [hasExams ? L(`${subject}, या एक परीक्षा के सभी RajyaRank कोर्स और मॉक टेस्ट`, `${subject}, or one exam’s RajyaRank courses and mock tests`) : subject] : []),
    ...(p.examAccess === 'ALL_EXAMS' ? [p.schoolLessons ? L('पूरी कक्षा, सभी विषय, RajyaRank के पाठ और टेस्ट के साथ', 'A whole class, every subject, with RajyaRank’s lessons and tests') : L('पूरी कक्षा, सभी विषय', 'A whole class, every subject'), ...(hasExams ? [L('सभी परीक्षाओं के RajyaRank कोर्स और मॉक टेस्ट', 'All exams’ RajyaRank courses and mock tests')] : [])] : []),
    cap == null ? L('RajyaRank AI ट्यूटर से जितने चाहें सवाल', 'Unlimited RajyaRank AI Tutor questions') : L(`रोज़ ${cap} RajyaRank AI ट्यूटर सवाल`, `${cap} RajyaRank AI Tutor question${cap === 1 ? '' : 's'} a day`),
    ...planExtras(p, hi),
  ];
}

export const planIsOpen = (m: MyStudentSubscriptionView | null): boolean =>
  Boolean(m && (m.status === 'ACTIVE' || m.status === 'TRIALING' || (m.months && m.status === 'PAST_DUE')) && (!m.currentPeriodEnd || new Date(m.graceEndsAt ?? m.currentPeriodEnd) > new Date()));

/** "Subject (Maths)" */
export function myPlanName(m: MyStudentSubscriptionView, hi: boolean): string {
  const choice = (hi ? m.examNameHi : m.examNameEn) ?? planSubjectName(m.subject, hi);
  return `${hi ? m.planNameHi : m.planNameEn}${choice ? ` (${choice})` : ''}`;
}
