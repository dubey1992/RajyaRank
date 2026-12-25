import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { TUTOR_PHOTO_DAYS, TUTOR_PHOTOS_PER_DAY, type TutorPhotoView } from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { AppError } from '../common/errors/app-error';
import { cleanJpeg } from './jpeg';

/** Every photo sent to the tutor is stored under this, and nothing else is. */
const FOLDER = 'tutor-photos/';
const DAY_MS = 24 * 60 * 60_000;
const SWEEP_MS = 60 * 60_000;
const SWEEP_BATCH = 200;

const MESSAGES = {
  notAPhoto: { hi: 'यह फ़ोटो नहीं खुल सकी। JPEG फ़ोटो चुनें, या सवाल लिखकर पूछें।', en: 'This photo couldn’t be opened. Choose a JPEG photo, or type your question.' },
  tooMany: { hi: 'आज की फ़ोटो की सीमा पूरी हो गई। सवाल लिखकर पूछें, या कल फ़ोटो भेजें।', en: 'You’ve sent today’s limit of photos. Type your question, or send a photo tomorrow.' },
  gone: { hi: 'यह फ़ोटो अब नहीं है। फिर से फ़ोटो लें।', en: 'This photo is no longer here. Take it again.' },
};

/** Photos of questions and pages, sent to the tutor (OL-04). The student can
 *  delete one at any time, and all are deleted after 30 days. */
@Injectable()
export class TutorPhotosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('TutorPhotos');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
  ) {}

  /** Not tied to the switch: photos already kept must still go. Two copies of
   *  the API doing this at once is harmless. */
  onModuleInit() {
    this.timer = setInterval(() => void this.deleteOld().catch((e: Error) => this.logger.error(`Old photos were not deleted: ${e.message}`)), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Call AgentService.assertCanAsk first: nothing of a child's is stored
   *  without a parent's consent. */
  async add(p: Principal, file: Buffer | undefined): Promise<TutorPhotoView> {
    const photo = file && cleanJpeg(file);
    if (!photo) throw await this.problem(p, 'notAPhoto');
    const today = await this.prisma.mediaAsset.count({ where: { ...this.mine(p), createdAt: { gt: new Date(Date.now() - DAY_MS) } } });
    if (today >= TUTOR_PHOTOS_PER_DAY) throw await this.problem(p, 'tooMany');

    // The row comes first, so a photo that is stored can always be found again.
    const storageKey = `${FOLDER}${randomUUID()}.jpg`;
    const { id } = await this.prisma.mediaAsset.create({
      data: { ownerUserId: p.userId, assetType: 'IMAGE', status: 'UPLOADING', mimeType: 'image/jpeg', sizeBytes: photo.length, storageKey },
    });
    await this.s3.put(storageKey, photo, 'image/jpeg');
    return this.view(await this.prisma.mediaAsset.update({ where: { id }, data: { status: 'READY' } }));
  }

  /** The student's own photos, newest first. */
  async list(p: Principal): Promise<TutorPhotoView[]> {
    const rows = await this.prisma.mediaAsset.findMany({ where: { ...this.mine(p), status: 'READY' }, orderBy: { createdAt: 'desc' }, take: 100 });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  /** Throws unless this is the student's own photo. */
  async assertOwn(p: Principal, id: string): Promise<void> {
    if (!(await this.prisma.mediaAsset.findFirst({ where: { ...this.mine(p), id, status: 'READY' }, select: { id: true } }))) throw await this.problem(p, 'gone');
  }

  async remove(p: Principal, id: string): Promise<void> {
    const row = await this.prisma.mediaAsset.findFirst({ where: { ...this.mine(p), id }, select: { id: true, storageKey: true } });
    if (row) await this.erase(row);
  }

  /** The picture itself, or null when it can't be read. */
  async read(storageKey: string): Promise<Buffer | null> {
    try {
      return await this.s3.read(storageKey);
    } catch (e) {
      this.logger.warn(`A photo could not be read: ${(e as Error).name}`);
      return null;
    }
  }

  gone(p: Principal): Promise<AppError> {
    return this.problem(p, 'gone');
  }

  /** Deletes photos older than 30 days. Returns how many. */
  async deleteOld(now = new Date()): Promise<number> {
    const rows = await this.prisma.mediaAsset.findMany({
      where: { storageKey: { startsWith: FOLDER }, createdAt: { lt: new Date(now.getTime() - TUTOR_PHOTO_DAYS * DAY_MS) } },
      orderBy: { createdAt: 'asc' },
      take: SWEEP_BATCH,
      select: { id: true, storageKey: true },
    });
    let deleted = 0;
    for (const row of rows) {
      try {
        await this.erase(row);
        deleted += 1;
      } catch (e) {
        // Kept in the database, so the next hour tries again.
        this.logger.error(`An old photo was not deleted: ${(e as Error).name}`);
      }
    }
    if (deleted) this.logger.log(`Deleted ${deleted} photos older than ${TUTOR_PHOTO_DAYS} days`);
    return deleted;
  }

  /** The file first: once the row is gone nothing points at the file. */
  private async erase(row: { id: string; storageKey: string | null }): Promise<void> {
    if (row.storageKey) await this.s3.remove(row.storageKey);
    await this.prisma.mediaAsset.deleteMany({ where: { id: row.id } });
  }

  private mine(p: Principal) {
    return { ownerUserId: p.userId, storageKey: { startsWith: FOLDER } };
  }

  private async view(row: { id: string; createdAt: Date; status: string; storageKey: string | null }): Promise<TutorPhotoView> {
    return { id: row.id, createdAt: row.createdAt.toISOString(), url: await this.s3.presignAsset(row) };
  }

  private async problem(p: Principal, key: keyof typeof MESSAGES): Promise<AppError> {
    const user = await this.prisma.user.findUnique({ where: { id: p.userId }, select: { locale: true } });
    return AppError.conflict(MESSAGES[key][user?.locale === 'hi' ? 'hi' : 'en']);
  }
}
