import { studentMenuShows, type FeatureKey, type StudentMenu, type StudentMenuItemKey } from '@rajyarank/contracts';

export interface FeatureCard { href: string; icon: string; nameHi: string; nameEn: string; descHi: string; descEn: string }
export interface Group { titleHi: string; titleEn: string; items: FeatureCard[] }

/** Shared by the Explore page and the "View all" page, and by
 *  feature-guide.ts for its literal href union (see NavHref there) — moved
 *  out of explore/page.tsx so it has one source of truth instead of two. */
export const GROUPS = [
  {
    titleHi: 'अपनी तैयारी की योजना बनाएँ',
    titleEn: 'Plan your prep',
    items: [
      { href: '/my-subjects', icon: '📚', nameHi: 'मेरे विषय', nameEn: 'My subjects', descHi: 'जो पढ़ना है उसे लिखकर, बोलकर या सिलेबस की फ़ोटो से जोड़ें।', descEn: 'Add what you need to learn by typing, by voice, or from a photo of your syllabus.' },
      { href: '/study-plan', icon: '🗺', nameHi: 'स्टडी प्लान', nameEn: 'Study Plan', descHi: 'कोई भी परीक्षा चुनें — कैटलॉग से या अपना नाम लिखकर — और अपने विषय जोड़कर एक दैनिक योजना बनवाएँ।', descEn: "Pick any exam — from the catalog or type your own — and get a day-by-day plan built from your own topics." },
      { href: '/live-classes', icon: '📹', nameHi: 'लाइव क्लासेस', nameEn: 'Live Classes', descHi: 'अपने कोर्स की लाइव क्लास में शामिल हों।', descEn: 'Join the live classes of your courses.' },
    ],
  },
  {
    titleHi: 'अभ्यास करें और खुद को परखें',
    titleEn: 'Practice & test yourself',
    items: [
      { href: '/my-quizzes', icon: '📝', nameHi: 'मेरे प्रैक्टिस टेस्ट', nameEn: 'My Practice Tests', descHi: 'अपने नोट्स से खुद के सवाल बनाएँ (या थोक में पेस्ट/अपलोड करें) और तुरंत स्कोर पाएँ।', descEn: 'Build your own questions from your notes (paste or upload them in bulk) and get scored instantly.' },
      { href: '/my-papers', icon: '📄', nameHi: 'मेरे पेपर', nameEn: 'My Papers', descHi: 'अपना कोई पिछले वर्ष का PDF पेपर अपलोड करें, जवाब भरें, और उत्तर कुंजी जोड़ने पर तुरंत स्कोर पाएँ।', descEn: "Upload a previous-year PDF paper, fill in your answers alongside it, and get auto-scored if you add an answer key." },
      { href: '/pyq', icon: '🕘', nameHi: 'पिछले वर्ष के प्रश्न', nameEn: 'Previous Year Questions', descHi: 'RajyaRank द्वारा सत्यापित असली परीक्षा पेपर।', descEn: "RajyaRank's own verified library of real past exam papers." },
      { href: '/tests', icon: '✅', nameHi: 'टेस्ट और अभ्यास', nameEn: 'Tests & Practice', descHi: 'आपके संस्थान द्वारा प्रकाशित मॉक टेस्ट (केवल संस्थान से जुड़े छात्रों के लिए)।', descEn: "Mock tests published by your institute (institute-affiliated students only)." },
    ],
  },
  {
    titleHi: 'प्रगति ट्रैक करें',
    titleEn: 'Track progress',
    items: [
      { href: '/revision', icon: '🔁', nameHi: 'रिवीज़न', nameEn: 'Revision', descHi: 'आपके कमज़ोर विषय — गलत जवाबों से अपने आप पता चलते हैं।', descEn: 'Your weak topics, surfaced automatically from wrong answers.' },
      { href: '/dashboard', icon: '📊', nameHi: 'डैशबोर्ड', nameEn: 'Dashboard', descHi: 'अध्ययन स्ट्रीक, साप्ताहिक लक्ष्य, और तैयारी स्कोर।', descEn: 'Study streak, weekly goal, and your readiness score.' },
    ],
  },
  {
    titleHi: 'कंटेंट',
    titleEn: 'Content',
    items: [
      { href: '/current-affairs', icon: '📰', nameHi: 'करंट अफेयर्स', nameEn: 'Current Affairs', descHi: 'रोज़ाना अपडेट, परीक्षा-केंद्रित।', descEn: 'Daily updates, written for exam relevance.' },
      { href: '/my-courses', icon: '📚', nameHi: 'मेरे कोर्स', nameEn: 'My Courses', descHi: 'आपके खरीदे या संस्थान से मिले कोर्स।', descEn: 'Courses you\'ve bought or received from your institute.' },
    ],
  },
  {
    titleHi: 'मदद लें',
    titleEn: 'Get help',
    items: [
      { href: '/tutor', icon: '🤖', nameHi: 'RajyaRank AI ट्यूटर', nameEn: 'RajyaRank AI Tutor', descHi: 'हिंदी, हिंग्लिश या अंग्रेज़ी में सवाल पूछें और तुरंत जवाब पाएँ।', descEn: 'Ask in Hindi, Hinglish or English and get an answer right away.' },
      { href: '/doubts', icon: '❓', nameHi: 'मेरे सवाल', nameEn: 'My Doubts', descHi: 'कोई सवाल पूछें और जवाब पाएँ।', descEn: 'Ask a question and get it answered.' },
      { href: '/support', icon: '🎧', nameHi: 'सहायता और सपोर्ट', nameEn: 'Help & Support', descHi: 'सामान्य सवाल और संपर्क विकल्प।', descEn: 'FAQs and contact options.' },
    ],
  },
] as const satisfies readonly Group[];

/** Literal union of every Explore feature href — lets feature-guide.ts type
 *  its guide map as `Record<ExploreHref, FeatureGuide>` so a new card here
 *  with no matching guide entry fails the build. */
export type ExploreHref = (typeof GROUPS)[number]['items'][number]['href'];

const FEATURE_BY_HREF: Partial<Record<string, FeatureKey>> = { '/tutor': 'student_tutor', '/my-subjects': 'my_subjects' };

/** The menu item each card stands for. My papers is the student's own
 *  practice, so it goes with My practice tests. */
const MENU_KEY_BY_HREF: Partial<Record<string, StudentMenuItemKey>> = {
  '/my-subjects': 'my-subjects', '/study-plan': 'study-plan', '/live-classes': 'live-classes', '/my-courses': 'my-courses',
  '/my-quizzes': 'my-quizzes', '/my-papers': 'my-quizzes', '/pyq': 'pyq', '/tests': 'tests', '/revision': 'revision',
  '/current-affairs': 'current-affairs', '/tutor': 'tutor', '/doubts': 'doubts',
};

/** GROUPS without the cards whose feature is paused for this student, or that
 *  are not in their menu. */
export function visibleGroups(paused: readonly string[], menu: StudentMenu, visibleKeys?: readonly string[]): Group[] {
  const shown = (href: string) => {
    const key = MENU_KEY_BY_HREF[href];
    return !key || studentMenuShows(visibleKeys, key);
  };
  return GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !paused.includes(FEATURE_BY_HREF[i.href] ?? '') && (menu.tests || i.href !== '/tests') && shown(i.href)) })).filter((g) => g.items.length > 0);
}
