import { Controller, HttpCode, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Principal } from '@rajyarank/auth';
import { MAX_SYLLABUS_PHOTO_BYTES } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { SyllabusPhotoService } from './syllabus-photo.service';

@Controller('student/my-subjects')
export class SyllabusPhotoController {
  constructor(private readonly photos: SyllabusPhotoService) {}

  /** The file stays in memory: with no `dest`, multer never writes it to disk. */
  @Post('read-photo')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_SYLLABUS_PHOTO_BYTES, files: 1, fields: 0 } }))
  read(@CurrentPrincipal() p: Principal, @UploadedFile() file?: { buffer: Buffer }) {
    return this.photos.read(p, file?.buffer);
  }
}
