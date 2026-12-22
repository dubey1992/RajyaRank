import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { Principal } from '@rajyarank/auth';
import { requestParentConsentSchema, verifyParentConsentSchema, type RequestParentConsent, type VerifyParentConsent } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ParentConsentService } from './parent-consent.service';

@Controller('student/parent-consent')
export class ParentConsentController {
  constructor(private readonly consent: ParentConsentService) {}

  @Get()
  status(@CurrentPrincipal() principal: Principal) {
    return this.consent.status(principal);
  }

  @Post('request')
  async request(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(requestParentConsentSchema)) body: RequestParentConsent, @Req() req: Request) {
    await this.consent.request(principal, body, req.ip);
    return { sent: true };
  }

  @Post('verify')
  verify(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(verifyParentConsentSchema)) body: VerifyParentConsent) {
    return this.consent.verify(principal, body.code);
  }
}
