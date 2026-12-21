import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@rajyarank/auth';
import { sendAtRiskMessageSchema, type TestTypeValue, type SendAtRiskMessageInput } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { AnalyticsService } from './analytics.service';

@Controller('admin/analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  @RequirePermission('audit.view')
  overview() {
    return this.analytics.overview();
  }

  /** Super Admin revenue dashboard — combined student + institution direct
   *  revenue, trends, plan mix, and payments needing attention. */
  @Get('revenue-overview')
  @RequirePermission('payment.manage')
  revenueOverview() {
    return this.analytics.revenueOverview();
  }

  /** Academic Head dashboard — throws (403) if the caller has no orgId. */
  @Get('institution-overview')
  @RequirePermission('user.manage')
  institutionOverview(@CurrentPrincipal() principal: Principal) {
    return this.analytics.institutionOverview(principal);
  }

  /** Institute Intervention Radar — throws (403) if the caller has no orgId,
   *  same gate as institution-overview. */
  @Get('at-risk-students')
  @RequirePermission('user.manage')
  atRiskStudents(@CurrentPrincipal() principal: Principal) {
    return this.analytics.atRiskStudents(principal);
  }

  /** Intervention Radar's "Message" action — same gate as the list above. */
  @Post('at-risk-students/:studentId/message')
  @RequirePermission('user.manage')
  sendAtRiskMessage(
    @CurrentPrincipal() principal: Principal,
    @Param('studentId') studentId: string,
    @Body(new ZodValidationPipe(sendAtRiskMessageSchema)) dto: SendAtRiskMessageInput,
  ) {
    return this.analytics.sendAtRiskMessage(principal, studentId, dto);
  }

  /** Content Admin / Academic Head dashboard — org-scoped automatically. */
  @Get('content-pipeline')
  @RequirePermission('content.edit_all')
  contentPipeline(@CurrentPrincipal() principal: Principal) {
    return this.analytics.contentPipeline(principal);
  }

  /** Academic Reviewer dashboard. */
  @Get('review-overview')
  @RequirePermission('content.review')
  reviewOverview(@CurrentPrincipal() principal: Principal) {
    return this.analytics.reviewOverview(principal);
  }

  // ── Performance Reports — Super Admin (platform-wide) / Academic Head
  // (their own org), branching internally on principal.orgId exactly like
  // contentPipeline above. ──────────────────────────────────────────────

  @Get('performance-overview')
  @RequirePermission('reports.view')
  performanceOverview(@CurrentPrincipal() principal: Principal) {
    return this.analytics.performanceOverview(principal);
  }

  @Get('performance-trend')
  @RequirePermission('reports.view')
  performanceTrend(@CurrentPrincipal() principal: Principal) {
    return this.analytics.performanceTrend(principal);
  }

  @Get('performance-by-subject')
  @RequirePermission('reports.view')
  performanceBySubject(@CurrentPrincipal() principal: Principal) {
    return this.analytics.performanceBySubject(principal);
  }

  /** Super Admin only — the service throws if the caller has an orgId. */
  @Get('institution-leaderboard')
  @RequirePermission('reports.view')
  institutionLeaderboard(@CurrentPrincipal() principal: Principal) {
    return this.analytics.institutionLeaderboard(principal);
  }

  /** Academic Head only — the service throws if the caller has no orgId. */
  @Get('student-leaderboard')
  @RequirePermission('reports.view')
  studentLeaderboard(@CurrentPrincipal() principal: Principal) {
    return this.analytics.studentLeaderboard(principal);
  }

  @Get('student-performance/:studentId')
  @RequirePermission('reports.view')
  studentPerformanceDetail(@CurrentPrincipal() principal: Principal, @Param('studentId') studentId: string) {
    return this.analytics.studentPerformanceDetail(principal, studentId);
  }

  @Get('live-class-engagement')
  @RequirePermission('reports.view')
  liveClassEngagement(@CurrentPrincipal() principal: Principal) {
    return this.analytics.liveClassEngagement(principal);
  }

  // ── Test Records — "all students' test/mock-test attempt records" ──────

  @Get('attempt-records')
  @RequirePermission('reports.view')
  attemptRecords(
    @CurrentPrincipal() principal: Principal,
    @Query('testType') testType?: TestTypeValue,
    @Query('studentId') studentId?: string,
    @Query('q') q?: string,
    @Query('orgId') orgId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.analytics.attemptRecords(principal, {
      testType,
      studentId,
      q,
      orgId,
      from,
      to,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @Get('attempt-records/export')
  @RequirePermission('reports.view')
  async exportAttemptRecords(
    @CurrentPrincipal() principal: Principal,
    @Res() res: Response,
    @Query('testType') testType?: TestTypeValue,
    @Query('studentId') studentId?: string,
    @Query('q') q?: string,
    @Query('orgId') orgId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const csv = await this.analytics.attemptRecordsCsv(principal, { testType, studentId, q, orgId, from, to });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="test-records.csv"');
    res.send(csv);
  }

  @Get('test-roster/:testVersionId')
  @RequirePermission('reports.view')
  testRoster(@CurrentPrincipal() principal: Principal, @Param('testVersionId') testVersionId: string) {
    return this.analytics.testRoster(principal, testVersionId);
  }
}
