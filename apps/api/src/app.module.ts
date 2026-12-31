import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';

import { ConfigModule } from './config/config.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { AuditModule } from './audit/audit.module';
import { AuthzModule } from './authz/authz.module';
import { FeatureFlagsModule } from './feature-flags/feature-flags.module';
import { FeatureGuard } from './feature-flags/feature.guard';
import { StudentMenuModule } from './student-menu/student-menu.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuthModule } from './auth/auth.module';
import { InvitationsModule } from './invitations/invitations.module';
import { StaffAdminModule } from './staff-admin/staff-admin.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { StudentsModule } from './students/students.module';
import { CustomerLookupModule } from './customer-lookup/customer-lookup.module';
import { CatalogueModule } from './catalogue/catalogue.module';
import { MarketingModule } from './marketing/marketing.module';
import { SearchModule } from './search/search.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { CoursesModule } from './courses/courses.module';
import { AssetsModule } from './assets/assets.module';
import { ContentWorkflowModule } from './content-workflow/content-workflow.module';
import { StudentModule } from './student/student.module';
import { QuestionBankModule } from './question-bank/question-bank.module';
import { TestBuilderModule } from './test-builder/test-builder.module';
import { StudentTestsModule } from './student-tests/student-tests.module';
import { LiveClassesModule } from './live-classes/live-classes.module';
import { BatchesModule } from './batches/batches.module';
import { ContentProductsModule } from './content-products/content-products.module';
import { PaymentsModule } from './payments/payments.module';
import { ParentPaymentsModule } from './parent-payments/parent-payments.module';
import { FamilyPlanModule } from './family-plan/family-plan.module';
import { PaymentMethodsModule } from './payment-methods/payment-methods.module';
import { BillingModule } from './billing/billing.module';
import { OversightModule } from './oversight/oversight.module';
import { StudentPlansModule } from './student-plans/student-plans.module';
import { CurrentAffairsModule } from './current-affairs/current-affairs.module';
import { ContactModule } from './contact/contact.module';
import { ClientMetricsModule } from './client-metrics/client-metrics.module';
import { DemoRequestsModule } from './demo-requests/demo-requests.module';
import { TrackingModule } from './tracking/tracking.module';
import { BlogModule } from './blog/blog.module';
import { SettlementsModule } from './settlements/settlements.module';
import { DoubtsModule } from './doubts/doubts.module';
import { SupportModule } from './support/support.module';
import { RatingsModule } from './ratings/ratings.module';
import { WishlistModule } from './wishlist/wishlist.module';
import { ConceptsModule } from './concepts/concepts.module';
import { OfficialNoticesModule } from './official-notices/official-notices.module';
import { PreviousYearPapersModule } from './previous-year-papers/previous-year-papers.module';
import { S3Module } from './s3/s3.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { MobileReleasesModule } from './mobile-releases/mobile-releases.module';
import { MonitoringModule } from './monitoring/monitoring.module';
import { MetricsInterceptor } from './monitoring/metrics.interceptor';
import { HealthModule } from './health/health.module';
import { AgentModule } from './agent/agent.module';
import { SelfLearningModule } from './self-learning/self-learning.module';

import { CorrelationMiddleware } from './common/correlation/correlation.middleware';
import { ResponseInterceptor } from './common/envelope/response.interceptor';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { RedisThrottlerStorage } from './common/guards/redis-throttler.storage';
import { VisitorThrottlerGuard } from './common/guards/visitor-throttler.guard';
import { RedisService } from './redis/redis.service';
import { AccessGuard } from './auth/access.guard';
import { PermissionsGuard } from './authz/permissions.guard';
import { CsrfGuard } from './authz/csrf.guard';

@Module({
  imports: [
    ConfigModule,
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        // The reply to a sign-in carries the session itself.
        redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
        customProps: (req) => ({ requestId: (req as { correlationId?: string }).correlationId }),
      },
    }),
    ThrottlerModule.forRootAsync({
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({ throttlers: [{ ttl: 60_000, limit: 120 }], storage: new RedisThrottlerStorage(redis) }),
    }),
    PrismaModule,
    RedisModule,
    AuditModule,
    NotificationsModule,
    AuthzModule,
    FeatureFlagsModule,
    StudentMenuModule,
    AuthModule,
    InvitationsModule,
    StaffAdminModule,
    OrganizationsModule,
    StudentsModule,
    CustomerLookupModule,
    CatalogueModule,
    MarketingModule,
    SearchModule,
    AnalyticsModule,
    S3Module,
    CoursesModule,
    AssetsModule,
    ContentWorkflowModule,
    StudentModule,
    QuestionBankModule,
    TestBuilderModule,
    StudentTestsModule,
    LiveClassesModule,
    BatchesModule,
    ContentProductsModule,
    PaymentsModule,
    ParentPaymentsModule,
    FamilyPlanModule,
    PaymentMethodsModule,
    BillingModule,
    StudentPlansModule,
    OversightModule,
    CurrentAffairsModule,
    ContactModule,
    ClientMetricsModule,
    DemoRequestsModule,
    TrackingModule,
    BlogModule,
    SettlementsModule,
    DoubtsModule,
    SupportModule,
    RatingsModule,
    WishlistModule,
    ConceptsModule,
    OfficialNoticesModule,
    PreviousYearPapersModule,
    AnnouncementsModule,
    MobileReleasesModule,
    MonitoringModule,
    HealthModule,
    AgentModule,
    SelfLearningModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: VisitorThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: FeatureGuard },
    { provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationMiddleware).forRoutes('*');
  }
}
