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
 *  is dropped rather than shown empty. */
export function studentNavGroups(menu: StudentMenu, paused: readonly string[]): StudentNavGroup[] {
  const on = (feature?: string) => !feature || !paused.includes(feature);
  const groups: StudentNavGroup[] = [
    {
      key: 'learn',
      labelHi: 'पढ़ाई',
      labelEn: 'Learn',
      items: ([
        { href: '/my-subjects', labelHi: 'मेरे विषय', labelEn: 'My subjects', icon: 'book', feature: 'my_subjects' },
        { href: '/study-plan', labelHi: 'स्टडी प्लान', labelEn: 'Study plan', icon: 'clipboard' },
        { href: '/my-courses', labelHi: 'मेरे कोर्स', labelEn: 'My courses', icon: 'book' },
        { href: '/live-classes', labelHi: 'लाइव क्लासेस', labelEn: 'Live classes', icon: 'video' },
      ] satisfies StudentNavItem[]).filter((it) => on(it.feature)),
    },
    {
      key: 'practice',
      labelHi: 'अभ्यास',
      labelEn: 'Practice',
      items: [
        { href: '/my-quizzes', labelHi: 'मेरे प्रैक्टिस टेस्ट', labelEn: 'My practice tests', icon: 'clipboard' },
        { href: '/revision', labelHi: 'रिवीज़न', labelEn: 'Revision', icon: 'bookmark' },
        { href: '/pyq', labelHi: 'पिछले वर्ष के प्रश्न', labelEn: 'Previous year papers', icon: 'newspaper' },
        ...(menu.tests ? [{ href: '/tests', labelHi: 'टेस्ट', labelEn: 'Tests', icon: 'clipboard' as const }] : []),
      ],
    },
    {
      key: 'ask',
      labelHi: 'पूछें',
      labelEn: 'Ask',
      items: ([
        { href: '/tutor', labelHi: 'RajyaRank AI ट्यूटर', labelEn: 'RajyaRank AI Tutor', icon: 'chat', feature: 'student_tutor' },
        { href: '/doubts', labelHi: 'मेरे सवाल', labelEn: 'My doubts', icon: 'help' },
      ] satisfies StudentNavItem[]).filter((it) => on(it.feature)),
    },
    {
      key: 'updates',
      labelHi: 'अपडेट',
      labelEn: 'Updates',
      items: [
        { href: '/current-affairs', labelHi: 'करंट अफेयर्स', labelEn: 'Current affairs', icon: 'newspaper' },
        { href: '/exam-notices', labelHi: 'परीक्षा सूचनाएँ', labelEn: 'Exam notices', icon: 'newspaper' },
        ...(menu.myBatch ? [{ href: '/my-batch', labelHi: 'मेरा बैच', labelEn: 'My batch', icon: 'users' as const }] : []),
      ],
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** RV-01: the four extra links at the foot of the desktop side menu, below
 *  the grouped sections — never institute-gated or feature-gated, every
 *  student always sees all four. */
export function studentFooterLinks(): StudentNavItem[] {
  return [
    { href: '/account#my-plan', labelHi: 'मेरा प्लान', labelEn: 'My plan', icon: 'user' },
    { href: '/account', labelHi: 'प्रोफ़ाइल व सेटिंग्स', labelEn: 'Profile and settings', icon: 'user' },
    { href: '/support', labelHi: 'सहायता', labelEn: 'Help', icon: 'headphones' },
    { href: '/explore', labelHi: 'सभी सुविधाएँ', labelEn: 'All features', icon: 'grid' },
  ];
}

/** RV-01: the phone bottom bar's five fixed tabs — Home, Learn, Tutor,
 *  Practice, Me. Always five: a page whose own feature is off (e.g. the
 *  tutor) shows its own "coming soon" state rather than the tab
 *  disappearing, so the bar's width never jumps between students. */
export function studentBottomTabs(): StudentBottomTab[] {
  return [
    { key: 'home', href: '/dashboard', labelHi: 'होम', labelEn: 'Home', icon: 'home' },
    { key: 'learn', href: '/my-subjects', labelHi: 'पढ़ाई', labelEn: 'Learn', icon: 'book' },
    { key: 'tutor', href: '/tutor', labelHi: 'ट्यूटर', labelEn: 'Tutor', icon: 'chat' },
    { key: 'practice', href: '/my-quizzes', labelHi: 'अभ्यास', labelEn: 'Practice', icon: 'clipboard' },
    { key: 'me', href: '/account', labelHi: 'मैं', labelEn: 'Me', icon: 'user' },
  ];
}
