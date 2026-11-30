/** Student & Institution Performance Reports — org-scoped for Academic Head,
 *  platform-wide for Super Admin. Backed by the incrementally-upserted
 *  StudentPerformanceSnapshot/StudentSubjectPerformance rollups, never a live
 *  loop over raw Attempt/AttemptAnswer rows. */
export interface PerformanceOverview {
  totalStudentsAssessed: number;
  totalAttempts: number;
  /** Lifetime average across every attempt in scope. */
  avgScorePercent: number | null;
  passRatePercent: number | null;
  /** Last 7 days vs. the 7 days before that — what the dashboard's trend
   *  arrow (▲/▼) compares, independent of the lifetime avgScorePercent above. */
  avgScorePercentRecent: number | null;
  avgScorePercentPrior: number | null;
}

/** Live Classes engagement — the most recent ended classes in scope, live-
 *  queried (not a precomputed snapshot, matching PerformanceTrendPoint's own
 *  pattern), since live-class volume is low by design (a handful per
 *  institution per day). avgDurationMinutes is null until any attendance row
 *  has a lastSeenAt meaningfully past joinedAt. */
export interface LiveClassEngagementRow {
  id: string;
  titleHi: string;
  titleEn: string;
  startsAt: string;
  attendeeCount: number;
  entitledCount: number;
  attendanceRatePercent: number | null;
  avgDurationMinutes: number | null;
}

export interface PerformanceTrendPoint {
  weekStart: string;
  avgScorePercent: number | null;
  attempts: number;
}

export interface SubjectPerformanceRow {
  subjectId: string;
  subjectNameEn: string;
  subjectNameHi: string;
  accuracyPercent: number | null;
  attemptCount: number;
}

export interface InstitutionLeaderboardRow {
  orgId: string;
  orgName: string;
  studentsAssessed: number;
  avgScorePercent: number | null;
  totalAttempts: number;
}

export interface StudentLeaderboardRow {
  studentId: string;
  name: string;
  avgScorePercent: number | null;
  totalAttempts: number;
  lastAttemptAt: string | null;
}

export interface StudentPerformanceDetail {
  studentId: string;
  name: string;
  avgScorePercent: number | null;
  totalAttempts: number;
  recentAttempts: { attemptId: string; testTitleEn: string; scorePercent: number | null; submittedAt: string | null }[];
  subjects: SubjectPerformanceRow[];
  weakConcepts: { conceptId: string; conceptNameEn: string; accuracyPercent: number | null; attemptsCount: number }[];
}

/** Mirrors apps/api/prisma/schema.prisma's TestType enum — kept as a plain
 *  tuple here (same duplication style as packages/contracts/src/test.ts's
 *  own inline z.enum of the same values) rather than a new shared export. */
export const TEST_TYPES = ['DAILY_QUIZ', 'CHAPTER', 'TOPIC', 'SUBJECT', 'SECTIONAL', 'PREVIOUS_YEAR', 'FULL_MOCK', 'CUSTOM'] as const;
export type TestTypeValue = (typeof TEST_TYPES)[number];

/** One row of the "Test Records" admin report — every attempt by every
 *  student in scope, across all test types (see TEST_TYPES), not just Full
 *  Mock. Org-scoped for Academic Head, platform-wide (optionally filtered by
 *  org) for Super Admin. */
export interface AttemptRecordRow {
  attemptId: string;
  studentId: string;
  studentName: string;
  testVersionId: string;
  testTitleEn: string;
  testType: TestTypeValue;
  score: number;
  maxScore: number;
  scorePercent: number | null;
  /** null when the test has no configured passingScore — "not applicable",
   *  not "failed". */
  passed: boolean | null;
  submittedAt: string | null;
}

export interface AttemptRecordsPage {
  items: AttemptRecordRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AttemptRecordFilters {
  testType?: TestTypeValue;
  /** Exact student id — used by the "View all in Test Records" deep-link
   *  from the per-student page. */
  studentId?: string;
  /** Free-text, case-insensitive match against the student's name — for
   *  manually searching the table (independent of studentId above). */
  q?: string;
  orgId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

/** One test's full roster — every in-scope student's attempt on that single
 *  test version, WITH rank/percentile (cheap here: one grouped computation
 *  over a single test's attempts, unlike the main table above). rank/
 *  percentile are computed against ALL attempts on this test version
 *  platform-wide (not just the viewer's institute), matching exactly what a
 *  student sees on their own result page — see
 *  apps/api/src/student-tests/student-tests.service.ts#result(). */
export interface TestRosterRow extends AttemptRecordRow {
  rank: number;
  percentile: number | null;
  totalAttempts: number;
}
