import { Body, Controller, Get, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { generateAiTestSchema, type GenerateAiTest } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AiTestsService } from './ai-tests.service';

/** AU-01 — students hold no permission codes: the service checks the account
 *  kind and finds only the signed-in student's own topics and quizzes. */
@Controller('student/ai-tests')
export class AiTestsController {
  constructor(private readonly aiTests: AiTestsService) {}

  @Get('limits')
  limits(@CurrentPrincipal() p: Principal) {
    return this.aiTests.limits(p);
  }

  @Post()
  generate(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(generateAiTestSchema)) body: GenerateAiTest) {
    return this.aiTests.generate(p, body);
  }
}
