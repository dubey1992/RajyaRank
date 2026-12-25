import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { openTopicSessionSchema, topicSessionAnswersSchema, topicSessionWriteSchema, type OpenTopicSession, type TopicSessionAnswers, type TopicSessionWrite } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { TopicSessionService } from './topic-session.service';

/** Students hold no permission codes: the service checks the account kind and
 *  finds only the signed-in student's own sessions. */
@Controller('student/topic-sessions')
export class TopicSessionController {
  constructor(private readonly sessions: TopicSessionService) {}

  @Post()
  open(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(openTopicSessionSchema)) body: OpenTopicSession) {
    return this.sessions.open(p, body);
  }

  @Get(':id')
  get(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Query('locale') locale?: string) {
    return this.sessions.get(p, id, locale === 'hi' ? 'hi' : 'en');
  }

  @Post(':id/write')
  write(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(topicSessionWriteSchema)) body: TopicSessionWrite) {
    return this.sessions.write(p, id, body);
  }

  @Post(':id/answers')
  answer(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(topicSessionAnswersSchema)) body: TopicSessionAnswers) {
    return this.sessions.answer(p, id, body);
  }
}
