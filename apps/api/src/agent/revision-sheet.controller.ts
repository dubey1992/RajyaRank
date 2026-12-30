import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { RevisionSheetService } from './revision-sheet.service';

const localeOf = (q?: string) => (q === 'hi' ? 'hi' : 'en');

/** AU-07 — lives next to TopicSessionController, under the same
 *  student-facing "topic-sessions" URL namespace, no module-cycle reason to
 *  live elsewhere. */
@Controller('student/topic-sessions/:id/revision-sheet')
export class RevisionSheetController {
  constructor(private readonly sheets: RevisionSheetService) {}

  @Get()
  get(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Query('locale') locale?: string) {
    return this.sheets.get(p, id, localeOf(locale));
  }

  @Post()
  @HttpCode(200)
  generate(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Query('locale') locale?: string) {
    return this.sheets.generate(p, id, localeOf(locale));
  }
}

/** For the Revision page — every sheet this student has made, across topics. */
@Controller('student/revision-sheets')
export class RevisionSheetListController {
  constructor(private readonly sheets: RevisionSheetService) {}

  @Get()
  list(@CurrentPrincipal() p: Principal) {
    return this.sheets.list(p);
  }
}
