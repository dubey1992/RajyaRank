import type { ReactNode } from 'react';
import type { FeatureKey, MeResponse, SignUpApprovalCounts } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';
import { can, isPaused } from '@/lib/permissions';
import type { NavLink, NavSection } from '@/components/SideNav';

/** Deliberately NOT 'use client' — this module is imported both by the
 *  client Shell component (for rendering) and by server page components
 *  like explore/page.tsx and dashboard/page.tsx (to call visibleNavItems/
 *  showsMerged* as plain server-side functions). A 'use client' file's
 *  non-component exports can't be called that way from server code, which
 *  is exactly the bug this split fixes. */

/** The signed-in staff member. `signUps` is there for a Super Admin only, and
 *  null when the running API is older than the page. */
export type AdminMe = MeResponse & { signUps?: SignUpApprovalCounts | null };

export interface NavItem {
  href: string;
  label: { hi: string; en: string };
  /** One-line "what this is for", shown on the Explore features page —
   *  never in the sidebar itself. */
  description: { hi: string; en: string };
  category: 'core' | 'students' | 'content' | 'tests' | 'finance' | 'marketing' | 'support' | 'platform';
  show: (me: MeResponse) => boolean;
  /** Hidden from everyone while this switch is off. */
  feature?: FeatureKey;
  /** Hidden for Super Admins too, who otherwise see all of SUPER_ADMIN_NAV. */
  hidden?: (me: AdminMe) => boolean;
  /** A number that waits for someone, shown beside the label. */
  badge?: (me: AdminMe) => number;
}

// Merged nav entries are permission-driven, not role-driven — ANY role that
// would otherwise see both halves of a pair (Academic Head, Content Admin, or
// any future role granted the same permissions via the Permission Matrix)
// gets the single merged item instead of two separate ones.
export const showsMergedStudents = (me: MeResponse) => can(me, 'user.manage') && can(me, 'course.manage') && !!me.orgId;
export const showsMergedContent = (me: MeResponse) => (can(me, 'content.publish') || can(me, 'content.edit_all')) && can(me, 'content.create');
// Exams & States and Official Notices have independent permissions
// (course.manage vs. content.create/content.review) — Teacher and Academic
// Reviewer each hold only the Official Notices half, so they keep seeing it
// standalone (see MERGE_GROUPS) rather than losing it behind a merged tab
// page they can't open.
export const showsMergedExams = (me: MeResponse) => can(me, 'course.manage') && (can(me, 'content.create') || can(me, 'content.review'));
// Same logic for Question Bank vs. Mock Tests (question.create vs.
// test.create/content.approve) — Academic Reviewer holds only content.approve.
export const showsMergedTests = (me: MeResponse) => can(me, 'question.create') && (can(me, 'test.create') || can(me, 'content.approve'));

const NAV = [
  { href: '/admin/dashboard', label: { hi: 'डैशबोर्ड', en: 'Dashboard' }, category: 'core', description: { hi: 'आपके संस्थान का सारांश — नामांकन, प्रगति और कमाई एक नज़र में।', en: 'Your institution at a glance — enrolments, progress, and earnings.' }, show: (me) => can(me, 'user.manage') || can(me, 'content.edit_all') || can(me, 'content.review') || me.roleKeys.includes('SUPER_ADMIN') || (can(me, 'course.manage') && !!me.orgId) },
  { href: '/admin/organizations', label: { hi: 'संस्थान प्रबंधन', en: 'Manage Institutions' }, category: 'platform', description: { hi: 'मंच पर हर संस्थान बनाएँ, निलंबित करें और निपटान देखें।', en: 'Create, suspend, and review settlements for every institution on the platform.' }, show: (me) => can(me, 'org.manage') },
  { href: '/admin/billing/plans', label: { hi: 'योजना प्रबंधन', en: 'Manage Plans' }, category: 'platform', description: { hi: 'संस्थानों के लिए सदस्यता योजनाएँ और बिलिंग नियम बनाएँ।', en: 'Define subscription plans and billing rules offered to institutions.' }, show: (me) => can(me, 'org.manage') || can(me, 'payment.manage') },
  // Whoever satisfies showsMerged*/above gets these instead of the standalone
  // pages below — see MERGE_GROUPS, which hides the standalone ones for them.
  // The pages themselves stay reachable directly for anyone who only has one
  // half (e.g. Teacher still gets a top-level Official Notices link).
  { href: '/admin/manage-students', label: { hi: 'छात्र प्रबंधन', en: 'Manage Students' }, category: 'students', description: { hi: 'अपने छात्रों की सूची देखें, जोखिम में छात्र खोजें और रेफ़रल ट्रैक करें।', en: 'View your student roster, spot at-risk students, and track referrals — all in one place.' }, show: showsMergedStudents },
  { href: '/admin/at-risk-students', label: { hi: 'इंटरवेंशन रडार', en: 'Intervention Radar' }, category: 'students', description: { hi: 'जो छात्र पिछड़ रहे हैं उन्हें पहले से पहचानें, इससे पहले कि वे छोड़ दें।', en: 'Spot students falling behind before they drop off, so staff can step in early.' }, show: (me) => can(me, 'user.manage') && !!me.orgId },
  { href: '/admin/reports', label: { hi: 'रिपोर्ट व एनालिटिक्स', en: 'Reports & Analytics' }, category: 'students', description: { hi: 'विषयवार प्रदर्शन, रुझान और लीडरबोर्ड के साथ गहरी रिपोर्ट।', en: 'Deep performance reports by subject, trend over time, and leaderboards.' }, show: (me) => can(me, 'reports.view') },
  { href: '/admin/reports/test-records', label: { hi: 'टेस्ट रिकॉर्ड', en: 'Test Records' }, category: 'tests', description: { hi: 'हर छात्र द्वारा दिए गए हर टेस्ट का पूरा, फ़िल्टर करने योग्य रिकॉर्ड।', en: 'A full, filterable record of every test every student has taken.' }, show: (me) => can(me, 'reports.view') },
  // Org-scoped (the backend throws for a caller with no orgId) — same gate
  // style as Intervention Radar above.
  { href: '/admin/reports/teachers', label: { hi: 'शिक्षक गतिविधि', en: 'Teacher Activity' }, category: 'students', description: { hi: 'हर शिक्षक की कक्षाएँ, छूटी हुई उपस्थिति और औसत उपस्थिति — पिछले 30 दिन।', en: "Every teacher's classes held, unmarked attendance, and average attendance — last 30 days." }, show: (me) => can(me, 'reports.view') && !!me.orgId },
  // These three are financial/institution-billing screens — deliberately
  // role-checked (ACADEMIC_HEAD, covers a co-Head too — they carry the same
  // role key) rather than permission-checked on course.manage, which Content
  // Admin also holds for unrelated, legitimate course-management reasons and
  // has no business seeing institution payment data. Matches the equivalent
  // `roles` restriction on the backend routes these pages call.
  { href: '/admin/student-payments', label: { hi: 'छात्र भुगतान', en: 'Student Payments' }, category: 'finance', description: { hi: 'आपके छात्रों द्वारा किए गए सभी भुगतानों का रिकॉर्ड।', en: 'A record of every payment your students have made.' }, show: (me) => me.roleKeys.includes('ACADEMIC_HEAD') && !!me.orgId },
  { href: '/admin/earnings', label: { hi: 'कमाई व भुगतान', en: 'Earnings & Payouts' }, category: 'finance', description: { hi: 'आपके संस्थान की कमाई और उपलब्ध पेआउट देखें।', en: "Track your institution's gross sales and the payout available to you." }, show: (me) => me.roleKeys.includes('ACADEMIC_HEAD') && !!me.orgId },
  { href: '/admin/billing', label: { hi: 'सदस्यता व बिलिंग', en: 'Subscription & Billing' }, category: 'finance', description: { hi: 'अपने संस्थान की RajyaRank सदस्यता योजना और बिल देखें।', en: "Manage your institution's RajyaRank subscription plan and invoices." }, show: (me) => me.roleKeys.includes('ACADEMIC_HEAD') && !!me.orgId },
  { href: '/admin/ai-credits', label: { hi: 'एआई क्रेडिट', en: 'AI Credits' }, category: 'finance', description: { hi: 'अपने संस्थान का एआई क्रेडिट बैलेंस देखें, टॉप-अप करें और एआई सहायक को रोकें/चालू करें।', en: "View your institution's AI-credit balance, top up, and pause/resume the AI assistant." }, show: (me) => me.roleKeys.includes('ACADEMIC_HEAD') && !!me.orgId },
  { href: '/admin/referrals', label: { hi: 'रेफ़रल', en: 'Referrals' }, category: 'students', description: { hi: 'अपना रेफ़रल कोड साझा करें और नए छात्र लाएँ।', en: 'Share your referral code and track the new students it brings in.' }, show: (me) => can(me, 'course.manage') && !!me.orgId },
  { href: '/admin/staff', label: { hi: 'स्टाफ़ प्रबंधन', en: 'Manage Staffs' }, category: 'core', description: { hi: 'अपनी टीम में सदस्य जोड़ें और उन्हें भूमिकाएँ दें।', en: 'Invite team members to your institution and assign them roles.' }, show: (me) => can(me, 'user.manage') },
  { href: '/admin/students', label: { hi: 'छात्र', en: 'Students' }, category: 'students', description: { hi: 'अपने सभी नामांकित छात्रों की सूची और उनकी प्रोफ़ाइल।', en: 'The full list of your enrolled students and their profiles.' }, show: (me) => can(me, 'user.manage') },
  { href: '/admin/roles', label: { hi: 'भूमिकाएँ व अनुमतियाँ', en: 'Roles & Permissions' }, category: 'core', description: { hi: 'हर भूमिका को कौन-सी अनुमतियाँ मिलें, यह तय करें।', en: 'Decide exactly which permissions each staff role is granted.' }, show: (me) => can(me, 'role.manage') },
  { href: '/admin/batches', label: { hi: 'बैच प्रबंधन', en: 'Manage Batches' }, category: 'content', description: { hi: 'बैच बनाएँ, समय-सारणी तैयार करें और छात्रों की सूची प्रबंधित करें।', en: 'Create batches, build timetables, and manage student rosters.' }, show: (me) => can(me, 'batch.manage') },
  { href: '/admin/leave-requests', label: { hi: 'अवकाश व स्वैप अनुरोध', en: 'Leave & Swap Requests' }, category: 'content', description: { hi: 'शिक्षकों के अवकाश अनुरोधों की समीक्षा करें और विकल्प शिक्षक नियुक्त करें।', en: "Review teachers' leave requests and assign substitutes." }, show: (me) => can(me, 'batch.manage') },
  { href: '/admin/attendance/today', label: { hi: 'उपस्थिति', en: 'Attendance' }, category: 'students', description: { hi: 'आज की सभी कक्षाओं की उपस्थिति एक जगह देखें और दर्ज करें।', en: "See and mark today's attendance across every batch in one place." }, show: (me) => can(me, 'attendance.view') },
  // Teacher's own personal landing page (ROLE_HOME_ROUTE.TEACHER) — role-checked
  // rather than permission-checked, same convention as the Student
  // Payments/Earnings/Billing entries above, since Content Admin/Academic Head
  // also hold attendance.view but have the full Attendance Today page instead.
  { href: '/admin/teacher/today', label: { hi: 'आज', en: 'Today' }, category: 'core', description: { hi: 'आपकी आज की कक्षाएँ, रोल-कॉल और बैच — एक नज़र में।', en: 'Your classes, roll calls, and batches for today, at a glance.' }, show: (me) => me.roleKeys.includes('TEACHER') },
  { href: '/admin/teacher/timetable', label: { hi: 'मेरी समय-सारणी', en: 'My timetable' }, category: 'core', description: { hi: 'आपकी साप्ताहिक समय-सारणी, दिन के अनुसार।', en: 'Your weekly class schedule, grouped by day.' }, show: (me) => me.roleKeys.includes('TEACHER') },
  { href: '/admin/teacher/batches', label: { hi: 'मेरे बैच', en: 'My batches' }, category: 'core', description: { hi: 'आपके बैच, उपस्थिति के अनुसार क्रमबद्ध — सबसे कम उपस्थिति वाले पहले।', en: 'Your batches, sorted by attendance — lowest first.' }, show: (me) => me.roleKeys.includes('TEACHER') },
  { href: '/admin/teacher/leave-requests', label: { hi: 'अवकाश अनुरोध', en: 'Leave Requests' }, category: 'core', description: { hi: 'अपनी आगामी कक्षाओं के लिए अवकाश का अनुरोध करें।', en: 'Request leave on your upcoming classes.' }, show: (me) => me.roleKeys.includes('TEACHER') },
  { href: '/admin/manage-exams', label: { hi: 'परीक्षा प्रबंधन', en: 'Manage Exams' }, category: 'content', description: { hi: 'परीक्षाएँ/राज्य सेट करें और उनसे जुड़ी आधिकारिक सूचनाएँ प्रबंधित करें।', en: 'Set up exams and states, and manage the official notices linked to them.' }, show: showsMergedExams },
  { href: '/admin/exams', label: { hi: 'परीक्षाएँ', en: 'Exams & States' }, category: 'content', description: { hi: 'आपके कोर्स जिन परीक्षाओं और राज्यों को लक्षित करते हैं, उनकी सूची।', en: 'The list of exams and states your courses target.' }, show: (me) => can(me, 'course.manage') },
  { href: '/admin/courses', label: { hi: 'कोर्स प्रबंधन', en: 'Manage Courses' }, category: 'content', description: { hi: 'कोर्स बनाएँ, पाठ जोड़ें और मूल्य निर्धारण सेट करें — यहीं से शुरू करें।', en: 'Create courses, add lessons, and set pricing — start here first.' }, show: (me) => can(me, 'course.manage') },
  // RajyaRank's own staff answer these. An institute sees its own on the course.
  { href: '/admin/course-suggestions', label: { hi: 'कोर्स के सुझाव', en: 'Course Suggestions' }, category: 'content', feature: 'shared_course_changes', description: { hi: 'RajyaRank के कोर्स के लिए संस्थानों के सुझाव देखें और जवाब दें।', en: 'See and answer institutes’ suggestions for RajyaRank’s own courses.' }, show: (me) => can(me, 'course.manage') && !me.orgId },
  { href: '/admin/manage-content', label: { hi: 'कंटेंट प्रबंधन', en: 'Manage Content' }, category: 'content', description: { hi: 'पाठ, दस्तावेज़ और प्रकाशन पाइपलाइन एक ही जगह प्रबंधित करें।', en: 'Manage lessons, documents, and the content publishing pipeline together.' }, show: showsMergedContent },
  { href: '/admin/content', label: { hi: 'कंटेंट', en: 'Content' }, category: 'content', description: { hi: 'सभी पाठों और दस्तावेज़ों की सूची, प्रकाशन स्थिति के साथ।', en: 'The full list of lessons and documents, with publish status.' }, show: (me) => can(me, 'content.publish') || can(me, 'content.edit_all') },
  { href: '/admin/marketing', label: { hi: 'मार्केटिंग सामग्री', en: 'Marketing Content' }, category: 'marketing', description: { hi: 'वेबसाइट और ऐप पर दिखने वाली प्रचार सामग्री प्रबंधित करें।', en: 'Manage the promotional content shown on the website and app.' }, show: (me) => can(me, 'marketing.manage') },
  { href: '/admin/blog', label: { hi: 'ब्लॉग', en: 'Blog' }, category: 'marketing', description: { hi: 'सार्वजनिक ब्लॉग पोस्ट लिखें और प्रकाशित करें।', en: 'Write and publish public blog posts.' }, show: (me) => can(me, 'marketing.manage') },
  { href: '/admin/announcements', label: { hi: 'घोषणाएँ', en: 'Announcements' }, category: 'marketing', description: { hi: 'छात्रों को ऐप के अंदर घोषणाएँ भेजें।', en: 'Push in-app announcements out to students.' }, show: (me) => can(me, 'marketing.manage') },
  { href: '/admin/mobile-releases', label: { hi: 'मोबाइल ऐप', en: 'Mobile App' }, category: 'platform', description: { hi: 'मोबाइल ऐप के संस्करण और रिलीज़ प्रबंधित करें।', en: 'Manage mobile app versions and releases.' }, show: (me) => can(me, 'app.manage') },
  { href: '/admin/feature-switches', label: { hi: 'फ़ीचर स्विच', en: 'Feature Switches' }, category: 'platform', description: { hi: 'किसी सुविधा को तुरंत बंद या चालू करें, या कुछ संस्थानों तक सीमित रखें।', en: 'Turn a feature off or on right away, or limit it to some institutes.' }, show: (me) => me.roleKeys.includes('SUPER_ADMIN') },
  { href: '/admin/student-menus', label: { hi: 'छात्र मेनू', en: 'Student menus' }, category: 'platform', description: { hi: 'तय करें कि हर उम्र-समूह के छात्र को साइड मेनू में कौन-से विकल्प दिखें।', en: 'Decide which menu items students in each age group see.' }, show: (me) => me.roleKeys.includes('SUPER_ADMIN') },
  { href: '/admin/my-content', label: { hi: 'मेरा कंटेंट', en: 'My Content' }, category: 'content', description: { hi: 'आपके द्वारा लिखा गया कंटेंट और उसकी समीक्षा स्थिति।', en: "Content you've authored and its review status." }, show: (me) => can(me, 'content.create') },
  { href: '/admin/review-queue', label: { hi: 'समीक्षा क़तार', en: 'Review Queue' }, category: 'content', description: { hi: 'प्रकाशन से पहले समीक्षा के लिए प्रतीक्षित कंटेंट।', en: 'Content waiting for your review before it goes live.' }, show: (me) => can(me, 'content.review') },
  { href: '/admin/current-affairs', label: { hi: 'करेंट अफेयर्स', en: 'Current Affairs' }, category: 'content', description: { hi: 'दैनिक करंट अफेयर्स लिखें और प्रकाशित करें।', en: 'Write and publish daily current affairs.' }, show: (me) => can(me, 'content.create') || can(me, 'content.review') },
  { href: '/admin/manage-tests', label: { hi: 'टेस्ट प्रबंधन', en: 'Manage Tests' }, category: 'tests', description: { hi: 'प्रश्न बैंक से टेस्ट बनाएँ, प्रकाशित करें और स्वीकृत करें।', en: 'Build tests from the question bank, publish them, and approve them.' }, show: showsMergedTests },
  { href: '/admin/question-bank', label: { hi: 'प्रश्न बैंक', en: 'Question Bank' }, category: 'tests', description: { hi: 'प्रश्न लिखें और टेस्ट बनाने के लिए संग्रहित करें।', en: 'Author questions and bank them for building tests.' }, show: (me) => can(me, 'question.create') },
  { href: '/admin/concepts', label: { hi: 'कॉन्सेप्ट ग्राफ़', en: 'Concept Graph' }, category: 'content', description: { hi: 'विषयों के बीच कॉन्सेप्ट संबंध मैप करें ताकि सिफ़ारिशें सटीक हों।', en: 'Map concept relationships across topics to power accurate recommendations.' }, show: (me) => can(me, 'course.manage') },
  // course.manage (coverage table), syllabus.moderate (kept AI-drafted
  // syllabus library) or shared_content.moderate (shared topic-session
  // content) shows this — all three platform-wide, also held by Super Admin.
  { href: '/admin/exam-syllabus-coverage', label: { hi: 'सिलेबस कवरेज', en: 'Syllabus Coverage' }, category: 'content', description: { hi: 'हर परीक्षा में कितने कॉन्सेप्ट में अभी तक कोई पाठ नहीं जुड़ा, यह देखें।', en: 'See how many concepts in each exam still have no lesson linked.' }, show: (me) => can(me, 'course.manage') || can(me, 'syllabus.moderate') || can(me, 'shared_content.moderate') },
  { href: '/admin/self-learning-readiness', label: { hi: 'स्कूल कंटेंट तैयारी', en: 'School Content Readiness' }, category: 'content', description: { hi: 'हर स्कूल कक्षा में कितने प्लेसमेंट प्रश्न प्रकाशित हैं और कौन सी कक्षा छात्रों के लिए तैयार है, यह देखें।', en: 'See how many placement questions are published per school class, and which classes are ready for students.' }, show: (me) => can(me, 'course.manage') },
  { href: '/admin/content-packs', label: { hi: 'कंटेंट पैक', en: 'Content Packs' }, category: 'content', description: { hi: 'कई पाठ और टेस्ट एक साथ एक कीमत पर बेचें।', en: 'Sell several lessons and tests together at one price.' }, show: (me) => can(me, 'course.manage') },
  { href: '/admin/official-notices', label: { hi: 'आधिकारिक सूचनाएँ', en: 'Official Notices' }, category: 'content', description: { hi: 'परीक्षा बोर्डों की आधिकारिक अधिसूचनाएँ जोड़ें और प्रकाशित करें।', en: "Add and publish exam boards' official notifications." }, show: (me) => can(me, 'content.create') || can(me, 'content.review') },
  { href: '/admin/mock-tests', label: { hi: 'मॉक टेस्ट', en: 'Mock Tests' }, category: 'tests', description: { hi: 'पूर्ण-लंबाई वाले मॉक टेस्ट बनाएँ और स्वीकृत करें।', en: 'Build and approve full-length mock tests.' }, show: (me) => can(me, 'test.create') || can(me, 'content.approve') },
  { href: '/admin/payments', label: { hi: 'भुगतान प्रबंधन', en: 'Manage Payments' }, category: 'finance', description: { hi: 'मंच पर हुए सभी भुगतानों की निगरानी करें।', en: 'Oversee every payment made across the platform.' }, show: (me) => can(me, 'payment.manage') },
  // Support Agent + Super Admin only — Academic Head also holds
  // support.manage (for Customer Lookup/Ratings Moderation below, both
  // unrelated to this queue) but no longer gets the ticket queue itself;
  // they handle lesson doubts via Doubt Queue instead. Role-checked rather
  // than permission-checked, matching support.service.ts's server-side gate.
  { href: '/admin/support', label: { hi: 'सहायता', en: 'Support' }, category: 'support', description: { hi: 'छात्रों की सहायता टिकट क़तार संभालें।', en: 'Work through the student support ticket queue.' }, show: (me) => me.roleKeys.includes('SUPPORT_AGENT') },
  // Separate from Support above — Teacher/Content Admin/Academic Reviewer
  // hold doubt.respond but not support.manage, and still need their own
  // queue (see doubts/page.tsx for the matching server-side gate).
  { href: '/admin/doubts', label: { hi: 'शंका समाधान', en: 'Doubt Queue' }, category: 'support', description: { hi: 'छात्रों द्वारा पाठों पर पूछे गए सवालों के जवाब दें।', en: "Answer questions students have asked on lessons." }, show: (me) => can(me, 'doubt.respond') },
  { href: '/admin/customer-lookup', label: { hi: 'ग्राहक खोज', en: 'Customer Lookup' }, category: 'support', description: { hi: 'किसी भी छात्र को खोजें और उसका खाता/भुगतान इतिहास देखें।', en: "Look up any student and view their account/payment history." }, show: (me) => can(me, 'support.manage') },
  // Super-Admin-only oversight tool, not a general support.manage feature —
  // deliberately role-checked rather than permission-checked, even though
  // Support Agent/Academic Head also hold support.manage (see below, and
  // students.service.ts#listIndependent for the matching server-side check).
  { href: '/admin/student-plans', label: { hi: 'छात्र प्लान', en: 'Student Plans' }, category: 'platform', description: { hi: 'बिना संस्थान वाले छात्रों के मुफ़्त दिन, प्लान और भुगतान देखें।', en: 'See the free days, plans and payments of students without an institute.' }, show: (me) => me.roleKeys.includes('SUPER_ADMIN') },
  { href: '/admin/independent-students', label: { hi: 'स्वतंत्र छात्र', en: 'Independent Students' }, category: 'platform', description: { hi: 'किसी संस्थान से न जुड़े छात्रों की निगरानी करें।', en: 'Oversee students who are not affiliated with any institution.' }, show: (me) => me.roleKeys.includes('SUPER_ADMIN') },
  {
    href: '/admin/sign-up-approvals', label: { hi: 'नए साइन अप', en: 'New sign-ups' }, category: 'platform',
    description: { hi: 'जिन नए छात्रों ने खुद साइन अप किया है, उन्हें मंज़ूर या अस्वीकार करें।', en: 'Approve or reject new students who signed up on their own.' },
    show: (me) => me.roleKeys.includes('SUPER_ADMIN'),
    hidden: ({ signUps: s }) => !s || !(s.switchedOn || s.waiting || s.rejected),
    badge: ({ signUps }) => signUps?.waiting ?? 0,
  },
  { href: '/admin/asked-exams', label: { hi: 'सबसे ज़्यादा माँगी गई परीक्षाएँ', en: 'Most-asked Exams' }, category: 'platform', description: { hi: 'देखें कि छात्र किन परीक्षाओं की तैयारी कर रहे हैं जिनका सिलेबस RajyaRank पर नहीं है।', en: 'See which exams students are studying for that have no RajyaRank syllabus.' }, show: (me) => me.roleKeys.includes('SUPER_ADMIN') },
  // Every institute, view only. The API checks the role and the switch too.
  { href: '/admin/all-students', label: { hi: 'सभी छात्र', en: 'All Students' }, category: 'students', feature: 'super_admin_oversight', description: { hi: 'हर संस्थान के छात्र एक सूची में देखें। यहाँ कुछ बदला नहीं जा सकता।', en: 'See every institute’s students in one list. View only.' }, show: (me) => me.roleKeys.includes('SUPER_ADMIN') },
  { href: '/admin/all-tests', label: { hi: 'सभी टेस्ट', en: 'All Tests' }, category: 'tests', feature: 'super_admin_oversight', description: { hi: 'हर संस्थान के टेस्ट, उनके प्रश्न और परिणाम देखें। यहाँ कुछ बदला नहीं जा सकता।', en: 'See every institute’s tests, their questions and results. View only.' }, show: (me) => me.roleKeys.includes('SUPER_ADMIN') },
  { href: '/admin/ratings', label: { hi: 'रेटिंग मॉडरेशन', en: 'Ratings Moderation' }, category: 'support', description: { hi: 'कोर्स रेटिंग और रिव्यू को मॉडरेट करें।', en: 'Moderate course ratings and reviews.' }, show: (me) => can(me, 'support.manage') },
  { href: '/admin/refunds', label: { hi: 'धनवापसी प्रबंधन', en: 'Refund Management' }, category: 'finance', description: { hi: 'धनवापसी के अनुरोध स्वीकृत करें और भेजे गए पैसे दर्ज करें।', en: 'Approve refund requests and record the money sent.' }, show: (me) => can(me, 'payment.manage') },
  { href: '/admin/activities', label: { hi: 'हाल की गतिविधियाँ', en: 'Recent Activities' }, category: 'platform', description: { hi: 'मंच पर हाल की स्टाफ़ कार्रवाइयों का ऑडिट लॉग।', en: 'An audit log of recent staff actions across the platform.' }, show: (me) => can(me, 'audit.view') },
] as const satisfies readonly NavItem[];

/** Literal union of every nav href — lets `feature-guide.ts` type its guide
 *  map as `Record<NavHref, FeatureGuide>` so a new link here with no
 *  matching guide entry fails the build instead of silently showing a blank
 *  "Read more" panel. */
export type NavHref = (typeof NAV)[number]['href'];

/** Super Admin is intentionally limited to platform-oversight sections only. */
const SUPER_ADMIN_NAV = new Set([
  '/admin/dashboard',
  '/admin/reports',
  '/admin/reports/test-records',
  '/admin/organizations',
  '/admin/billing/plans',
  '/admin/roles',
  // Super Admin already holds syllabus.moderate and shared_content.moderate
  // (see SUPER_ADMIN in packages/auth/src/permissions.ts) and the page itself
  // already lets them in (exam-syllabus-coverage/page.tsx) — this entry was
  // missing from this allowlist, so Super Admin had no way to reach a page
  // they were already permitted to open. Counts as "platform-oversight" per
  // the doc comment above: course.manage/syllabus.moderate/shared_content.moderate
  // are all platform-wide permissions, not institute-scoped ones.
  '/admin/exam-syllabus-coverage',
  '/admin/payments',
  '/admin/support',
  '/admin/customer-lookup',
  '/admin/student-plans',
  '/admin/independent-students',
  '/admin/sign-up-approvals',
  '/admin/all-students',
  '/admin/all-tests',
  '/admin/asked-exams',
  '/admin/ratings',
  '/admin/refunds',
  '/admin/activities',
  '/admin/marketing',
  '/admin/blog',
  '/admin/announcements',
  '/admin/mobile-releases',
  '/admin/feature-switches',
  '/admin/student-menus',
]);

/** Each merged nav entry hides its standalone halves for whoever qualifies
 *  for it (see showsMerged* above) — the pages themselves stay reachable
 *  directly for anyone who only has one half. Intervention Radar rides along
 *  with the Manage Students merge: it becomes a third tab there (see
 *  manage-students/page.tsx) whenever the merge applies, since
 *  showsMergedStudents already requires user.manage — Intervention Radar's
 *  own permission — so nothing is hidden that the merge doesn't also grant. */
const MERGE_GROUPS: { standaloneHrefs: string[]; applies: (me: MeResponse) => boolean }[] = [
  // Referrals rides along the same way Intervention Radar does (see the doc
  // comment above): showsMergedStudents already requires course.manage +
  // orgId, which is Referrals' own standalone gate, so nothing is hidden
  // that the merge doesn't also grant. A role with course.manage + orgId but
  // NOT user.manage (so showsMergedStudents is false) still sees the
  // standalone Referrals link — see /admin/referrals/page.tsx, unchanged.
  { standaloneHrefs: ['/admin/students', '/admin/student-payments', '/admin/at-risk-students', '/admin/referrals'], applies: showsMergedStudents },
  { standaloneHrefs: ['/admin/content', '/admin/my-content'], applies: showsMergedContent },
  { standaloneHrefs: ['/admin/exams', '/admin/official-notices'], applies: showsMergedExams },
  { standaloneHrefs: ['/admin/question-bank', '/admin/mock-tests'], applies: showsMergedTests },
];

/** The exact set of NAV entries a given user can see, after the Super Admin
 *  allowlist and the merge-group hiding — shared between the sidebar and the
 *  Explore features page so the two can never drift apart. */
export function visibleNavItems(me: AdminMe) {
  const isSuper = me.roleKeys.includes('SUPER_ADMIN');
  return NAV.filter((n) => (isSuper ? SUPER_ADMIN_NAV.has(n.href) : n.show(me)) && !('feature' in n && isPaused(me, n.feature)) && !('hidden' in n && n.hidden(me)))
    .filter((n) => !MERGE_GROUPS.some((g) => g.applies(me) && g.standaloneHrefs.includes(n.href)));
}

const CATEGORY_LABEL: Record<NavItem['category'], { hi: string; en: string }> = {
  core: { hi: 'मुख्य', en: 'Core' },
  students: { hi: 'छात्र', en: 'Students' },
  content: { hi: 'कंटेंट', en: 'Content' },
  tests: { hi: 'टेस्ट', en: 'Tests' },
  finance: { hi: 'वित्त', en: 'Finance' },
  marketing: { hi: 'मार्केटिंग', en: 'Marketing' },
  support: { hi: 'सहायता', en: 'Support' },
  platform: { hi: 'प्लेटफ़ॉर्म', en: 'Platform' },
};

/** Tiny stroke-icon helper matching the hand-rolled SVG convention used
 *  across the codebase (e.g. apps/web/components/StudentShell.tsx's ICONS
 *  map) — no icon library dependency. */
function CatIcon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className="h-full w-full" aria-hidden>
      {children}
    </svg>
  );
}

// One icon per category only — admin's ~39 links have no per-item icon set;
// the rail icon is the category's only distinct icon (see SideNav.tsx).
const CATEGORY_ICON: Record<NavItem['category'], ReactNode> = {
  core: (
    <CatIcon>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </CatIcon>
  ),
  students: (
    <CatIcon>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <circle cx="17" cy="9" r="2.3" />
      <path d="M15.3 13.3A5 5 0 0 1 21 20" />
    </CatIcon>
  ),
  content: (
    <CatIcon>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
    </CatIcon>
  ),
  tests: (
    <CatIcon>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 4V2h6v2" />
      <path d="m9 13 2 2 4-4" />
    </CatIcon>
  ),
  finance: (
    <CatIcon>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18" />
      <circle cx="16" cy="14" r="1" />
    </CatIcon>
  ),
  marketing: (
    <CatIcon>
      <path d="M11 5 4 9v6l7 4V5Z" />
      <path d="M15 9a3 3 0 0 1 0 6" />
      <path d="M6 15v4a1 1 0 0 0 1 1h1" />
    </CatIcon>
  ),
  support: (
    <CatIcon>
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
      <path d="M4 14h4v7H6a2 2 0 0 1-2-2v-5ZM20 14h-4v7h2a2 2 0 0 0 2-2v-5Z" />
    </CatIcon>
  ),
  platform: (
    <CatIcon>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 13 9 5 9-5" />
    </CatIcon>
  ),
};

/** Groups visibleNavItems(me)'s flat, permission-filtered output into the
 *  categories the rail + panel sidebar renders — category order follows
 *  first-appearance in NAV, never alphabetical, so it stays stable and
 *  matches the intentional ordering already in the NAV array above. */
export function groupedNavSections(me: AdminMe, locale: Locale): NavSection[] {
  const order: NavItem['category'][] = [];
  const buckets = new Map<NavItem['category'], NavLink[]>();
  for (const n of visibleNavItems(me)) {
    if (!buckets.has(n.category)) {
      buckets.set(n.category, []);
      order.push(n.category);
    }
    buckets.get(n.category)!.push({ href: n.href, label: locale === 'hi' ? n.label.hi : n.label.en, ...('badge' in n ? { badge: n.badge(me) } : {}) });
  }
  return order.map((category) => ({
    key: category,
    label: locale === 'hi' ? CATEGORY_LABEL[category].hi : CATEGORY_LABEL[category].en,
    icon: CATEGORY_ICON[category],
    items: buckets.get(category)!,
  }));
}
