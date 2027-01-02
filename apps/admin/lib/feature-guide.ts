import type { NavHref } from './nav';

export interface FeatureGuide {
  summary: { hi: string; en: string };
  whoUses: { hi: string; en: string };
  whatYouCanDo: { hi: string[]; en: string[] };
  firstSteps: { hi: string[]; en: string[] };
  goodToKnow?: { hi: string; en: string };
  related?: NavHref[];
}

/** Full bilingual guide copy for every nav feature, keyed by its href — the
 *  Explore page's "Read more" panel and the /admin/explore/all page both
 *  read from this. `Record<NavHref, FeatureGuide>` (not Partial) means a new
 *  entry in nav.tsx's NAV array with no matching guide here fails the build,
 *  rather than silently rendering a blank panel. */
export const FEATURE_GUIDES: Record<NavHref, FeatureGuide> = {
  '/admin/dashboard': {
    summary: {
      hi: 'आपके संस्थान या भूमिका से जुड़े आंकड़ों का एक नज़र में सारांश।',
      en: 'A one-glance summary of the numbers tied to your institution or role.',
    },
    whoUses: { hi: 'हर स्टाफ़ सदस्य, लॉगिन के बाद सबसे पहले यही पन्ना खुलता है।', en: 'Every staff member — it is the first page after login.' },
    whatYouCanDo: {
      hi: ['नामांकन, सक्रिय छात्र और कमाई के रुझान देखें।', 'हाल की गतिविधि और लंबित कार्यों पर नज़र रखें।', 'यहीं से प्रमुख सुविधाओं पर सीधे जाएँ।'],
      en: ['See enrolment, active-student, and earnings trends.', 'Keep an eye on recent activity and pending tasks.', 'Jump straight into the key features from here.'],
    },
    firstSteps: {
      hi: ['ऊपर की संख्याओं पर नज़र डालें — ये आपकी भूमिका के हिसाब से बदलती हैं।', 'किसी कार्ड पर क्लिक करके उस सुविधा में जाएँ।'],
      en: ['Scan the top numbers — they change based on your role.', 'Click any card to jump into that feature.'],
    },
    goodToKnow: { hi: 'दिखने वाले कार्ड आपकी अनुमतियों पर निर्भर करते हैं — हर किसी को एक जैसा डैशबोर्ड नहीं दिखता।', en: "Which cards appear depends on your permissions — not everyone sees the same dashboard." },
  },
  '/admin/organizations': {
    summary: { hi: 'मंच पर हर संस्थान (कोचिंग/स्कूल) बनाएँ, निलंबित करें और उनका निपटान देखें।', en: 'Create, suspend, and review settlements for every institution on the platform.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: {
      hi: ['नया संस्थान जोड़ें और उसका पहला Academic Head आमंत्रित करें।', 'ट्रायल/भुगतान स्थिति, KYC और निलंबन प्रबंधित करें।', 'हर संस्थान की बिक्री और भुगतान का निपटान देखें।'],
      en: ['Add a new institution and invite its first Academic Head.', 'Manage trial/paid status, KYC, and suspension.', 'Review each institution\u2019s sales and payout settlement.'],
    },
    firstSteps: {
      hi: ['"नया संस्थान" पर क्लिक करके एक डेमो अनुरोध से संस्थान बनाएँ।', 'किसी संस्थान को खोलकर उसकी ट्रायल समय-सीमा और KYC स्थिति जाँचें।'],
      en: ['Click "New institution" to create one from a demo request.', 'Open an institution to check its trial deadline and KYC status.'],
    },
    goodToKnow: { hi: 'एक स्थायी डेमो संस्थान भी मौजूद है जो सार्वजनिक सूचियों और राजस्व आँकड़ों से हमेशा छिपा रहता है।', en: 'A permanent demo institution also exists, always hidden from public listings and revenue stats.' },
    related: ['/admin/billing/plans'],
  },
  '/admin/billing/plans': {
    summary: { hi: 'संस्थानों के लिए सदस्यता योजनाएँ (Starter/Growth/Pro) और बिलिंग नियम परिभाषित करें।', en: 'Define the subscription plans (Starter/Growth/Pro) and billing rules offered to institutions.' },
    whoUses: { hi: 'Super Admin।', en: 'Super Admin.' },
    whatYouCanDo: {
      hi: ['हर योजना की कीमत, छात्र-सीमा और प्लेटफ़ॉर्म शुल्क तय करें।', 'मासिक/वार्षिक बिलिंग साइकिल जोड़ें।', 'प्रोमो योजनाएँ बनाएँ।'],
      en: ['Set each plan\u2019s price, student cap, and platform fee.', 'Add monthly/annual billing cycles.', 'Create promotional plans.'],
    },
    firstSteps: {
      hi: ['मौजूदा योजनाओं की सूची देखें, फिर किसी एक को संपादित करें।', 'नई योजना बनाने से पहले मौजूदा कीमतों से तुलना करें।'],
      en: ['Review the existing plan list, then edit one to see the fields.', 'Compare against current prices before adding a new plan.'],
    },
    related: ['/admin/organizations', '/admin/billing'],
  },
  '/admin/manage-students': {
    summary: { hi: 'छात्र रोस्टर, इंटरवेंशन रडार और रेफ़रल ट्रैकिंग — एक ही टैब वाले पन्ने में।', en: 'Your student roster, Intervention Radar, and referral tracking, merged into one tabbed page.' },
    whoUses: { hi: 'Academic Head और Content Admin (दोनों अनुमति — user.manage व course.manage — रखने वाले)।', en: 'Academic Head and Content Admin (whoever holds both user.manage and course.manage).' },
    whatYouCanDo: {
      hi: ['छात्रों की पूरी सूची देखें और किसी की प्रोफ़ाइल खोलें।', 'जोखिम में छात्र पहचानें (इंटरवेंशन रडार टैब)।', 'अपना रेफ़रल कोड साझा करें और उससे आए छात्र देखें।'],
      en: ['Browse the full student list and open a profile.', 'Spot at-risk students (Intervention Radar tab).', 'Share your referral code and track students it brought in.'],
    },
    firstSteps: {
      hi: ['छात्र सूची टैब से शुरू करें और किसी छात्र पर क्लिक करें।', 'इंटरवेंशन रडार टैब खोलकर उच्च-जोखिम अलर्ट देखें।'],
      en: ['Start on the Students tab and click into any student.', 'Open the Intervention Radar tab to see high-risk alerts.'],
    },
    goodToKnow: { hi: 'अगर आपके पास इनमें से केवल एक अनुमति है, तो ये तीनों पन्ने अलग-अलग, स्टैंडअलोन लिंक के रूप में दिखेंगे।', en: 'If you hold only one of the two permissions, these show as separate standalone links instead.' },
  },
  '/admin/at-risk-students': {
    summary: { hi: 'जो छात्र पिछड़ रहे हैं उन्हें पहले से पहचानें, इससे पहले कि वे छोड़ दें।', en: 'Spot students falling behind before they drop off, so staff can step in early.' },
    whoUses: { hi: 'Academic Head (संस्थान-स्कोप्ड)।', en: 'Academic Head (org-scoped).' },
    whatYouCanDo: {
      hi: ['हर घंटे चलने वाले जोखिम-संकेतों की सूची देखें — निष्क्रियता, पिछड़ती योजना, गिरता स्कोर, गलतियों का जमाव।', 'किसी छात्र को सीधे एक नज र-अंदाज़ी संदेश भेजें।'],
      en: ['See the hourly risk signals — inactivity, a plan falling behind, a score decline, mistake concentration.', 'Send a flagged student a direct nudge message.'],
    },
    firstSteps: {
      hi: ['सबसे ऊपर के उच्च-जोखिम छात्रों से शुरू करें।', 'किसी छात्र को खोलकर देखें कि किस संकेत ने उसे फ़्लैग किया।'],
      en: ['Start with the highest-risk students at the top.', 'Open a student to see exactly which signal flagged them.'],
    },
    goodToKnow: { hi: 'नया उच्च-जोखिम छात्र मिलते ही Head को ईमेल भी जाता है।', en: 'A new high-risk student also triggers an email to the Head.' },
    related: ['/admin/manage-students'],
  },
  '/admin/reports': {
    summary: { hi: 'विषयवार प्रदर्शन, समय के साथ रुझान और लीडरबोर्ड के साथ गहरी रिपोर्ट।', en: 'Deep performance reports by subject, trend over time, and leaderboards.' },
    whoUses: { hi: 'जिसके पास reports.view अनुमति है — आमतौर पर Academic Head।', en: 'Anyone holding reports.view — typically Academic Head.' },
    whatYouCanDo: {
      hi: ['विषय और परीक्षा के अनुसार औसत स्कोर देखें।', 'समय के साथ प्रदर्शन में बदलाव ट्रैक करें।', 'छात्रों की लीडरबोर्ड रैंकिंग देखें।'],
      en: ['View average scores by subject and exam.', 'Track performance change over time.', 'See the student leaderboard ranking.'],
    },
    firstSteps: {
      hi: ['विषय फ़िल्टर लगाकर प्रदर्शन देखें।', 'लीडरबोर्ड टैब पर जाकर शीर्ष छात्र देखें।'],
      en: ['Apply a subject filter and review performance.', 'Switch to the Leaderboard tab to see top students.'],
    },
    related: ['/admin/reports/test-records', '/admin/reports/teachers'],
  },
  '/admin/reports/test-records': {
    summary: { hi: 'हर छात्र द्वारा दिए गए हर टेस्ट का पूरा, फ़िल्टर करने योग्य रिकॉर्ड।', en: 'A full, filterable record of every test every student has taken.' },
    whoUses: { hi: 'reports.view वाला कोई भी स्टाफ़।', en: 'Any staff holding reports.view.' },
    whatYouCanDo: {
      hi: ['छात्र, टेस्ट या तारीख़ से फ़िल्टर करें।', 'हर प्रयास का स्कोर और सही/ग़लत जवाब देखें।'],
      en: ['Filter by student, test, or date.', 'See the score and correct/wrong answers for any attempt.'],
    },
    firstSteps: {
      hi: ['किसी छात्र का नाम खोजकर उसके सभी प्रयास देखें।', 'किसी एक प्रयास पर क्लिक करके पूरा उत्तर-विवरण खोलें।'],
      en: ['Search a student\u2019s name to see all their attempts.', 'Click into one attempt to open the full answer breakdown.'],
    },
    related: ['/admin/reports'],
  },
  '/admin/reports/teachers': {
    summary: { hi: 'हर शिक्षक की कक्षाएँ, छूटी हुई उपस्थिति और औसत उपस्थिति — पिछले 30 दिन।', en: "Every teacher's classes held, unmarked attendance, and average attendance — last 30 days." },
    whoUses: { hi: 'Academic Head।', en: 'Academic Head.' },
    whatYouCanDo: {
      hi: ['किसी शिक्षक की कक्षा-गतिविधि का सारांश देखें।', 'जिन सत्रों की उपस्थिति 2 घंटे से दर्ज नहीं हुई, वे पहचानें।'],
      en: ['See a summary of any teacher\u2019s class activity.', 'Spot sessions left unmarked for over 2 hours.'],
    },
    firstSteps: {
      hi: ['सबसे कम औसत उपस्थिति वाले शिक्षक से शुरू करें।', 'छूटी हुई उपस्थिति वाले सत्रों की जाँच करें।'],
      en: ['Start with the teacher who has the lowest average attendance.', 'Check sessions with unmarked attendance.'],
    },
    related: ['/admin/attendance/today', '/admin/leave-requests'],
  },
  '/admin/student-payments': {
    summary: { hi: 'आपके छात्रों द्वारा किए गए सभी भुगतानों का रिकॉर्ड।', en: 'A record of every payment your students have made.' },
    whoUses: { hi: 'Academic Head।', en: 'Academic Head.' },
    whatYouCanDo: {
      hi: ['हर ऑर्डर की स्थिति और राशि देखें।', 'किसी भुगतान का चालान देखें।'],
      en: ['See every order\u2019s status and amount.', 'View an invoice for any payment.'],
    },
    firstSteps: {
      hi: ['हाल के भुगतानों की सूची देखें।', 'किसी छात्र का नाम खोजकर उसका भुगतान इतिहास देखें।'],
      en: ['Browse recent payments.', 'Search a student by name to see their payment history.'],
    },
    related: ['/admin/earnings', '/admin/billing'],
  },
  '/admin/earnings': {
    summary: { hi: "आपके संस्थान की कमाई और उपलब्ध पेआउट देखें।", en: "Track your institution's gross sales and the payout available to you." },
    whoUses: { hi: 'Academic Head।', en: 'Academic Head.' },
    whatYouCanDo: {
      hi: ['सकल बिक्री, गेटवे शुल्क, प्लेटफ़ॉर्म शुल्क और शुद्ध भुगतान देखें।', 'KYC सबमिट करें ताकि स्वयं-सेवा भुगतान सक्षम हो।'],
      en: ['See gross sales, gateway fee, platform fee, and net payout.', 'Submit KYC to unlock self-serve payouts.'],
    },
    firstSteps: {
      hi: ['इस महीने की कमाई का सारांश देखें।', 'अगर KYC लंबित है, तो उसे पूरा करें।'],
      en: ['Review this month\u2019s earnings summary.', 'Complete KYC if it\u2019s still pending.'],
    },
    goodToKnow: { hi: 'KYC दस्तावेज़ Razorpay को अपने आप नहीं भेजे जाते — इनकी समीक्षा RajyaRank टीम हाथ से करती है।', en: 'KYC documents aren\u2019t sent to Razorpay automatically — the RajyaRank team reviews them by hand.' },
    related: ['/admin/billing', '/admin/student-payments'],
  },
  '/admin/billing': {
    summary: { hi: "अपने संस्थान की RajyaRank सदस्यता योजना और बिल देखें।", en: "Manage your institution's RajyaRank subscription plan and invoices." },
    whoUses: { hi: 'Academic Head।', en: 'Academic Head.' },
    whatYouCanDo: {
      hi: ['मौजूदा योजना, छात्र-सीमा और ट्रायल/भुगतान स्थिति देखें।', 'पिछले चालान डाउनलोड करें।', 'योजना अपग्रेड करें।'],
      en: ['See your current plan, student cap, and trial/paid status.', 'Download past invoices.', 'Upgrade your plan.'],
    },
    firstSteps: {
      hi: ['मौजूदा योजना कार्ड देखें।', 'चालान टैब से पिछला बिल डाउनलोड करें।'],
      en: ['Check the current-plan card.', 'Download a past bill from the Invoices tab.'],
    },
    related: ['/admin/earnings', '/admin/billing/plans', '/admin/ai-credits'],
  },
  '/admin/ai-credits': {
    summary: { hi: 'अपने संस्थान का एआई क्रेडिट बैलेंस देखें, टॉप-अप करें और एआई सहायक को रोकें/चालू करें।', en: "View your institution's AI-credit balance, top up, and pause/resume the AI assistant." },
    whoUses: { hi: 'Academic Head।', en: 'Academic Head.' },
    whatYouCanDo: {
      hi: ['एआई क्रेडिट बैलेंस और कार्य-वार उपयोग देखें।', 'टॉप-अप पैक खरीदें।', 'एआई सहायक को रोकें या फिर से चालू करें।', 'हर महीने का क्रेडिट विवरण PDF में डाउनलोड करें (जब चालू हो)।', 'क्रेडिट कम होने पर भुगतान लिंक पाने के लिए ऑटो टॉप-अप चुनें (जब चालू हो)।'],
      en: ['See your AI-credit balance and usage by action.', 'Buy a top-up pack.', 'Pause or resume the AI assistant.', 'Download each month’s credit statement as a PDF (when switched on).', 'Choose auto top-up to get a payment link when credits are low (when switched on).'],
    },
    firstSteps: {
      hi: ['बैलेंस कार्ड देखें।', 'ज़रूरत पड़ने पर टॉप-अप पैक खरीदें।'],
      en: ['Check the balance card.', 'Buy a top-up pack if you need one.'],
    },
    related: ['/admin/billing'],
  },
  '/admin/referrals': {
    summary: { hi: 'अपना रेफ़रल कोड साझा करें और उससे आए नए छात्रों को ट्रैक करें।', en: 'Share your referral code and track the new students it brings in.' },
    whoUses: { hi: 'course.manage वाला स्टाफ़, संस्थान-स्कोप्ड।', en: 'Org-scoped staff holding course.manage.' },
    whatYouCanDo: {
      hi: ['अपना अनूठा रेफ़रल लिंक कॉपी करें।', 'देखें कि लिंक से कितने छात्र आए और नामांकित हुए।'],
      en: ['Copy your unique referral link.', 'See how many students the link brought in and enrolled.'],
    },
    firstSteps: {
      hi: ['लिंक कॉपी करें और छात्रों के साथ साझा करें।', 'कुछ दिनों बाद वापस आकर नामांकन देखें।'],
      en: ['Copy the link and share it with prospective students.', 'Come back after a few days to check enrolments.'],
    },
  },
  '/admin/staff': {
    summary: { hi: 'अपनी टीम में सदस्य जोड़ें और उन्हें भूमिकाएँ दें।', en: 'Invite team members to your institution and assign them roles.' },
    whoUses: { hi: 'user.manage वाला स्टाफ़ — Academic Head, Content Admin।', en: 'Staff holding user.manage — Academic Head, Content Admin.' },
    whatYouCanDo: {
      hi: ['नए स्टाफ़ सदस्य को ईमेल से आमंत्रित करें और भूमिका तय करें।', 'मौजूदा स्टाफ़ को सक्षम/अक्षम करें।', 'आमंत्रण फिर से भेजें या पासवर्ड सीधे सेट करें।'],
      en: ['Invite a new staff member by email and assign a role.', 'Enable/disable existing staff.', 'Resend an invite or set a password directly.'],
    },
    firstSteps: {
      hi: ['"स्टाफ़ आमंत्रित करें" पर क्लिक करें।', 'भूमिका चुनें — यह तय करती है कि नया सदस्य क्या देख/कर सकता है।'],
      en: ['Click "Invite staff".', 'Choose a role — it decides exactly what the new member can see and do.'],
    },
    goodToKnow: { hi: 'स्टाफ़ आमंत्रण 48 घंटे में समाप्त हो जाता है।', en: 'Staff invites expire after 48 hours.' },
    related: ['/admin/roles'],
  },
  '/admin/students': {
    summary: { hi: 'अपने सभी नामांकित छात्रों की सूची और उनकी प्रोफ़ाइल।', en: 'The full list of your enrolled students and their profiles.' },
    whoUses: { hi: 'user.manage वाला स्टाफ़।', en: 'Staff holding user.manage.' },
    whatYouCanDo: {
      hi: ['किसी छात्र को खोजें और उसकी प्रोफ़ाइल, प्रगति व भुगतान देखें।', 'किसी छात्र को किसी बैच में जोड़ें।'],
      en: ['Search for a student and see their profile, progress, and payments.', 'Add a student to a batch.'],
    },
    firstSteps: {
      hi: ['नाम या फ़ोन नंबर से छात्र खोजें।', 'किसी छात्र पर क्लिक करके पूरी प्रोफ़ाइल खोलें।'],
      en: ['Search a student by name or phone number.', 'Click a student to open their full profile.'],
    },
    related: ['/admin/manage-students', '/admin/batches'],
  },
  '/admin/roles': {
    summary: { hi: 'हर भूमिका को कौन-सी अनुमतियाँ मिलें, यह तय करें।', en: 'Decide exactly which permissions each staff role is granted.' },
    whoUses: { hi: 'role.manage वाला स्टाफ़ — आमतौर पर Super Admin।', en: 'Staff holding role.manage — typically Super Admin.' },
    whatYouCanDo: {
      hi: ['हर भूमिका (Teacher, Content Admin, Academic Head, आदि) के लिए अनुमतियाँ टॉगल करें।', 'बदलाव तुरंत उन भूमिकाओं वाले हर स्टाफ़ पर लागू होता है।'],
      en: ['Toggle permissions for each role (Teacher, Content Admin, Academic Head, etc).', 'A change applies immediately to every staff member in that role.'],
    },
    firstSteps: {
      hi: ['किसी भूमिका पर क्लिक करके उसकी अनुमतियाँ देखें।', 'किसी अनुमति को टॉगल करने से पहले समझें कि वह क्या अनलॉक करती है।'],
      en: ['Click a role to see its permissions.', 'Understand what a permission unlocks before toggling it.'],
    },
    goodToKnow: { hi: 'सावधानी से इस्तेमाल करें — बदलाव तुरंत और सभी स्टाफ़ पर लागू होते हैं।', en: 'Use carefully — changes apply instantly and to everyone in that role.' },
    related: ['/admin/staff'],
  },
  '/admin/batches': {
    summary: { hi: 'बैच बनाएँ, समय-सारणी तैयार करें और छात्रों की सूची प्रबंधित करें।', en: 'Create batches, build timetables, and manage student rosters.' },
    whoUses: { hi: 'batch.manage वाला स्टाफ़।', en: 'Staff holding batch.manage.' },
    whatYouCanDo: {
      hi: ['नया बैच बनाएँ और उसमें छात्र जोड़ें (मैन्युअल या ऑटो-मैच)।', 'साप्ताहिक समय-सारणी बनाएँ और शिक्षक असाइन करें।', 'एक बैच को उसके मुख्य कोर्स के अलावा दूसरे कोर्स भी जोड़ें।'],
      en: ['Create a new batch and add students (manually or via auto-match).', 'Build a weekly timetable and assign teachers.', 'Attach additional courses to a batch beyond its primary one.'],
    },
    firstSteps: {
      hi: ['"नया बैच" विज़ार्ड से शुरू करें।', 'बैच खोलकर उसके Students और Timetable टैब देखें।'],
      en: ['Start with the "New batch" wizard.', 'Open a batch and check its Students and Timetable tabs.'],
    },
    related: ['/admin/attendance/today', '/admin/leave-requests'],
  },
  '/admin/leave-requests': {
    summary: { hi: "शिक्षकों के अवकाश अनुरोधों की समीक्षा करें और विकल्प शिक्षक नियुक्त करें।", en: "Review teachers' leave requests and assign substitutes." },
    whoUses: { hi: 'batch.manage वाला स्टाफ़।', en: 'Staff holding batch.manage.' },
    whatYouCanDo: {
      hi: ['लंबित अवकाश अनुरोध स्वीकृत/अस्वीकृत करें।', 'स्वीकृति देते समय एक विकल्प शिक्षक असाइन करें (वरना कक्षा रद्द हो जाती है)।'],
      en: ['Approve/reject a pending leave request.', 'Assign a substitute teacher on approval (otherwise the class is cancelled).'],
    },
    firstSteps: {
      hi: ['लंबित टैब से शुरू करें।', 'किसी अनुरोध को स्वीकृत करते समय उपलब्ध शिक्षकों में से चुनें।'],
      en: ['Start on the Pending tab.', 'When approving, pick from teachers who are actually free at that time.'],
    },
    related: ['/admin/attendance/today'],
  },
  '/admin/attendance/today': {
    summary: { hi: "आज की सभी कक्षाओं की उपस्थिति एक जगह देखें और दर्ज करें।", en: "See and mark today's attendance across every batch in one place." },
    whoUses: { hi: 'attendance.view वाला स्टाफ़ — Academic Head, Content Admin।', en: 'Staff holding attendance.view — Academic Head, Content Admin.' },
    whatYouCanDo: {
      hi: ['आज के हर सत्र की स्थिति (निर्धारित/दर्ज/रद्द) देखें।', 'किसी सत्र को खोलकर रोल-कॉल लें या क्लास नोट जोड़ें।', 'ज़रूरत पड़ने पर किसी सत्र को सीधे रद्द या पुनर्निर्धारित करें।'],
      en: ['See every session\u2019s status today (scheduled/marked/cancelled).', 'Open a session to take roll call or add a class note.', 'Directly cancel or reschedule a session when needed.'],
    },
    firstSteps: {
      hi: ['आज की सूची देखें — अचिह्नित सत्र ऊपर दिखते हैं।', 'किसी सत्र पर क्लिक करके उपस्थिति दर्ज करें।'],
      en: ['Scan today\u2019s list — unmarked sessions surface first.', 'Click a session to mark attendance.'],
    },
    goodToKnow: { hi: 'एक सत्र समाप्ति के 24 घंटे बाद लॉक हो जाता है — उसके बाद बदलाव के लिए ओवरराइड अनुमति चाहिए।', en: 'A session locks 24h after it ends — changing it after that needs the override permission.' },
    related: ['/admin/batches', '/admin/leave-requests', '/admin/reports/teachers'],
  },
  '/admin/teacher/today': {
    summary: { hi: 'आपकी आज की कक्षाएँ, रोल-कॉल और बैच — एक नज़र में।', en: 'Your classes, roll calls, and batches for today, at a glance.' },
    whoUses: { hi: 'Teacher।', en: 'Teacher.' },
    whatYouCanDo: {
      hi: ['आज की अपनी कक्षाओं की सूची देखें।', 'किसी कक्षा को खोलकर उपस्थिति दर्ज करें और क्लास नोट जोड़ें।'],
      en: ['See your own list of classes today.', 'Open a class to mark attendance and add a class note.'],
    },
    firstSteps: {
      hi: ['अगली कक्षा पर क्लिक करके उपस्थिति लें।', 'कक्षा के बाद विषय और गृहकार्य नोट करें।'],
      en: ['Click your next class to mark attendance.', 'Note the topic covered and homework after class.'],
    },
    related: ['/admin/teacher/timetable', '/admin/teacher/leave-requests'],
  },
  '/admin/teacher/timetable': {
    summary: { hi: 'आपकी साप्ताहिक समय-सारणी, दिन के अनुसार।', en: 'Your weekly class schedule, grouped by day.' },
    whoUses: { hi: 'Teacher।', en: 'Teacher.' },
    whatYouCanDo: {
      hi: ['पूरे सप्ताह की अपनी सभी कक्षाएँ एक साथ देखें।'],
      en: ['See your full week of classes in one place.'],
    },
    firstSteps: {
      hi: ['आने वाले दिन की कक्षाओं पर नज़र डालें।'],
      en: ['Scan the upcoming day\u2019s classes.'],
    },
    related: ['/admin/teacher/today'],
  },
  '/admin/teacher/batches': {
    summary: { hi: 'आपके बैच, उपस्थिति के अनुसार क्रमबद्ध — सबसे कम उपस्थिति वाले पहले।', en: 'Your batches, sorted by attendance — lowest first.' },
    whoUses: { hi: 'Teacher।', en: 'Teacher.' },
    whatYouCanDo: {
      hi: ['अपने हर बैच की औसत उपस्थिति देखें।', 'सबसे कम उपस्थिति वाले बैच को तुरंत पहचानें।'],
      en: ['See each of your batches\u2019 average attendance.', 'Quickly spot the batch that needs attention most.'],
    },
    firstSteps: {
      hi: ['सूची में सबसे ऊपर वाले बैच से शुरू करें।'],
      en: ['Start with the batch at the top of the list.'],
    },
    related: ['/admin/teacher/today'],
  },
  '/admin/teacher/leave-requests': {
    summary: { hi: 'अपनी आगामी कक्षाओं के लिए अवकाश का अनुरोध करें।', en: 'Request leave on your upcoming classes.' },
    whoUses: { hi: 'Teacher।', en: 'Teacher.' },
    whatYouCanDo: {
      hi: ['एक या अधिक आगामी सत्रों के लिए अवकाश अनुरोध भेजें।', 'लंबित अनुरोध वापस लें।'],
      en: ['Submit a leave request for one or more upcoming sessions.', 'Withdraw a still-pending request.'],
    },
    firstSteps: {
      hi: ['जिस सत्र के लिए अवकाश चाहिए उसे चुनें और कारण लिखें।'],
      en: ['Select the session(s) you need leave for and give a reason.'],
    },
    goodToKnow: { hi: 'स्वीकृति तक सत्र सामान्य रहता है — अपनी स्थिति यहीं ट्रैक करें।', en: 'The session stays normal until approved — track your status right here.' },
    related: ['/admin/teacher/today'],
  },
  '/admin/manage-exams': {
    summary: { hi: 'परीक्षाएँ/राज्य सेट करें और उनसे जुड़ी आधिकारिक सूचनाएँ प्रबंधित करें।', en: 'Set up exams and states, and manage the official notices linked to them.' },
    whoUses: { hi: 'course.manage और content.create/content.review दोनों वाला स्टाफ़।', en: 'Staff holding both course.manage and content.create/content.review.' },
    whatYouCanDo: {
      hi: ['नई परीक्षा या राज्य जोड़ें।', 'किसी परीक्षा बोर्ड की आधिकारिक सूचना लिखें और प्रकाशित करें।'],
      en: ['Add a new exam or state.', 'Write and publish an exam board\u2019s official notice.'],
    },
    firstSteps: {
      hi: ['परीक्षाएँ टैब में मौजूदा सूची देखें।', 'सूचनाएँ टैब से एक नई सूचना लिखना शुरू करें।'],
      en: ['Check the existing list on the Exams tab.', 'Start drafting a new notice on the Notices tab.'],
    },
    related: ['/admin/courses'],
  },
  '/admin/exams': {
    summary: { hi: 'आपके कोर्स जिन परीक्षाओं और राज्यों को लक्षित करते हैं, उनकी सूची।', en: 'The list of exams and states your courses target.' },
    whoUses: { hi: 'course.manage वाला स्टाफ़ जिसे मर्ज किया हुआ पन्ना नहीं दिखता।', en: 'Staff holding course.manage who don\u2019t qualify for the merged page.' },
    whatYouCanDo: { hi: ['परीक्षा/राज्य की सूची देखें और नया जोड़ें।'], en: ['Browse and add exams/states.'] },
    firstSteps: { hi: ['सूची देखें, फिर "जोड़ें" पर क्लिक करें।'], en: ['Browse the list, then click "Add".'] },
    related: ['/admin/courses'],
  },
  '/admin/courses': {
    summary: { hi: "कोर्स बनाएँ, पाठ जोड़ें और मूल्य निर्धारण सेट करें — यहीं से शुरू करें।", en: "Create courses, add lessons, and set pricing — start here first." },
    whoUses: { hi: 'course.manage वाला स्टाफ़ — Content Admin, Academic Head।', en: 'Staff holding course.manage — Content Admin, Academic Head.' },
    whatYouCanDo: {
      hi: ['नया कोर्स बनाएँ और उसकी परीक्षा/राज्य/विषय तय करें।', 'सार्वजनिक और संस्थान-मूल्य दोनों सेट करें।', 'कोर्स की लर्निंग डिज़ाइन (प्रीरिक्विज़िट, मास्टरी) तय करें।'],
      en: ['Create a course and set its exam/state/subject.', 'Set both a public price and an institute price.', 'Define the course\u2019s learning design (prerequisites, mastery threshold).'],
    },
    firstSteps: {
      hi: ['"नया कोर्स" पर क्लिक करें।', 'कोर्स के अंदर पाठ और टेस्ट जोड़ना शुरू करें।'],
      en: ['Click "New course".', 'Start adding lessons and tests inside the course.'],
    },
    goodToKnow: { hi: 'RajyaRank के अपने कोर्स सभी संस्थानों के साथ साझा हैं। संस्थान उन्हें देख सकते हैं, उन पर बैच और लाइव क्लास चला सकते हैं और समीक्षा के लिए पाठ भेज सकते हैं, पर उन्हें बदल, हटा या उनका मूल्य तय नहीं कर सकते। इन कोर्स पर संस्थान की लाइव क्लास उसके अपने छात्रों के लिए होती है, जब तक उसे "आंतरिक + बाहरी" न चुना जाए। जो कोर्स छात्रों ने खरीदा है, उसे कोई नहीं हटा सकता।', en: 'RajyaRank’s own courses are shared with every institute. An institute can view them, run batches and live classes on them and send lessons for review, but can’t change, delete or price them. An institute’s live class on these courses is for its own students, unless it is set to “Internal + External”. Nobody can delete a course that students have bought.' },
    related: ['/admin/manage-content', '/admin/batches'],
  },
  '/admin/course-suggestions': {
    summary: { hi: 'RajyaRank के कोर्स में बदलाव के लिए संस्थानों के सुझाव।', en: 'Institutes’ suggestions for changing RajyaRank’s own courses.' },
    whoUses: { hi: 'RajyaRank का अपना स्टाफ़, जिसके पास course.manage है।', en: 'RajyaRank’s own staff holding course.manage.' },
    whatYouCanDo: {
      hi: ['मौजूदा और सुझाया गया टेक्स्ट साथ-साथ देखें।', 'सुझाव मंज़ूर करें, या कारण लिखकर अस्वीकार करें।'],
      en: ['Compare the text now with the suggested text.', 'Approve a suggestion, or decline it with a reason.'],
    },
    firstSteps: { hi: ['सबसे ऊपर वाला सुझाव पढ़ें।', 'मंज़ूर या अस्वीकार करें।'], en: ['Read the suggestion at the top.', 'Approve or decline it.'] },
    goodToKnow: { hi: 'मंज़ूर करते ही सुझाया गया टेक्स्ट कोर्स में लग जाता है। संदेश में माँगे गए बाकी बदलाव, जैसे नया अध्याय, आपको कोर्स में खुद करने होंगे।', en: 'Approving puts the suggested text on the course straight away. Anything else asked for in the message, such as a new chapter, you make yourself in the course.' },
    related: ['/admin/courses'],
  },
  '/admin/manage-content': {
    summary: { hi: 'पाठ, दस्तावेज़ और प्रकाशन पाइपलाइन एक ही जगह प्रबंधित करें।', en: 'Manage lessons, documents, and the content publishing pipeline together.' },
    whoUses: { hi: '(content.publish या content.edit_all) और content.create दोनों रखने वाला स्टाफ़।', en: 'Staff holding both content.create and (content.publish or content.edit_all).' },
    whatYouCanDo: {
      hi: ['पाठ/दस्तावेज़ की पूरी सूची देखें, प्रकाशन स्थिति सहित।', 'अपना लिखा कंटेंट और उसकी समीक्षा स्थिति देखें।'],
      en: ['See the full lesson/document list with publish status.', 'See content you\u2019ve authored and its review status.'],
    },
    firstSteps: {
      hi: ['कंटेंट टैब पर जाकर स्थिति के अनुसार फ़िल्टर करें।'],
      en: ['Go to the Content tab and filter by status.'],
    },
    related: ['/admin/review-queue', '/admin/courses'],
  },
  '/admin/content': {
    summary: { hi: 'सभी पाठों और दस्तावेज़ों की सूची, प्रकाशन स्थिति के साथ।', en: 'The full list of lessons and documents, with publish status.' },
    whoUses: { hi: 'content.publish या content.edit_all वाला स्टाफ़।', en: 'Staff holding content.publish or content.edit_all.' },
    whatYouCanDo: { hi: ['कंटेंट की स्थिति देखें और प्रकाशित/अप्रकाशित करें।'], en: ['Review content status and publish/unpublish it.'] },
    firstSteps: { hi: ['स्थिति फ़िल्टर से ड्राफ़्ट कंटेंट देखें।'], en: ['Use the status filter to see draft content.'] },
    related: ['/admin/courses'],
  },
  '/admin/marketing': {
    summary: { hi: 'वेबसाइट और ऐप पर दिखने वाली प्रचार सामग्री प्रबंधित करें।', en: 'Manage the promotional content shown on the website and app.' },
    whoUses: { hi: 'marketing.manage वाला स्टाफ़ — RajyaRank मार्केटिंग टीम।', en: 'Staff holding marketing.manage — the RajyaRank marketing team.' },
    whatYouCanDo: {
      hi: ['होमपेज बैनर, टेस्टिमोनियल और FAQ संपादित करें।', 'बदलाव तुरंत सार्वजनिक वेबसाइट पर दिखते हैं।'],
      en: ['Edit homepage banners, testimonials, and FAQs.', 'Changes show up on the public website immediately.'],
    },
    firstSteps: { hi: ['बैनर टैब से शुरू करें।'], en: ['Start on the Banners tab.'] },
    related: ['/admin/blog', '/admin/announcements'],
  },
  '/admin/blog': {
    summary: { hi: 'सार्वजनिक ब्लॉग पोस्ट लिखें और प्रकाशित करें।', en: 'Write and publish public blog posts.' },
    whoUses: { hi: 'marketing.manage वाला स्टाफ़।', en: 'Staff holding marketing.manage.' },
    whatYouCanDo: {
      hi: ['Markdown में पोस्ट लिखें, हिन्दी व अंग्रेज़ी दोनों में।', 'SEO शीर्षक/विवरण सेट करें और प्रकाशित करें।'],
      en: ['Write a post in Markdown, in both Hindi and English.', 'Set SEO title/description and publish.'],
    },
    firstSteps: { hi: ['"नई पोस्ट" पर क्लिक करें।'], en: ['Click "New post".'] },
    related: ['/admin/marketing'],
  },
  '/admin/announcements': {
    summary: { hi: 'छात्रों को ऐप के अंदर घोषणाएँ भेजें।', en: 'Push in-app announcements out to students.' },
    whoUses: { hi: 'marketing.manage वाला स्टाफ़।', en: 'Staff holding marketing.manage.' },
    whatYouCanDo: { hi: ['नई घोषणा लिखें और भेजें।', 'पिछली घोषणाओं की सूची देखें।'], en: ['Write and send a new announcement.', 'See the list of past announcements.'] },
    firstSteps: { hi: ['"नई घोषणा" पर क्लिक करें और दर्शक चुनें।'], en: ['Click "New announcement" and choose the audience.'] },
  },
  '/admin/mobile-releases': {
    summary: { hi: 'मोबाइल ऐप के संस्करण और रिलीज़ प्रबंधित करें।', en: 'Manage mobile app versions and releases.' },
    whoUses: { hi: 'app.manage वाला स्टाफ़।', en: 'Staff holding app.manage.' },
    whatYouCanDo: {
      hi: ['नया APK अपलोड करें और उसका संस्करण नोट लिखें।', 'पुराना संस्करण हटाएँ।'],
      en: ['Upload a new APK and write its version notes.', 'Remove an old version.'],
    },
    firstSteps: { hi: ['"नई रिलीज़" पर क्लिक करके APK अपलोड करें।'], en: ['Click "New release" and upload the APK.'] },
    goodToKnow: { hi: 'ऐप Play Store पर नहीं है — APK सीधे वेबसाइट से डाउनलोड होता है।', en: 'The app isn\u2019t on the Play Store — the APK downloads directly from the website.' },
  },
  '/admin/feature-switches': {
    summary: { hi: 'किसी सुविधा को नई रिलीज़ के बिना बंद, चालू या सीमित करें।', en: 'Turn a feature off, on, or limit who gets it, without a new release.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: {
      hi: ['गड़बड़ सुविधा को तुरंत बंद करें।', 'सुविधा केवल चुने हुए संस्थानों या कुछ प्रतिशत छात्रों को दें।', 'देखें कि किसने और कब बदला।', 'देखें कि RajyaRank AI ट्यूटर चल रहा है या नहीं, आज का खर्च कितना है, और रोज़ की सीमा तय करें।'],
      en: ['Turn off a feature that is misbehaving.', 'Give a feature only to chosen institutes or a percent of students.', 'See who changed a switch and when.', 'See whether RajyaRank AI Tutor is working and what it cost today, and set its daily limit.'],
    },
    firstSteps: { hi: ['हर स्विच के नीचे पढ़ें कि बंद करने पर क्या रुकेगा, फिर "बंद करें" दबाएँ।'], en: ['Read what stops under each switch, then click "Turn off".'] },
    goodToKnow: { hi: 'बदलाव 30 सेकंड के अंदर लागू होता है। शुरू हो चुके भुगतान रुकते नहीं।', en: 'Changes apply within 30 seconds. Payments already started are not stopped.' },
    related: ['/admin/activities'],
  },
  '/admin/student-menus': {
    summary: { hi: 'तय करें कि हर उम्र-समूह के छात्र को साइड मेनू में कौन-से विकल्प दिखें।', en: 'Decide which side-menu items students in each age group see.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: {
      hi: ['हर मेनू आइटम को चारों उम्र-समूहों में से किसी के लिए दिखाएँ या छिपाएँ।', 'हर समूह का नतीजा मेनू तुरंत देखें।', 'हर समूह के पास पढ़ने के लिए कम से कम एक आइटम रहना ज़रूरी है, नहीं तो बदलाव सहेजा नहीं जाता।', 'एक क्लिक से RajyaRank की सुझाई शुरुआती ग्रिड पर लौटें।'],
      en: ['Show or hide each menu item for any of the four age groups.', "See each group's resulting menu right away.", 'A save is blocked if it would leave any group with nothing to learn from.', "Restore RajyaRank's suggested starting grid in one click."],
    },
    firstSteps: { hi: ['"उम्र-समूह मेनू" फ़ीचर स्विच चालू करें, फिर यहाँ ग्रिड बदलें।'], en: ['Turn on the "Age-group menu" feature switch, then change the grid here.'] },
    goodToKnow: { hi: 'होम, मैं और सहायता कभी नहीं छिपाए जा सकते। यह तय करता है कि क्या दिखे, कभी भी यह तय नहीं करता कि API क्या करने देती है — सहेजा गया लिंक अब भी खुलता है। हर बदलाव हाल की गतिविधियों में दर्ज होता है।', en: "Home, Me and Help can never be hidden. This decides what is shown, never what the API allows — a saved link still opens its page. Every change is recorded in Recent Activities." },
    related: ['/admin/feature-switches', '/admin/activities'],
  },
  '/admin/my-content': {
    summary: { hi: 'आपके द्वारा लिखा गया कंटेंट और उसकी समीक्षा स्थिति।', en: "Content you've authored and its review status." },
    whoUses: { hi: 'content.create वाला स्टाफ़ — Content Admin, Teacher, Question Setter।', en: 'Staff holding content.create — Content Admin, Teacher, Question Setter.' },
    whatYouCanDo: {
      hi: ['अपना ड्राफ़्ट कंटेंट देखें और संपादित करें।', 'समीक्षा के लिए सबमिट करें।'],
      en: ['View and edit your own draft content.', 'Submit it for review.'],
    },
    firstSteps: { hi: ['ड्राफ़्ट टैब से शुरू करें।'], en: ['Start on the Drafts tab.'] },
    related: ['/admin/review-queue'],
  },
  '/admin/review-queue': {
    summary: { hi: 'प्रकाशन से पहले समीक्षा के लिए प्रतीक्षित कंटेंट।', en: 'Content waiting for your review before it goes live.' },
    whoUses: { hi: 'content.review वाला स्टाफ़ — Academic Reviewer, Academic Head।', en: 'Staff holding content.review — Academic Reviewer, Academic Head.' },
    whatYouCanDo: {
      hi: ['किसी सबमिशन को स्वीकृत करें, सुधार के लिए लौटाएँ, या अस्वीकृत करें।'],
      en: ['Approve a submission, send it back for corrections, or reject it.'],
    },
    firstSteps: { hi: ['क़तार में सबसे पुराने सबमिशन से शुरू करें।'], en: ['Start with the oldest submission in the queue.'] },
    goodToKnow: { hi: 'जिसने कंटेंट बनाया वह खुद उसे स्वीकृत नहीं कर सकता — यह जाँच सिस्टम में ही बनी है।', en: 'Whoever created the content cannot approve their own submission — this check is built into the system.' },
    related: ['/admin/my-content'],
  },
  '/admin/current-affairs': {
    summary: { hi: 'दैनिक करंट अफेयर्स लिखें और प्रकाशित करें।', en: 'Write and publish daily current affairs.' },
    whoUses: { hi: 'content.create या content.review वाला स्टाफ़।', en: 'Staff holding content.create or content.review.' },
    whatYouCanDo: {
      hi: ['रोज़ का अपडेट लिखें, समीक्षा के लिए भेजें, फिर प्रकाशित करें।'],
      en: ['Write today\u2019s update, send for review, then publish.'],
    },
    firstSteps: { hi: ['"नया अपडेट" पर क्लिक करें।'], en: ['Click "New update".'] },
  },
  '/admin/manage-tests': {
    summary: { hi: 'प्रश्न बैंक से टेस्ट बनाएँ, प्रकाशित करें और स्वीकृत करें।', en: 'Build tests from the question bank, publish them, and approve them.' },
    whoUses: { hi: 'question.create और (test.create या content.approve) दोनों वाला स्टाफ़।', en: 'Staff holding question.create and (test.create or content.approve).' },
    whatYouCanDo: {
      hi: ['प्रश्न बैंक से प्रश्न चुनकर टेस्ट बनाएँ।', 'टाइमर, नेगेटिव मार्किंग और प्रयास-सीमा सेट करें।', 'मॉक टेस्ट को स्वीकृत करें।'],
      en: ['Build a test by picking questions from the bank.', 'Set timer, negative marking, and attempt limits.', 'Approve a mock test.'],
    },
    firstSteps: { hi: ['टेस्ट टैब से शुरू करें, फिर प्रश्न बैंक टैब देखें।'], en: ['Start on the Tests tab, then check the Question Bank tab.'] },
    related: ['/admin/question-bank', '/admin/mock-tests'],
  },
  '/admin/question-bank': {
    summary: { hi: 'प्रश्न लिखें और टेस्ट बनाने के लिए संग्रहित करें।', en: 'Author questions and bank them for building tests.' },
    whoUses: { hi: 'question.create वाला स्टाफ़ — Question Setter।', en: 'Staff holding question.create — Question Setter.' },
    whatYouCanDo: { hi: ['नए प्रश्न लिखें, विषय/उप-विषय टैग करें।', 'प्रश्न आयात करें।'], en: ['Write new questions, tag subject/sub-topic.', 'Import questions.'] },
    firstSteps: { hi: ['"नया प्रश्न" पर क्लिक करें।'], en: ['Click "New question".'] },
    related: ['/admin/manage-tests'],
  },
  '/admin/concepts': {
    summary: { hi: 'विषयों के बीच कॉन्सेप्ट संबंध मैप करें ताकि सिफ़ारिशें सटीक हों।', en: 'Map concept relationships across topics to power accurate recommendations.' },
    whoUses: { hi: 'course.manage वाला स्टाफ़।', en: 'Staff holding course.manage.' },
    whatYouCanDo: { hi: ['कॉन्सेप्ट बनाएँ और उन्हें आपस में जोड़ें।'], en: ['Create concepts and link them to each other.'] },
    firstSteps: { hi: ['मौजूदा कॉन्सेप्ट ग्राफ़ देखें।'], en: ['Browse the existing concept graph.'] },
  },
  '/admin/exam-syllabus-coverage': {
    summary: { hi: 'हर परीक्षा में कितने कॉन्सेप्ट में अभी तक कोई पाठ नहीं जुड़ा, यह देखें।', en: 'See how many concepts in each exam still have no lesson linked.' },
    whoUses: { hi: 'course.manage वाला स्टाफ़ (कवरेज तालिका), syllabus.moderate वाला स्टाफ़ (ट्यूटर की बनाई सिलेबस लाइब्रेरी) या shared_content.moderate वाला स्टाफ़ (साझा टॉपिक सेशन कंटेंट) — Content Admin, Super Admin।', en: 'Staff holding course.manage (coverage table), syllabus.moderate (the tutor\u2019s kept syllabus library) or shared_content.moderate (shared topic-session content) — Content Admin, Super Admin.' },
    whatYouCanDo: { hi: ['हर परीक्षा के लिए कॉन्सेप्ट और बिना-पाठ कॉन्सेप्ट की संख्या देखें।', 'साझा टॉपिक सेशन कंटेंट देखें और गलत होने पर हटाएँ।'], en: ['See each exam’s concept count and how many have no lesson yet.', 'See shared topic-session content and remove it if wrong.'] },
    firstSteps: { hi: ['सबसे ज़्यादा खाली कॉन्सेप्ट वाली परीक्षा खोलें और कॉन्सेप्ट ग्राफ़ में पाठ जोड़ें।'], en: ['Open the exam with the most uncovered concepts and link lessons to them in the Concept Graph.'] },
    related: ['/admin/concepts'],
  },
  '/admin/self-learning-readiness': {
    summary: { hi: 'हर स्कूल कक्षा में कितने प्लेसमेंट प्रश्न प्रकाशित हैं और कौन सी कक्षा छात्रों के लिए तैयार है, यह देखें।', en: 'See how many placement questions are published per school class, and which classes are ready for students.' },
    whoUses: { hi: 'course.manage वाला स्टाफ़।', en: 'Staff holding course.manage.' },
    whatYouCanDo: { hi: ['हर कक्षा के हर टॉपिक पर प्रकाशित प्रश्नों की संख्या देखें।', 'देखें कि कौन सी कक्षा /self-learning/start पर छात्रों को दिखेगी।'], en: ['See the published question count on every topic of every class.', 'See which class will actually appear to students on /self-learning/start.'] },
    firstSteps: { hi: ['कम प्रश्नों वाले टॉपिक के लिए प्रश्न बैंक में प्रश्न लिखें और प्रकाशित करें।'], en: ['Author and publish more questions in the question bank for any topic that is short.'] },
    related: ['/admin/question-bank'],
  },
  '/admin/content-packs': {
    summary: { hi: 'कई पाठ और टेस्ट एक साथ एक कीमत पर बेचें।', en: 'Sell several lessons and tests together at one price.' },
    whoUses: { hi: 'course.manage वाला स्टाफ़।', en: 'Staff holding course.manage.' },
    whatYouCanDo: { hi: ['नया बंडल बनाएँ और उसकी कीमत तय करें।'], en: ['Create a new bundle and price it.'] },
    firstSteps: { hi: ['"नया पैक" पर क्लिक करें और आइटम जोड़ें।'], en: ['Click "New pack" and add items.'] },
    related: ['/admin/courses'],
  },
  '/admin/official-notices': {
    summary: { hi: "परीक्षा बोर्डों की आधिकारिक अधिसूचनाएँ जोड़ें और प्रकाशित करें।", en: "Add and publish exam boards' official notifications." },
    whoUses: { hi: 'content.create या content.review वाला स्टाफ़।', en: 'Staff holding content.create or content.review.' },
    whatYouCanDo: {
      hi: ['सूचना लिखें, आवेदन समय-सीमा और परीक्षा तारीख़ जोड़ें।', 'पात्रता मापदंड (आयु, योग्यता, श्रेणी) जोड़ें।'],
      en: ['Write the notice, add the application deadline and exam date.', 'Add eligibility criteria (age, qualification, category).'],
    },
    firstSteps: { hi: ['"नई सूचना" पर क्लिक करें।'], en: ['Click "New notice".'] },
    related: ['/admin/manage-exams'],
  },
  '/admin/mock-tests': {
    summary: { hi: 'पूर्ण-लंबाई वाले मॉक टेस्ट बनाएँ और स्वीकृत करें।', en: 'Build and approve full-length mock tests.' },
    whoUses: { hi: 'test.create या content.approve वाला स्टाफ़।', en: 'Staff holding test.create or content.approve.' },
    whatYouCanDo: { hi: ['पूरे परीक्षा पैटर्न जैसा मॉक टेस्ट बनाएँ।', 'प्रकाशन से पहले स्वीकृत करें।'], en: ['Build a mock test matching the real exam pattern.', 'Approve it before it publishes.'] },
    firstSteps: { hi: ['"नया मॉक टेस्ट" पर क्लिक करें।'], en: ['Click "New mock test".'] },
    related: ['/admin/manage-tests'],
  },
  '/admin/payments': {
    summary: { hi: 'मंच पर हुए सभी भुगतानों की निगरानी करें।', en: 'Oversee every payment made across the platform.' },
    whoUses: { hi: 'payment.manage वाला स्टाफ़ — Super Admin।', en: 'Staff holding payment.manage — Super Admin.' },
    whatYouCanDo: { hi: ['किसी भी संस्थान या छात्र का भुगतान खोजें।', 'असफल/विवादित भुगतान जाँचें।'], en: ['Search any institution\u2019s or student\u2019s payment.', 'Investigate a failed/disputed payment.'] },
    firstSteps: { hi: ['ऑर्डर आईडी या छात्र नाम से खोजें।'], en: ['Search by order ID or student name.'] },
    related: ['/admin/refunds'],
  },
  '/admin/support': {
    summary: { hi: 'छात्रों की सहायता टिकट क़तार संभालें।', en: 'Work through the student support ticket queue.' },
    whoUses: { hi: 'Support Agent।', en: 'Support Agent.' },
    whatYouCanDo: { hi: ['खुले टिकट देखें और जवाब दें।', 'टिकट को हल के रूप में चिह्नित करें।'], en: ['View open tickets and reply.', 'Mark a ticket resolved.'] },
    firstSteps: { hi: ['सबसे पुराने खुले टिकट से शुरू करें।'], en: ['Start with the oldest open ticket.'] },
    related: ['/admin/doubts', '/admin/customer-lookup'],
  },
  '/admin/doubts': {
    summary: { hi: 'छात्रों द्वारा पाठों पर पूछे गए सवालों के जवाब दें।', en: "Answer questions students have asked on lessons." },
    whoUses: { hi: 'doubt.respond वाला स्टाफ़ — Teacher, Content Admin, Academic Reviewer।', en: 'Staff holding doubt.respond — Teacher, Content Admin, Academic Reviewer.' },
    whatYouCanDo: { hi: ['लंबित सवालों की सूची देखें और जवाब दें।'], en: ['See the queue of pending doubts and reply.'] },
    firstSteps: { hi: ['सबसे पुराने सवाल से शुरू करें।'], en: ['Start with the oldest unanswered doubt.'] },
  },
  '/admin/customer-lookup': {
    summary: { hi: "किसी भी छात्र को खोजें और उसका खाता/भुगतान इतिहास देखें।", en: "Look up any student and view their account/payment history." },
    whoUses: { hi: 'support.manage वाला स्टाफ़।', en: 'Staff holding support.manage.' },
    whatYouCanDo: { hi: ['फ़ोन/ईमेल से छात्र खोजें।', 'उसके ऑर्डर, एनरोलमेंट और टिकट देखें।'], en: ['Search a student by phone/email.', 'See their orders, enrolments, and tickets.'] },
    firstSteps: { hi: ['फ़ोन नंबर या ईमेल से खोजें।'], en: ['Search by phone number or email.'] },
    related: ['/admin/support'],
  },
  '/admin/student-plans': {
    summary: { hi: 'बिना संस्थान वाले छात्रों के मुफ़्त दिन, प्लान, नवीनीकरण और भुगतान।', en: 'Free days, plans, renewals and payments of students without an institute.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: {
      hi: ['देखें कि कौन मुफ़्त दिनों पर है, किसका प्लान चालू है और किसका भुगतान विफल हुआ।', 'किसी छात्र के प्लान के साथ अब तक क्या हुआ, यह देखें।', 'मुफ़्त दिन जोड़ें, प्लान बदलें, रिमाइंडर फिर भेजें या धनवापसी दर्ज करें।', 'परिवार प्लान के बच्चे देखें और किसी बच्चे को कारण लिखकर हटाएँ।', 'सूची को CSV में डाउनलोड करें।'],
      en: ['See who is on free days, who has a plan and whose payment failed.', 'See everything that happened to one student’s plan.', 'Add free days, change a plan, resend a reminder or record a refund.', 'See the children on a Family plan, and remove one with a reason.', 'Export the list as CSV.'],
    },
    firstSteps: { hi: ['ऊपर की चेतावनियाँ देखें।', 'छात्र को खोजें और "देखें" दबाएँ।'], en: ['Check the alerts at the top.', 'Search for a student and press View.'] },
    goodToKnow: { hi: 'धनवापसी यहाँ सिर्फ़ दर्ज होती है। पैसा Razorpay में खुद भेजें। ट्यूटर की चैट यहाँ कभी नहीं दिखती।', en: 'A refund is only recorded here. Send the money in Razorpay yourself. Tutor chats are never shown.' },
    related: ['/admin/refunds', '/admin/billing/plans', '/admin/activities'],
  },
  '/admin/independent-students': {
    summary: { hi: 'किसी संस्थान से न जुड़े छात्रों की निगरानी करें।', en: 'Oversee students who are not affiliated with any institution.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: { hi: ['बिना संस्थान वाले छात्रों की सूची देखें।'], en: ['Browse the list of students with no institute affiliation.'] },
    firstSteps: { hi: ['सूची स्क्रॉल करें या खोजें।'], en: ['Scroll or search the list.'] },
  },
  '/admin/sign-up-approvals': {
    summary: { hi: 'जिन नए छात्रों ने खुद साइन अप किया है, उन्हें मंज़ूर या अस्वीकार करें।', en: 'Approve or reject new students who signed up on their own.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: {
      hi: ['इंतज़ार कर रहे छात्र को कॉल या WhatsApp करें, फिर मंज़ूर या अस्वीकार करें।', 'अस्वीकार किए छात्र को बाद में मंज़ूर करें।', 'देखें कि किस संस्थान के लिंक से कितने छात्र आए।', 'अपने फ़ोन पर नए साइन अप की सूचना चालू करें।'],
      en: ['Call or WhatsApp a waiting student, then approve or reject them.', 'Approve a rejected student later.', 'See how many students came by each institute’s link.', 'Turn on notifications about new sign-ups on your phone.'],
    },
    firstSteps: { hi: ['इस फ़ोन पर सूचना चालू करें।', 'सबसे ऊपर वाले छात्र से शुरू करें, वह सबसे लंबे समय से इंतज़ार में है।'], en: ['Turn on notifications on this phone.', 'Start with the student at the top, who has waited longest.'] },
    goodToKnow: { hi: '“नए छात्रों को मंज़ूरी” स्विच बंद करते ही इंतज़ार कर रहे सभी छात्र अंदर आ जाते हैं। अस्वीकार करने पर छात्र को संदेश नहीं जाता।', en: 'Turning off the “Approve new students” switch lets in everyone who is waiting. A rejected student is not sent a message.' },
    related: ['/admin/independent-students', '/admin/feature-switches', '/admin/activities'],
  },
  '/admin/all-students': {
    summary: { hi: 'हर संस्थान के सभी छात्र एक सूची में, सिर्फ़ देखने के लिए।', en: 'Every institute’s students in one list, view only.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: {
      hi: ['नाम, ईमेल या मोबाइल से छात्र खोजें।', 'संस्थान, स्थिति, कक्षा या परीक्षा और प्लान से सूची छाँटें।', 'किसी छात्र की प्रोफ़ाइल, कोर्स, बैच, उपस्थिति, टेस्ट परिणाम और प्लान देखें।', 'सूची को CSV में डाउनलोड करें।'],
      en: ['Search for a student by name, email or mobile number.', 'Filter by institute, status, class or exam, and plan.', 'See a student’s profile, courses, batches, attendance, test results and plan.', 'Export the list as CSV.'],
    },
    firstSteps: { hi: ['ऊपर संस्थान चुनें।', 'छात्र के नाम पर क्लिक करें।'], en: ['Choose an institute at the top.', 'Click a student’s name.'] },
    goodToKnow: { hi: 'सूची में मोबाइल नंबर और ईमेल का कुछ हिस्सा छिपा रहता है। हर बार छात्र को खोलना और हर डाउनलोड हाल की गतिविधियों में दर्ज होता है। ट्यूटर की चैट और फ़ोटो यहाँ कभी नहीं दिखते। डेमो संस्थान कुल गिनती में नहीं जुड़ते।', en: 'Mobile numbers and emails are partly hidden in the list. Each time you open a student or download the list, it is recorded in Recent Activities. Tutor chats and photos are never shown. Demo institutes are left out of the totals.' },
    related: ['/admin/all-tests', '/admin/independent-students', '/admin/activities'],
  },
  '/admin/all-tests': {
    summary: { hi: 'हर संस्थान के सभी टेस्ट, सिर्फ़ देखने के लिए।', en: 'Every institute’s tests, view only.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: {
      hi: ['संस्थान, स्थिति और प्रकार से टेस्ट छाँटें।', 'हर टेस्ट के प्रश्नों की संख्या, प्रयास और औसत स्कोर देखें।', 'टेस्ट खोलकर उसके प्रश्न, उत्तर और परिणाम देखें।', 'सूची को CSV में डाउनलोड करें।'],
      en: ['Filter tests by institute, status and type.', 'See each test’s number of questions, attempts and average score.', 'Open a test to see its questions, answers and results.', 'Export the list as CSV.'],
    },
    firstSteps: { hi: ['ऊपर संस्थान चुनें।', 'टेस्ट के नाम पर क्लिक करें।'], en: ['Choose an institute at the top.', 'Click a test’s name.'] },
    goodToKnow: { hi: 'टेस्ट बदलना और प्रकाशित करना संस्थान के हाथ में ही रहता है। छात्रों के खुद बनाए टेस्ट यहाँ नहीं दिखते। हर बार टेस्ट को खोलना हाल की गतिविधियों में दर्ज होता है।', en: 'Editing and publishing stay with the institute. Tests that students made for themselves are not shown. Each time you open a test, it is recorded in Recent Activities.' },
    related: ['/admin/all-students', '/admin/reports/test-records', '/admin/activities'],
  },
  '/admin/asked-exams': {
    summary: { hi: 'वे परीक्षाएँ जिनकी तैयारी छात्र कर रहे हैं, पर RajyaRank पर उनका सिलेबस नहीं है।', en: 'Exams students are studying for that have no RajyaRank syllabus.' },
    whoUses: { hi: 'केवल Super Admin।', en: 'Super Admin only.' },
    whatYouCanDo: { hi: ['देखें कि कौन सी परीक्षा कितने छात्र माँग रहे हैं।', 'देखें कि ट्यूटर ने किस परीक्षा का सिलेबस आधिकारिक पेज से पढ़ लिया है।'], en: ['See how many students want each exam.', 'See which ones the tutor has already read from an official page.'] },
    firstSteps: { hi: ['सबसे ऊपर की परीक्षा से शुरू करें।', 'कंटेंट टीम से उसका सिलेबस पेज बनवाएँ।'], en: ['Start with the exam at the top.', 'Ask the content team to publish its syllabus page.'] },
    goodToKnow: { hi: 'हर छात्र एक परीक्षा के लिए एक ही बार गिना जाता है। छात्रों के नाम यहाँ नहीं दिखते।', en: 'Each student counts once for an exam. Students are never named here.' },
    related: ['/admin/independent-students'],
  },
  '/admin/ratings': {
    summary: { hi: 'कोर्स रेटिंग और रिव्यू को मॉडरेट करें।', en: 'Moderate course ratings and reviews.' },
    whoUses: { hi: 'support.manage वाला स्टाफ़।', en: 'Staff holding support.manage.' },
    whatYouCanDo: { hi: ['आपत्तिजनक रिव्यू छिपाएँ।', 'रेटिंग सूची देखें।'], en: ['Hide an inappropriate review.', 'Browse the ratings list.'] },
    firstSteps: { hi: ['हाल के रिव्यू देखें।'], en: ['Browse recent reviews.'] },
  },
  '/admin/refunds': {
    summary: { hi: 'धनवापसी के अनुरोध स्वीकृत करें और भेजे गए पैसे दर्ज करें।', en: 'Approve refund requests and record the money sent.' },
    whoUses: { hi: 'payment.manage वाला स्टाफ़।', en: 'Staff holding payment.manage.' },
    whatYouCanDo: { hi: ['Academic Head द्वारा भेजा गया धनवापसी अनुरोध स्वीकृत करें।', 'स्वीकृत धनवापसी का पैसा Razorpay में भेजकर रिफ़ंड आईडी यहाँ सहेजें।'], en: ['Approve a refund request raised by an Academic Head.', 'Send an approved refund in Razorpay, then save its refund id here.'] },
    firstSteps: { hi: ['लंबित अनुरोधों की सूची देखें।'], en: ['Review the list of pending requests.'] },
    goodToKnow: { hi: 'ऑटो-स्वीकृति सीमा से ऊपर या पहले से निपटाए गए ऑर्डर के लिए Super Admin की मंज़ूरी चाहिए।', en: 'Above the auto-approval limit, or on an already-settled order, Super Admin approval is required.' },
    related: ['/admin/payments'],
  },
  '/admin/activities': {
    summary: { hi: 'मंच पर हाल की स्टाफ़ कार्रवाइयों का ऑडिट लॉग।', en: 'An audit log of recent staff actions across the platform.' },
    whoUses: { hi: 'audit.view वाला स्टाफ़।', en: 'Staff holding audit.view.' },
    whatYouCanDo: { hi: ['किसने, कब, क्या किया — यह खोजें।'], en: ['Search who did what, and when.'] },
    firstSteps: { hi: ['हाल की कार्रवाइयों की सूची देखें।'], en: ['Browse the recent-actions list.'] },
  },
};
