import type { ExploreHref } from './explore-items';

export interface FeatureGuide {
  summary: { hi: string; en: string };
  whatYouCanDo: { hi: string[]; en: string[] };
  firstSteps: { hi: string[]; en: string[] };
  goodToKnow?: { hi: string; en: string };
  related?: ExploreHref[];
}

/** Full bilingual guide copy for every student Explore feature, keyed by
 *  its href. `Record<ExploreHref, FeatureGuide>` (not Partial) means a new
 *  card added to GROUPS with no matching entry here fails the build. */
export const FEATURE_GUIDES: Record<ExploreHref, FeatureGuide> = {
  '/my-subjects': {
    summary: { hi: 'आपका अपना सिलेबस, विषय और अध्याय के हिसाब से।', en: 'Your own syllabus, sorted by subject and chapter.' },
    whatYouCanDo: { hi: ['टॉपिक लिखकर या सूची पेस्ट करके जोड़ें।', 'सिलेबस, विषय-सूची या होमवर्क की फ़ोटो से टॉपिक निकलवाएँ।', 'जहाँ RajyaRank पर पाठ है, वहाँ सीधे खोलें।'], en: ['Type topics or paste a list.', 'Get topics from a photo of a syllabus, contents page or homework.', 'Open the RajyaRank lesson where there is one.'] },
    firstSteps: { hi: ['"लिखें" या "फ़ोटो" दबाएँ।', 'सूची जाँचकर सेव करें।', 'स्टडी प्लान में आज के टॉपिक देखें।'], en: ['Press "Type" or "Photo".', 'Check the list and save it.', 'See today’s topics in your study plan.'] },
    goodToKnow: { hi: 'फ़ोटो RajyaRank AI ट्यूटर पढ़ता है, इसलिए 18 साल से कम उम्र में माता-पिता की सहमति चाहिए। लिखने के लिए नहीं।', en: 'RajyaRank AI Tutor reads photos, so under 18 a parent agrees first. Typing doesn’t need that.' },
    related: ['/study-plan', '/my-quizzes'],
  },
  '/study-plan': {
    summary: {
      hi: 'कोई भी परीक्षा चुनें और आपके विषयों से बनी एक दिन-प्रतिदिन पढ़ाई की योजना पाएँ।',
      en: 'Pick any exam and get a day-by-day study plan built from your own subjects.',
    },
    whatYouCanDo: {
      hi: ['रोज़ का पढ़ाई लक्ष्य देखें और पूरा होने पर चिह्नित करें।', 'छूटे हुए दिनों के बाद योजना अपने आप फिर से बन जाती है।', 'कमज़ोर विषयों के आधार पर योजना मैन्युअल रूप से दोबारा बनाएँ।'],
      en: ['See today\u2019s study goal and mark it done.', 'The plan automatically rebuilds itself after missed days.', 'Manually regenerate the plan based on your weak topics.'],
    },
    firstSteps: {
      hi: ['अपना लक्ष्य परीक्षा, राज्य और विषय चुनें।', 'रोज़ का पहला आइटम खोलकर पूरा करें।'],
      en: ['Pick your target exam, state, and subjects.', 'Open today\u2019s first item and complete it.'],
    },
    goodToKnow: { hi: 'एक समय में केवल एक सक्रिय योजना रह सकती है।', en: 'Only one plan can be active at a time.' },
    related: ['/dashboard', '/revision'],
  },
  '/live-classes': {
    summary: { hi: 'अपने संस्थान की शेड्यूल्ड लाइव क्लास में शामिल हों।', en: "Join your institute's scheduled live sessions." },
    whatYouCanDo: {
      hi: ['आने वाली लाइव क्लास की सूची देखें।', 'क्लास शुरू होते ही सीधे शामिल हों।'],
      en: ['See the list of upcoming live classes.', 'Join directly the moment a class goes live.'],
    },
    firstSteps: {
      hi: ['आने वाली क्लास पर क्लिक करें।', 'निर्धारित समय पर वापस आकर शामिल हों।'],
      en: ['Click an upcoming class.', 'Come back at the scheduled time to join.'],
    },
    goodToKnow: { hi: 'केवल आपके संस्थान से जुड़े छात्र ही लाइव क्लास देख सकते हैं।', en: 'Only students affiliated with an institute can see live classes.' },
  },
  '/my-quizzes': {
    summary: { hi: 'अपने नोट्स से खुद के सवाल बनाएँ और तुरंत स्कोर पाएँ।', en: 'Build your own questions from your notes and get scored instantly.' },
    whatYouCanDo: {
      hi: ['नोट्स पेस्ट करें या बल्क में अपलोड करें।', 'अपना खुद का क्विज़ बनाएँ और दें।', 'अपने पिछले क्विज़ का स्कोर देखें।'],
      en: ['Paste notes or upload them in bulk.', 'Build and take your own quiz.', 'Review scores from past quizzes.'],
    },
    firstSteps: {
      hi: ['"नया क्विज़" पर क्लिक करें।', 'अपने नोट्स पेस्ट करें या फ़ाइल अपलोड करें।'],
      en: ['Click "New quiz".', 'Paste your notes or upload a file.'],
    },
    related: ['/my-papers'],
  },
  '/my-papers': {
    summary: {
      hi: 'अपना कोई पिछले वर्ष का PDF पेपर अपलोड करें और उत्तर कुंजी जोड़ने पर तुरंत स्कोर पाएँ।',
      en: 'Upload a previous-year PDF paper and get auto-scored if you add an answer key.',
    },
    whatYouCanDo: {
      hi: ['PDF पेपर अपलोड करें।', 'पेपर के साथ-साथ अपने जवाब भरें।', 'उत्तर कुंजी जोड़कर अपने आप स्कोर पाएँ।'],
      en: ['Upload a PDF paper.', 'Fill in your answers alongside the paper.', 'Add an answer key to get auto-scored.'],
    },
    firstSteps: {
      hi: ['"पेपर अपलोड करें" पर क्लिक करें।', 'अपने जवाब भरना शुरू करें।'],
      en: ['Click "Upload paper".', 'Start filling in your answers.'],
    },
    related: ['/pyq'],
  },
  '/pyq': {
    summary: { hi: 'RajyaRank द्वारा सत्यापित असली परीक्षा पेपरों की लाइब्रेरी।', en: "RajyaRank's own verified library of real past exam papers." },
    whatYouCanDo: {
      hi: ['परीक्षा और वर्ष के अनुसार पेपर खोजें।', 'कोई भी पिछला पेपर खोलकर अभ्यास करें।'],
      en: ['Search papers by exam and year.', 'Open any past paper to practice.'],
    },
    firstSteps: { hi: ['अपनी परीक्षा चुनें, फिर एक वर्ष चुनें।'], en: ['Pick your exam, then pick a year.'] },
    related: ['/my-papers'],
  },
  '/tests': {
    summary: { hi: 'आपके संस्थान द्वारा प्रकाशित मॉक टेस्ट।', en: 'Mock tests published by your institute.' },
    whatYouCanDo: {
      hi: ['उपलब्ध मॉक टेस्ट की सूची देखें।', 'टेस्ट दें और तुरंत परिणाम देखें।'],
      en: ['Browse the list of available mock tests.', 'Take a test and see your result.'],
    },
    firstSteps: { hi: ['कोई टेस्ट चुनें और "शुरू करें" पर क्लिक करें।'], en: ['Pick a test and click "Start".'] },
    goodToKnow: { hi: 'यह केवल किसी संस्थान से जुड़े छात्रों को दिखता है।', en: 'Only visible to institute-affiliated students.' },
  },
  '/revision': {
    summary: { hi: 'आपके कमज़ोर विषय, गलत जवाबों से अपने आप पहचाने जाते हैं।', en: 'Your weak topics, surfaced automatically from wrong answers.' },
    whatYouCanDo: {
      hi: ['किसी भी टेस्ट में हुई अपनी गलतियों की सूची देखें।', '3-दिन और 10-दिन के अंतराल पर दोबारा अभ्यास करें।'],
      en: ['See a list of mistakes you\u2019ve made across any test.', 'Re-practice them at 3-day and 10-day intervals.'],
    },
    firstSteps: { hi: ['सूची में सबसे ऊपर वाले कमज़ोर विषय से शुरू करें।'], en: ['Start with the weak topic at the top of the list.'] },
    related: ['/study-plan'],
  },
  '/dashboard': {
    summary: { hi: 'अध्ययन स्ट्रीक, साप्ताहिक लक्ष्य, और तैयारी स्कोर — एक नज़र में।', en: 'Study streak, weekly goal, and your readiness score, at a glance.' },
    whatYouCanDo: {
      hi: ['अपनी रोज़ाना स्ट्रीक देखें।', 'साप्ताहिक लक्ष्य के मुक़ाबले अपनी प्रगति देखें।', 'परीक्षा-वार तैयारी स्कोर देखें।'],
      en: ['See your daily streak.', 'Track progress against your weekly goal.', 'See your readiness score per exam.'],
    },
    firstSteps: { hi: ['ऊपर की संख्याओं पर नज़र डालें।'], en: ['Scan the top numbers.'] },
    related: ['/study-plan'],
  },
  '/current-affairs': {
    summary: { hi: 'रोज़ाना अपडेट, परीक्षा-केंद्रित।', en: 'Daily updates, written for exam relevance.' },
    whatYouCanDo: { hi: ['आज के अपडेट पढ़ें।', 'पिछले दिनों के अपडेट खोजें।'], en: ['Read today\u2019s updates.', 'Browse past days\u2019 updates.'] },
    firstSteps: { hi: ['आज के अपडेट से शुरू करें।'], en: ['Start with today\u2019s updates.'] },
  },
  '/my-courses': {
    summary: { hi: 'आपके खरीदे या संस्थान से मिले कोर्स।', en: "Courses you've bought or received from your institute." },
    whatYouCanDo: { hi: ['अपने कोर्स की सूची देखें।', 'किसी कोर्स को खोलकर पाठ पढ़ना/देखना शुरू करें।'], en: ['See your list of courses.', 'Open a course to start reading/watching lessons.'] },
    firstSteps: { hi: ['कोई कोर्स खोलें और पहला पाठ शुरू करें।'], en: ['Open a course and start the first lesson.'] },
  },
  '/tutor': {
    summary: { hi: 'RajyaRank AI ट्यूटर से पढ़ाई का कोई भी सवाल पूछें और तुरंत जवाब पाएँ।', en: 'Ask RajyaRank AI Tutor any study question and get an answer right away.' },
    whatYouCanDo: { hi: ['कोई टॉपिक आसान भाषा में समझें।', 'पूछें कि आगे क्या दोहराना है।', 'हिंदी, हिंग्लिश या अंग्रेज़ी में जवाब पाएँ।'], en: ['Get a topic explained in simple words.', 'Ask what to revise next.', 'Get answers in Hindi, Hinglish or English.'] },
    firstSteps: { hi: ['जवाब की भाषा चुनें।', 'अपना सवाल लिखें और "भेजें" दबाएँ।'], en: ['Choose the answer language.', 'Type your question and press "Send".'] },
    goodToKnow: { hi: 'हर दिन सवालों की एक सीमा है, और समय वाले टेस्ट के दौरान ट्यूटर बंद रहता है। AI से गलती हो सकती है, इसलिए ज़रूरी तथ्य जाँच लें।', en: 'There is a daily question limit, and the tutor is off during a timed test. AI can make mistakes, so check important facts.' },
    related: ['/doubts', '/revision'],
  },
  '/doubts': {
    summary: { hi: 'कोई सवाल पूछें और जवाब पाएँ।', en: 'Ask a question and get it answered.' },
    whatYouCanDo: { hi: ['किसी पाठ पर सीधे सवाल पूछें।', 'अपने पिछले सवालों के जवाब देखें।'], en: ['Ask a question directly on a lesson.', 'See answers to your past questions.'] },
    firstSteps: { hi: ['"नया सवाल" पर क्लिक करें।'], en: ['Click "New doubt".'] },
  },
  '/support': {
    summary: { hi: 'सामान्य सवाल और संपर्क विकल्प।', en: 'FAQs and contact options.' },
    whatYouCanDo: { hi: ['सामान्य सवालों के जवाब खोजें।', 'एक सहायता टिकट खोलें।'], en: ['Search answers to common questions.', 'Open a support ticket.'] },
    firstSteps: { hi: ['पहले FAQ देखें, फिर ज़रूरत पड़ने पर टिकट खोलें।'], en: ['Check the FAQs first, then open a ticket if needed.'] },
  },
};
