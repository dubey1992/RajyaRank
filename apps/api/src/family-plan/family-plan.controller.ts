import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { Principal } from '@rajyarank/auth';
import {
  askToJoinFamilySchema, familyActionSchema, familyApproveSchema, familyCodeRequestSchema, familyDeclineSchema, familyOpenSchema, familyRemoveSchema, familyViewSchema, joinFamilySchema,
  type AskToJoinFamily, type FamilyAction, type FamilyApprove, type FamilyCodeRequest, type FamilyDecline, type FamilyOpen, type FamilyRemove, type JoinFamily,
} from '@rajyarank/contracts';
import { FamilyPlansService } from '../billing/family-plans.service';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { FamilyPageService } from './family-page.service';

const CODE = new ZodValidationPipe<JoinFamily>(joinFamilySchema as never);

/** The child's side, in their own account. */
@Controller('student/family')
export class StudentFamilyController {
  constructor(private readonly families: FamilyPlansService) {}

  @Get()
  mine(@CurrentPrincipal() p: Principal) {
    return this.families.mine(p);
  }

  @Post('preview')
  @HttpCode(200)
  preview(@CurrentPrincipal() p: Principal, @Body(CODE) body: JoinFamily) {
    return this.families.preview(p, body.code);
  }

  @Post('join')
  @HttpCode(200)
  join(@CurrentPrincipal() p: Principal, @Body(CODE) body: JoinFamily) {
    return this.families.join(p, body.code);
  }

  @Post('ask')
  @HttpCode(200)
  ask(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(askToJoinFamilySchema)) body: AskToJoinFamily) {
    return this.families.ask(p, body.parentEmail);
  }
}

/** The parent has no account. Emails, codes and sessions come in the body, not
 *  the address, because addresses are written to the logs. */
@Public()
@Throttle({ default: { limit: 30, ttl: 60_000 } })
@Controller('my-family')
export class MyFamilyController {
  constructor(private readonly page: FamilyPageService) {}

  @Post('code')
  @HttpCode(200)
  code(@Body(new ZodValidationPipe(familyCodeRequestSchema)) body: FamilyCodeRequest, @Req() req: Request) {
    return this.page.sendCode(body, req.ip);
  }

  @Post('open')
  @HttpCode(200)
  open(@Body(new ZodValidationPipe(familyOpenSchema)) body: FamilyOpen) {
    return this.page.open(body);
  }

  @Post('view')
  @HttpCode(200)
  view(@Body(new ZodValidationPipe(familyViewSchema)) body: { session: string }) {
    return this.page.view(body.session);
  }

  @Post('new-code')
  @HttpCode(200)
  newCode(@Body(new ZodValidationPipe(familyActionSchema)) body: FamilyAction) {
    return this.page.newCode(body);
  }

  @Post('approve')
  @HttpCode(200)
  approve(@Body(new ZodValidationPipe(familyApproveSchema)) body: FamilyApprove) {
    return this.page.approve(body);
  }

  @Post('decline')
  @HttpCode(200)
  decline(@Body(new ZodValidationPipe(familyDeclineSchema)) body: FamilyDecline) {
    return this.page.decline(body);
  }

  @Post('remove')
  @HttpCode(200)
  remove(@Body(new ZodValidationPipe(familyRemoveSchema)) body: FamilyRemove) {
    return this.page.remove(body);
  }

  @Post('renew')
  @HttpCode(200)
  renew(@Body(new ZodValidationPipe(familyActionSchema)) body: FamilyAction) {
    return this.page.renew(body);
  }
}
