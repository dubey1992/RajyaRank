import { z } from 'zod';

/** The one place that says which menu items only an institute's student sees.
 *  RajyaRank itself publishes no tests and has no batches; an institute does.
 *  The websites call this; the app gets the answer from `/auth/me`.
 *  It decides what is shown, never what the API allows. */
export interface StudentMenu {
  tests: boolean;
  myBatch: boolean;
}

/** `orgId` is empty for a student with no institute, or whose institute is suspended. */
export function studentMenu(me: { orgId?: string | null } | null | undefined): StudentMenu {
  const institute = !!me?.orgId;
  return { tests: institute, myBatch: institute };
}

/** Icon identifiers the web and (in spirit) the Android app both know how to
 *  draw — kept as plain strings here so this file stays framework-free; each
 *  renderer owns its own icon set keyed by these names. */
export type StudentIconName =
  | 'home' | 'book' | 'clipboard' | 'bookmark' | 'heart' | 'newspaper'
  | 'help' | 'bell' | 'user' | 'headphones' | 'search' | 'menu'
  | 'video' | 'users' | 'chat' | 'grid';

export interface StudentNavItem {
  href: string;
  labelHi: string;
  labelEn: string;
  icon: StudentIconName;
  /** Hidden entirely while this switch is off, independent of the tests/myBatch rule. */
  feature?: string;
  /** Set on every item the age-group grid (RV-09) can hide. Unset on Home,
   *  Me and Help, which that grid can never touch. */
  key?: StudentMenuItemKey;
}

/** Every menu item RV-09's age-group grid can show or hide. Home, Me and
 *  Help aren't here — they can never be hidden. */
export type StudentMenuItemKey =
  | 'my-subjects' | 'study-plan' | 'my-courses' | 'live-classes'
  | 'my-quizzes' | 'revision' | 'pyq' | 'tests'
  | 'tutor' | 'doubts'
  | 'current-affairs' | 'exam-notices' | 'my-batch'
  | 'my-plan' | 'explore';

export const STUDENT_MENU_ITEM_KEYS: readonly StudentMenuItemKey[] = [
  'my-subjects', 'study-plan', 'my-courses', 'live-classes',
  'my-quizzes', 'revision', 'pyq', 'tests',
  'tutor', 'doubts',
  'current-affairs', 'exam-notices', 'my-batch',
  'my-plan', 'explore',
];

/** Same labels as the items themselves carry in studentNavGroups()/
 *  studentFooterLinks() — kept here too so the admin grid editor and its
 *  live preview don't have to reconstruct those functions' full output. */
export const STUDENT_MENU_ITEM_LABELS: Record<StudentMenuItemKey, { hi: string; en: string }> = {
  'my-subjects': { hi: 'मेरे विषय', en: 'My subjects' },
  'study-plan': { hi: 'स्टडी प्लान', en: 'Study plan' },
  'my-courses': { hi: 'मेरे कोर्स', en: 'My courses' },
  'live-classes': { hi: 'लाइव क्लासेस', en: 'Live classes' },
  'my-quizzes': { hi: 'मेरे प्रैक्टिस टेस्ट', en: 'My practice tests' },
  revision: { hi: 'रिवीज़न', en: 'Revision' },
  pyq: { hi: 'पिछले वर्ष के प्रश्न', en: 'Previous year papers' },
  tests: { hi: 'टेस्ट', en: 'Tests' },
  tutor: { hi: 'RajyaRank AI ट्यूटर', en: 'RajyaRank AI Tutor' },
  doubts: { hi: 'मेरे सवाल', en: 'My doubts' },
  'current-affairs': { hi: 'करंट अफेयर्स', en: 'Current affairs' },
  'exam-notices': { hi: 'परीक्षा सूचनाएँ', en: 'Exam notices' },
  'my-batch': { hi: 'मेरा बैच', en: 'My batch' },
  'my-plan': { hi: 'मेरा प्लान', en: 'My plan' },
  explore: { hi: 'सभी सुविधाएँ', en: 'All features' },
};

export const STUDENT_AGE_GROUP_LABELS: Record<StudentAgeGroup, { hi: string; en: string }> = {
  1: { hi: 'नर्सरी–यूकेजी', en: 'Nursery–UKG' },
  2: { hi: 'कक्षा 1–10', en: 'Classes 1–10' },
  3: { hi: 'कक्षा 11–12', en: 'Classes 11–12' },
  4: { hi: 'स्नातक व सरकारी परीक्षाएँ', en: 'Graduates & government exams' },
};

/** RV-09: RajyaRank's four student age groups, in order — Nursery to UKG,
 *  Classes 1-10, Classes 11-12, Graduates and government exams. A student
 *  with neither a class nor a target exam, or with "COLLEGE" as their class,
 *  lands in group 4; a class 11/12 student who also has a target exam does
 *  too — the exam wins over the class. */
export type StudentAgeGroup = 1 | 2 | 3 | 4;

export function studentAgeGroup(student: {
  classLevel?: string | null;
  targetExamId?: string | null;
  customExamName?: string | null;
}): StudentAgeGroup {
  const classLevel = student.classLevel ?? null;
  const hasExam = !!student.targetExamId || !!student.customExamName;
  if (!classLevel || classLevel === 'COLLEGE') return 4;
  if (classLevel === 'NURSERY' || classLevel === 'LKG' || classLevel === 'UKG') return 1;
  const n = Number(classLevel) || 0;
  if (n === 11 || n === 12) return hasExam ? 4 : 3;
  return 2;
}

/** RV-09's proposed starting grid: which age groups see each item while the
 *  Super Admin hasn't saved one of their own yet. Group 4 (graduates and
 *  government exams) sees everything; group 1 (Nursery-UKG) sees only Learn
 *  and the tutor; groups 2 and 3 (school) see everything except the
 *  government-exam items — exam notices, previous year papers and current
 *  affairs. */
export const STUDENT_MENU_STARTING_GRID: Record<StudentMenuItemKey, readonly StudentAgeGroup[]> = {
  'my-subjects': [1, 2, 3, 4],
  'study-plan': [1, 2, 3, 4],
  'my-courses': [1, 2, 3, 4],
  'live-classes': [1, 2, 3, 4],
  'my-quizzes': [2, 3, 4],
  revision: [2, 3, 4],
  pyq: [4],
  tests: [2, 3, 4],
  tutor: [1, 2, 3, 4],
  doubts: [2, 3, 4],
  'current-affairs': [4],
  'exam-notices': [4],
  'my-batch': [2, 3, 4],
  'my-plan': [2, 3, 4],
  explore: [2, 3, 4],
};

const LEARN_KEYS: readonly StudentMenuItemKey[] = ['my-subjects', 'study-plan', 'my-courses', 'live-classes'];
const PRACTICE_KEYS: readonly StudentMenuItemKey[] = ['my-quizzes', 'revision', 'pyq'];

/** The groups a grid leaves with nothing to learn from: no item of the Learn
 *  section. "My plan" or the notices alone don't count. */
export function studentMenuGroupsWithoutLearning(grid: Record<StudentMenuItemKey, readonly StudentAgeGroup[]>): StudentAgeGroup[] {
  return ([1, 2, 3, 4] as const).filter((g) => !LEARN_KEYS.some((k) => grid[k].includes(g)));
}

/** Whether a student sees an item. No list means the grid is off, or the API
 *  is older than it: everything shows. */
export function studentMenuShows(visibleKeys: readonly string[] | null | undefined, key: StudentMenuItemKey): boolean {
  return !visibleKeys || visibleKeys.includes(key);
}

/** The items a given age group sees under a grid — feeds the admin page's
 *  live preview and `studentNavGroups`/`studentFooterLinks`'s own filtering. */
export function studentMenuVisibleKeys(
  grid: Record<StudentMenuItemKey, readonly StudentAgeGroup[]>,
  group: StudentAgeGroup,
): StudentMenuItemKey[] {
  return STUDENT_MENU_ITEM_KEYS.filter((k) => grid[k].includes(group));
}

const ageGroupSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
/** PUT body for the Super Admin's grid editor — every item key required, each
 *  mapped to the age groups (1-4) that should see it. */
export const updateStudentMenuGridSchema = z.record(
  z.enum(STUDENT_MENU_ITEM_KEYS as [StudentMenuItemKey, ...StudentMenuItemKey[]]),
  z.array(ageGroupSchema).max(4),
);
export type UpdateStudentMenuGrid = z.infer<typeof updateStudentMenuGridSchema>;

export interface StudentMenuGridView {
  grid: Record<StudentMenuItemKey, StudentAgeGroup[]>;
  updatedAt: string | null;
  updatedByName: string | null;
}

export type StudentNavGroupKey = 'learn' | 'practice' | 'ask' | 'updates';

export interface StudentNavGroup {
  key: StudentNavGroupKey;
  labelHi: string;
  labelEn: string;
  items: StudentNavItem[];
}

export type StudentBottomTabKey = 'home' | 'learn' | 'tutor' | 'practice' | 'me';

export interface StudentBottomTab {
  key: StudentBottomTabKey;
  href: string;
  labelHi: string;
  labelEn: string;
  icon: StudentIconName;
}

/** RV-01: the student side menu's four grouped sections — Learn, Practice,
 *  Ask, Updates — built from the same tests/myBatch rule as studentMenu()
 *  plus which features are paused for this student. Shared by the desktop
 *  side menu and the phone bottom bar's own sub-navigation; the Android app
 *  follows the same rule natively (see apps/mobile's student_menu.dart) since
 *  it can't import TypeScript. A group with no items left (every item paused)
 *  is dropped rather than shown empty. `visibleKeys` is RV-09's age-group
 *  grid result — omit it (or pass null) to show every item, which is what
 *  happens while the `student_menu_groups` switch is off. */
export function studentNavGroups(
  menu: StudentMenu,
  paused: readonly string[],
  visibleKeys?: readonly string[] | null,
): StudentNavGroup[] {
  const on = (feature?: string) => !feature || !paused.includes(feature);
  const shown = (key?: StudentMenuItemKey) => !key || studentMenuShows(visibleKeys, key);
  const keep = (it: StudentNavItem) => on(it.feature) && shown(it.key);
  const groups: StudentNavGroup[] = [
    {
      key: 'learn',
      labelHi: 'पढ़ाई',
      labelEn: 'Learn',
      items: ([
        { href: '/my-subjects', labelHi: 'मेरे विषय', labelEn: 'My subjects', icon: 'book', feature: 'my_subjects', key: 'my-subjects' },
        { href: '/study-plan', labelHi: 'स्टडी प्लान', labelEn: 'Study plan', icon: 'clipboard', key: 'study-plan' },
        { href: '/my-courses', labelHi: 'मेरे कोर्स', labelEn: 'My courses', icon: 'book', key: 'my-courses' },
        { href: '/live-classes', labelHi: 'लाइव क्लासेस', labelEn: 'Live classes', icon: 'video', key: 'live-classes' },
      ] satisfies StudentNavItem[]).filter(keep),
    },
    {
      key: 'practice',
      labelHi: 'अभ्यास',
      labelEn: 'Practice',
      items: ([
        { href: '/my-quizzes', labelHi: 'मेरे प्रैक्टिस टेस्ट', labelEn: 'My practice tests', icon: 'clipboard', key: 'my-quizzes' },
        { href: '/revision', labelHi: 'रिवीज़न', labelEn: 'Revision', icon: 'bookmark', key: 'revision' },
        { href: '/pyq', labelHi: 'पिछले वर्ष के प्रश्न', labelEn: 'Previous year papers', icon: 'newspaper', key: 'pyq' },
        ...(menu.tests ? [{ href: '/tests', labelHi: 'टेस्ट', labelEn: 'Tests', icon: 'clipboard' as const, key: 'tests' as const }] : []),
      ] satisfies StudentNavItem[]).filter(keep),
    },
    {
      key: 'ask',
      labelHi: 'पूछें',
      labelEn: 'Ask',
      items: ([
        { href: '/tutor', labelHi: 'RajyaRank AI ट्यूटर', labelEn: 'RajyaRank AI Tutor', icon: 'chat', feature: 'student_tutor', key: 'tutor' },
        { href: '/doubts', labelHi: 'मेरे सवाल', labelEn: 'My doubts', icon: 'help', key: 'doubts' },
      ] satisfies StudentNavItem[]).filter(keep),
    },
    {
      key: 'updates',
      labelHi: 'अपडेट',
      labelEn: 'Updates',
      items: ([
        { href: '/current-affairs', labelHi: 'करंट अफेयर्स', labelEn: 'Current affairs', icon: 'newspaper', key: 'current-affairs' },
        { href: '/exam-notices', labelHi: 'परीक्षा सूचनाएँ', labelEn: 'Exam notices', icon: 'newspaper', key: 'exam-notices' },
        ...(menu.myBatch ? [{ href: '/my-batch', labelHi: 'मेरा बैच', labelEn: 'My batch', icon: 'users' as const, key: 'my-batch' as const }] : []),
      ] satisfies StudentNavItem[]).filter(keep),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** RV-01: the four extra links at the foot of the desktop side menu, below
 *  the grouped sections — never institute-gated or feature-gated. "Profile
 *  and settings" (Me) and "Help" can never be hidden by RV-09's age-group
 *  grid; "My plan" and "All features" can. */
export function studentFooterLinks(visibleKeys?: readonly string[] | null): StudentNavItem[] {
  const shown = (key: StudentMenuItemKey) => studentMenuShows(visibleKeys, key);
  return [
    ...(shown('my-plan') ? [{ href: '/account#my-plan', labelHi: 'मेरा प्लान', labelEn: 'My plan', icon: 'user' as const, key: 'my-plan' as const }] : []),
    { href: '/account', labelHi: 'प्रोफ़ाइल व सेटिंग्स', labelEn: 'Profile and settings', icon: 'user' },
    { href: '/support', labelHi: 'सहायता', labelEn: 'Help', icon: 'headphones' },
    ...(shown('explore') ? [{ href: '/explore', labelHi: 'सभी सुविधाएँ', labelEn: 'All features', icon: 'grid' as const, key: 'explore' as const }] : []),
  ];
}

/** RV-01: the phone bottom bar's tabs — Home, Learn, Tutor, Practice, Me. A
 *  page whose own feature is off (e.g. the tutor) shows its own "coming soon"
 *  state and keeps its tab. RV-09's age-group grid does remove a tab, when it
 *  leaves nothing behind it for this student. */
export function studentBottomTabs(menu: StudentMenu, visibleKeys?: readonly string[] | null): StudentBottomTab[] {
  const shown = (key: StudentMenuItemKey) => studentMenuShows(visibleKeys, key);
  const hidden: Partial<Record<StudentBottomTabKey, boolean>> = {
    learn: !LEARN_KEYS.some(shown),
    tutor: !shown('tutor'),
    practice: !PRACTICE_KEYS.some(shown) && !(menu.tests && shown('tests')),
  };
  const tabs: StudentBottomTab[] = [
    { key: 'home', href: '/dashboard', labelHi: 'होम', labelEn: 'Home', icon: 'home' },
    { key: 'learn', href: '/learn', labelHi: 'पढ़ाई', labelEn: 'Learn', icon: 'book' },
    { key: 'tutor', href: '/tutor', labelHi: 'ट्यूटर', labelEn: 'Tutor', icon: 'chat' },
    { key: 'practice', href: '/practice', labelHi: 'अभ्यास', labelEn: 'Practice', icon: 'clipboard' },
    { key: 'me', href: '/account', labelHi: 'मैं', labelEn: 'Me', icon: 'user' },
  ];
  return tabs.filter((t) => !hidden[t.key]);
}
