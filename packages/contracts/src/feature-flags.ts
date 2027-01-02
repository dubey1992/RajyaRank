import { z } from 'zod';

export const FEATURE_KEYS = [
  'student_tutor',
  'staff_assistant',
  'self_learning',
  'public_syllabus',
  'tutor_eligibility',
  'expert_doubts',
  'parent_summary',
  'ai_question_drafts',
  'ai_credit_top_ups',
  'tutor_parent_consent',
  'institute_parent_consent',
  'parent_pays',
  'ai_activity_log',
  'tutor_off_help',
  'tutor_spend_guard',
  'tutor_health_check',
  'sign_in_options',
  'phone_codes',
  'suspended_student_access',
  'simple_start',
  'my_subjects',
  'voice_typing',
  'tutor_check_this',
  'official_lookups',
  'tutor_syllabus',
  'tutor_photos',
  'tutor_voice',
  'tutor_read_aloud',
  'topic_sessions',
  'one_student_plan',
  'fair_limits',
  'parent_link',
  'any_exam',
  'tutor_answer_check',
  'tutor_quotes_material',
  'tutor_confidence',
  'tutor_feedback',
  'perf_metrics',
  'tutor_draft_retry',
  'offline_indicator',
  'ai_tests',
  'ai_test_question_bank',
  'adaptive_mastery',
  'tutor_prompt_cache',
  'shared_topic_lessons',
  'shared_ai_syllabus',
  'ai_paper_reading',
  'written_answer_marking',
  'ai_revision_notes',
  'ai_current_affairs_drafts',
  'ai_exam_notices',
  'daily_coach',
  'student_menu_groups',
  'super_admin_oversight',
  'shared_course_changes',
  'live_class_audience',
  'family_plan',
  'ai_credit_notices',
  'ai_credit_auto_top_up',
  'ai_credit_person_limits',
  'student_sign_up_approval',
] as const;
export const featureKeySchema = z.enum(FEATURE_KEYS);
export type FeatureKey = z.infer<typeof featureKeySchema>;

export interface FeatureDefinition {
  nameHi: string;
  nameEn: string;
  /** What stops when the switch is off, in the Super Admin's words. */
  descHi: string;
  descEn: string;
  /** Used until someone saves the switch. True only for features that were
   *  already live when switches arrived; every new feature starts false. */
  defaultOn: boolean;
  /** Whether it can be limited to chosen institutes / a percent of students. */
  orgs: boolean;
  percent: boolean;
}

export const FEATURES: Record<FeatureKey, FeatureDefinition> = {
  perf_metrics: {
    nameHi: 'परफ़ॉर्मेंस मेट्रिक्स (OL-10)', nameEn: 'Performance metrics (OL-10)',
    descHi: 'साइन-अप का समय, ट्यूटर के पहले जवाब का समय और स्क्रीन-वार त्रुटियाँ रिकॉर्ड होना बंद हो जाएँगी, और डैशबोर्ड पर यह कार्ड दिखना बंद हो जाएगा। कोई मौजूदा सुविधा प्रभावित नहीं होती।',
    descEn: 'Stops recording sign-up time, time to the tutor’s first reply and screen-wise errors, and hides that card on the admin dashboard. No existing feature is affected.',
    defaultOn: false, orgs: false, percent: false,
  },
  offline_indicator: {
    nameHi: '"आप ऑफ़लाइन हैं" सूचना (OL-10)', nameEn: '"You\'re offline" notice (OL-10)',
    descHi: 'जब डिवाइस का इंटरनेट चला जाए, छात्र की स्क्रीन पर ऊपर एक सूचना नहीं दिखेगी — जैसा आज है।',
    descEn: 'When a student\'s device loses its internet connection, a notice stops showing at the top of their screen — as today.',
    defaultOn: false, orgs: false, percent: true,
  },
  one_student_plan: {
    nameHi: 'एक ही छात्र प्लान', nameEn: 'One student plan',
    descHi: 'Pro और Plus परीक्षा प्लान फिर से बिकेंगे, और सेल्फ़-लर्निंग प्लान पहले की तरह ऑटोपे से चलेंगे। जो भुगतान हो चुका है, वह चलता रहेगा।',
    descEn: 'Pro and Plus exam plans are sold again, and self-learning plans go back to autopay only. Anything already paid for keeps working.',
    defaultOn: false, orgs: false, percent: false,
  },
  // No limits: a child-safety rule works the same for every child.
  any_exam: {
    nameHi: 'किसी भी परीक्षा की तैयारी', nameEn: 'Study for any exam',
    descHi: '"मेरी परीक्षा" पेज बंद हो जाएगा, जहाँ छात्र अपनी परीक्षा का सिलेबस पाते हैं और परीक्षा की तारीख तक का प्लान बनाते हैं। सेव किए टॉपिक और प्लान बने रहेंगे। "मेरे विषय" और "ट्यूटर: सिलेबस और स्टडी प्लान" चालू होने चाहिए।',
    descEn: 'The “My exam” page closes, where students get the syllabus for their exam and a plan up to its date. Saved topics and plans stay. Needs “My subjects” and “Tutor: syllabus and study plan”.',
    defaultOn: false, orgs: true, percent: true,
  },
  parent_link: {
    nameHi: 'अभिभावक का लिंक और प्रगति पेज', nameEn: 'Parent link and progress page',
    descHi: 'बच्चा अभिभावक को लिंक नहीं भेज सकेगा, "अभिभावक का इंतज़ार" स्क्रीन और अभिभावक का प्रगति पेज बंद हो जाएँगे, और प्लेसमेंट टेस्ट फिर सहमति माँगेगा। ईमेल का कोड बच्चे की स्क्रीन पर भरना पहले जैसा चलेगा। पहले से दी गई सहमति मान्य रहेगी।',
    descEn: 'Children can’t share a consent link, the “Waiting for your parent” screen and the parent’s progress page close, and the placement test needs consent again. Typing the emailed code on the child’s screen works as before. Consent already given still counts.',
    defaultOn: false, orgs: false, percent: false,
  },
  fair_limits: {
    nameHi: 'साफ़ और उचित सीमाएँ', nameEn: 'Fair, clear limits',
    descHi: 'पहले वाली सीमाएँ लौट आएँगी: मुफ़्त छात्र को रोज़ 5 सवाल, और हर छात्र को फ़ोटो, आधिकारिक खोज और नए सिलेबस एक जैसे। चालू होने पर हर प्लान की अपनी सीमाएँ लगती हैं (Platform → छात्र प्लान में बदलें), छात्र को दिखता है कि कितना बचा है और कब फिर मिलेगा, और "एक विषय" वाला प्लान उस विषय के RajyaRank पाठ और टेस्ट भी खोलता है। मुफ़्त सीमा बढ़ने से AI का खर्च भी बढ़ेगा।',
    descEn: 'Goes back to the earlier limits: 5 questions a day on Free, and the same photos, official look-ups and new syllabuses for everyone. When on, each plan has its own limits (change them in Platform → Student Plans), students see what is left and when it comes back, and a one-subject plan also opens RajyaRank’s lessons and tests for that subject. The higher Free limit costs more in AI.',
    defaultOn: false, orgs: false, percent: false,
  },
  student_tutor: {
    nameHi: 'RajyaRank AI ट्यूटर', nameEn: 'RajyaRank AI Tutor',
    descHi: 'छात्र ट्यूटर से सवाल नहीं पूछ सकेंगे। संकट वाले संदेशों पर मदद का जवाब फिर भी मिलेगा।',
    descEn: 'Students can’t ask the tutor questions. Messages about self-harm still get the help reply.',
    defaultOn: true, orgs: true, percent: true,
  },
  staff_assistant: {
    nameHi: 'स्टाफ़ AI सहायक', nameEn: 'Staff AI assistant',
    descHi: 'स्टाफ़ AI से संदेश या प्रश्न ड्राफ्ट नहीं करा सकेगा।',
    descEn: 'Staff can’t draft messages or questions with AI.',
    defaultOn: true, orgs: true, percent: false,
  },
  self_learning: {
    nameHi: 'सेल्फ़-लर्निंग', nameEn: 'Self-learning',
    descHi: 'प्लेसमेंट टेस्ट, सीखने का रास्ता और नए सेल्फ़-लर्निंग प्लान रुकेंगे। नए छात्र सीधे परीक्षा चुनने वाले पेज पर जाएँगे।',
    descEn: 'Stops the placement test, learning path and new self-learning plans. New students go straight to choosing an exam.',
    defaultOn: true, orgs: true, percent: true,
  },
  public_syllabus: {
    nameHi: 'सार्वजनिक सिलेबस पेज', nameEn: 'Public syllabus pages',
    descHi: 'सिलेबस पेज पर "अभी रुका है" दिखेगा। Google को बताया जाता है कि यह अस्थायी है।',
    descEn: 'Syllabus pages show a paused message. Google is told this is temporary.',
    defaultOn: true, orgs: false, percent: false,
  },
  tutor_eligibility: {
    nameHi: 'ट्यूटर में पात्रता जाँच', nameEn: 'Eligibility check in the tutor',
    descHi: 'ट्यूटर "क्या मैं योग्य हूँ?" नहीं जाँचेगा। बाकी ट्यूटर चलता रहेगा।',
    descEn: 'The tutor stops checking “Am I eligible?”. The rest of the tutor keeps working.',
    defaultOn: true, orgs: true, percent: true,
  },
  expert_doubts: {
    nameHi: 'RajyaRank विशेषज्ञ से सवाल', nameEn: 'RajyaRank expert doubts',
    descHi: 'स्वतंत्र छात्र नए सवाल नहीं भेज सकेंगे। पुराने सवाल और जवाब दिखते रहेंगे, और संस्थान के सवालों पर असर नहीं होगा।',
    descEn: 'Independent students can’t send new doubts. Old ones stay visible, and institute doubts aren’t affected.',
    defaultOn: true, orgs: false, percent: true,
  },
  parent_summary: {
    nameHi: 'अभिभावक साप्ताहिक सारांश', nameEn: 'Parent weekly summary',
    descHi: 'रविवार का सारांश ईमेल नहीं जाएगा। रुके हुए हफ़्ते का सारांश बाद में नहीं भेजा जाता।',
    descEn: 'The Sunday summary isn’t sent. A week missed while paused isn’t sent later.',
    defaultOn: true, orgs: false, percent: false,
  },
  ai_question_drafts: {
    nameHi: 'AI प्रश्न ड्राफ्ट', nameEn: 'AI question drafts',
    descHi: 'स्टाफ़ AI से नए प्रश्न ड्राफ्ट नहीं करा सकेगा। पहले बने ड्राफ्ट समीक्षा में रहेंगे।',
    descEn: 'Staff can’t draft new questions with AI. Existing drafts stay in review.',
    defaultOn: true, orgs: true, percent: false,
  },
  ai_credit_top_ups: {
    nameHi: 'AI क्रेडिट टॉप-अप', nameEn: 'AI credit top-ups',
    descHi: 'संस्थान नया क्रेडिट पैक नहीं खरीद सकेंगे। शुरू हो चुके भुगतान पूरे होंगे और क्रेडिट जुड़ेंगे।',
    descEn: 'Institutes can’t buy new credit packs. Payments already started still finish and add credits.',
    defaultOn: true, orgs: true, percent: false,
  },
  // No institute or percent limit: a child-safety rule applies to every child.
  tutor_parent_consent: {
    nameHi: 'ट्यूटर से पहले अभिभावक की सहमति', nameEn: 'Parent consent before the tutor',
    descHi: '18 साल से कम उम्र के छात्र अभिभावक की सहमति के बिना भी RajyaRank AI ट्यूटर इस्तेमाल कर सकेंगे।',
    descEn: 'Students under 18 can use RajyaRank AI Tutor without a parent’s consent.',
    defaultOn: false, orgs: false, percent: false,
  },
  institute_parent_consent: {
    nameHi: 'संस्थान अभिभावक की सहमति दर्ज करे', nameEn: 'Institutes record parent consent',
    descHi: 'संस्थान प्रमुख नई सहमति दर्ज नहीं कर सकेंगे। पहले से दर्ज सहमति मान्य रहेगी।',
    descEn: 'Academic Heads can’t record new consent. Consent already recorded still counts.',
    defaultOn: false, orgs: true, percent: false,
  },
  // No limits either: whether a child may pay can't depend on the institute.
  parent_pays: {
    nameHi: '18 से कम उम्र के लिए अभिभावक भुगतान करें', nameEn: 'Parents pay for under-18s',
    descHi: '18 साल से कम उम्र के छात्र खुद भुगतान कर सकेंगे। अभिभावक को पहले भेजे गए लिंक चलते रहेंगे।',
    descEn: 'Students under 18 can pay for themselves. Links already sent to parents keep working.',
    defaultOn: false, orgs: false, percent: false,
  },
  ai_activity_log: {
    nameHi: 'AI क्रेडिट गतिविधि लॉग', nameEn: 'AI credit activity log',
    descHi: 'संस्थान प्रमुख को AI क्रेडिट पेज पर "गतिविधि लॉग" टैब नहीं दिखेगा। उपयोग फिर भी दर्ज होता रहेगा।',
    descEn: 'Academic Heads don’t see the Activity log tab on the AI Credits page. Use is still recorded.',
    defaultOn: false, orgs: true, percent: false,
  },
  tutor_off_help: {
    nameHi: 'ट्यूटर बंद होने पर मदद', nameEn: 'Help when the tutor is off',
    descHi: 'ट्यूटर न चले तो छात्रों को केवल छोटा संदेश दिखेगा, कारण और आगे क्या करें यह नहीं।',
    descEn: 'When the tutor can’t answer, students see only a short message, not the reason and what else they can do.',
    defaultOn: false, orgs: true, percent: true,
  },
  // One budget for the whole platform, so no institute or percent limit.
  tutor_spend_guard: {
    nameHi: 'AI पर रोज़ की खर्च सीमा', nameEn: 'Daily AI spending guard',
    descHi: 'AI पर रोज़ के खर्च की कोई सीमा नहीं रहेगी और खर्च के ईमेल नहीं जाएँगे। खर्च फिर भी गिना जाएगा।',
    descEn: 'There is no daily limit on AI spending, and no spending emails. Spending is still counted.',
    defaultOn: false, orgs: false, percent: false,
  },
  tutor_health_check: {
    nameHi: 'ट्यूटर की नियमित जाँच', nameEn: 'Tutor health check',
    descHi: 'हर 15 मिनट की जाँच रुकेगी, और ट्यूटर बंद होने पर ईमेल नहीं आएगा।',
    descEn: 'Stops the test question sent every 15 minutes, so no email is sent when the tutor stops working.',
    defaultOn: false, orgs: false, percent: false,
  },
  // No limits on these: nobody has an institute or an id before signing in.
  sign_in_options: {
    nameHi: 'साइन-इन के सभी तरीके', nameEn: 'More ways to sign in',
    descHi: 'वेबसाइट पर सिर्फ़ ईमेल और पासवर्ड से साइन-इन दिखेगा। ईमेल कोड, दूसरे देशों के नंबर और अभिभावक के ईमेल से बच्चे का खाता बंद रहेंगे। अभिभावक के ईमेल से बने खाते साइन-इन नहीं कर पाएँगे।',
    descEn: 'The website shows only email and password. Email codes, numbers from other countries and child accounts on a parent’s email stop. Children who signed up with a parent’s email can’t sign in.',
    defaultOn: false, orgs: false, percent: false,
  },
  phone_codes: {
    nameHi: 'फ़ोन कोड पहुँच रहे हैं', nameEn: 'Phone codes are arriving',
    descHi: 'SMS न पहुँच रहे हों तो इसे बंद करें। साइन-इन पेज बताएगा कि फ़ोन कोड देर से आ सकते हैं और ईमेल कोड पहले दिखाएगा। "साइन-इन के सभी तरीके" चालू होना चाहिए।',
    descEn: 'Turn off when SMS isn’t arriving. The sign-in page warns that phone codes may not come and puts email codes first. Needs “More ways to sign in”.',
    defaultOn: true, orgs: false, percent: false,
  },
  suspended_student_access: {
    nameHi: 'निलंबित संस्थान के छात्र पढ़ सकें', nameEn: 'Students of suspended institutes can learn',
    descHi: 'संस्थान निलंबित होने पर उसके छात्र साइन-इन नहीं कर पाएँगे। स्टाफ़ हर हाल में बाहर रहता है।',
    descEn: 'When an institute is suspended, its students can’t sign in. Its staff are always kept out.',
    defaultOn: false, orgs: false, percent: false,
  },
  simple_start: {
    nameHi: 'आसान शुरुआत और सभी कक्षाएँ', nameEn: 'Simple start, every class open',
    descHi: 'नए छात्रों को पुराना शुरुआती पेज दिखेगा, जहाँ केवल तैयार कक्षाएँ चुनी जा सकती हैं। जिन छात्रों ने जन्मतिथि नहीं दी, उनसे ट्यूटर से पहले नहीं पूछी जाएगी।',
    descEn: 'New students see the old start page, where only ready classes can be picked. Students who gave no date of birth aren’t asked for it before the tutor.',
    defaultOn: false, orgs: true, percent: true,
  },
  my_subjects: {
    nameHi: 'मेरे विषय', nameEn: 'My subjects',
    descHi: '"मेरे विषय" पेज और सिलेबस की फ़ोटो पढ़ना बंद रहेगा। मुफ़्त में केवल 3 टॉपिक जोड़े जा सकेंगे। पहले से जोड़े गए टॉपिक सुरक्षित रहेंगे।',
    descEn: 'Hides the My subjects page and stops reading syllabus photos. Only 3 topics can be added free. Topics already added are kept.',
    defaultOn: false, orgs: true, percent: true,
  },
  // Apart from my_subjects because of where the sound goes: the browser or
  // phone may send it to its own maker, which the owner has to accept first.
  voice_typing: {
    nameHi: 'बोलकर लिखें', nameEn: 'Voice typing',
    descHi: '"मेरे विषय" में बोलने का बटन नहीं दिखेगा। चालू होने पर ब्राउज़र या फ़ोन आवाज़ को लिखने के लिए अपनी कंपनी (जैसे Google या Apple) को भेज सकता है। RajyaRank आवाज़ नहीं रखता।',
    descEn: 'Hides the Say button on My subjects. When on, the browser or phone may send the sound to its maker, such as Google or Apple, to turn it into text. RajyaRank doesn’t keep it.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_check_this: {
    nameHi: 'ट्यूटर: "इसे जाँचें"', nameEn: 'Tutor: “Check this”',
    descHi: 'गणित और विज्ञान के सवालों को ज़्यादा सटीक मॉडल से जँचवाने का विकल्प नहीं दिखेगा। हर छात्र दिन में 3 सवाल जँचवा सकता है। एक जाँच सामान्य सवाल से लगभग 20 गुना महँगी है।',
    descEn: 'Hides the option to have a maths or science question checked by the more accurate model. Each student gets 3 checks a day. A check costs about 20 times a normal question.',
    defaultOn: false, orgs: true, percent: true,
  },
  official_lookups: {
    nameHi: 'ट्यूटर: आधिकारिक साइट से जानकारी', nameEn: 'Tutor: official look-ups',
    descHi: 'ट्यूटर परीक्षा की तारीख, फ़ीस, पद और पात्रता केवल RajyaRank के नोटिस से बताएगा। चालू होने पर वह नीचे दी गई आधिकारिक साइटें भी पढ़ता है और स्रोत का लिंक देता है। हर खोज का खर्च लगभग $0.01 है।',
    descEn: 'The tutor takes exam dates, fees, vacancies and eligibility only from RajyaRank’s notices. When on, it also reads the official sites listed on this page and links its source. Each search costs about $0.01.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_syllabus: {
    nameHi: 'ट्यूटर: सिलेबस और स्टडी प्लान', nameEn: 'Tutor: syllabus and study plan',
    descHi: 'ट्यूटर किसी परीक्षा या कक्षा का सिलेबस नहीं बनाएगा, न ही लक्ष्य या तय तारीख तक का प्लान। चालू होने पर छात्र पहले देखता है, फिर खुद सेव करता है। "मेरे विषय" चालू होना चाहिए। हर नए सिलेबस पर लगभग $0.12 खर्च, हर छात्र के लिए दिन में 3।',
    descEn: 'The tutor stops drafting syllabuses, setting goals and making plans up to a date. When on, the student sees each one first and saves it themselves. Needs “My subjects”. A new syllabus costs about $0.12, up to 3 a day for each student.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_photos: {
    nameHi: 'ट्यूटर: फ़ोटो से पूछें', nameEn: 'Tutor: ask with a photo',
    descHi: 'ट्यूटर में फ़ोटो का बटन नहीं दिखेगा। चालू होने पर छात्र सवाल या पन्ने की फ़ोटो भेज सकते हैं। फ़ोटो 30 दिन बाद अपने आप हटती है, और छात्र उसे पहले भी हटा सकते हैं। स्विच बंद करने पर भी हटाना चलता रहता है।',
    descEn: 'Hides the photo button in the tutor. When on, students can send a photo of a question or page. Photos are deleted after 30 days, or sooner by the student. Deleting carries on while this is off.',
    defaultOn: false, orgs: true, percent: true,
  },
  // Apart from voice_typing, which was already on when this was built.
  tutor_voice: {
    nameHi: 'ट्यूटर: बोलकर पूछें', nameEn: 'Tutor: ask by speaking',
    descHi: 'ट्यूटर में "बोलें" बटन नहीं दिखेगा। चालू होने पर ब्राउज़र आवाज़ को लिखने के लिए अपनी कंपनी (जैसे Google या Apple) को भेज सकता है, बच्चों की आवाज़ भी। RajyaRank आवाज़ नहीं रखता।',
    descEn: 'Hides the Speak button in the tutor. When on, the browser may send the sound, including a child’s voice, to its maker, such as Google or Apple, to turn it into text. RajyaRank doesn’t keep it.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_read_aloud: {
    nameHi: 'ट्यूटर: जवाब सुनें', nameEn: 'Tutor: read it to me',
    descHi: 'ट्यूटर के जवाब के नीचे "सुनाएँ" बटन नहीं दिखेगा। आवाज़ छात्र के अपने फ़ोन या कंप्यूटर की होती है, इसलिए इसका कोई खर्च नहीं है।',
    descEn: 'Hides the “Read it to me” button under the tutor’s answers. The voice is the student’s own phone or computer, so it costs nothing.',
    defaultOn: false, orgs: true, percent: true,
  },
  topic_sessions: {
    nameHi: 'टॉपिक सेशन: सीखें, उदाहरण, अभ्यास, जाँच', nameEn: 'Topic sessions: learn, examples, practice, check',
    descHi: 'टॉपिक खोलने पर पहले की तरह ट्यूटर की चैट खुलेगी। चालू होने पर ट्यूटर टॉपिक समझाता है, उदाहरण देता है, अभ्यास कराता है और जाँच करता है। हर टॉपिक पर ट्यूटर के 2 सवाल लगते हैं।',
    descEn: 'Opening a topic starts a tutor chat, as before. When on, the tutor explains the topic, gives examples, sets practice and checks it. Each topic uses 2 of the student’s tutor questions.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_answer_check: {
    nameHi: 'ट्यूटर: सवाल दिखाने से पहले दोबारा जाँच', nameEn: 'Tutor: check a question before it is shown',
    descHi: 'ट्यूटर और AI टेस्ट मेकर का बनाया हर अभ्यास, जाँच और टेस्ट का सवाल बिना दोबारा जाँचे दिखेगा, जैसा पहले होता था। चालू होने पर एक दूसरा, ज़्यादा सटीक मॉडल हर सवाल खुद हल करके देखता है; जो सवाल सही नहीं लगता वह हटा दिया जाता है और उसकी जगह नया बनाया जाता है।',
    descEn: 'Every practice, check and AI-test-maker question is shown without a second look, as before. When on, a second, more accurate model solves each one itself; a question it can’t confirm is dropped and a fresh one is made instead.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_quotes_material: {
    nameHi: 'ट्यूटर: फ़ोटो से उद्धरण', nameEn: 'Tutor: quotes the photo',
    descHi: 'ट्यूटर फ़ोटो के तथ्य या पंक्ति को अपने शब्दों में बदलकर बताता है, जैसा पहले होता था। चालू होने पर जवाब में फ़ोटो से लिया गया तथ्य, नियम या पंक्ति ज्यों का त्यों उद्धृत होगा और बताया जाएगा कि यह फ़ोटो से है।',
    descEn: 'The tutor states a fact or line from the photo in its own words, as before. When on, an answer that uses a fact, rule or line from the photo quotes it exactly and says it’s from the photo.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_confidence: {
    nameHi: 'ट्यूटर: भरोसा न हो तो बताए', nameEn: 'Tutor: says when it isn’t sure',
    descHi: 'ट्यूटर अनिश्चित होने पर भी जवाब देता रहता है, जैसा पहले होता था। चालू होने पर भरोसा न होने पर यह साफ़ कहेगा और किताब देखने या RajyaRank विशेषज्ञ से पूछने का सुझाव देगा, अंदाज़ा लगाने के बजाय।',
    descEn: 'The tutor keeps answering even when it isn’t sure, as before. When on, it says plainly when it isn’t confident and suggests checking the textbook or asking a RajyaRank expert, instead of guessing.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_feedback: {
    nameHi: '"यह ग़लत लगा" और साप्ताहिक समीक्षा', nameEn: '"This looks wrong" and weekly review',
    descHi: 'ट्यूटर के हर जवाब पर "यह ग़लत लगा" बटन नहीं दिखेगा। चालू होने पर छात्र किसी जवाब को गलत बता सकते हैं; रिपोर्ट एक Super Admin की साप्ताहिक समीक्षा सूची में जाती हैं, जहाँ ठीक किए मामलों को AI टेस्ट सेट में जोड़ा जा सकता है।',
    descEn: 'The "This looks wrong" button on a tutor answer disappears. When on, students can flag an answer as wrong; reports go to a Super Admin\u2019s weekly review list, where fixed cases can be added to the AI test set.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_draft_retry: {
    nameHi: 'ड्राफ़्ट सेव और फिर से भेजना (OL-10)', nameEn: 'Draft save and retry (OL-10)',
    descHi: 'जब भेजना नाकाम हो, सवाल इस डिवाइस पर ड्राफ़्ट की तरह सेव नहीं होगा और इंटरनेट लौटने पर अपने आप फिर नहीं भेजा जाएगा — छात्र को खुद फिर से भेजना होगा, जैसा आज है।',
    descEn: 'When a send fails, the question stops being saved as a draft on this device and stops auto-retrying once the network returns — the student must send it again themselves, as today.',
    defaultOn: false, orgs: false, percent: true,
  },
  ai_tests: {
    nameHi: 'AI टेस्ट मेकर (AU-01)', nameEn: 'AI test maker (AU-01)',
    descHi: '"मेरे टेस्ट" में "टेस्ट बनाएँ" नहीं दिखेगा। पहले बनाए गए टेस्ट खुलते रहेंगे और लिए जा सकेंगे।',
    descEn: '"Make a test" disappears from My tests. Tests already made still open and can be taken.',
    defaultOn: false, orgs: true, percent: true,
  },
  ai_test_question_bank: {
    nameHi: 'साझा सवाल भंडार (AU-03)', nameEn: 'Shared question bank (AU-03)',
    descHi: 'AI टेस्ट मेकर हर सवाल नया बनाएगा, जैसा पहले होता था। चालू होने पर, जाँचे गए सवाल हर टॉपिक के लिए भंडार में रखे और दोबारा इस्तेमाल किए जाते हैं — टेस्ट जल्दी बनते हैं और लागत कम होती है। किसी संस्थान के विद्यार्थी के सवाल कभी भंडार में नहीं जुड़ते।',
    descEn: 'The AI test maker writes every question fresh, as before. When on, a checked question is kept per topic and reused — tests come faster and cost less. An institute student\u2019s own questions never enter the bank.',
    defaultOn: false, orgs: true, percent: true,
  },
  adaptive_mastery: {
    nameHi: 'अनुकूल अभ्यास और मास्टरी (AU-04)', nameEn: 'Adaptive practice and mastery (AU-04)',
    descHi: 'टॉपिक दोबारा जाँचने के दिन हमेशा 3 और 10 दिन पर रहेंगे, जैसा पहले होता था। चालू होने पर, ये दिन मास्टरी के साथ बढ़ते हैं (1, 3, 7, 14, 30 दिन) और टॉपिक सेशन के अभ्यास सवाल विद्यार्थी के स्तर के हिसाब से बनते हैं।',
    descEn: 'Re-test checkpoints for a topic stay fixed at 3 and 10 days, as before. When on, the gaps grow with mastery (1, 3, 7, 14, 30 days) and a topic session\u2019s practice questions follow the student\u2019s own level.',
    defaultOn: false, orgs: true, percent: true,
  },
  tutor_prompt_cache: {
    nameHi: 'ट्यूटर प्रॉम्प्ट कैश', nameEn: 'Tutor prompt cache',
    descHi: 'हर सवाल पर टूल और सिस्टम प्रॉम्प्ट (लगभग 5,000 टोकन) पूरे भेजे जाते रहेंगे, जैसा पहले होता था। चालू होने पर, ये Claude के पास कैश होकर बार-बार कम लागत में भेजे जाते हैं — जवाब की गुणवत्ता नहीं बदलती।',
    descEn: 'Tool definitions and the system prompt (about 5,000 tokens) keep going out in full on every question, as before. When on, Claude caches them so repeat sends cost less — the answer itself is unchanged.',
    defaultOn: false, orgs: true, percent: true,
  },
  shared_topic_lessons: {
    nameHi: 'साझा टॉपिक सेशन (OL)', nameEn: 'Shared topic sessions (OL)',
    descHi: 'टॉपिक सेशन में हर सीखें/उदाहरण/अभ्यास/जाँच हर बार नई बनेगी, जैसा पहले होता था। चालू होने पर, किसी आधिकारिक टॉपिक के लिए पहले से लिखा और जाँचा हुआ कंटेंट उसी पाठ पर पहुँचने वाले दूसरे विद्यार्थियों के साथ फिर इस्तेमाल होता है — तेज़ और सस्ता। किसी संस्थान के विद्यार्थी का टॉपिक सेशन कभी साझा नहीं होता, न ही छात्र के अपने नाम से बना टॉपिक।',
    descEn: 'A topic session\u2019s Learn, Examples, Practice and Check are written fresh every time, as before. When on, content already written and checked for an official topic is reused for other students who reach the same lesson — faster and cheaper. An institute student\u2019s topic session is never shared, and neither is a topic the student typed themselves.',
    defaultOn: false, orgs: true, percent: true,
  },
  shared_ai_syllabus: {
    nameHi: 'साझा AI सिलेबस', nameEn: 'Shared AI syllabuses',
    descHi: 'कोई आधिकारिक पेज न मिलने पर हर विद्यार्थी के लिए सिलेबस नया बनेगा, जैसा पहले होता था। चालू होने पर, AI से लिखा सिलेबस 30 दिन तक दूसरे विद्यार्थियों के लिए भी रखा जाता है (हमेशा "AI" के रूप में दिखेगा, कभी "आधिकारिक" नहीं) — एक असली आधिकारिक पेज मिलने पर यह उसकी जगह ले लेता है, कभी उल्टा नहीं। "नया सिलेबस" माँगने पर हमेशा ताज़ा बनेगा।',
    descEn: 'When no official page is found, a syllabus is written fresh for every student, as before. When on, an AI-written syllabus is also kept for other students for 30 days (always shown as source "AI", never "Official") — a real official page, once found, replaces it, never the other way round. Asking for a fresh syllabus always writes a new one.',
    defaultOn: false, orgs: true, percent: true,
  },
  ai_paper_reading: {
    nameHi: 'पेपर खुद पढ़ना और जाँचना (AU-05)', nameEn: 'Papers read and marked by themselves (AU-05)',
    descHi: '"मेरे पेपर" में अपलोड की गई फ़ाइल से सवाल और उत्तर-कुंजी पढ़ने का विकल्प नहीं दिखेगा, जैसा पहले होता था — छात्र को उत्तर-कुंजी खुद टाइप करनी होगी, या बिना जाँचे जमा करनी होगी। चालू होने पर, ट्यूटर फ़ोटो या PDF से सवाल और उत्तर-कुंजी खुद पढ़ लेता है, और जहाँ कोई उत्तर-कुंजी न मिले, वहाँ खुद हल करके जवाबों की जाँच करता है।',
    descEn: 'The option to read questions and an answer key straight from an uploaded file disappears from My papers, as before — the student must type the key themselves, or submit unmarked. When on, the tutor reads the questions and any answer key from a photo or PDF itself, and where no key is shown, solves the paper itself to mark the student\u2019s answers.',
    defaultOn: false, orgs: true, percent: true,
  },
  written_answer_marking: {
    nameHi: 'लिखित उत्तर की जाँच (AU-06)', nameEn: 'Written answer marking (AU-06)',
    descHi: '"मेरे पेपर" में लिखित (वर्णनात्मक) उत्तर जाँच के लिए भेजने का विकल्प नहीं दिखेगा, जैसा पहले होता था। चालू होने पर, छात्र टाइप किया या फ़ोटो खींचा उत्तर भेज सकता है, और ट्यूटर उस बोर्ड/परीक्षा की रूब्रिक के हिसाब से अंक और सुधार के सुझाव देता है — यह सिर्फ़ एक मार्गदर्शक है, आधिकारिक अंक नहीं।',
    descEn: 'The option to send a written (descriptive) answer in for marking disappears from My papers, as before. When on, the student can submit a typed or photographed answer, and the tutor gives marks and what to add against a rubric for that board/exam — shown as a guide, never an official mark.',
    defaultOn: false, orgs: true, percent: true,
  },
  ai_revision_notes: {
    nameHi: 'नोट्स और फ़्लैशकार्ड (AU-07)', nameEn: 'Notes and flashcards (AU-07)',
    descHi: 'टॉपिक सेशन में "रिवीज़न शीट बनाएँ" का विकल्प नहीं दिखेगा। चालू होने पर, एक टॉपिक सीख लेने के बाद छात्र उससे छोटे नोट्स, फ़्लैशकार्ड और एक-पेज की रिवीज़न शीट बनवा सकता है — सिर्फ़ जो पहले ही पढ़ाया गया है उस पर आधारित, रिवीज़न के लिए हमेशा सेव रहता है।',
    descEn: 'The option to make a revision sheet disappears from a topic session. When on, once a student has read a topic, they can turn it into short notes, flashcards and a one-page revision sheet — built only from what was already taught, kept for revision from then on.',
    defaultOn: false, orgs: true, percent: true,
  },
  // No institute/percent limit: this only changes what a RajyaRank staff
  // member sees on the internal current-affairs admin page, never anything
  // a student or an institute is split on.
  ai_current_affairs_drafts: {
    nameHi: 'करंट अफेयर्स का AI मसौदा (AU-08)', nameEn: 'AI current-affairs drafts (AU-08)',
    descHi: 'करंट अफेयर्स एडमिन पेज पर "आज का मसौदा बनाएँ" बटन नहीं दिखेगा — हर आइटम पहले की तरह हाथ से लिखा जाएगा। चालू होने पर, एक स्टाफ़ सदस्य एक टैप से आधिकारिक साइटों से आज का करंट अफेयर्स मसौदा और 5 सवालों की क्विज़ बनवा सकता है — यह भी बाकी मसौदों की तरह प्रकाशित होने से पहले जाँच-कर्ता की मंज़ूरी से गुज़रता है।',
    descEn: 'The "Generate today\'s draft" button disappears from the current-affairs admin page — every item is still written by hand, as before. When on, a staff member can have one tap draft today\'s current-affairs item and a 5-question quiz from the official-sites allowlist — it still goes through the same reviewer approval as any other item before students see it.',
    defaultOn: false, orgs: false, percent: false,
  },
  // No institute/percent limit, same reason as ai_current_affairs_drafts:
  // this only changes what a RajyaRank staff member sees on the internal
  // official-notices admin page, never anything a student is split on.
  ai_exam_notices: {
    nameHi: 'परीक्षा सूचना वॉचर (AU-09)', nameEn: 'Exam notice watcher (AU-09)',
    descHi: 'आधिकारिक सूचना वाले एडमिन पेज पर "अपडेट जाँचें (AI)" बटन नहीं दिखेगा — हर सूचना पहले की तरह हाथ से दर्ज की जाएगी। चालू होने पर, एक स्टाफ़ सदस्य किसी चुनी हुई परीक्षा के लिए आधिकारिक साइटों पर नई सूचना जाँचकर एक मसौदा बनवा सकता है — यह भी बाकी सूचनाओं की तरह जाँच-कर्ता की मंज़ूरी और प्रकाशन से ही छात्रों तक पहुँचती है; पात्रता के मानदंड हमेशा स्टाफ़ खुद भरता है, AI कभी नहीं।',
    descEn: 'The "Check for an update (AI)" button disappears from the official-notices admin page — every notice is still entered by hand, as before. When on, a staff member can check the official sites for a chosen exam and have a draft notice made from what is found — it still only reaches students after the same reviewer approval and publish step as any other notice; eligibility criteria are always filled in by staff, never by the AI.',
    defaultOn: false, orgs: false, percent: false,
  },
  // No institute or percent limit, same reason as parent_summary: every
  // student gets the same daily coaching, not a chosen few.
  daily_coach: {
    nameHi: 'रोज़ का कोच (AU-10)', nameEn: 'Daily coach (AU-10)',
    descHi: 'सुबह की योजना याद दिलाना, दोहराई जाँच से पहले अलर्ट और साप्ताहिक रिपोर्ट बंद हो जाएँगी। चालू होने पर, हर छात्र को सुबह आज की पढ़ाई की याद दिलाई जाती है, एक दिन पहले दोहराई जाँच का अलर्ट मिलता है, और हर रविवार साप्ताहिक रिपोर्ट मिलती है — नाबालिग़ छात्र की सहमति-प्राप्त अभिभावक को भी वही रिपोर्ट मिलती है (सेल्फ़-लर्निंग छात्रों के अभिभावक को यह पहले से मिल रहे साप्ताहिक सारांश के अलावा नहीं भेजी जाती)।',
    descEn: "The morning plan reminder, re-test heads-up and weekly report all stop. When on, every student gets a morning reminder of today's plan, a heads-up the day before a mistake re-test comes due, and a weekly report every Sunday — a minor student's consenting parent gets the same report too (not sent again to a self-learning student's parent, who already gets their own weekly summary).",
    defaultOn: false, orgs: false, percent: false,
  },
  // No institute or percent limit — the age-group grid is one Super-Admin
  // setting for every student, not a staged rollout.
  student_menu_groups: {
    nameHi: 'उम्र-समूह मेनू (RV-09)', nameEn: 'Age-group menu (RV-09)',
    descHi: 'हर छात्र को आज जैसा पूरा मेनू दिखता रहेगा। चालू होने पर, छात्र का मेनू उसके क्लास/परीक्षा से तय चार उम्र-समूहों में से एक के हिसाब से दिखेगा — सुपर एडमिन इसे "प्लेटफ़ॉर्म → छात्र मेनू" में बदल सकते हैं।',
    descEn: "Every student keeps seeing today's full menu. When on, a student's menu follows one of four age groups decided by their class/exam — a Super Admin can change which items each group sees under Platform → Student menus.",
    defaultOn: false, orgs: false, percent: false,
  },
  // Super Admins only, so there is nothing to limit by institute or percent.
  super_admin_oversight: {
    nameHi: 'सभी छात्र और सभी टेस्ट', nameEn: 'All students and all tests',
    descHi: 'Super Admin के "सभी छात्र" और "सभी टेस्ट" पेज बंद हो जाएँगे। चालू होने पर, Super Admin हर संस्थान के छात्र और टेस्ट देख सकते हैं, पर कुछ बदल नहीं सकते। कौन सा छात्र या टेस्ट किसने खोला, यह हाल की गतिविधियों में दर्ज होता है।',
    descEn: 'The Super Admin’s “All Students” and “All Tests” pages close. When on, a Super Admin can see every institute’s students and tests, but change nothing. Who opened which student or test is recorded in Recent Activities.',
    defaultOn: false, orgs: false, percent: false,
  },
  // No institute limit: RajyaRank's own staff belong to no institute, so a
  // limit would close the page where they answer.
  // Only the suggesting. That institutes can't change a shared course directly
  // is a rule, not a feature, and has no switch.
  shared_course_changes: {
    nameHi: 'साझा कोर्स में बदलाव के सुझाव', nameEn: 'Suggest changes to shared courses',
    descHi: 'संस्थान RajyaRank के साझा कोर्स में बदलाव का सुझाव नहीं भेज सकेंगे, और "कोर्स के सुझाव" पेज बंद हो जाएगा। चालू होने पर, संस्थान सुझाव भेज सकते हैं और RajyaRank टीम उसे मंज़ूर या अस्वीकार करती है। चालू हो या बंद, संस्थान साझा कोर्स को सीधे नहीं बदल सकते।',
    descEn: 'Institutes can’t suggest changes to RajyaRank’s shared courses, and the “Course Suggestions” page closes. When on, institutes can send a suggestion and the RajyaRank team approves or declines it. On or off, institutes can’t change a shared course directly.',
    defaultOn: false, orgs: false, percent: false,
  },
  // Only the choosing. Whom a saved class is for is always respected.
  live_class_audience: {
    nameHi: 'लाइव क्लास किसके लिए है, यह चुनना', nameEn: 'Choose who a live class is for',
    descHi: 'संस्थान यह नहीं चुन सकेंगे कि लाइव क्लास किसके लिए है। RajyaRank के साझा कोर्स पर उनकी नई क्लास सिर्फ़ उनके अपने छात्रों के लिए होगी, और उनके अपने कोर्स पर कोर्स वाले सभी छात्रों के लिए। चालू होने पर, वे हर क्लास के लिए "आंतरिक" या "आंतरिक + बाहरी" चुन सकते हैं। पहले से सहेजी गई पसंद लागू रहती है।',
    descEn: 'Institutes can’t choose who a live class is for. Their new classes on RajyaRank’s shared courses are for their own students only, and on their own courses for every student with the course. When on, they can choose “Internal” or “Internal + External” for each class. Choices already saved still apply.',
    defaultOn: false, orgs: false, percent: false,
  },
  // No limits: one parent's children can be anywhere, and all need it.
  family_plan: {
    nameHi: 'परिवार प्लान (SS-03)', nameEn: 'Family plan (SS-03)',
    descHi: 'परिवार प्लान न दिखेगा, न बिकेगा। जिस परिवार ने भुगतान कर दिया है, उसका प्लान आखिरी दिन तक चलता रहेगा और उसका "मेरा परिवार" पेज खुला रहेगा। चालू होने पर, एक भुगतान से कई बच्चे पढ़ते हैं, और हर बच्चे का अपना खाता और अपनी सीमा होती है। "एक ही छात्र प्लान" चालू होना चाहिए।',
    descEn: 'The Family plan isn’t shown or sold. A family that has already paid keeps its plan to the last day, and its “My family” page stays open. When on, one payment covers several children, each with their own account and limits. Needs “One student plan”.',
    defaultOn: false, orgs: false, percent: false,
  },
  ai_credit_notices: {
    nameHi: 'AI क्रेडिट की चेतावनी और मासिक विवरण', nameEn: 'AI credit alerts and monthly statement',
    descHi: 'संस्थान प्रमुख को न तो क्रेडिट कम होने या खत्म होने की सूचना मिलेगी, न मासिक विवरण, और AI क्रेडिट पेज पर यह हिस्सा नहीं दिखेगा। चालू होने पर, 80% क्रेडिट इस्तेमाल होने पर और क्रेडिट खत्म होने पर महीने में एक-एक बार सूचना और ईमेल जाता है, और हर महीने की 1 तारीख़ को पिछले महीने का विवरण बनता है।',
    descEn: 'Academic Heads aren’t told when credits are low or used up, get no monthly statement, and don’t see this part of the AI Credits page. When on, a notice and an email go out once a month each, at 80% used and when credits run out, and last month’s statement is made on the 1st of every month.',
    defaultOn: false, orgs: true, percent: false,
  },
  ai_credit_auto_top_up: {
    nameHi: 'AI क्रेडिट ऑटो टॉप-अप लिंक', nameEn: 'AI credit auto top-up links',
    descHi: 'AI क्रेडिट पेज पर ऑटो टॉप-अप नहीं दिखेगा और कोई भुगतान लिंक नहीं भेजा जाएगा। पहले भेजे गए लिंक से भुगतान होने पर क्रेडिट फिर भी जुड़ेंगे। चालू होने पर, जिन संस्थानों ने ऑटो टॉप-अप चुना है, उनके प्रमुख को क्रेडिट कम होने पर Razorpay का भुगतान लिंक मिलता है। अपने आप पैसा कभी नहीं कटता। इसके लिए “AI क्रेडिट टॉप-अप” भी चालू होना चाहिए।',
    descEn: 'The AI Credits page doesn’t show auto top-up, and no payment links are sent. Links sent earlier still add credits when paid. When on, the Academic Head of an institute that chose auto top-up gets a Razorpay payment link when credits are low. Nothing is ever charged automatically. “AI credit top-ups” must be on too.',
    defaultOn: false, orgs: true, percent: false,
  },
  ai_credit_person_limits: {
    nameHi: 'हर व्यक्ति और बैच की AI क्रेडिट सीमा', nameEn: 'AI credit limits per person and batch',
    descHi: 'AI क्रेडिट पेज पर स्टाफ़ और बैच की मासिक सीमा नहीं दिखेगी। पहले से लगी सीमाएँ काम नहीं करेंगी, और जिनके लिए क्रेडिट बंद किए गए थे वे फिर से इस्तेमाल कर सकेंगे। किसी के असामान्य इस्तेमाल की सूचना भी नहीं जाएगी।',
    descEn: 'The AI Credits page doesn’t show monthly limits for staff and batches. Limits already set don’t apply, and people whose credits were switched off can use them again. Academic Heads aren’t told about unusual use either.',
    defaultOn: false, orgs: true, percent: false,
  },
  // No limits: who waits must not depend on an institute or on luck.
  student_sign_up_approval: {
    nameHi: 'नए छात्रों को मंज़ूरी', nameEn: 'Approve new students',
    descHi: 'नया छात्र साइन अप करते ही पढ़ाई शुरू कर सकेगा। बंद करते ही इंतज़ार कर रहे सभी छात्र अंदर आ जाएँगे; जिन्हें मना किया गया है वे बाहर ही रहेंगे। चालू होने पर, खुद साइन अप करने वाले नए छात्र आपकी मंज़ूरी का इंतज़ार करते हैं। पुराने छात्रों, संस्थान के जोड़े छात्रों और संस्थान के लिंक से आए छात्रों को इंतज़ार नहीं करना पड़ता।',
    descEn: 'New students can start as soon as they sign up. Turning it off lets in everyone who is waiting; students you rejected stay out. When on, new students who sign up on their own wait for your approval. Existing students, students an institute adds and students who come by an institute’s link never wait.',
    defaultOn: false, orgs: false, percent: false,
  },
};

/** What a website should treat as off: paused, or not in the running API yet.
 *  Both lists can be missing, from an API older than they are. */
export function offFeatures(me: { pausedFeatures?: string[]; knownFeatures?: string[] } | null): FeatureKey[] {
  return FEATURE_KEYS.filter((k) => me?.pausedFeatures?.includes(k) || (me?.knownFeatures && !me.knownFeatures.includes(k)));
}

export interface FeatureSetting {
  enabled: boolean;
  /** Empty means no institute limit. */
  orgIds: string[];
  /** 1 to 99, or null for no percent limit. */
  percent: number | null;
}

export interface FeatureViewer {
  userId?: string | null;
  orgId?: string | null;
  kind?: 'STUDENT' | 'STAFF' | null;
}

/** 0 to 99, always the same for one student and feature, so nobody flips
 *  between on and off, and raising the percent only ever adds students. */
export function featureBucket(key: FeatureKey, userId: string): number {
  let h = 0x811c9dc5;
  for (const ch of `${key}:${userId}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) % 100;
}

/** Off beats everything. With no limits it is on for everyone. With limits it
 *  is on for the chosen institutes, plus the given percent of students. */
export function isFeatureOn(key: FeatureKey, setting: FeatureSetting | undefined, viewer: FeatureViewer): boolean {
  const def = FEATURES[key];
  const s = setting ?? { enabled: def.defaultOn, orgIds: [], percent: null };
  if (!s.enabled) return false;
  const byOrg = def.orgs && s.orgIds.length > 0;
  const byPercent = def.percent && s.percent !== null;
  if (byOrg && viewer.orgId && s.orgIds.includes(viewer.orgId)) return true;
  if (byPercent) {
    // The percent counts students only. Alone, it leaves staff untouched.
    if (viewer.kind === 'STUDENT') return !!viewer.userId && featureBucket(key, viewer.userId) < s.percent!;
    return !byOrg && viewer.kind === 'STAFF';
  }
  return !byOrg;
}

export const updateFeatureFlagSchema = z.object({
  enabled: z.boolean(),
  // Not .uuid(): seeded institutes have readable ids. The API checks they exist.
  orgIds: z.array(z.string().min(1).max(80)).max(200).default([]),
  percent: z.number().int().min(1).max(99).nullable().default(null),
});
export type UpdateFeatureFlag = z.infer<typeof updateFeatureFlagSchema>;

export interface FeatureFlagView extends FeatureSetting {
  key: FeatureKey;
  updatedAt: string | null;
  updatedByName: string | null;
}
