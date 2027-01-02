import type { TestTypeValue } from '@rajyarank/contracts';
import type { Locale } from './i18n';

type Bi = { hi: string; en: string };
const pick = (b: Bi, locale: Locale) => (locale === 'hi' ? b.hi : b.en);

/** Title-case a dotted/underscored code as a readable fallback. */
function humanize(code: string): string {
  return code
    .replace(/[._]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

// ── Roles ────────────────────────────────────────────────────────────────────
const ROLE_LABELS: Record<string, Bi> = {
  STUDENT: { hi: 'छात्र', en: 'Student' },
  TEACHER: { hi: 'शिक्षक', en: 'Teacher' },
  QUESTION_SETTER: { hi: 'प्रश्न-सेटर', en: 'Question Setter' },
  ACADEMIC_REVIEWER: { hi: 'समीक्षक', en: 'Academic Reviewer' },
  CONTENT_ADMIN: { hi: 'कंटेंट एडमिन', en: 'Content Admin' },
  SUPPORT_AGENT: { hi: 'सहायता एजेंट', en: 'Support Agent' },
  SUPER_ADMIN: { hi: 'सुपर एडमिन', en: 'Super Admin' },
  ACADEMIC_HEAD: { hi: 'शैक्षणिक प्रमुख', en: 'Academic Head' },
};
export function roleLabel(key: string, locale: Locale): string {
  const b = ROLE_LABELS[key];
  return b ? pick(b, locale) : humanize(key);
}

// ── Permissions (label + one-line description) ────────────────────────────────
const PERMISSION_LABELS: Record<string, { label: Bi; desc: Bi }> = {
  'content.create': { label: { hi: 'कंटेंट बनाना', en: 'Create content' }, desc: { hi: 'नए पाठ/ड्राफ़्ट बनाना', en: 'Create new lessons/drafts' } },
  'content.edit_own': { label: { hi: 'अपना कंटेंट संपादित', en: 'Edit own content' }, desc: { hi: 'स्वयं बनाया कंटेंट संपादित करना', en: 'Edit content you created' } },
  'content.edit_all': { label: { hi: 'सभी कंटेंट संपादित', en: 'Edit all content' }, desc: { hi: 'किसी का भी कंटेंट संपादित करना', en: "Edit anyone's content" } },
  'content.submit_review': { label: { hi: 'समीक्षा हेतु भेजना', en: 'Submit for review' }, desc: { hi: 'ड्राफ़्ट समीक्षा हेतु भेजना', en: 'Send drafts to review' } },
  'content.review': { label: { hi: 'कंटेंट समीक्षा', en: 'Review content' }, desc: { hi: 'समीक्षा शुरू/टिप्पणी/सुधार', en: 'Start review, comment, request changes' } },
  'content.approve': { label: { hi: 'कंटेंट अनुमोदन', en: 'Approve content' }, desc: { hi: 'अनुमोदन/अस्वीकृति', en: 'Approve or reject content' } },
  'content.publish': { label: { hi: 'कंटेंट प्रकाशन', en: 'Publish content' }, desc: { hi: 'प्रकाशित/शेड्यूल करना', en: 'Publish or schedule content' } },
  'content.unpublish': { label: { hi: 'प्रकाशन हटाना', en: 'Unpublish content' }, desc: { hi: 'प्रकाशित कंटेंट हटाना', en: 'Take published content down' } },
  'content.archive': { label: { hi: 'कंटेंट संग्रह', en: 'Archive content' }, desc: { hi: 'कंटेंट संग्रहित करना', en: 'Archive content' } },
  'course.manage': { label: { hi: 'कोर्स प्रबंधन', en: 'Manage courses' }, desc: { hi: 'कोर्स संरचना बनाना/संपादित करना', en: 'Create & edit the course hierarchy' } },
  'question.create': { label: { hi: 'प्रश्न बनाना', en: 'Create questions' }, desc: { hi: 'प्रश्न बैंक में जोड़ना', en: 'Add to the question bank' } },
  'question.import': { label: { hi: 'प्रश्न आयात', en: 'Import questions' }, desc: { hi: 'CSV बल्क-इम्पोर्ट', en: 'Bulk CSV import' } },
  'test.create': { label: { hi: 'टेस्ट बनाना', en: 'Create tests' }, desc: { hi: 'टेस्ट व सेक्शन बनाना', en: 'Build tests & sections' } },
  'assignment.manage': { label: { hi: 'असाइनमेंट प्रबंधन', en: 'Manage assignments' }, desc: { hi: 'स्टाफ़ का स्कोप तय करना', en: 'Set staff scope' } },
  'user.invite': { label: { hi: 'स्टाफ़ आमंत्रण', en: 'Invite staff' }, desc: { hi: 'नए स्टाफ़ को आमंत्रित करना', en: 'Invite new staff' } },
  'user.manage': { label: { hi: 'स्टाफ़ प्रबंधन', en: 'Manage staff' }, desc: { hi: 'स्टाफ़ खाते देखना/प्रबंधित करना', en: 'View & manage staff accounts' } },
  'user.disable': { label: { hi: 'खाता निष्क्रिय', en: 'Disable accounts' }, desc: { hi: 'स्थिति बदलना/निष्क्रिय करना', en: 'Change status / disable' } },
  'role.manage': { label: { hi: 'भूमिका प्रबंधन', en: 'Manage roles' }, desc: { hi: 'भूमिकाएँ व अनुमतियाँ', en: 'Roles & permissions' } },
  'audit.view': { label: { hi: 'ऑडिट देखना', en: 'View audit log' }, desc: { hi: 'सुरक्षा/गतिविधि लॉग', en: 'Security/activity log' } },
  'support.manage': { label: { hi: 'सहायता प्रबंधन', en: 'Manage support' }, desc: { hi: 'सहायता टिकट संभालना', en: 'Handle support tickets' } },
  'payment.status_view': { label: { hi: 'भुगतान स्थिति', en: 'View payments' }, desc: { hi: 'भुगतान स्थिति देखना', en: 'View payment status' } },
  'payment.manage': { label: { hi: 'भुगतान प्रबंधन', en: 'Manage payments' }, desc: { hi: 'रिफ़ंड/भुगतान प्रबंधन', en: 'Refunds & payment ops' } },
  'doubt.respond': { label: { hi: 'शंका उत्तर', en: 'Answer doubts' }, desc: { hi: 'छात्रों की शंकाओं का उत्तर', en: 'Respond to student doubts' } },
  'org.manage': { label: { hi: 'संस्थान प्रबंधन', en: 'Manage institutions' }, desc: { hi: 'संस्थान, योजनाएँ व निपटान', en: 'Institutions, plans & settlements' } },
  'marketing.manage': { label: { hi: 'मार्केटिंग सामग्री', en: 'Manage marketing content' }, desc: { hi: 'टेस्टिमोनियल, FAQ व अध्ययन सामग्री टीज़र', en: 'Testimonials, FAQs & study-content teasers' } },
  'batch.manage': { label: { hi: 'बैच प्रबंधन', en: 'Manage batches' }, desc: { hi: 'बैच, टाइमटेबल व छात्र जोड़ना', en: 'Batches, timetables & adding students' } },
  'attendance.mark': { label: { hi: 'उपस्थिति दर्ज करें', en: 'Mark attendance' }, desc: { hi: 'कक्षा की उपस्थिति दर्ज करना', en: "Take a class's roll call" } },
  'attendance.view': { label: { hi: 'उपस्थिति देखें', en: 'View attendance' }, desc: { hi: 'उपस्थिति रिकॉर्ड व रिपोर्ट देखना', en: 'View attendance records & reports' } },
  'oversight.view': { label: { hi: 'सभी संस्थानों के छात्र व टेस्ट देखना', en: 'View every institute’s students & tests' }, desc: { hi: 'सिर्फ़ Super Admin के लिए काम करता है; कुछ बदल नहीं सकते', en: 'Works for Super Admin only; nothing can be changed' } },
  'attendance.override': { label: { hi: 'लॉक्ड उपस्थिति बदलें', en: 'Override locked attendance' }, desc: { hi: 'लॉक होने के बाद भी, कारण सहित, उपस्थिति बदलना', en: 'Change a locked attendance mark, with a reason' } },
};
export function permissionLabel(code: string, locale: Locale): string {
  const p = PERMISSION_LABELS[code];
  return p ? pick(p.label, locale) : humanize(code);
}
export function permissionDesc(code: string, locale: Locale): string | undefined {
  const p = PERMISSION_LABELS[code];
  return p ? pick(p.desc, locale) : undefined;
}

// ── Audit actions ─────────────────────────────────────────────────────────────
const AUDIT_LABELS: Record<string, Bi> = {
  'auth.login': { hi: 'लॉगिन', en: 'Signed in' },
  'auth.login.google': { hi: 'Google से लॉगिन', en: 'Signed in with Google' },
  'auth.login.mfa_required': { hi: 'MFA आवश्यक', en: 'MFA required at sign-in' },
  'auth.login.mfa_skipped_dev': { hi: 'MFA छोड़ा गया (परीक्षण)', en: 'MFA skipped (testing)' },
  'auth.mfa': { hi: 'MFA सत्यापित', en: 'MFA verified' },
  'auth.password_reset': { hi: 'पासवर्ड रीसेट', en: 'Password reset' },
  'auth.refresh.reuse': { hi: 'टोकन पुन:उपयोग पहचान', en: 'Token reuse detected' },
  'asset.upload_complete': { hi: 'अपलोड पूर्ण', en: 'Upload completed' },
  'asset.quarantined': { hi: 'फ़ाइल क्वारंटीन', en: 'File quarantined' },
  'content.published': { hi: 'कंटेंट प्रकाशित', en: 'Content published' },
  'course.create': { hi: 'कोर्स बनाया', en: 'Course created' },
  'course.update': { hi: 'कोर्स अपडेट', en: 'Course updated' },
  'course.change_suggested': { hi: 'कोर्स में बदलाव सुझाया', en: 'Course change suggested' },
  'course.change_approved': { hi: 'कोर्स का सुझाव मंज़ूर', en: 'Course suggestion approved' },
  'course.change_declined': { hi: 'कोर्स का सुझाव अस्वीकार', en: 'Course suggestion declined' },
  'lesson.create': { hi: 'पाठ बनाया', en: 'Lesson created' },
  'question.create': { hi: 'प्रश्न बनाया', en: 'Question created' },
  'question.import': { hi: 'प्रश्न आयात', en: 'Questions imported' },
  'question.approved': { hi: 'प्रश्न अनुमोदित', en: 'Question approved' },
  'staff.invite': { hi: 'स्टाफ़ आमंत्रित', en: 'Staff invited' },
  'staff.invite.accept': { hi: 'आमंत्रण स्वीकृत', en: 'Invitation accepted' },
  'staff.invite.resend': { hi: 'आमंत्रण पुनः भेजा', en: 'Invitation resent' },
  'staff.invite.revoke': { hi: 'आमंत्रण रद्द', en: 'Invitation revoked' },
  'staff.assignment_change': { hi: 'असाइनमेंट बदला', en: 'Assignments changed' },
  'staff.status_change': { hi: 'स्टाफ़ स्थिति बदली', en: 'Staff status changed' },
  'staff.force_password_reset': { hi: 'पासवर्ड रीसेट अनिवार्य', en: 'Forced password reset' },
  'staff.revoke_sessions': { hi: 'सत्र रद्द', en: 'Sessions revoked' },
  'order.created': { hi: 'ऑर्डर बनाया', en: 'Order created' },
  'payment.paid': { hi: 'भुगतान सफल', en: 'Payment received' },
  'payment.refunded': { hi: 'रिफ़ंड स्वीकृत', en: 'Refund approved' },
  'payment.refund_requested': { hi: 'रिफ़ंड का अनुरोध', en: 'Refund requested' },
  'payment.refund_approved': { hi: 'रिफ़ंड अनुरोध स्वीकृत', en: 'Refund request approved' },
  'payment.refund_rejected': { hi: 'रिफ़ंड अनुरोध अस्वीकृत', en: 'Refund request rejected' },
  'payment.refund_sent': { hi: 'रिफ़ंड भेजा गया', en: 'Refund sent' },
  'entitlement.granted': { hi: 'एक्सेस दिया', en: 'Access granted' },
  'signed_up': { hi: 'साइन अप किया', en: 'Signed up' },
  'order.paid': { hi: 'भुगतान किया', en: 'Paid' },
  'sign_up_approval.approved': { hi: 'नया साइन अप मंज़ूर', en: 'New sign-up approved' },
  'sign_up_approval.rejected': { hi: 'नया साइन अप नामंज़ूर', en: 'New sign-up rejected' },
  'student_plan.free_days_started': { hi: 'मुफ़्त दिन शुरू', en: 'Free days started' },
  'student_plan.free_days_ended': { hi: 'मुफ़्त दिन पूरे', en: 'Free days ended' },
  'student_plan.grace_started': { hi: 'प्लान खत्म, 3 अतिरिक्त दिन शुरू', en: 'Plan ended, 3 extra days started' },
  'student_plan.paused': { hi: 'प्लान रुका', en: 'Plan paused' },
  'student_plan.reminder_sent': { hi: 'रिमाइंडर भेजा', en: 'Reminder sent' },
  'student_plan.reminder_email': { hi: 'रिमाइंडर ईमेल', en: 'Reminder email' },
  'student_plan.admin_reminder': { hi: 'रिमाइंडर फिर भेजा', en: 'Reminder sent again' },
  'student_plan.admin_free_days': { hi: 'मुफ़्त दिन जोड़े', en: 'Free days added' },
  'student_plan.admin_plan_changed': { hi: 'स्टाफ़ ने प्लान बदला', en: 'Plan changed by staff' },
  'student_plan.admin_refund': { hi: 'प्लान की धनवापसी दर्ज', en: 'Plan refund recorded' },
  'student_plan.family_code_made': { hi: 'परिवार के लिए कोड बनाया', en: 'Family code made' },
  'student_plan.family_joined': { hi: 'परिवार प्लान से जुड़े', en: 'Joined a Family plan' },
  'student_plan.family_removed': { hi: 'परिवार प्लान से हटाए गए', en: 'Removed from a Family plan' },
  'student_plan.family_moved': { hi: 'परिवार प्लान इनके खाते पर आया', en: 'Family plan moved to this account' },
  'student_plan.family_opened': { hi: '"मेरा परिवार" पेज खोला', en: 'My family page opened' },
  'student_plan.list_exported': { hi: 'छात्र प्लान CSV डाउनलोड', en: 'Student plans exported' },
  'student_plan.launch_prices': { hi: 'लॉन्च की कीमतें लागू', en: 'Launch prices applied' },
  'student_plan.created': { hi: 'Plus/Pro प्लान बनाया', en: 'Plus or Pro plan created' },
  'student_plan.updated': { hi: 'Plus/Pro प्लान बदला', en: 'Plus or Pro plan updated' },
  'student_plan.settings_updated': { hi: 'छात्र प्लान सेटिंग बदली', en: 'Student plan settings changed' },
  'ai_credits.staff_limit_set': { hi: 'स्टाफ़ की मासिक AI सीमा बदली', en: 'Monthly AI limit set for staff' },
  'ai_credits.batch_limit_set': { hi: 'बैच की मासिक AI सीमा बदली', en: 'Monthly AI limit set for a batch' },
  'ai_credits.person_switched_off': { hi: 'AI क्रेडिट बंद किए', en: 'AI credits switched off' },
  'ai_credits.person_switched_on': { hi: 'AI क्रेडिट फिर चालू किए', en: 'AI credits switched back on' },
  'self_learning.plan_checkout_opened': { hi: 'भुगतान पेज खोला', en: 'Opened checkout' },
  'self_learning.plan_paid': { hi: 'प्लान का भुगतान', en: 'Paid for a plan' },
  'self_learning.plan_subscribed': { hi: 'प्लान शुरू', en: 'Plan started' },
  'self_learning.plan_renewed': { hi: 'प्लान बढ़ा', en: 'Plan renewed' },
  'self_learning.plan_cancelled': { hi: 'प्लान रद्द', en: 'Plan cancelled' },
  'self_learning.plan_refunded': { hi: 'धनवापसी से प्लान का समय हटा', en: 'Plan time taken back after refund' },
  'self_learning.plan_payment_verify': { hi: 'भुगतान की जाँच विफल', en: 'Payment check failed' },
  'self_learning.payment_failed': { hi: 'भुगतान विफल', en: 'Payment failed' },
  'self_learning.autopay_on': { hi: 'ऑटोपे चालू', en: 'Autopay turned on' },
  'self_learning.autopay_off': { hi: 'ऑटोपे बंद', en: 'Autopay turned off' },
  'self_learning.autopay_charged': { hi: 'ऑटोपे से भुगतान', en: 'Autopay charge paid' },
  'self_learning.autopay_failed': { hi: 'ऑटोपे भुगतान विफल', en: 'Autopay charge failed' },
  'self_learning.charged_after_end': { hi: 'प्लान बंद होने के बाद पैसा कटा', en: 'Charged after the plan was stopped' },
  'self_learning.razorpay_cancel_failed': { hi: 'Razorpay में ऑटोपे बंद नहीं हुआ', en: 'Autopay could not be cancelled in Razorpay' },
  'parent_payment.link_sent': { hi: 'अभिभावक को भुगतान लिंक भेजा', en: 'Payment link sent to a parent' },
  'parent_payment.paid': { hi: 'अभिभावक ने भुगतान किया', en: 'Parent paid' },
  'parent_payment.declined': { hi: 'अभिभावक ने "अभी नहीं" चुना', en: 'Parent chose “Not now”' },
  'oversight.student_opened': { hi: 'छात्र का पेज खोला', en: 'Opened a student' },
  'oversight.test_opened': { hi: 'टेस्ट का पेज खोला', en: 'Opened a test' },
  'oversight.students_exported': { hi: 'सभी छात्र CSV डाउनलोड', en: 'All students exported' },
  'oversight.tests_exported': { hi: 'सभी टेस्ट CSV डाउनलोड', en: 'All tests exported' },
  'entitlement.revoked': { hi: 'एक्सेस हटाया', en: 'Access revoked' },
};
export function auditLabel(action: string, locale: Locale): string {
  const b = AUDIT_LABELS[action];
  return b ? pick(b, locale) : humanize(action);
}

const RESULT_LABELS: Record<string, Bi> = {
  SUCCESS: { hi: 'सफल', en: 'Success' },
  DENIED: { hi: 'अस्वीकृत', en: 'Denied' },
  FAILED: { hi: 'विफल', en: 'Failed' },
};
export function resultLabel(result: string, locale: Locale): string {
  const b = RESULT_LABELS[result];
  return b ? pick(b, locale) : result;
}

// ── Tests ─────────────────────────────────────────────────────────────────────
export const TEST_TYPE_LABEL: Record<TestTypeValue, Bi> = {
  DAILY_QUIZ: { hi: 'दैनिक क्विज़', en: 'Daily Quiz' },
  CHAPTER: { hi: 'अध्याय टेस्ट', en: 'Chapter Test' },
  TOPIC: { hi: 'टॉपिक टेस्ट', en: 'Topic Test' },
  SUBJECT: { hi: 'विषय टेस्ट', en: 'Subject Test' },
  SECTIONAL: { hi: 'सेक्शनल टेस्ट', en: 'Sectional Test' },
  PREVIOUS_YEAR: { hi: 'पिछले वर्ष का पेपर', en: 'Previous Year Paper' },
  FULL_MOCK: { hi: 'मॉक टेस्ट', en: 'Mock Test' },
  CUSTOM: { hi: 'कस्टम टेस्ट', en: 'Custom Test' },
};
