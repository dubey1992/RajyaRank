import { Body, Controller, Get, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { studentStartSchema, type StudentStart } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireFeature } from '../feature-flags/feature.guard';
import { StudentStartService } from './student-start.service';

/** "Skip" is the existing POST student/onboarding/skip. */
@Controller('student/start')
export class StudentStartController {
  constructor(private readonly start: StudentStartService) {}

  @Get()
  get(@CurrentPrincipal() p: Principal) {
    return this.start.get(p);
  }

  @Post()
  @RequireFeature('simple_start')
  save(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(studentStartSchema)) body: StudentStart) {
    return this.start.save(p, body);
  }
}
