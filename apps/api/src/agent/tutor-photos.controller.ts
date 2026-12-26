import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Principal } from '@rajyarank/auth';
import { MAX_TUTOR_PHOTO_BYTES } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AgentService } from './agent.service';
import { TutorPhotosService } from './tutor-photos.service';

/** A student's photos for the tutor (OL-04). Seeing and deleting them works
 *  while the switch is off. */
@Controller('agent/photos')
export class TutorPhotosController {
  constructor(
    private readonly photos: TutorPhotosService,
    private readonly agent: AgentService,
    private readonly features: FeatureFlagsService,
  ) {}

  /** The file stays in memory: with no `dest`, multer never writes it to disk. */
  @Post()
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_TUTOR_PHOTO_BYTES, files: 1, fields: 0 } }))
  async add(@CurrentPrincipal() p: Principal, @UploadedFile() file?: { buffer: Buffer }) {
    this.assertStudent(p);
    await this.features.assertOn('tutor_photos', p);
    await this.agent.assertCanAsk(p);
    await this.agent.assertPhotoLeft(p);
    return this.photos.add(p, file?.buffer);
  }

  @Get()
  list(@CurrentPrincipal() p: Principal) {
    this.assertStudent(p);
    return this.photos.list(p);
  }

  @Delete(':id')
  async remove(@CurrentPrincipal() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    this.assertStudent(p);
    await this.photos.remove(p, id);
    return { ok: true };
  }

  private assertStudent(p: Principal) {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
  }
}
