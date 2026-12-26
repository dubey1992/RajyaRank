import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import {
  editSchema,
  upsertTestimonialSchema,
  upsertFaqSchema,
  upsertStudyContentTeaserSchema,
  sendBroadcastEmailSchema,
  broadcastAudienceSchema,
  upsertMarketingBannerSchema,
  type UpsertTestimonial,
  type UpsertFaq,
  type UpsertStudyContentTeaser,
  type SendBroadcastEmail,
  type BroadcastAudienceValue,
  type UpsertMarketingBanner,
} from '@rajyarank/contracts';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { MarketingService } from './marketing.service';

/** Public, unauthenticated reads for the marketing homepage. */
@Controller()
export class MarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Public()
  @PublicPage()
  @Get('testimonials')
  testimonials() {
    return this.marketing.publicTestimonials();
  }

  @Public()
  @PublicPage()
  @Get('faqs')
  faqs() {
    return this.marketing.publicFaqs();
  }

  @Public()
  @PublicPage()
  @Get('study-content-teasers')
  studyContentTeasers() {
    return this.marketing.publicStudyContentTeasers();
  }

  @Public()
  @PublicPage()
  @Get('marketing-banner')
  banner() {
    return this.marketing.getBanner();
  }
}

/** Admin CRUD for marketing content. Gated by marketing.manage — Super Admin
 *  only, since homepage marketing copy is platform-wide, not institution-
 *  scoped like Content Admin/Academic Head's content permissions. */
@Controller('admin/marketing')
export class MarketingAdminController {
  constructor(private readonly marketing: MarketingService) {}

  @Get('testimonials')
  @RequirePermission('marketing.manage')
  listTestimonials() {
    return this.marketing.adminListTestimonials();
  }

  @Post('testimonials')
  @RequirePermission('marketing.manage')
  createTestimonial(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(upsertTestimonialSchema)) body: UpsertTestimonial,
  ) {
    return this.marketing.createTestimonial(principal.userId, body);
  }

  @Patch('testimonials/:id')
  @RequirePermission('marketing.manage')
  updateTestimonial(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(editSchema(upsertTestimonialSchema))) body: Partial<UpsertTestimonial>,
  ) {
    return this.marketing.updateTestimonial(id, body);
  }

  @Delete('testimonials/:id')
  @RequirePermission('marketing.manage')
  deleteTestimonial(@Param('id') id: string) {
    return this.marketing.deleteTestimonial(id);
  }

  @Get('faqs')
  @RequirePermission('marketing.manage')
  listFaqs() {
    return this.marketing.adminListFaqs();
  }

  @Post('faqs')
  @RequirePermission('marketing.manage')
  createFaq(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(upsertFaqSchema)) body: UpsertFaq,
  ) {
    return this.marketing.createFaq(principal.userId, body);
  }

  @Patch('faqs/:id')
  @RequirePermission('marketing.manage')
  updateFaq(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(editSchema(upsertFaqSchema))) body: Partial<UpsertFaq>,
  ) {
    return this.marketing.updateFaq(id, body);
  }

  @Delete('faqs/:id')
  @RequirePermission('marketing.manage')
  deleteFaq(@Param('id') id: string) {
    return this.marketing.deleteFaq(id);
  }

  @Get('study-content-teasers')
  @RequirePermission('marketing.manage')
  listStudyContentTeasers() {
    return this.marketing.adminListStudyContentTeasers();
  }

  @Post('study-content-teasers')
  @RequirePermission('marketing.manage')
  createStudyContentTeaser(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(upsertStudyContentTeaserSchema)) body: UpsertStudyContentTeaser,
  ) {
    return this.marketing.createStudyContentTeaser(principal.userId, body);
  }

  @Patch('study-content-teasers/:id')
  @RequirePermission('marketing.manage')
  updateStudyContentTeaser(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(editSchema(upsertStudyContentTeaserSchema))) body: Partial<UpsertStudyContentTeaser>,
  ) {
    return this.marketing.updateStudyContentTeaser(id, body);
  }

  @Delete('study-content-teasers/:id')
  @RequirePermission('marketing.manage')
  deleteStudyContentTeaser(@Param('id') id: string) {
    return this.marketing.deleteStudyContentTeaser(id);
  }

  @Get('banner')
  @RequirePermission('marketing.manage')
  adminBanner() {
    return this.marketing.adminGetBanner();
  }

  @Patch('banner')
  @RequirePermission('marketing.manage')
  updateBanner(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(upsertMarketingBannerSchema)) body: UpsertMarketingBanner,
  ) {
    return this.marketing.updateBanner(principal.userId, body);
  }

  @Get('broadcast-email/audience-count')
  @RequirePermission('marketing.manage')
  async broadcastAudienceCount(@Query('audience', new ZodValidationPipe(broadcastAudienceSchema)) audience: BroadcastAudienceValue) {
    return { audience, recipientCount: await this.marketing.broadcastAudienceCount(audience) };
  }

  @Post('broadcast-email')
  @RequirePermission('marketing.manage')
  sendBroadcastEmail(
    @CurrentPrincipal() principal: Principal,
    @Body(new ZodValidationPipe(sendBroadcastEmailSchema)) body: SendBroadcastEmail,
  ) {
    return this.marketing.sendBroadcastEmail(principal.userId, body);
  }
}
