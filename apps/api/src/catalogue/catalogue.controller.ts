import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Principal } from '@rajyarank/auth';
import {
  createExamBodySchema,
  createExamSchema,
  createStateSchema,
  verifyInstituteCodeSchema,
  type CreateExam,
  type CreateExamBody,
  type CreateState,
  type VerifyInstituteCode,
  type VerifyInstituteCodeResponse,
  type PartnerInstituteView,
  type PlatformStatsView,
  type CourseOutlineView,
  type CurrentAffairQuizQuestion,
} from '@rajyarank/contracts';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { NOT_APPROVED } from '../sign-up-approval/sign-up-approval.util';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { RequireFeature } from '../feature-flags/feature.guard';
import { CatalogueAdminService } from './catalogue-admin.service';
import { CoursesService } from '../courses/courses.service';
import { ConceptsService } from '../concepts/concepts.service';
import { NOT_SCHOOL_COURSE, NOT_SCHOOL_EXAM } from './school-courses';

/** Read-only reference catalogue used by admin assignment UI and public pages. */
@Controller()
export class CatalogueController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly coursesService: CoursesService,
    private readonly concepts: ConceptsService,
    private readonly features: FeatureFlagsService,
  ) {}

  @Public()
  @PublicPage()
  @Get('states')
  states() {
    return this.prisma.state.findMany({ orderBy: { code: 'asc' } });
  }

  @Public()
  @PublicPage()
  @Get('exam-bodies')
  examBodies() {
    return this.prisma.examBody.findMany({ orderBy: { code: 'asc' } });
  }

  @Public()
  @PublicPage()
  @Get('exams')
  /** `?school=1` adds the school classes, for staff screens that manage them. */
  exams(@Query('school') school?: string) {
    return this.prisma.exam.findMany({ where: school === '1' ? {} : NOT_SCHOOL_EXAM, orderBy: { code: 'asc' }, include: { examBody: { select: { code: true, nameHi: true, nameEn: true } } } });
  }

  /** Public syllabus page (AT-01) — SEO surface, no auth, no per-student data.
   *  When RajyaRank has no concepts of its own for the exam, and tutor_syllabus
   *  is on, falls back to a checked AI draft if one was ever kept for it
   *  (OL-12 follow-up) — students never wait for this, it's the already-kept
   *  cache. */
  @Public()
  @PublicPage()
  @Get('exams/:examId/syllabus')
  @RequireFeature('public_syllabus')
  /** `?locale=hi` prefers a draft written in Hindi. */
  async syllabus(@Param('examId') examId: string, @Query('locale') locale?: string) {
    const view = await this.concepts.publicSyllabus(examId);
    if (view.syllabusAvailable || !(await this.features.isOn('tutor_syllabus'))) return view;
    return { ...view, checkedAiDraft: await this.concepts.checkedAiDraftFor(examId, locale === 'hi' ? 'hi' : 'en') };
  }

  /** Which exams have a syllabus to show at all — sitemap.ts only lists
   *  /exams/:id/syllabus once there's real content there. `?dates=1` adds the
   *  day each syllabus last changed and how many topics it has in each
   *  language, for the sitemap. */
  @Public()
  @PublicPage()
  @Get('syllabus-exam-ids')
  async syllabusExamIds(@Query('dates') dates?: string) {
    if (!(await this.features.isOn('public_syllabus'))) return [];
    const rows = await this.concepts.syllabusExams(await this.features.isOn('tutor_syllabus'));
    return dates === '1' ? rows : rows.map((r) => r.id);
  }

  /** Public free resource (§8.5): published current affairs, newest first. */
  @Public()
  @PublicPage()
  @Get('current-affairs')
  async currentAffairs() {
    const rows = await this.prisma.currentAffair.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: { dateFor: 'desc' },
      take: 40,
      select: {
        id: true, dateFor: true, titleHi: true, titleEn: true, bodyHi: true, bodyEn: true, category: true, scope: true,
        publishedAt: true, createdBy: true, minClassLevel: true, maxClassLevel: true,
      },
    });
    const orgNameByCreator = await this.orgNamesByCreator(rows.map((r) => r.createdBy));
    return rows.map(({ publishedAt, createdBy, ...c }) => ({
      ...c,
      publishedAt: publishedAt?.toISOString() ?? null,
      orgName: (createdBy && orgNameByCreator.get(createdBy)) ?? null,
    }));
  }

  /** All published current-affair ids, for sitemap generation — deliberately
   *  unbounded (unlike currentAffairs()'s take:40 feed cap) so older items
   *  don't silently age out of the sitemap while their detail pages stay
   *  live. Must stay registered before current-affairs/:id below, or Nest
   *  would match "sitemap-ids" as an :id value instead. */
  @Public()
  @PublicPage()
  @Get('current-affairs/sitemap-ids')
  async currentAffairSitemapIds() {
    const rows = await this.prisma.currentAffair.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: { dateFor: 'desc' },
      select: { id: true, publishedAt: true },
    });
    return rows.map((r) => ({ id: r.id, publishedAt: r.publishedAt?.toISOString() ?? null }));
  }

  /** Single published current affair, for its own SEO-indexable detail page.
   *  Returns null (not a 404) on any non-published/missing id — same
   *  convention as courses/:id/outline — so the page can call notFound(). */
  @Public()
  @PublicPage()
  @Get('current-affairs/:id')
  async currentAffair(@Param('id') id: string) {
    const row = await this.prisma.currentAffair.findFirst({
      where: { id, status: 'PUBLISHED' },
      select: {
        id: true, dateFor: true, titleHi: true, titleEn: true, bodyHi: true, bodyEn: true, category: true, scope: true,
        source: true, publishedAt: true, createdAt: true, updatedAt: true, createdBy: true, quiz: true,
      },
    });
    if (!row) return null;
    const orgNameByCreator = await this.orgNamesByCreator([row.createdBy]);
    const { publishedAt, createdAt, updatedAt, createdBy, quiz, ...c } = row;
    return {
      ...c,
      publishedAt: publishedAt?.toISOString() ?? null,
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      orgName: (createdBy && orgNameByCreator.get(createdBy)) ?? null,
      // AU-08: null for every item with no quiz (everything pre-AU-08, and
      // any hand-written item) — the page simply doesn't show the section.
      quiz: (quiz as CurrentAffairQuizQuestion[] | null) ?? null,
    };
  }

  /** CurrentAffair.createdBy has no Prisma relation to User (plain scalar
   *  FK, no schema change needed for this feature) — resolve institute
   *  attribution with a small side query instead of a relational include. */
  private async orgNamesByCreator(createdByIds: (string | null)[]): Promise<Map<string, string>> {
    const ids = [...new Set(createdByIds.filter((id): id is string => !!id))];
    if (ids.length === 0) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, org: { select: { name: true } } },
    });
    const map = new Map<string, string>();
    for (const u of users) if (u.org?.name) map.set(u.id, u.org.name);
    return map;
  }

  /** Institutes whose KYC was rejected — excluded from every public
   *  discovery surface below so a rejected institute's courses can't gain
   *  new buyers while payments.service.ts blocks checkout anyway; only
   *  REJECTED is excluded, not PENDING/unverified, so institutes still
   *  completing onboarding aren't retroactively delisted. */
  private async rejectedKycOrgIds(): Promise<string[]> {
    const rows = await this.prisma.instituteLinkedAccount.findMany({ where: { kycStatus: 'REJECTED' }, select: { orgId: true } });
    return rows.map((r) => r.orgId);
  }

  /** Suspended institutes — excluded from public course discovery alongside
   *  rejected-KYC institutes (see rejectedKycOrgIds), so a suspended
   *  institute's courses disappear from search/outline the moment it's
   *  suspended and reappear automatically the moment it's reactivated,
   *  without any change to the courses' own status. */
  private async suspendedOrgIds(): Promise<string[]> {
    const rows = await this.prisma.organization.findMany({ where: { status: 'SUSPENDED' }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  /** Permanent sales-demo sandboxes — excluded from every public discovery
   *  surface alongside rejected-KYC/suspended institutes (see above), so a
   *  demo institution's content never reaches a real visitor. See
   *  Organization.isDemo's doc comment in schema.prisma. */
  private async demoOrgIds(): Promise<string[]> {
    const rows = await this.prisma.organization.findMany({ where: { isDemo: true }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  /** Publicly discoverable courses (active + public only). */
  @Public()
  @PublicPage()
  @Get('courses')
  async courses() {
    const [rejectedOrgIds, suspendedOrgIds, demoOrgIds] = await Promise.all([this.rejectedKycOrgIds(), this.suspendedOrgIds(), this.demoOrgIds()]);
    const excludedOrgIds = [...new Set([...rejectedOrgIds, ...suspendedOrgIds, ...demoOrgIds])];
    const rows = await this.prisma.course.findMany({
      where: { ...NOT_SCHOOL_COURSE, deletedAt: null, status: 'ACTIVE', visibility: 'PUBLIC', OR: [{ orgId: null }, { orgId: { notIn: excludedOrgIds } }] },
      orderBy: { sequence: 'asc' },
      select: {
        id: true, code: true, titleHi: true, titleEn: true, stateId: true, examId: true, orgId: true,
        createdAt: true, updatedAt: true, organization: { select: { name: true } },
        _count: { select: { liveClasses: { where: { status: 'SCHEDULED', audience: 'PUBLIC', deletedAt: null, startsAt: { gt: new Date() } } } } },
      },
    });
    const courseIds = rows.map((r) => r.id);
    const [ratingAgg, enrollmentAgg] = await Promise.all([
      this.prisma.courseRating.groupBy({ by: ['courseId'], where: { courseId: { in: courseIds }, status: 'VISIBLE' }, _avg: { rating: true }, _count: { rating: true } }),
      this.prisma.entitlement.groupBy({ by: ['courseId'], where: { courseId: { in: courseIds }, status: 'ACTIVE' }, _count: { courseId: true } }),
    ]);
    const ratingByCourse = new Map(ratingAgg.map((r) => [r.courseId, { avgRating: r._avg.rating ?? 0, ratingCount: r._count.rating }]));
    const enrollmentByCourse = new Map(enrollmentAgg.map((e) => [e.courseId as string, e._count.courseId]));
    return rows.map(({ organization, createdAt, updatedAt, _count, ...c }) => ({
      ...c,
      upcomingLiveClasses: _count.liveClasses,
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      orgName: organization?.name ?? null,
      avgRating: ratingByCourse.get(c.id)?.avgRating ?? 0,
      ratingCount: ratingByCourse.get(c.id)?.ratingCount ?? 0,
      enrollmentCount: enrollmentByCourse.get(c.id) ?? 0,
    }));
  }

  /** Partner-institutes directory: active orgs with at least one active
   *  course, and how many public vs. institute-priced products they sell.
   *  No PII — name and counts only. */
  @Public()
  @PublicPage()
  @Get('institutes')
  async institutes(): Promise<PartnerInstituteView[]> {
    const rejectedOrgIds = await this.rejectedKycOrgIds();
    const orgs = await this.prisma.organization.findMany({
      where: { status: 'ACTIVE', isDemo: false, id: { notIn: rejectedOrgIds } },
      select: { id: true, name: true, courses: { where: { deletedAt: null, status: 'ACTIVE' }, select: { id: true } } },
    });
    const active = orgs.filter((o) => o.courses.length > 0);
    if (active.length === 0) return [];

    const courseToOrg = new Map<string, string>();
    for (const o of active) for (const c of o.courses) courseToOrg.set(c.id, o.id);

    const products = await this.prisma.product.findMany({
      where: { courseId: { in: [...courseToOrg.keys()] }, active: true },
      select: { courseId: true, audience: true },
    });

    const counts = new Map<string, { publicCount: number; instituteCount: number }>();
    for (const o of active) counts.set(o.id, { publicCount: 0, instituteCount: 0 });
    for (const p of products) {
      const orgId = p.courseId ? courseToOrg.get(p.courseId) : undefined;
      if (!orgId) continue;
      const c = counts.get(orgId)!;
      if (p.audience === 'PUBLIC') c.publicCount++;
      else c.instituteCount++;
    }

    return active.map((o) => ({ id: o.id, name: o.name, ...counts.get(o.id)! }));
  }

  /** Real, live counts for the marketing page's trust strip (active students,
   *  active institutes with a live course) — deliberately NOT a page-view
   *  counter, since no visitor-tracking infra exists in this codebase; see
   *  PlatformStatsView's doc comment for the reasoning. */
  @Public()
  @PublicPage()
  @Get('platform-stats')
  async platformStats(): Promise<PlatformStatsView> {
    const [rejectedOrgIds, suspendedOrgIds, demoOrgIds] = await Promise.all([this.rejectedKycOrgIds(), this.suspendedOrgIds(), this.demoOrgIds()]);
    const hidden = [...new Set([...rejectedOrgIds, ...suspendedOrgIds, ...demoOrgIds])];
    const visibleOrg = { OR: [{ orgId: null }, { orgId: { notIn: hidden } }] };
    const published = { deletedAt: null, currentVersion: { status: 'PUBLISHED' as const } };
    const [students, orgs, exams, lessons, questions, tests] = await Promise.all([
      // A demo org's own (likely test) student accounts must not inflate the
      // real "active students" count shown on the public marketing page —
      // independent students (orgId null) are unaffected, same as elsewhere.
      this.prisma.user.count({ where: { kind: 'STUDENT', status: 'ACTIVE', deletedAt: null, OR: [{ orgId: null }, { org: { isDemo: false } }], NOT: NOT_APPROVED } }),
      this.prisma.organization.findMany({
        where: { status: 'ACTIVE', isDemo: false, id: { notIn: rejectedOrgIds } },
        select: { courses: { where: { deletedAt: null, status: 'ACTIVE' }, select: { id: true } } },
      }),
      this.prisma.exam.count({ where: NOT_SCHOOL_EXAM }),
      this.prisma.lesson.count({ where: { ...published, topic: { chapter: { subject: { course: { deletedAt: null, status: 'ACTIVE', visibility: 'PUBLIC', ...visibleOrg } } } } } }),
      this.prisma.question.count({ where: { ...published, subject: { course: { deletedAt: null, ...visibleOrg } } } }),
      this.prisma.test.count({ where: { ...published, ...visibleOrg } }),
    ]);
    const institutes = orgs.filter((o) => o.courses.length > 0).length;
    return { students, institutes, exams, lessons, questions, tests };
  }

  /** Preview an institute price-redemption code against a course, without
   *  requiring login. The purchase itself always re-validates the code
   *  server-side (payments.service.ts createOrder) — this is a UX preview,
   *  never the authoritative check. Throttled against brute-forcing codes. */
  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('courses/:id/verify-institute-code')
  async verifyInstituteCode(
    @Param('id') courseId: string,
    @Body(new ZodValidationPipe(verifyInstituteCodeSchema)) body: VerifyInstituteCode,
  ): Promise<VerifyInstituteCodeResponse> {
    const course = await this.prisma.course.findFirst({ where: { id: courseId, deletedAt: null }, select: { orgId: true } });
    if (!course?.orgId) return { valid: false };

    const org = await this.prisma.organization.findUnique({ where: { id: course.orgId }, select: { accessCode: true, name: true } });
    if (!org?.accessCode || org.accessCode !== body.code.trim()) return { valid: false };

    const product = await this.prisma.product.findFirst({
      where: { courseId, kind: 'COURSE', audience: 'INSTITUTE', active: true },
    });
    if (!product) return { valid: false, orgName: org.name };

    return {
      valid: true,
      orgName: org.name,
      product: {
        id: product.id,
        kind: product.kind,
        courseId: product.courseId,
        examId: product.examId,
        titleHi: product.titleHi,
        titleEn: product.titleEn,
        priceMinor: product.priceMinor,
        originalPriceMinor: product.originalPriceMinor,
        currency: product.currency,
        validityDays: product.validityDays,
        accessType: product.accessType,
        audience: product.audience,
      },
    };
  }

  /** Course outline: subjects → chapters → topics → published lessons, plus
   *  learning-design fields — this is what a prospective (pre-purchase)
   *  student sees, so only ever surfaces PUBLISHED lesson content. */
  @Public()
  @PublicPage()
  @Get('courses/:id/outline')
  async outline(@Param('id') id: string): Promise<CourseOutlineView | null> {
    const course = await this.prisma.course.findFirst({
      where: { ...NOT_SCHOOL_COURSE, id, deletedAt: null, status: 'ACTIVE', visibility: 'PUBLIC' },
      select: {
        id: true,
        code: true,
        titleHi: true,
        titleEn: true,
        descHi: true,
        descEn: true,
        stateId: true,
        examId: true,
        orgId: true,
        createdAt: true,
        organization: { select: { name: true, status: true, isDemo: true } },
        coursePromiseHi: true,
        coursePromiseEn: true,
        learningOutcomes: true,
        subjects: {
          where: { deletedAt: null },
          orderBy: { sequence: 'asc' },
          select: {
            id: true,
            nameHi: true,
            nameEn: true,
            chapters: {
              where: { deletedAt: null },
              orderBy: { sequence: 'asc' },
              select: {
                id: true,
                nameHi: true,
                nameEn: true,
                topics: {
                  where: { deletedAt: null },
                  orderBy: { sequence: 'asc' },
                  select: {
                    id: true,
                    nameHi: true,
                    nameEn: true,
                    lessons: {
                      where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' } },
                      orderBy: { sequence: 'asc' },
                      select: {
                        id: true,
                        lessonType: true,
                        freePreview: true,
                        currentVersion: { select: { titleHi: true, titleEn: true, estimatedMinutes: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!course) return null;
    if (course.organization?.status === 'SUSPENDED' || course.organization?.isDemo) return null;
    const { organization, createdAt, ...rest } = course;

    // Individual-purchase pricing, for lessons that have it — lets a locked
    // lesson in this syllabus offer a real Buy button instead of a dead-end
    // "Locked" pill. Batched once across every lesson in the course rather
    // than per-lesson, since there could be dozens here.
    const allLessonIds = course.subjects.flatMap((s) => s.chapters.flatMap((c) => c.topics.flatMap((t) => t.lessons.map((l) => l.id))));
    const individualProducts = allLessonIds.length
      ? await this.prisma.product.findMany({
          where: { lessonId: { in: allLessonIds }, kind: 'LESSON', active: true, audience: 'PUBLIC' },
          select: { id: true, lessonId: true, priceMinor: true },
        })
      : [];
    const productByLessonId = new Map(individualProducts.map((p) => [p.lessonId!, p]));

    return {
      ...rest,
      createdAt: createdAt.toISOString(),
      orgName: organization?.name ?? null,
      subjects: course.subjects.map((s) => ({
        ...s,
        chapters: s.chapters.map((c) => ({
          ...c,
          topics: c.topics.map((t) => ({
            ...t,
            lessons: t.lessons.map((l) => ({
              id: l.id,
              lessonType: l.lessonType,
              freePreview: l.freePreview,
              titleHi: l.currentVersion?.titleHi ?? '',
              titleEn: l.currentVersion?.titleEn ?? '',
              estimatedMinutes: l.currentVersion?.estimatedMinutes ?? null,
              individualProductId: productByLessonId.get(l.id)?.id ?? null,
              individualPriceMinor: productByLessonId.get(l.id)?.priceMinor ?? null,
            })),
          })),
        })),
      })),
    };
  }

  /** Backs the Course Studio's "Open student preview" — a signed, short-lived
   *  token (minted by an authorized course.manage principal) is the only
   *  thing that lets this bypass the ACTIVE+PUBLIC gate `outline()` enforces,
   *  so a course can be previewed before it's actually published. Returns
   *  null (not a 404) on any invalid/expired/mismatched token so the caller
   *  can fall back to the normal public flow. */
  @Public()
  @Get('courses/:id/preview')
  previewCourse(@Param('id') id: string, @Query('token') token?: string) {
    if (!token) return null;
    return this.coursesService.previewData(id, token);
  }
}

/** Admin catalogue — states/exam-bodies are shared, platform-wide reference
 *  data (fixed real-world lists); exams are institution-owned (`Exam.orgId`),
 *  so the admin exam list/create below is scoped to the caller's own
 *  institution (or, for platform staff with no orgId, the platform-wide set).
 *  All gated by `course.manage` (held by Content Admin and Academic Head —
 *  Super Admin deliberately doesn't, platform-oversight roles stay out of
 *  operational content work). State creation additionally requires no orgId
 *  (see CatalogueAdminService.requirePlatformStaff) — states are a fixed,
 *  already-complete list nobody should be adding ad hoc entries to. */
@Controller('admin/catalogue')
export class CatalogueAdminController {
  constructor(private readonly admin: CatalogueAdminService) {}

  @Get('exams')
  @RequirePermission('course.manage')
  listExams(@CurrentPrincipal() principal: Principal) {
    return this.admin.listExams(principal);
  }

  @Post('states')
  @RequirePermission('course.manage')
  createState(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(createStateSchema)) body: CreateState,
  ) {
    return this.admin.createState(principal, body);
  }

  @Post('exam-bodies')
  @RequirePermission('course.manage')
  createExamBody(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(createExamBodySchema)) body: CreateExamBody,
  ) {
    return this.admin.createExamBody(principal, body);
  }

  @Post('exams')
  @RequirePermission('course.manage')
  createExam(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(createExamSchema)) body: CreateExam,
  ) {
    return this.admin.createExam(principal, body);
  }
}
