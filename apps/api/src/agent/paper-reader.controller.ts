import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { PaperReaderService } from './paper-reader.service';

/** AU-05 — lives in the agent module (like SyllabusPhotoController), under
 *  the student-facing "my-papers" URL namespace StudentController already
 *  owns: StudentPapersService can't take a direct dependency on this
 *  service without a module cycle, since AgentModule already imports
 *  StudentModule (see tutor-ops.module.ts's own header comment for the
 *  matching cycle note on the marking side). */
@Controller('student/my-papers')
export class PaperReaderController {
  constructor(private readonly reader: PaperReaderService) {}

  @Post('assets/:assetId/read')
  @HttpCode(200)
  read(@CurrentPrincipal() p: Principal, @Param('assetId') assetId: string) {
    return this.reader.read(p, assetId);
  }

  /** Starts a read and answers at once; the page then asks how it went. A long
   *  paper takes longer than a connection may stay silent. */
  @Post('assets/:assetId/reading')
  @HttpCode(202)
  start(@CurrentPrincipal() p: Principal, @Param('assetId') assetId: string) {
    return this.reader.start(p, assetId);
  }

  @Get('assets/:assetId/reading')
  status(@CurrentPrincipal() p: Principal, @Param('assetId') assetId: string) {
    return this.reader.status(p, assetId);
  }
}
