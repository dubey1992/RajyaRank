import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { askSyllabusSchema, type AskSyllabus } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { MyExamService } from './my-exam.service';

/** Students hold no permission codes: the service checks the account kind and
 *  reads only the signed-in student's own goal. */
@Controller('student/my-exam')
export class MyExamController {
  constructor(private readonly myExam: MyExamService) {}

  @Get()
  get(@CurrentPrincipal() p: Principal) {
    return this.myExam.get(p);
  }

  /** The syllabus for the exam the student has saved. */
  @Post('syllabus')
  @HttpCode(200)
  syllabus(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(askSyllabusSchema)) body: AskSyllabus) {
    return this.myExam.syllabus(p, body);
  }
}
