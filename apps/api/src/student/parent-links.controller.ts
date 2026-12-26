import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { Principal } from '@rajyarank/auth';
import {
  consentLinkCodeSchema, consentLinkConfirmSchema, consentLinkTokenSchema, parentProgressCodeSchema, parentProgressOpenSchema,
  type ConsentLinkCode, type ConsentLinkConfirm, type ParentProgressCode, type ParentProgressOpen,
} from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ParentLinksService } from './parent-links.service';
import { ParentProgressService } from './parent-progress.service';

@Controller('student/parent-consent')
export class ParentLinksStudentController {
  constructor(private readonly links: ParentLinksService) {}

  @Post('link')
  share(@CurrentPrincipal() p: Principal) {
    return this.links.share(p);
  }
}

/** The parent has no account. Tokens, emails and codes come in the body, not
 *  the address, because addresses are written to the logs. */
@Public()
@Throttle({ default: { limit: 20, ttl: 60_000 } })
@Controller()
export class ParentLinksController {
  constructor(
    private readonly links: ParentLinksService,
    private readonly progress: ParentProgressService,
  ) {}

  @Post('parent-consent/view')
  @HttpCode(200)
  view(@Body(new ZodValidationPipe(consentLinkTokenSchema)) body: { token: string }) {
    return this.links.view(body.token);
  }

  @Post('parent-consent/code')
  @HttpCode(200)
  code(@Body(new ZodValidationPipe(consentLinkCodeSchema)) body: ConsentLinkCode, @Req() req: Request) {
    return this.links.sendCode(body.token, body.email, req.ip);
  }

  @Post('parent-consent/confirm')
  @HttpCode(200)
  confirm(@Body(new ZodValidationPipe(consentLinkConfirmSchema)) body: ConsentLinkConfirm) {
    return this.links.confirm(body.token, body.code);
  }

  @Post('parent-progress/code')
  @HttpCode(200)
  progressCode(@Body(new ZodValidationPipe(parentProgressCodeSchema)) body: ParentProgressCode, @Req() req: Request) {
    return this.progress.sendCode(body, req.ip);
  }

  @Post('parent-progress/open')
  @HttpCode(200)
  open(@Body(new ZodValidationPipe(parentProgressOpenSchema)) body: ParentProgressOpen) {
    return this.progress.open(body.email, body.code);
  }
}
