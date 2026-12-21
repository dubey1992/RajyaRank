import { z } from 'zod';
import type { MistakeType } from './test';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type AtRiskFlag = 'INACTIVE' | 'PLAN_BEHIND' | 'SCORE_DECLINE' | 'MISTAKE_CONCENTRATION' | 'LOW_ATTENDANCE';

/** Institute Intervention Radar (Phase 3) — a pre-aggregated, explainable
 *  risk signal per student, org-scoped to the viewing staff member. */
export interface AtRiskStudentView {
  studentId: string;
  name: string;
  phone: string;
  riskLevel: RiskLevel;
  flags: AtRiskFlag[];
  inactiveDays: number;
  planAdherencePercent: number | null;
  avgScoreRecentPercent: number | null;
  avgScorePriorPercent: number | null;
  dominantMistakeType: MistakeType | null;
  // Phase 2: percentPresent across the student's ACTIVE batch memberships,
  // trailing 30 days — null means no signal (not in any batch / too little
  // data), not zero attendance.
  attendancePercent: number | null;
  computedAt: string;
}

/** Intervention Radar's "Message" action (Phase 2) — a staff member's
 *  one-to-one free-text nudge to a flagged student, delivered via the
 *  existing generic notification pipeline (NotificationService.emit). */
export const sendAtRiskMessageSchema = z.object({
  bodyHi: z.string().min(1).max(1000),
  bodyEn: z.string().min(1).max(1000),
});
export type SendAtRiskMessageInput = z.infer<typeof sendAtRiskMessageSchema>;

/** Academic Head's institution snapshot — strictly scoped to their own org.
 *  Moved here from an ad hoc local interface in
 *  apps/admin/components/InstitutionOverviewCards.tsx so it's a shared,
 *  centrally-typed shape like every other admin response view. */
export interface InstitutionOverview {
  staff: number;
  students: number;
  courses: number;
  lessonsPublished: number;
  lessonsPendingReview: number;
  tests: number;
  openDoubts: number;
  openTickets: number;
}
