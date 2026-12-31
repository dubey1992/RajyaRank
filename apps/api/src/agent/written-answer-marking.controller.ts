import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { markWrittenAnswerSchema, type MarkWrittenAnswer } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { WrittenAnswerMarkingService } from './written-answer-marking.service';

/** AU-06 — lives in the agent module (like PaperReaderController), under the
 *  student-facing "my-papers" URL namespace StudentController already owns;
 *  see WrittenAnswerMarkingService's own header comment for why. */
@Controller('student/my-papers/:paperId/written-answers')
export class WrittenAnswerMarkingController {
  constructor(private readonly marking: WrittenAnswerMarkingService) {}

  @Post()
  @HttpCode(200)
  submit(@CurrentPrincipal() p: Principal, @Param('paperId') paperId: string, @Body(new ZodValidationPipe(markWrittenAnswerSchema)) body: MarkWrittenAnswer) {
    return this.marking.submit(p, paperId, body);
  }

  @Get()
  list(@CurrentPrincipal() p: Principal, @Param('paperId') paperId: string) {
    return this.marking.list(p, paperId);
  }

  @Post(':id/retry')
  @HttpCode(200)
  retry(@CurrentPrincipal() p: Principal, @Param('paperId') paperId: string, @Param('id') id: string) {
    return this.marking.retry(p, paperId, id);
  }

  @Delete(':id')
  remove(@CurrentPrincipal() p: Principal, @Param('paperId') paperId: string, @Param('id') id: string) {
    return this.marking.deleteAnswer(p, paperId, id);
  }
}
