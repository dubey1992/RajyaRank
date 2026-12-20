import { z } from 'zod';
import { emailSchema, passwordSchema, phoneSchema } from './common';

export const roleKeySchema = z.enum([
  'TEACHER',
  'QUESTION_SETTER',
  'ACADEMIC_REVIEWER',
  'CONTENT_ADMIN',
  'SUPPORT_AGENT',
  'ACADEMIC_HEAD',
  'SUPER_ADMIN',
]);

export const assignmentInputSchema = z.object({
  scope: z.enum(['ORG', 'STATE', 'EXAM', 'COURSE', 'SUBJECT', 'BATCH']),
  // State/Exam are always chosen from a real dropdown (AssignmentsEditor.tsx)
  // — genuine UUIDs only. Course/Subject/Batch have no such picker yet, just
  // a bare text field, so a plain trimmed string is accepted here and
  // resolved (ID or exact name) server-side — see StaffAdminService's
  // resolveCourseId/resolveSubjectId/resolveBatchId.
  stateId: z.string().uuid().optional(),
  examId: z.string().uuid().optional(),
  courseId: z.string().trim().min(1).max(200).optional(),
  subjectId: z.string().trim().min(1).max(200).optional(),
  batchId: z.string().trim().min(1).max(200).optional(),
});
export type AssignmentInput = z.infer<typeof assignmentInputSchema>;

export const createInvitationSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: emailSchema,
  // Mandatory contact number — every invited staff member (incl. Academic
  // Heads created via org register/invite-head, which funnel through here).
  phone: phoneSchema,
  // At least one role — UserRole is a proper M:N join, so a staff member can
  // hold more than one (e.g. Teacher + Academic Reviewer).
  roleKeys: z.array(roleKeySchema).min(1).max(7),
  assignments: z.array(assignmentInputSchema).default([]),
  expiresInHours: z.number().int().positive().max(24 * 14).optional(),
  /** Target institution. Super Admin may set it; an Institution Head's invites
   *  are always forced to their own org server-side. */
  orgId: z.string().uuid().optional(),
});

export const registerOrganizationSchema = z.object({
  name: z.string().min(2).max(160),
  code: z.string().min(2).max(40).regex(/^[A-Z0-9_]+$/, 'Uppercase letters, digits, underscores'),
  headFullName: z.string().min(2).max(120),
  headEmail: emailSchema,
  headPhone: phoneSchema,
  // Permanent sales-demo sandbox — see Organization.isDemo's doc comment in
  // schema.prisma. Set once here; never exposed as an editable toggle later.
  isDemo: z.boolean().default(false),
});
export type RegisterOrganization = z.infer<typeof registerOrganizationSchema>;

export const inviteHeadSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: emailSchema,
  phone: phoneSchema,
});
export type InviteHead = z.infer<typeof inviteHeadSchema>;

export const orgStatusSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) });
export type OrgStatusUpdate = z.infer<typeof orgStatusSchema>;

/** Marks an EXISTING institution as a permanent demo sandbox (or reverts a
 *  mistaken flag) — distinct from `registerOrganizationSchema.isDemo`, which
 *  only sets this at creation. See Organization.isDemo's doc comment. */
export const orgDemoSchema = z.object({ isDemo: z.boolean() });
export type OrgDemoUpdate = z.infer<typeof orgDemoSchema>;

export interface OrganizationHeadView {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  status: string;
}

export interface PendingHeadInviteView {
  id: string;
  email: string;
  fullName: string;
}

export interface OrganizationView {
  id: string;
  name: string;
  code: string;
  accessCode: string | null;
  status: string;
  isDemo: boolean;
  headName: string | null;
  headEmail: string | null;
  headPhone: string | null;
  heads: OrganizationHeadView[];
  /** Head invitations sent but not yet accepted (status PENDING/EXPIRED) — an
   *  org.manage holder like Super Admin can resend one of these without
   *  needing user.invite, which it may not otherwise hold. */
  pendingHeadInvites: PendingHeadInviteView[];
  memberCount: number;
  createdAt: string;
}
export type CreateInvitation = z.infer<typeof createInvitationSchema>;

/** Super Admin's read-only "View Institute" page — an oversight summary, not
 *  a full impersonation of the Academic Head's own dashboard (see
 *  organizations.service.ts's getDetail for what's deliberately excluded). */
export interface OrganizationDetailView {
  id: string;
  name: string;
  code: string;
  status: string;
  isDemo: boolean;
  createdAt: string;
  kyc: {
    status: string;
    payoutsEnabled: boolean;
  } | null;
  subscription: {
    planNameEn: string;
    status: string;
    currentPeriodEnd: string | null;
  } | null;
  courseCountsByStatus: Record<string, number>;
  studentCount: number;
  staffCount: number;
}

/** Admin-set-password bypass for a pending invitation — non-production only,
 *  see InvitationsService.adminSetPasswordAndAccept. */
export const adminSetInvitePasswordSchema = z.object({ password: passwordSchema });
export type AdminSetInvitePassword = z.infer<typeof adminSetInvitePasswordSchema>;

export const invitationPreviewSchema = z.object({
  fullName: z.string(),
  email: z.string(),
  roleKeys: z.array(roleKeySchema),
  expiresAt: z.string(),
});
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
});
export type AcceptInvitation = z.infer<typeof acceptInvitationSchema>;
