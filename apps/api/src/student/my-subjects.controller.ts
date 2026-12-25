import { Body, Controller, Get, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { addMyTopicsSchema, type AddMyTopics } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { MySubjectsService } from './my-subjects.service';

/** Students hold no permission codes: the service checks the account kind and
 *  works only on the signed-in student's own rows. */
@Controller('student/my-subjects')
export class MySubjectsController {
  constructor(private readonly mySubjects: MySubjectsService) {}

  @Get()
  list(@CurrentPrincipal() p: Principal) {
    return this.mySubjects.list(p);
  }

  @Post('topics')
  add(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(addMyTopicsSchema)) body: AddMyTopics) {
    return this.mySubjects.add(p, body);
  }
}
