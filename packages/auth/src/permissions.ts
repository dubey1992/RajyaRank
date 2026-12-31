import type { RoleKey } from './roles';

/**
 * Full permission-code catalogue (PRD §7 / §19). Codes are stable strings used
 * by @RequirePermission decorators, the seed, and Principal construction.
 * The policy engine itself does NOT import this catalogue — it receives the
 * principal's permission codes and the required code as data.
 */
export const PERMISSION_CODES = [
  'content.create',
  'content.edit_own',
  'content.edit_all',
  'content.submit_review',
  'content.review',
  'content.approve',
  'content.publish',
  'content.unpublish',
  'content.archive',
  'question.create',
  'question.import',
  'test.create',
  'course.manage',
  'assignment.manage',
  'user.invite',
  'user.disable',
  'user.manage',
  'role.manage',
  'payment.status_view',
  'payment.manage',
  'support.manage',
  'doubt.respond',
  'audit.view',
  'org.manage',
  'marketing.manage',
  'app.manage',
  'reports.view',
  'batch.manage',
  'attendance.mark',
  'attendance.view',
  'attendance.override',
  'syllabus.moderate',
  'shared_content.moderate',
  'oversight.view',
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];

export const PERMISSION_CATEGORY: Record<PermissionCode, string> = {
  'content.create': 'content',
  'content.edit_own': 'content',
  'content.edit_all': 'content',
  'content.submit_review': 'content',
  'content.review': 'content',
  'content.approve': 'content',
  'content.publish': 'content',
  'content.unpublish': 'content',
  'content.archive': 'content',
  'question.create': 'question',
  'question.import': 'question',
  'test.create': 'test',
  'course.manage': 'course',
  'assignment.manage': 'user',
  'user.invite': 'user',
  'user.disable': 'user',
  'user.manage': 'user',
  'role.manage': 'user',
  'payment.status_view': 'payment',
  'payment.manage': 'payment',
  'support.manage': 'support',
  'doubt.respond': 'support',
  'audit.view': 'audit',
  'org.manage': 'org',
  'marketing.manage': 'marketing',
  'app.manage': 'app',
  'reports.view': 'reports',
  'batch.manage': 'batch',
  'attendance.mark': 'attendance',
  'attendance.view': 'attendance',
  'attendance.override': 'attendance',
  'syllabus.moderate': 'syllabus',
  'shared_content.moderate': 'shared_content',
  'oversight.view': 'oversight',
};

/**
 * High-risk permissions: a denial is always audited, and (per policy) may
 * require step-up assurance (AAL2/MFA) even for Super Admin.
 */
export const HIGH_RISK_PERMISSIONS: ReadonlySet<PermissionCode> = new Set<PermissionCode>([
  'content.publish',
  'content.unpublish',
  'content.archive',
  'assignment.manage',
  'user.invite',
  'user.disable',
  'user.manage',
  'role.manage',
  'payment.manage',
  'org.manage',
  'app.manage',
  'attendance.override',
]);

/**
 * Role → capability mapping (PRD §7). This is the SEED source of truth for
 * role_permissions. Students hold no staff permissions (their content access
 * is governed by entitlements, added in Phase 6).
 */
export const ROLE_PERMISSIONS: Record<RoleKey, PermissionCode[]> = {
  STUDENT: [],
  TEACHER: [
    'content.create',
    'content.edit_own',
    'content.submit_review',
    'question.create',
    'test.create',
    'doubt.respond',
    'attendance.mark',
    'attendance.view',
  ],
  QUESTION_SETTER: ['question.create', 'question.import', 'content.edit_own', 'test.create'],
  // Reviews AND publishes — same terminal authority as Academic Head over the
  // review pipeline, just without the institution-management powers (staff/
  // students/courses). A single Head-or-Reviewer approval is sufficient to
  // move content/questions/mock tests to APPROVED; publishing them is a
  // separate step gated by content.publish, held by both roles below.
  ACADEMIC_REVIEWER: ['content.review', 'content.approve', 'content.publish', 'content.unpublish', 'content.archive', 'doubt.respond'],
  // Creates and submits content/courses/questions/mock tests without limit,
  // but deliberately CANNOT review, approve, or publish anything — that's a
  // maker/checker split: Content Admin is the maker, Academic Head/Reviewer
  // are the checkers. Only after one of them approves can it be published,
  // and Content Admin is never the one who publishes it.
  CONTENT_ADMIN: [
    'content.create',
    'content.edit_own',
    'content.edit_all',
    'content.submit_review',
    'course.manage',
    'question.create',
    'question.import',
    'test.create',
    'assignment.manage',
    'user.invite',
    'doubt.respond',
    'batch.manage',
    'attendance.view',
    'syllabus.moderate',
    'shared_content.moderate',
  ],
  SUPPORT_AGENT: ['support.manage', 'payment.status_view', 'doubt.respond'],
  // Per-institution admin: manages their org's staff, courses, and content
  // (org-scoped by orgId). Cannot register organizations (org.manage) or edit
  // the global role catalogue (role.manage).
  ACADEMIC_HEAD: [
    'content.create',
    'content.edit_own',
    'content.edit_all',
    'content.submit_review',
    'content.review',
    'content.approve',
    'content.publish',
    'content.unpublish',
    'content.archive',
    'course.manage',
    'question.create',
    'question.import',
    'test.create',
    'assignment.manage',
    'user.invite',
    'user.manage',
    'user.disable',
    'support.manage',
    'doubt.respond',
    'reports.view',
    'batch.manage',
    'attendance.mark',
    'attendance.view',
    'attendance.override',
  ],
  // Super Admin is deliberately restricted to platform oversight only —
  // the sections its nav shows (Dashboard/Manage Institutions/
  // Roles & Permissions/Manage Payments/Support/Recent Activities/Marketing
  // Content/Mobile App). The policy engine no longer grants Super Admin a
  // blanket capability bypass (see policy.engine.ts), so this list is the
  // real, enforced ceiling — course/content/question/test/staff/student
  // management are intentionally absent; an Academic Head or Content Admin
  // must do those. Marketing content (homepage testimonials/FAQ/study-content
  // teaser), mobile app release management, the shared AI-drafted syllabus
  // library (syllabus.moderate — OL-12's SyllabusLibrary rows are never
  // institute-scoped, see syllabus-library.controller.ts's assertOurs), and
  // shared topic-session content (shared_content.moderate — the
  // SharedTopicLesson/SharedTopicQuestionSet rows reused across students for
  // an official topic, never institute-scoped either) are the exceptions
  // kept with Super Admin rather than Content Admin/Academic Head: all four
  // are platform-wide, not scoped to any institution.
  // oversight.view: read every institute's students and tests, change nothing.
  // Its routes also require the SUPER_ADMIN role itself, so granting the code
  // to another role on Roles & Permissions opens nothing.
  SUPER_ADMIN: ['org.manage', 'role.manage', 'payment.manage', 'support.manage', 'audit.view', 'marketing.manage', 'app.manage', 'reports.view', 'syllabus.moderate', 'shared_content.moderate', 'oversight.view'],
};

export function isHighRisk(code: string): boolean {
  return HIGH_RISK_PERMISSIONS.has(code as PermissionCode);
}
