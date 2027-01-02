import { planIncludes } from '@/lib/plans';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import type {
  BlogPostSummary,
  ContentProductView,
  Exam,
  FaqView,
  MarketingBannerView,
  MobileAppLatestReleaseView,
  PartnerInstituteView,
  PlatformStatsView,
  ProductView,
  State,
  TestimonialView,
} from '@rajyarank/contracts';
import { AnnouncementBanner } from '@/components/AnnouncementBanner';
import { BackToTopButton } from '@/components/BackToTopButton';
import { CoursesFilterGrid } from '@/components/CoursesFilterGrid';
import { DemoBand } from '@/components/DemoBand';
import { DemoQuiz } from '@/components/DemoQuiz';
import { PublicHeader } from '@/components/PublicHeader';
import { AppPhone, DashboardCard, HeroPhone, PracticeCard } from '@/components/site/mockups';
import {
  BTN_INK,
  BTN_ON_INK,
  BTN_OUTLINE,
  BTN_SAFFRON,
  Badge,
  ClosingCta,
  FaqList,
  H1,
  H2,
  Icon,
  Kicker,
  SectionHead,
  SiteFooter,
  TEXT_LINK,
  WRAP,
  type ICONS,
  type Status,
} from '@/components/site/ui';
import { cookies } from 'next/headers';
import { apiFetchServer } from '@/lib/api';
import { toFilterableCourses, type CourseListItem } from '@/lib/courses';
import { resolveLocale } from '@/lib/i18n';
import { adminFaqs, faqJsonLd, siteFaqs } from '@/lib/marketing-faq';
import { askItPhrase, count, getPlanExams, getSiteFacts, planOf, rupees, shownStats, starterOf } from '@/lib/site';
import { SITE_CLASS } from '@/lib/site-fonts';
import { getMe } from '@/lib/student';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

const SECTION = 'py-16 md:py-[88px]';
/** Exam chips, each linking to the first of its exams that is in the
 *  catalogue. One with none is left out. */
const EXAM_CHIPS: [string[], string, string][] = [
  [['UPSC_CSE'], 'UPSC', 'UPSC'],
  [['SSC_CGL', 'SSC_CHSL'], 'SSC CGL', 'SSC CGL'],
  [['RRB_NTPC', 'RRB_GROUP_D'], 'रेलवे', 'Railways'],
  [['IBPS_PO', 'IBPS_CLERK'], 'IBPS', 'IBPS'],
  [['SBI_PO', 'SBI_CLERK'], 'SBI', 'SBI'],
  [['BPSC_CCE', 'BPSC_PT'], 'BPSC', 'BPSC'],
  [['UP_PSC_CCE'], 'UPPSC', 'UPPSC'],
  [['MP_PSC_CCE'], 'MPPSC', 'MPPSC'],
  [['BPSSC_SI'], 'बिहार पुलिस SI', 'Bihar Police SI'],
  [['UPSC_NDA'], 'NDA', 'NDA'],
  [['CTET'], 'CTET', 'CTET'],
  [['BPSC_TRE'], 'शिक्षक भर्ती TRE', 'Teaching TRE'],
];
const TINTS = ['bg-site-cream', 'bg-site-sky', 'bg-site-mint', 'bg-site-lilac'];
type IconName = keyof typeof ICONS;

/** What search results show for the home page. Only what is live today: school
 *  classes and RajyaRank AI Tutor sit behind switches, so they are not claimed. */
export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'RajyaRank: सरकारी परीक्षा की तैयारी, हिंदी और अंग्रेज़ी में' : 'RajyaRank: Government exam prep in Hindi and English';
  const description = hi
    ? 'पूरे भारत के छात्रों के लिए UPSC, SSC, रेलवे, बैंकिंग और पुलिस परीक्षा की तैयारी: वीडियो क्लास, नोट्स, अभ्यास और रिवीज़न, करेंट अफेयर्स और हर दिन का स्टडी प्लान।'
    : 'Prepare for UPSC, SSC, Railways, Banking and Police exams from anywhere in India: video classes, notes, practice and revision, current affairs and a daily study plan.';
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: `/${locale}`, languages: { 'hi-IN': '/hi', 'en-IN': '/en', 'x-default': '/en' } },
    openGraph: { type: 'website', siteName: 'RajyaRank', locale: hi ? 'hi_IN' : 'en_IN', title, description, url: `${SITE}/${locale}`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function LandingPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);

  const cookie = (await cookies()).toString();
  const [me, facts, courseList, products, institutes, states, examList, testimonials, faqRows, contentProducts, platformStats, androidRelease, banner, posts] = await Promise.all([
    getMe(cookie),
    getSiteFacts(),
    apiFetchServer<CourseListItem[]>('/courses', ''),
    apiFetchServer<ProductView[]>('/products', ''),
    apiFetchServer<PartnerInstituteView[]>('/institutes', ''),
    apiFetchServer<State[]>('/states', ''),
    apiFetchServer<Exam[]>('/exams', ''),
    apiFetchServer<TestimonialView[]>('/testimonials', ''),
    apiFetchServer<FaqView[]>('/faqs', ''),
    apiFetchServer<ContentProductView[]>('/content-products', ''),
    apiFetchServer<PlatformStatsView>('/platform-stats', ''),
    apiFetchServer<MobileAppLatestReleaseView | null>('/app-releases/android/latest', ''),
    apiFetchServer<MarketingBannerView | null>('/marketing-banner', ''),
    apiFetchServer<BlogPostSummary[]>('/blog', ''),
  ]);
  const isStudent = me?.kind === 'STUDENT';
  const courses = toFilterableCourses(courseList ?? [], products ?? []).slice(0, 24);
  const examPlans = (products ?? []).filter((p) => p.kind === 'SUBSCRIPTION');
  const partners = (institutes ?? []).filter((o) => o.publicCount + o.instituteCount > 0);
  const examId = new Map((examList ?? []).map((e) => [e.code, e.id]));
  const examChips = EXAM_CHIPS.flatMap(([codes, labelHi, labelEn]) => {
    const id = codes.map((c) => examId.get(c)).find(Boolean);
    return id ? [{ href: `/${locale}/exams/${id}`, label: hi ? labelHi : labelEn }] : [];
  });
  const stats = [
    ...(facts.schoolClasses ? [{ value: L('नर्सरी–12', 'Nursery–12'), label: L('स्कूल की कक्षाएँ', 'School classes') }] : []),
    ...shownStats(platformStats, hi),
    { value: '2', label: L('भाषाएँ, हिंदी और अंग्रेज़ी', 'Languages, Hindi and English') },
  ];

  const tutorStatus: Status = facts.tutorLive ? 'live' : 'starting';
  const trial = facts.institute?.trial;
  const starter = starterOf(facts);
  const pack = facts.institute?.creditPacks[0];
  const freePlan = planOf(facts, 'FREE');
  const classPlan = planOf(facts, 'CLASS');

  const tutorCards: [Status, string, string][] = [
    [tutorStatus, L('जवाब से पहले संकेत', 'Hints before answers'), L('जवाब थमाने की जगह कदम-दर-कदम आपको जवाब तक ले जाता है।', 'Works you towards the answer step by step instead of handing it out.')],
    [tutorStatus, L('आपके लिए बना अभ्यास', 'Practice made for you'), L('अभी सीखे टॉपिक पर छोटे अभ्यास सेट।', 'Short practice sets on the topic you just learned.')],
    [tutorStatus, L('परीक्षा की जानकारी, स्रोत के साथ', 'Exam facts with a source'), L('तारीख, फ़ीस और पात्रता सिर्फ़ आधिकारिक सूचनाओं से, लिंक के साथ।', 'Dates, fees and eligibility only from official notices, with the link.')],
    [facts.expertDoubtsLive ? 'live' : 'starting', L('ज़रूरत पर एक इंसान', 'A person when needed'), L('सवाल RajyaRank विशेषज्ञ या आपके अपने शिक्षक तक जाते हैं।', 'Doubts go to a RajyaRank expert or your own teacher.')],
    // One of the two can be on before the other.
    facts.askByPhoto && !facts.askByVoice
      ? ['live', L('फ़ोटो से पूछें', 'Ask with a photo'), L('किताब के सवाल की फ़ोटो लें और कदम-दर-कदम संकेत पाएँ।', 'Photograph a sum from your book and get step-by-step hints.')]
      : [facts.askByPhoto && facts.askByVoice ? 'live' : 'coming', L('फ़ोटो या आवाज़ से पूछें', 'Ask by photo or voice'), L('किताब के सवाल की फ़ोटो लें, या बस बोल दें।', 'Photograph a sum from your book, or just say it.')],
    ['coming', L('कोई भी परीक्षा, कोई भी सिलेबस', 'Any exam, any syllabus'), L('परीक्षा का नाम बताएँ और ट्यूटर आपके साथ उसका सिलेबस बनाएगा।', 'Name your exam and the tutor builds its syllabus with you.')],
  ];
  const toolkit: [IconName, string, string][] = [
    ['calendar', L('दैनिक स्टडी प्लान', 'Daily study plan'), L('हर दिन क्या पढ़ना है: पाठ, अभ्यास, करेंट अफेयर्स और रिवीज़न।', 'What to study each day: lessons, practice, current affairs and revision.')],
    ['play', L('छोटे कॉन्सेप्ट वीडियो', 'Short concept videos'), L('कम डेटा में चलने वाले चैप्टर-वाइज़ वीडियो, जहाँ छोड़ा वहीं से शुरू।', 'Chapter-wise videos that run on low data, with resume playback.')],
    ['file', L('सुरक्षित नोट्स', 'Protected notes'), L('कोर्स से जुड़े PDF, बुकमार्क और रिवीज़न के लिए छोटे नोट्स।', 'Course-linked PDFs, bookmarks and revision-friendly short notes.')],
    // RajyaRank publishes no mock tests — only claim AI-made tests (the
    // student's own, from their syllabus) while that switch is on.
    ...(facts.aiTestsLive ? [['chart', L('खुद के बनाए स्मार्ट टेस्ट', 'Smart tests you make yourself'), L('अपने सिलेबस से AI टेस्ट बनाएँ — सटीकता, समय, कमज़ोर टॉपिक और विस्तृत समाधान के साथ।', 'Make AI tests from your own syllabus — with accuracy, time, weak topics and detailed solutions.')] as [IconName, string, string]] : []),
    ['history', L('रिवीज़न सेंटर', 'Revision centre'), L('गलत प्रश्न, बुकमार्क और बाकी पाठ एक ही जगह।', 'Wrong questions, bookmarks and pending lessons in one place.')],
    ['star', L('कमज़ोर टॉपिक पर री-टेस्ट', 'Re-tests on weak topics'), L('जो टॉपिक गलत हुए, वे कुछ दिन बाद छोटे री-टेस्ट में लौटते हैं।', 'Topics you got wrong come back for a short re-test a few days later.')],
    ['bell', L('परीक्षा अलर्ट', 'Exam alerts'), L('आधिकारिक सूचना, एडमिट कार्ड, आंसर की और ज़रूरी तारीखों के रिमाइंडर।', 'Official notices, admit cards, answer keys and important-date reminders.')],
    ['chat', L('डाउट सपोर्ट', 'Doubt support'), L('टेक्स्ट या इमेज से पूछें; शिक्षक या RajyaRank विशेषज्ञ जवाब देते हैं।', 'Ask by text or image; a teacher or RajyaRank expert answers.')],
  ];
  const offers: [string, string, string][] = [
    [courses.length ? '#courses' : `/${locale}/courses`, L('संस्थानों के कोर्स', 'Courses from institutes'), L('सभी के लिए खुले, संस्थान के अपने छात्रों के लिए विशेष कीमत पर।', 'Open to everyone, with a special price for the institute’s own students.')],
    [`/${locale}/content`, L('सिर्फ़ वही खरीदें जो चाहिए', 'Buy only what you need'), L('एक वीडियो, PDF, टेस्ट या पैक, पूरे कोर्स के बिना।', 'A single video, PDF, test or pack, without a whole course.')],
    [`/${locale}/signup`, L('लाइव क्लासेज़', 'Live classes'), L('ऐप के अंदर ही डाउट-क्लियरिंग, रिमाइंडर, रिकॉर्डिंग और उपस्थिति के साथ।', 'Doubt clearing inside the app, with reminders, recordings and attendance.')],
    ['#daily-quiz', L('एक नमूना प्रश्न आज़माएँ', 'Try a sample question'), L('दैनिक क्विज़ का डेमो बिना खाते के काम करता है।', 'The daily-quiz demo works without an account.')],
  ];
  const freeTools: [IconName, string, string][] = [
    ['calendar', L('अपना स्टडी प्लान बनाएँ', 'Build your own study plan'), L('कोई भी परीक्षा चुनें या उसका नाम लिखें, अपने विषय जोड़ें और रोज़ का प्लान पाएँ।', 'Pick any exam or type your own, add your topics and get a day-by-day plan.')],
    // RajyaRank-made tests only while the AI test maker switch is on.
    ...(facts.aiTestsLive ? [['pencil', L('खुद के प्रैक्टिस टेस्ट बनाएँ', 'Create your own practice tests'), L('अपने नोट्स से प्रश्न लिखें, पेस्ट करें या अपलोड करें और तुरंत स्कोर पाएँ।', 'Write, paste or upload questions from your notes and get scored instantly.')] as [IconName, string, string]] : []),
    ['upload', L('अपने पेपर पर अभ्यास करें', 'Practise on your own papers'), L('पिछले वर्ष का PDF अपलोड करें और उत्तर कुंजी जोड़ने पर स्कोर पाएँ।', 'Upload a previous-year PDF and get scored when you add the answer key.')],
  ];
  const access: [string, string][] = [
    [L('चुनें', 'Choose'), L('कोर्स, वीडियो, PDF, टेस्ट या रिवीज़न पैक।', 'A course, video, PDF, test or revision pack.')],
    [L('साइन इन करें', 'Sign in'), L('अपने संस्थान के छात्र के रूप में या खुद से।', 'As a student of your institute, or on your own.')],
    [L('सुरक्षित भुगतान करें', 'Pay securely'), L('UPI, कार्ड, नेट बैंकिंग या संस्थान कोड।', 'UPI, cards, net banking or an institute code.')],
    [L('तुरंत शुरू करें', 'Start at once'), L('एक्सेस तुरंत “मेरे कोर्स” में दिखता है।', 'Access appears immediately in My Courses.')],
  ];
  const benefits: [string, string, Status | null][] = [
    [L('शैक्षणिक प्रमुख डैशबोर्ड', 'Academic Head dashboard'), L('जोखिम वाले छात्र, बैच की प्रगति और रिपोर्ट।', 'Students at risk, batch progress and reports.'), null],
    [L('बैच और उपस्थिति', 'Batches and attendance'), L('थोक में छात्र जोड़ें; टाइमटेबल, उपस्थिति और छुट्टी के अनुरोध।', 'Add students in bulk; timetables, attendance and leave requests.'), null],
    [L('छात्रों के लिए RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor for students'), L('आपके AI क्रेडिट से, आपकी तय दैनिक सीमा के साथ।', 'Paid from your AI credits, with a daily limit you set.'), facts.tutorLive ? null : 'starting'],
    [L('स्टाफ़ के लिए AI सहायक', 'AI assistant for staff'), L('जोखिम वाले छात्रों को समझाता है और संदेश तैयार करता है, जिन्हें आप जाँचते हैं।', 'Explains at-risk students and drafts nudges for you to review.'), facts.staffAssistantLive ? null : 'starting'],
    [L('अपने कोर्स बेचें', 'Sell your courses'), L('सबके लिए, और अपने छात्रों के लिए अलग कीमत पर।', 'Publicly, with private pricing for your students.'), null],
    [L('अभिभावक की सहमति', 'Parent consent built in'), L('पूरे बैच की सहमति एक साथ दर्ज करें।', 'Record consent for a whole batch at once.'), facts.batchConsent ? null : 'starting'],
  ];

  const planExams = facts.onePlanList ? await getPlanExams() : [];
  const freeCap = freePlan?.dailyTutorQuestionCap;
  const prices: { dark?: boolean; who: string; tag: string; name: string; price: string; unit?: string; body: string; href: string; cta: string }[] = [
    {
      who: L('छात्र', 'Students'),
      tag: L('यहाँ से शुरू करें', 'Start here'),
      name: L('मुफ़्त', 'Free'),
      price: '₹0',
      body: [
        L('डेमो क्विज़, सिलेबस और स्टडी प्लान।', 'Demo quiz, syllabus and study plan.'),
        freeCap
          ? facts.tutorLive
            ? L(`रोज़ ${freeCap} RajyaRank AI ट्यूटर प्रश्न।`, `${freeCap} RajyaRank AI Tutor questions a day.`)
            : L(`शुरू होने पर रोज़ ${freeCap} RajyaRank AI ट्यूटर प्रश्न (नियोजित)।`, `${freeCap} RajyaRank AI Tutor questions a day from launch (planned).`)
          : '',
      ].join(' ').trim(),
      href: `/${locale}/signup`,
      cta: L('मुफ़्त शुरू करें', 'Start free'),
    },
    ...(classPlan
      ? [{
          dark: true,
          who: L('छात्र', 'Students'),
          tag: facts.onePlanList ? L('एक बार भुगतान', 'Pay once') : classPlan.trialDays ? L(`${classPlan.trialDays} दिन मुफ़्त`, `${classPlan.trialDays}-day free trial`) : L('मासिक', 'Monthly'),
          name: L('कक्षा या परीक्षा', 'Class or Exam'),
          price: rupees(classPlan.priceMonthlyMinor),
          unit: facts.onePlanList ? L(' / 1 महीना', ' / 1 month') : L('/माह', '/month'),
          body: [
            facts.onePlanList ? L('टैक्स सहित। जब तक आप ऑटोपे चालू न करें, अपने आप नहीं बढ़ता।', 'Taxes included. Doesn’t renew unless you turn on autopay.') : '',
            ...(facts.onePlanList ? planIncludes(classPlan, planExams.length > 0, hi).map((x) => `${x}${hi ? '।' : '.'}`) : [L('हर दिन ज़्यादा RajyaRank AI ट्यूटर प्रश्न।', 'More RajyaRank AI Tutor questions every day.')]),
            facts.parentPays ? L('18 से कम उम्र के लिए अभिभावक भुगतान करते हैं।', 'Parents pay for under-18s.') : '',
          ].join(' ').trim(),
          href: facts.onePlanList ? `/${locale}/pricing` : `/${locale}/ai-tutor#plans`,
          cta: L('सभी छात्र प्लान देखें', 'See all student plans'),
        }]
      : []),
    ...(starter
      ? [{
          who: L('संस्थान', 'Institutes'),
          tag: trial ? L(`${trial.days} दिन मुफ़्त`, `${trial.days}-day free trial`) : L('मासिक', 'Monthly'),
          name: hi ? starter.nameHi : starter.nameEn,
          price: rupees(starter.priceMonthlyMinor),
          unit: L('/माह', '/month'),
          body: [
            L(`${count(starter.maxActiveStudents)} छात्र और ${starter.maxStaffSeats} स्टाफ़ तक।`, `Up to ${count(starter.maxActiveStudents)} students and ${starter.maxStaffSeats} staff.`),
            trial ? L(`${trial.maxStudents} छात्रों के साथ ट्रायल।`, `Trial for ${trial.maxStudents} students.`) : '',
          ].join(' ').trim(),
          href: `/${locale}/request-demo`,
          cta: L('डेमो बुक करें', 'Book a demo'),
        }]
      : []),
    ...(pack
      ? [{
          who: L('संस्थान', 'Institutes'),
          tag: L('जितना इस्तेमाल, उतना भुगतान', 'Pay as you go'),
          name: L('AI क्रेडिट', 'AI credits'),
          price: L(`${rupees(pack.priceMinor)} से`, `From ${rupees(pack.priceMinor)}`),
          body: L(`${count(pack.credits)} क्रेडिट। 1 क्रेडिट यानी RajyaRank AI ट्यूटर का एक प्रश्न या स्टाफ़ सहायक का एक जवाब।`, `${count(pack.credits)} credits. 1 credit is one RajyaRank AI Tutor question or staff assistant reply.`),
          href: `/${locale}/request-demo/ai-pricing`,
          cta: L('लागत का अनुमान लगाएँ', 'Estimate your cost'),
        }]
      : []),
  ];

  const adminRows = adminFaqs(faqRows, hi);
  const faqs = [...siteFaqs(facts, hi), ...adminRows.slice(0, 5)];

  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'Organization', name: 'RajyaRank', url: SITE, logo: `${SITE}/logo.svg` },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'RajyaRank',
      url: SITE,
      potentialAction: { '@type': 'SearchAction', target: `${SITE}/${locale}/search?q={search_term_string}`, 'query-input': 'required name=search_term_string' },
    },
    faqJsonLd(faqs),
  ];

  return (
    <div className={`${SITE_CLASS} bg-white text-site-ink`}>
      <AnnouncementBanner banner={banner ?? null} locale={locale} />
      <PublicHeader locale={locale} me={me} />
      <main id="main" className="[&_section]:scroll-mt-[114px] min-[1320px]:[&_section]:scroll-mt-[68px]">
        {jsonLd.map((d) => <script key={d['@type']} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(d).replace(/</g, '\\u003c') }} />)}

        <section className="rr-on-ink overflow-hidden bg-site-ink text-white">
          <div className={`${WRAP} grid items-center gap-10 pb-12 pt-10 lg:grid-cols-[1.25fr_1fr] lg:gap-12 lg:pb-20 lg:pt-12`}>
            <div className="flex min-w-0 flex-col items-start gap-6">
              <span className="flex items-center gap-2 rounded-full bg-site-raised px-3.5 py-2 text-[13px] font-semibold text-site-saffron-soft">
                <span className="h-2 w-2 flex-none rounded-full bg-site-saffron" />
                {facts.tutorLive
                  ? L('नया: RajyaRank AI ट्यूटर, हिंदी और अंग्रेज़ी में', 'New: RajyaRank AI Tutor in Hindi and English')
                  : L('नया: RajyaRank AI ट्यूटर, हिंदी और अंग्रेज़ी में, जल्द शुरू', 'New: RajyaRank AI Tutor in Hindi and English, starting soon')}
              </span>
              <h1 className={`${H1} lg:text-[68px] lg:[&:lang(hi)]:text-[54px]`}>
                {hi ? (
                  <>किसी भी परीक्षा या कक्षा की तैयारी, <span className="text-site-saffron">RajyaRank AI ट्यूटर</span> के साथ</>
                ) : (
                  <>Prepare for any exam or class, with <span className="text-site-saffron">RajyaRank AI Tutor</span></>
                )}
              </h1>
              <p className="max-w-[560px] text-[17px] leading-[1.55] text-site-soft md:text-[19px]">
                {L(
                  `आसान भाषा में वीडियो क्लास, नोट्स, पिछले वर्षों के प्रश्न${facts.aiTestsLive ? ', खुद के बनाए AI अभ्यास टेस्ट' : ''} और हर दिन का अपना स्टडी प्लान। हिंदी-प्रथम, पूरे भारत के छात्रों के लिए।`,
                  `Video classes in simple language, notes, previous-year questions${facts.aiTestsLive ? ', AI practice tests you make yourself' : ''} and a personalised daily study plan. Hindi-first, for students all over India.`,
                )}
              </p>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap">
                <Link prefetch={false} href={`/${locale}/signup`} className={`${BTN_SAFFRON} sm:text-[17px]`}>{L('छात्र के रूप में मुफ़्त शुरू करें', 'Start free as a student')}</Link>
                <Link prefetch={false} href={`/${locale}/request-demo`} className={`${BTN_ON_INK} sm:text-[17px]`}>{L('अपने संस्थान के लिए डेमो बुक करें', 'Book a demo for your institute')}</Link>
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-site-soft">
                {[
                  L('मुफ़्त डेमो क्विज़', 'Free demo quiz'),
                  L('बिना लॉगिन सिलेबस देखें', 'Browse syllabus without login'),
                  L('कम डेटा पर चलता है', 'Works on low data'),
                  L('हिंदी + English', 'Hindi + English'),
                ].map((t) => <li key={t} className="flex items-center gap-1.5"><Icon name="tick" size={16} strokeWidth={3} className="text-site-mint-soft" />{t}</li>)}
              </ul>
            </div>
            <HeroPhone hi={hi} />
          </div>
        </section>

        <section id="exams" className="bg-site-cream" aria-label={L('परीक्षाएँ', 'Exams')}>
          <div className={`${WRAP} flex flex-wrap items-center gap-x-3 gap-y-2.5 py-5`}>
            <h2 className="mr-2 text-sm font-bold">{L('इनकी तैयारी करें', 'Prepare for')}</h2>
            {examChips.map((c) => <Chip key={c.href} href={c.href}>{c.label}</Chip>)}
            {facts.schoolClasses ? <Chip href={`/${locale}/ai-tutor#learners`}>{L('कक्षा 1 से 12', 'Class 1 to 12')}</Chip> : null}
            <Link prefetch={false} href={`/${locale}/exams`} className={`${TEXT_LINK} text-sm`}>{L('सभी परीक्षाएँ', 'All exams')}</Link>
          </div>
        </section>

        {stats.length >= 3 ? (
          <section aria-label={L('आँकड़े', 'In numbers')}>
            <dl className={`${WRAP} grid grid-cols-2 gap-6 py-12 md:flex md:flex-wrap md:gap-x-14 md:py-14`}>
              {stats.map((s) => (
                <div key={s.label} className="flex flex-col-reverse justify-end border-l-4 border-site-saffron pl-4">
                  <dt className="mt-1 text-sm text-site-body">{s.label}</dt>
                  <dd className="font-display text-[28px] font-extrabold leading-[1.1] md:text-4xl">{s.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        <section id="students">
          <div className={`${WRAP} grid gap-6 pb-16 pt-2 md:pb-20 lg:grid-cols-2`}>
            <PathCard tone="cream" icon="cap" kicker={L('छात्रों के लिए', 'For students')} title={facts.newStudentsWait ? L('संस्थान की ज़रूरत नहीं। मुफ़्त शुरू करें।', 'No institute needed. Start free.') : L('संस्थान की ज़रूरत नहीं। आज ही मुफ़्त शुरू करें।', 'No institute needed. Start today, free.')} href={`/${locale}/signup`} cta={L('मुफ़्त शुरू करें', 'Start free')}>
              {facts.schoolClasses
                ? L(
                    `सरकारी नौकरी के अभ्यर्थी और नर्सरी से कक्षा 12 तक के छात्र दैनिक प्लान से सीखते हैं${facts.aiTestsLive ? ', और अपने सिलेबस से खुद के AI टेस्ट बनाकर अभ्यास करते हैं' : ''}।`,
                    `Government job aspirants and school students from Nursery to Class 12 learn with the daily plan${facts.aiTestsLive ? ', and practise with AI tests they make themselves from their own syllabus' : ''}.`,
                  )
                : L(
                    `सरकारी नौकरी के अभ्यर्थी दैनिक प्लान से सीखते हैं${facts.aiTestsLive ? ', और अपने सिलेबस से खुद के AI टेस्ट बनाकर अभ्यास करते हैं' : ''}। नर्सरी से कक्षा 12 तक की स्कूली पढ़ाई जल्द शुरू होगी।`,
                    `Government job aspirants learn with the daily plan${facts.aiTestsLive ? ', and practise with AI tests they make themselves from their own syllabus' : ''}. School classes from Nursery to Class 12 are starting soon.`,
                  )}{' '}
              {facts.tutorLive ? L('साथ में RajyaRank AI ट्यूटर भी है।', 'RajyaRank AI Tutor is there to help too.') : L('RajyaRank AI ट्यूटर भी आने वाला है।', 'RajyaRank AI Tutor is on its way too.')}{' '}
              {facts.parentConfirms && facts.parentPays ? L('18 से कम उम्र के बच्चों के लिए अभिभावक पुष्टि करते हैं और भुगतान भी वही करते हैं।', 'Parents confirm for children under 18, and pay for their plans.') : null}
            </PathCard>
            <PathCard tone="ink" icon="building" kicker={L('कोचिंग और संस्थानों के लिए', 'For coaching and institutes')} title={L('बैच, टेस्ट और हर छात्र के लिए RajyaRank AI ट्यूटर', 'Run batches, tests and RajyaRank AI Tutor for every student')} href={`/${locale}/request-demo`} cta={L('मुफ़्त डेमो बुक करें', 'Book a free demo')}>
              {L('अपने सभी छात्रों को RajyaRank पर लाएँ: शैक्षणिक प्रमुख डैशबोर्ड, उपस्थिति, परिणाम और आपके नियंत्रण में AI क्रेडिट।', 'Bring all your students onto RajyaRank with an Academic Head dashboard, attendance, results and AI credits you control.')}{' '}
              {trial ? L(`${trial.days} दिन मुफ़्त आज़माएँ।`, `Try it free for ${trial.days} days.`) : null}
            </PathCard>
          </div>
        </section>

        <section id="ai-tutor" className="bg-site-sky">
          <div className={`${WRAP} ${SECTION} grid items-center gap-10 lg:grid-cols-[1.35fr_1fr] lg:gap-14`}>
            <div className="flex min-w-0 flex-col items-start gap-6">
              <SectionHead kicker={L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor')} kickerClass="!normal-case text-site-sky-ink" title={L('हर छात्र के लिए एक धैर्यवान शिक्षक, दिन में कभी भी', 'A patient teacher for every student, any time of day')} text={`${askItPhrase(hi, facts.askByPhoto, facts.askByVoice)} ${L('यह जवाब थमाने की जगह कदम-दर-कदम सिखाता है, और परीक्षा की तारीख व फ़ीस जैसी जानकारी सिर्फ़ आधिकारिक सूचनाओं से, लिंक के साथ देता है।', 'It teaches step by step instead of handing out answers, and it takes facts like exam dates and fees only from official notices, with the link.')}`} />
              <div className="grid w-full gap-3.5 sm:grid-cols-2">
                {tutorCards.map(([status, title, body]) => (
                  <article key={title} className="flex flex-col gap-1.5 rounded-[18px] bg-white p-[18px]">
                    <div className="flex items-start justify-between gap-2"><h3 className="text-base font-bold leading-snug">{title}</h3><Badge status={status} hi={hi} /></div>
                    <p className="text-sm leading-[1.5] text-site-body">{body}</p>
                  </article>
                ))}
              </div>
              <Link prefetch={false} href={`/${locale}/ai-tutor`} className={BTN_INK}>{L('RajyaRank AI ट्यूटर कैसे काम करता है', 'See how RajyaRank AI Tutor works')}</Link>
            </div>
            <PracticeCard hi={hi} />
          </div>
        </section>

        <section id="features">
          <div className={`${WRAP} ${SECTION} flex flex-col gap-8`}>
            <SectionHead kicker={L('सिर्फ़ वीडियो नहीं', 'Not just videos')} title={L('तैयारी का पूरा सिस्टम', 'A complete preparation system')} text={L('हर फ़ीचर छात्र को साफ़ दिशा, अभ्यास और अपने प्रदर्शन की जानकारी देने के लिए है।', 'Every feature exists to give students clear direction, practice and performance feedback.')} />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {toolkit.map(([icon, title, body], i) => (
                <article key={title} className="flex gap-4 rounded-lg border border-site-rule p-5 sm:flex-col sm:gap-2.5 sm:p-[22px]">
                  <span className={`grid h-[46px] w-[46px] flex-none place-items-center rounded-md ${TINTS[i % 4]}`}><Icon name={icon} /></span>
                  <div><h3 className="text-[17px] font-bold">{title}</h3><p className="mt-1 text-sm leading-[1.55] text-site-body sm:mt-2">{body}</p></div>
                </article>
              ))}
            </div>
            <div className="rr-on-ink grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {offers.map(([href, title, body]) => (
                <Link key={title} prefetch={false} href={href} className="flex flex-col gap-1.5 rounded-lg bg-site-ink p-[22px] text-white transition-colors hover:bg-site-raised">
                  <h3 className="text-[17px] font-bold">{title}</h3>
                  <p className="text-sm leading-[1.55] text-site-soft">{body}</p>
                </Link>
              ))}
            </div>
            <div className="rounded-panel bg-site-cream p-6 md:p-8">
              <h3 className="font-display text-2xl font-extrabold">{L('हर खाते के साथ मुफ़्त', 'Free with every account')}</h3>
              <p className="mt-1 text-[15px] text-site-body">{L('न संस्थान चाहिए, न कोर्स खरीदना।', 'No institute and no course to buy.')}</p>
              <div className="mt-6 grid gap-6 md:grid-cols-3">
                {freeTools.map(([icon, title, body]) => (
                  <div key={title} className="flex gap-3">
                    <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-white"><Icon name={icon} size={20} /></span>
                    <div><h4 className="font-bold">{title}</h4><p className="mt-1 text-sm leading-[1.55] text-site-body">{body}</p></div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {courses.length ? (
          <section id="courses" className="bg-site-mist">
            <div className={`${WRAP} ${SECTION} flex flex-col gap-8`}>
              <SectionHead kicker={L('संस्थानों से कोर्स', 'Courses from institutes')} title={L('अभी उपलब्ध कोर्स', 'Courses available now')} text={L('सभी के लिए खुले, संस्थान के अपने छात्रों के लिए विशेष कीमत पर।', 'Open to everyone, with a special price for the institute’s own students.')} />
              <CoursesFilterGrid courses={courses} states={(states ?? []).filter((s) => courses.some((c) => c.stateId === s.id)).map(asRef)} exams={(examList ?? []).filter((e) => courses.some((c) => c.examId === e.id)).map(asRef)} locale={locale} mode="browse" isStudent={isStudent} />
              <Link prefetch={false} href={`/${locale}/courses`} className={`${BTN_OUTLINE} self-start`}>{L('सभी कोर्स देखें', 'View all courses')}</Link>
            </div>
          </section>
        ) : null}

        {contentProducts?.length ? (
          <section id="content">
            <div className={`${WRAP} ${SECTION} flex flex-col gap-8`}>
              <SectionHead kicker={L('अलग से खरीदें', 'Buy individually')} title={L('सिर्फ़ वही जो आपको चाहिए', 'Just the part you need')} text={L('पूरा कोर्स नहीं चाहिए? सिर्फ़ वह वीडियो, PDF, टेस्ट या पैक खरीदें।', 'Don’t need a whole course? Buy only the video, PDF, test or pack.')} />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {contentProducts.slice(0, 8).map((item) => {
                  const [icon, tint, kind] = CONTENT[item.kind];
                  return (
                    <Link key={item.id} prefetch={false} href={`/${locale}/content`} className="flex flex-col gap-3 rounded-lg border border-site-rule p-5 transition-colors hover:border-site-field">
                      <span className="flex items-center gap-2.5 text-[13px] font-bold text-site-body"><span className={`grid h-10 w-10 place-items-center rounded-xl text-site-ink ${tint}`}><Icon name={icon} size={20} /></span>{L(...kind)}</span>
                      <h3 className="font-bold leading-snug">{hi ? item.titleHi : item.titleEn}</h3>
                      <span className="mt-auto font-display text-xl font-extrabold">{rupees(item.priceMinor)}</span>
                    </Link>
                  );
                })}
              </div>
              <Link prefetch={false} href={`/${locale}/content`} className={`${BTN_OUTLINE} self-start`}>{L('सभी सामग्री देखें', 'View all study content')}</Link>
            </div>
          </section>
        ) : null}

        <section id="how">
          <div className={`${WRAP} border-t border-site-rule py-12 md:py-16`}>
            <h2 className="font-display text-2xl font-extrabold md:text-[28px]">{L('एक्सेस कैसे मिलता है', 'How access works')}</h2>
            <ol className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {access.map(([title, body], i) => (
                <li key={title} className="flex gap-3">
                  <span className="grid h-9 w-9 flex-none place-items-center rounded-xl bg-site-ink font-bold text-white" aria-hidden="true">{i + 1}</span>
                  <div><h3 className="font-bold">{title}</h3><p className="mt-0.5 text-sm leading-[1.55] text-site-body">{body}</p></div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="daily-quiz" className="bg-site-mint">
          <div className={`${WRAP} ${SECTION} grid items-center gap-10 lg:grid-cols-2`}>
            <div className="flex flex-col items-start gap-6">
              <SectionHead kicker={L('बिना लॉगिन, मुफ़्त अभ्यास', 'Free practice, no login')} kickerClass="text-site-mint-ink" title={L('अभी एक नमूना प्रश्न आज़माएँ', 'Try a sample question now')} text={L('दैनिक क्विज़ का यह डेमो बिना खाते के काम करता है। प्रगति सेव करने के लिए मुफ़्त साइन अप करें।', 'This daily-quiz demo works without an account. Sign up free to save your progress.')} />
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                <Link prefetch={false} href={`/${locale}/signup`} className={BTN_INK}>{L('मुफ़्त शुरू करें', 'Start free')}</Link>
                {/* RajyaRank publishes no tests itself — /tests is for an
                 * institute's own students (CLAUDE.md). Only point to making
                 * your own practice test, and only while that switch is on. */}
                {facts.aiTestsLive ? (
                  <Link prefetch={false} href={`/${locale}/my-quizzes`} className={BTN_OUTLINE}>{L('अपना प्रैक्टिस टेस्ट बनाएँ', 'Build your own practice test')}</Link>
                ) : null}
              </div>
            </div>
            <DemoQuiz locale={locale} />
          </div>
        </section>

        {testimonials?.length ? (
          <section id="stories">
            <div className={`${WRAP} ${SECTION} flex flex-col gap-8`}>
              <SectionHead kicker={L('छात्रों के अनुभव', 'Student feedback')} title={L('छात्र क्या कहते हैं', 'What students say')} />
              <div className="grid gap-4 md:grid-cols-3">
                {testimonials.map((r) => (
                  <figure key={r.id} className="flex flex-col gap-5 rounded-card bg-site-mist p-6">
                    <blockquote className="text-[17px] leading-[1.6]">{hi ? r.quoteHi : r.quoteEn}</blockquote>
                    <figcaption className="mt-auto flex items-center gap-3">
                      <span className="grid h-11 w-11 place-items-center rounded-xl bg-site-ink text-sm font-bold text-white" aria-hidden="true">{r.initials}</span>
                      <span><b className="block">{r.studentName}</b><span className="text-sm text-site-body">{r.examLabel}</span></span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        <section id="institutes" className="rr-on-ink bg-site-ink text-white">
          <div className={`${WRAP} ${SECTION}`}>
            <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14">
              <div className="flex min-w-0 flex-col gap-7">
                <SectionHead kicker={L('संस्थानों के लिए', 'For institutions')} kickerClass="text-site-saffron-soft" textClass="text-site-soft" title={L('अपने कोचिंग संस्थान को RajyaRank पर लाएँ', 'Bring your coaching institute onto RajyaRank')} text={L('कोचिंग सेंटर, स्कूल और NGO अपने सभी छात्रों को एक साथ जोड़ते हैं। बैच, टेस्ट और परिणाम एक ही जगह।', 'Coaching centres, schools and NGOs onboard all their students together, with one place for batches, tests and results.')} />
                <ul className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
                  {benefits.map(([title, body, status]) => (
                    <li key={title} className="flex items-start gap-3">
                      <span className="grid h-7 w-7 flex-none place-items-center rounded-[9px] bg-site-saffron text-site-ink"><Icon name="tick" size={16} strokeWidth={3} /></span>
                      <div className="flex flex-col items-start gap-1">
                        <h3 className="text-[15px] font-bold leading-snug">{title}</h3>
                        <p className="text-sm leading-[1.5] text-site-soft">{body}</p>
                        {status ? <Badge status={status} hi={hi} /> : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
              <DashboardCard hi={hi} />
            </div>
            {partners.length ? (
              <div className="mt-12 border-t border-site-line pt-7">
                <h3 className="text-sm font-bold text-site-soft">{L('RajyaRank पर संस्थान', 'Institutes on RajyaRank')}</h3>
                <ul className="mt-3 flex flex-wrap gap-2.5">
                  {partners.map((o) => <li key={o.id} className="rounded-full bg-site-raised px-4 py-2.5 text-sm font-semibold">{o.name}</li>)}
                </ul>
              </div>
            ) : null}
          </div>
        </section>

        <section id="book-demo" className="rr-on-saffron bg-site-saffron">
          <div className={`${WRAP} grid items-center gap-8 py-14 lg:grid-cols-[1fr_2.6fr] md:py-16`}>
            <div>
              <h2 className={`${H2} md:!text-[44px] lg:!text-[40px]`}>{L('मुफ़्त डेमो बुक करें', 'Book a free demo')}</h2>
              <p className="mt-2.5 text-[17px] leading-[1.55]">
                {L('अभी सिर्फ़ तीन जानकारी, बाकी कॉल पर।', 'Three fields now, the rest on the call.')}{' '}
                {trial ? L(`${trial.maxStudents} छात्रों तक ${trial.days} दिन का मुफ़्त ट्रायल, कार्ड की ज़रूरत नहीं।`, `${trial.days}-day free trial for up to ${trial.maxStudents} students, no card needed.`) : null}
              </p>
            </div>
            <DemoBand locale={locale} />
          </div>
        </section>

        <section id="pricing">
          <div className={`${WRAP} ${SECTION} flex flex-col gap-8`}>
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <h2 className={H2}>{L('सरल मूल्य', 'Simple pricing')}</h2>
              <Link prefetch={false} href={`/${locale}/pricing`} className={TEXT_LINK}>{examPlans.length ? L('Plus और Pro परीक्षा प्लान सहित पूरा मूल्य देखें', 'See full pricing, including Plus and Pro exam plans') : L('पूरा मूल्य देखें', 'See full pricing')}</Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {prices.map((p) => (
                <article key={p.name} className={`flex flex-col gap-2 rounded-card border p-[26px] ${p.dark ? 'rr-on-ink border-site-ink bg-site-ink text-white' : 'border-site-rule'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`text-xs font-bold uppercase tracking-[1px] [&:lang(hi)]:tracking-normal ${p.dark ? 'text-site-saffron-soft' : 'text-site-saffron-deep'}`}>{p.who}</span>
                    <span className="rounded-full bg-site-saffron px-2.5 py-1 text-xs font-bold text-site-ink">{p.tag}</span>
                  </div>
                  <h3 className="mt-1 text-xl font-bold">{p.name}</h3>
                  <p className="font-display text-[34px] font-extrabold leading-tight">{p.price}{p.unit ? <span className="text-lg">{p.unit}</span> : null}</p>
                  <p className={`text-sm leading-[1.55] ${p.dark ? 'text-site-soft' : 'text-site-body'}`}>{p.body}</p>
                  <Link prefetch={false} href={p.href} className="mt-auto flex min-h-[44px] items-center text-[15px] font-bold underline decoration-site-saffron decoration-2 underline-offset-4">{p.cta}</Link>
                </article>
              ))}
            </div>
            {examPlans.length ? (
              <div className="rounded-card bg-site-mist p-6">
                <h3 className="font-bold">{L('परीक्षा प्लान: एक बार भुगतान, कोई ऑटो-रिन्यू नहीं', 'Exam plans: pay once, no auto-renewal')}</h3>
                <ul className="mt-3 divide-y divide-site-rule">
                  {examPlans.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                      <span><b>{hi ? p.titleHi : p.titleEn}</b> <span className="text-sm text-site-body">{p.examId ? L('एक परीक्षा', 'One exam') : L('सभी परीक्षाएँ', 'All exams')}{p.validityDays ? L(`, ${p.validityDays} दिन`, `, ${p.validityDays} days`) : ''}</span></span>
                      <span className="font-bold">
                        {p.originalPriceMinor && p.originalPriceMinor > p.priceMinor ? <s className="mr-2 text-sm font-normal text-site-body">{rupees(p.originalPriceMinor)}</s> : null}
                        {p.priceMinor ? rupees(p.priceMinor) : L('मुफ़्त', 'Free')}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>

        {posts?.length ? (
          <section id="blog">
            <div className={`${WRAP} flex flex-col gap-6 border-t border-site-rule py-12 md:py-16`}>
              <h2 className="font-display text-2xl font-extrabold md:text-[28px]">{L('नए लेख', 'New on the blog')}</h2>
              <ul className="grid gap-4 md:grid-cols-3">
                {posts.slice(0, 6).map((p) => (
                  <li key={p.id}>
                    <Link prefetch={false} href={`/${locale}/blog/${p.slug}`} className="flex h-full flex-col gap-2 rounded-lg border border-site-rule p-5 transition-colors hover:border-site-field">
                      <span className="font-bold leading-snug">{hi ? p.titleHi : p.titleEn}</span>
                      <span className="mt-auto text-sm text-site-body">{L(`${p.readingMinutes} मिनट का लेख`, `${p.readingMinutes} min read`)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link prefetch={false} href={`/${locale}/blog`} className={`${TEXT_LINK} self-start`}>{L('सभी लेख', 'All articles')}</Link>
            </div>
          </section>
        ) : null}

        <section id="faq" className="bg-site-mist">
          <div className={`${WRAP} ${SECTION} grid gap-10 lg:grid-cols-[1fr_1.9fr] lg:gap-12`}>
            <div>
              <h2 className={H2}>{L('सामान्य प्रश्न', 'Common questions')}</h2>
              <p className="mt-3 text-base leading-[1.6] text-site-body">
                {L('अब भी कोई सवाल है?', 'Still unsure?')}{' '}
                <Link prefetch={false} href={`/${locale}/request-demo`} className={TEXT_LINK}>{L('डेमो बुक करें', 'Book a demo')}</Link>{' '}
                {L('और सीधे हमसे पूछें।', 'and ask us directly.')}
              </p>
              {adminRows.length > 5 ? <Link prefetch={false} href={`/${locale}/faq`} className={TEXT_LINK}>{L('सभी सामान्य प्रश्न देखें', 'View all questions')}</Link> : null}
            </div>
            <FaqList faqs={faqs} />
          </div>
        </section>

        <section id="app">
          <div className={`${WRAP} ${SECTION} grid items-center gap-10 md:grid-cols-[1.2fr_1fr]`}>
            <div className="flex flex-col items-start gap-6">
              <SectionHead kicker={androidRelease ? L('अब Android पर उपलब्ध', 'Now available on Android') : L('मोबाइल ऐप', 'Mobile app')} title={L('जहाँ भी हों, वहीं पढ़ाई करें', 'Study anywhere with the RajyaRank app')} text={L('डैशबोर्ड, कोर्स, टेस्ट और भुगतान आपके फ़ोन पर।', 'Dashboard, courses, tests and payments, on your phone.')} />
              <ul className="grid gap-2.5 text-[15px]">
                {[
                  L('धीमे इंटरनेट के लिए बना कम-डेटा वीडियो प्लेयर', 'A low-data video player built for slow connections'),
                  L('रिवीज़न और टेस्ट के रिमाइंडर', 'Notifications for revision and test reminders'),
                  L('वेबसाइट जैसा ही सुरक्षित भुगतान', 'The same secure checkout as the website'),
                ].map((line) => <li key={line} className="flex gap-2.5"><Icon name="tick" size={18} strokeWidth={3} className="mt-0.5 text-site-mint-ink" />{line}</li>)}
              </ul>
              {androidRelease ? (
                <div className="flex flex-wrap items-center gap-4">
                  <a href={androidRelease.downloadUrl} className={`${BTN_INK} gap-2`}><Icon name="download" size={20} />{L('Android के लिए डाउनलोड करें', 'Download for Android')}</a>
                  <span className="text-sm text-site-body">v{androidRelease.versionName} · {(androidRelease.sizeBytes / (1024 * 1024)).toFixed(0)} MB · APK · Android 8.0+</span>
                </div>
              ) : (
                <Badge status="coming" hi={hi} />
              )}
              {androidRelease && (hi ? androidRelease.releaseNotesHi : androidRelease.releaseNotesEn) ? <p className="max-w-md text-sm text-site-body">{hi ? androidRelease.releaseNotesHi : androidRelease.releaseNotesEn}</p> : null}
            </div>
            <AppPhone hi={hi} />
          </div>
        </section>

        <ClosingCta locale={locale} title={L('आज ही सीखना शुरू करें, या अपने संस्थान के बैचों के साथ RajyaRank देखें', 'Start learning today, or see RajyaRank with your institute’s batches')} />
      </main>
      <SiteFooter locale={locale} />
      <BackToTopButton locale={locale} />
    </div>
  );
}

const CONTENT: Record<ContentProductView['kind'], [IconName, string, [string, string]]> = {
  LESSON: ['play', 'bg-site-sky', ['पाठ', 'Lesson']],
  TEST: ['pencil', 'bg-site-cream', ['टेस्ट', 'Test']],
  BUNDLE: ['layers', 'bg-site-lilac', ['पैक', 'Pack']],
};

/** What the course filters need, and no more: it is sent to the browser. */
const asRef = ({ id, code, nameHi, nameEn }: { id: string; code: string; nameHi: string; nameEn: string }) => ({ id, code, nameHi, nameEn });

function Chip({ href, children }: { href: string; children: ReactNode }) {
  return <Link prefetch={false} href={href} className="flex min-h-[44px] items-center rounded-full border border-site-saffron-soft bg-white px-4 text-sm font-semibold hover:border-site-ink">{children}</Link>;
}

function PathCard({ tone, icon, kicker, title, children, href, cta }: { tone: 'cream' | 'ink'; icon: IconName; kicker: string; title: string; children: ReactNode; href: string; cta: string }) {
  const ink = tone === 'ink';
  return (
    <div className={`flex flex-col items-start gap-4 rounded-panel p-7 md:p-10 ${ink ? 'rr-on-ink bg-site-ink text-white' : 'bg-site-cream'}`}>
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-site-saffron text-site-ink"><Icon name={icon} size={28} /></span>
      <Kicker className={ink ? 'text-site-saffron-soft' : undefined}>{kicker}</Kicker>
      <h2 className="font-display text-[30px] font-extrabold leading-[1.1] md:text-4xl [&:lang(hi)]:text-[26px] [&:lang(hi)]:leading-[1.35] md:[&:lang(hi)]:text-[30px]">{title}</h2>
      <p className={`text-base leading-[1.6] ${ink ? 'text-site-soft' : 'text-site-body'}`}>{children}</p>
      <Link prefetch={false} href={href} className={`${ink ? BTN_SAFFRON : BTN_INK} mt-auto`}>{cta}</Link>
    </div>
  );
}
