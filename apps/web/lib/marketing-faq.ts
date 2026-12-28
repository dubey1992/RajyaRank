import type { FaqView } from '@rajyarank/contracts';
import { count, planOf, rupees, type SiteFacts } from '@/lib/site';

export interface Faq {
  id: string;
  q: string;
  a: string;
}

/** Questions whose answers depend on prices and switches, so they live here
 *  rather than in the admin's FAQ list. */
export function siteFaqs(facts: SiteFacts, hi: boolean): Faq[] {
  const L = (h: string, e: string) => (hi ? h : e);
  const pack = facts.institute?.creditPacks[0];
  const withCredits = (facts.institute?.plans ?? []).filter((p) => (p.code === 'GROWTH' || p.code === 'PRO') && p.aiCreditsMonthly > 0);
  const trial = facts.institute?.trial;
  const freeCap = planOf(facts, 'FREE')?.dailyTutorQuestionCap;

  return [
    {
      id: 'need-institute',
      q: L('क्या RajyaRank के लिए कोचिंग संस्थान ज़रूरी है?', 'Do I need a coaching institute to use RajyaRank?'),
      a: L(
        'नहीं। मुफ़्त साइन अप करें और स्टडी प्लान व अपने प्रैक्टिस टेस्ट खुद इस्तेमाल करें। संस्थान के छात्रों को उनके संस्थान के कोर्स भी मिलते हैं।',
        'No. Sign up free and use the study plan and your own practice tests by yourself. Institute students also get their institute’s courses.',
      ),
    },
    {
      id: 'tutor-children',
      q: L('क्या RajyaRank AI ट्यूटर बच्चों के लिए सुरक्षित है?', 'Is RajyaRank AI Tutor safe for children?'),
      a: facts.parentConfirms
        ? L(
            '18 से कम उम्र के छात्र के इस्तेमाल से पहले अभिभावक पुष्टि करते हैं। ट्यूटर पढ़ाई के विषयों पर ही रहता है, और शिक्षक छात्रों की चैट कभी नहीं देखते।',
            'A parent confirms before anyone under 18 uses it, it stays on study topics, and teachers never see students’ chats.',
          )
        : L(
            'ट्यूटर पढ़ाई के विषयों पर ही रहता है, और शिक्षक छात्रों की चैट कभी नहीं देखते। 18 से कम उम्र के लिए अभिभावक की पुष्टि जल्द शुरू होगी।',
            'It stays on study topics, and teachers never see students’ chats. Confirmation by a parent for anyone under 18 is starting soon.',
          ),
    },
    {
      id: 'tutor-wrong',
      q: L('क्या RajyaRank AI ट्यूटर गलत हो सकता है?', 'Can RajyaRank AI Tutor be wrong?'),
      a: L(
        'हाँ, हो सकता है। इसलिए वह जवाब से पहले संकेत देता है और परीक्षा की जानकारी सिर्फ़ आधिकारिक सूचनाओं से लेता है। जाँचे हुए अभ्यास प्रश्न और “यह गलत लगता है” बटन जल्द आ रहे हैं।',
        'It can, so it gives hints before answers and takes exam facts only from official notices. Checked practice questions and a “This looks wrong” button are coming soon.',
      ),
    },
    {
      id: 'tutor-credits',
      q: L('संस्थान RajyaRank AI ट्यूटर का भुगतान कैसे करता है?', 'How does an institute pay for RajyaRank AI Tutor?'),
      a: [
        L('AI क्रेडिट से।', 'With AI credits.'),
        withCredits.length
          ? L(
              `${withCredits.map((p) => `${p.nameHi} में हर महीने ${count(p.aiCreditsMonthly)}`).join(' और ')} क्रेडिट शामिल हैं।`,
              `${withCredits.map((p) => `${p.nameEn} includes ${count(p.aiCreditsMonthly)}`).join(' and ')} a month.`,
            )
          : null,
        pack ? L(`टॉप-अप पैक ${rupees(pack.priceMinor)} से शुरू होते हैं।`, `Top-up packs start at ${rupees(pack.priceMinor)}.`) : null,
        L('हर छात्र की दैनिक सीमा आप तय करते हैं।', 'You set a daily limit per student.'),
        freeCap ? L('स्वतंत्र छात्र अपने प्लान से इस्तेमाल करते हैं।', 'Students on their own use the questions in their own plan.') : null,
      ]
        .filter(Boolean)
        .join(' '),
    },
    {
      id: 'syllabus-photo',
      q: L('क्या मेरा बच्चा स्कूल के सिलेबस की फ़ोटो से सीख सकता है?', 'Can my child learn from a photo of the school syllabus?'),
      a: facts.syllabusPhotoLive
        ? facts.topicLessonsLive
          ? L(
              'हाँ। "मेरे विषय" में स्कूल के सिलेबस की फ़ोटो भेजें, ट्यूटर उसके टॉपिक पढ़ लेता है और उन्हीं पर पढ़ाई, उदाहरण और अभ्यास शुरू हो जाते हैं।',
              'Yes. Send a photo of the school syllabus in My subjects, and the tutor reads its topics and starts teaching, with examples and practice, on exactly those.',
            )
          : L(
              'हाँ। "मेरे विषय" में स्कूल के सिलेबस की फ़ोटो भेजें, और ट्यूटर उसके टॉपिक पढ़ लेता है। हर टॉपिक पर पढ़ाना जल्द आ रहा है।',
              'Yes. Send a photo of the school syllabus in My subjects, and the tutor reads its topics. Teaching each one is coming soon.',
            )
        : L(
            'अभी नहीं, यह जल्द आ रहा है। तब तक "मेरे विषय" में अपने टॉपिक खुद टाइप करके जोड़े जा सकते हैं।',
            'Not yet — this is coming soon. Until then, topics can be typed in by hand in My subjects.',
          ),
    },
    {
      id: 'demo',
      q: L('डेमो में क्या होता है?', 'What happens in the demo?'),
      a: trial
        ? L(
            `एक छोटी वीडियो या फ़ोन कॉल। हम आपकी परीक्षाओं और बैचों के साथ RajyaRank दिखाते हैं और ${trial.maxStudents} छात्रों तक का ${trial.days} दिन का मुफ़्त ट्रायल शुरू करते हैं।`,
            `A short video or phone call. We show RajyaRank with your exams and batches and set up your free ${trial.days}-day trial for up to ${trial.maxStudents} students.`,
          )
        : L('एक छोटी वीडियो या फ़ोन कॉल। हम आपकी परीक्षाओं और बैचों के साथ RajyaRank दिखाते हैं।', 'A short video or phone call. We show RajyaRank with your exams and batches.'),
    },
  ];
}

export const adminFaqs = (rows: FaqView[] | null, hi: boolean): Faq[] =>
  (rows ?? []).map((f) => ({ id: f.id, q: hi ? f.questionHi : f.questionEn, a: hi ? f.answerHi : f.answerEn }));

/** Google requires this to match what the page shows, so build both from the
 *  same list. */
export const faqJsonLd = (faqs: Faq[]) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
});
