import type { InstitutePricingView, PlanExamChoice, PlatformStatsView, StudentSubscriptionPlanView, TutorAvailabilityView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';

export { rupees } from '@/lib/plans';

/** What the public website says about prices, the trial and RajyaRank AI
 *  Tutor. A missing answer hides its line; it never becomes a guess. */
export interface SiteFacts {
  /** RajyaRank AI Tutor works for everyone today. */
  tutorLive: boolean;
  staffAssistantLive: boolean;
  expertDoubtsLive: boolean;
  /** Ask the tutor with a photo, or by speaking, on the website (OL-04). */
  askByPhoto: boolean;
  askByVoice: boolean;
  /** A parent must confirm before a student under 18 uses the tutor. */
  parentConfirms: boolean;
  /** Under-18s can't pay themselves; a parent pays. */
  parentPays: boolean;
  batchConsent: boolean;
  /** Sign-up offers Nursery to Class 12, not only exams. */
  schoolClasses: boolean;
  /** My subjects page, and reading a photo of a school syllabus to add it (OL-03). */
  mySubjectsLive: boolean;
  /** A photo of the school syllabus actually reaches the tutor, so this
   *  needs the tutor's own key as well as My subjects (FX-01). */
  syllabusPhotoLive: boolean;
  /** The tutor teaches a topic with examples and practice, not just lists it. */
  topicLessonsLive: boolean;
  /** A child can send a parent a consent link and the parent gets a progress page. */
  parentLinkLive: boolean;
  /** Pro and Plus are inside the student plans, paid once (one student plan). */
  onePlanList: boolean;
  selfLearning: boolean;
  /** RajyaRank itself publishes no mock tests — a student makes their own
   *  from their syllabus with the AI test maker (AU-01). Only mention
   *  AI-made tests while this is on. */
  aiTestsLive: boolean;
  /** A new student can't start until RajyaRank approves the account. */
  newStudentsWait: boolean;
  plans: StudentSubscriptionPlanView[];
  institute: InstitutePricingView | null;
}

/** Exams a one-exam plan can be bought for. */
export const getPlanExams = async (): Promise<PlanExamChoice[]> => (await ask<PlanExamChoice[]>('/self-learning/plans/exams')) ?? [];

const ask = <T>(path: string) => apiFetchServer<T>(path, '').catch(() => null);

export async function getSiteFacts(): Promise<SiteFacts> {
  const [tutor, features, plans, institute] = await Promise.all([
    ask<TutorAvailabilityView>('/tutor-availability'),
    ask<{ paused: string[]; known?: string[] }>('/features'),
    ask<StudentSubscriptionPlanView[]>('/self-learning/plans'),
    ask<InstitutePricingView>('/institute-pricing'),
  ]);
  const on = (key: string) => !!features && !features.paused.includes(key);
  const tutorLive = tutor?.live ?? false;
  return {
    tutorLive,
    staffAssistantLive: tutorLive && on('staff_assistant'),
    expertDoubtsLive: on('expert_doubts'),
    askByPhoto: tutorLive && on('tutor_photos'),
    askByVoice: tutorLive && on('tutor_voice'),
    parentConfirms: on('tutor_parent_consent'),
    parentPays: on('parent_pays'),
    batchConsent: on('institute_parent_consent'),
    schoolClasses: on('simple_start'),
    mySubjectsLive: on('my_subjects'),
    syllabusPhotoLive: tutorLive && on('my_subjects'),
    topicLessonsLive: tutorLive && on('topic_sessions'),
    parentLinkLive: on('parent_link'),
    // An older API doesn't know the switch or what a plan includes.
    onePlanList: on('one_student_plan') && !!plans?.every((p) => p.examAccess),
    selfLearning: on('self_learning'),
    aiTestsLive: on('ai_tests'),
    // An older API doesn't know this switch, so nobody waits there.
    newStudentsWait: !!features?.known?.includes('student_sign_up_approval') && on('student_sign_up_approval'),
    plans: (plans ?? []).filter((p) => p.active),
    institute,
  };
}

/** "Type it, say it or photograph it", with whichever of saying and
 *  photographing is off today (OL-11) dropped and named as coming soon,
 *  instead of ever claiming a way of asking that isn't live. */
export function askItPhrase(hi: boolean, askByPhoto: boolean, askByVoice: boolean): string {
  const L = (h: string, e: string) => (hi ? h : e);
  if (askByPhoto && askByVoice) return L('लिखें, बोलें या फ़ोटो खींचें — हिंदी या अंग्रेज़ी में।', 'Type it, say it or photograph it — in Hindi or English.');
  if (askByPhoto) return L('लिखें या फ़ोटो खींचें — हिंदी या अंग्रेज़ी में। बोलकर पूछना जल्द आ रहा है।', 'Type it or photograph it — in Hindi or English. Saying it is coming soon.');
  if (askByVoice) return L('लिखें या बोलें — हिंदी या अंग्रेज़ी में। फ़ोटो खींचना जल्द आ रहा है।', 'Type it or say it — in Hindi or English. Photographing it is coming soon.');
  return L('लिखें — हिंदी या अंग्रेज़ी में। बोलना या फ़ोटो खींचना जल्द आ रहा है।', 'Type it — in Hindi or English. Saying it or photographing it is coming soon.');
}

export const count = (n: number) => n.toLocaleString('en-IN');

export const planOf = (facts: SiteFacts, code: string) => facts.plans.find((p) => p.code === code);
export const starterOf = (facts: SiteFacts) => facts.institute?.plans.find((p) => p.code === 'STARTER');

/** Numbers worth showing, rounded down. A small number says less than none,
 *  so each has a floor below which it is left out. */
const STATS: [keyof PlatformStatsView, number, number, string, string][] = [
  ['students', 100, 50, 'सक्रिय छात्र', 'Active students'],
  ['institutes', 5, 1, 'साझेदार संस्थान', 'Partner institutes'],
  ['exams', 10, 10, 'सरकारी परीक्षाएँ', 'Government exams'],
  ['lessons', 50, 10, 'संरचित पाठ', 'Structured lessons'],
  ['questions', 500, 100, 'अभ्यास प्रश्न', 'Practice questions'],
  ['tests', 10, 5, 'मॉक टेस्ट', 'Mock tests'],
];
export function shownStats(stats: PlatformStatsView | null, hi: boolean): { value: string; label: string }[] {
  return STATS.flatMap(([key, floor, step, labelHi, labelEn]) => {
    const n = stats?.[key] ?? 0;
    return n >= floor ? [{ value: `${count(Math.floor(n / step) * step)}+`, label: hi ? labelHi : labelEn }] : [];
  });
}
