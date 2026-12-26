import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ASSET_LIMITS, type UploadIntent, type UploadIntentResponse, type CreateEmbedAsset } from '@rajyarank/contracts';
import type { Principal } from '@rajyarank/auth';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { AuditService } from '../audit/audit.service';
import { AssetScanService } from './asset-scan.service';
import { AppError } from '../common/errors/app-error';

/**
 * A shared "video URL" (youtu.be, youtube.com/watch, /shorts/, with whatever
 * tracking/playlist query params a browser's share button tacks on) is not
 * the same thing as an embeddable URL — YouTube sends X-Frame-Options/CSP on
 * every host except the /embed/ path, so putting the raw link straight into
 * an <iframe src> (which is exactly what the student player does) always
 * fails to load regardless of whether the video itself is fine. Staff paste
 * whatever's in their address bar or share sheet, so normalize the common
 * shapes into the canonical embed form instead of asking them to know the
 * difference. Anything that isn't a recognized YouTube URL passes through
 * unchanged — other providers' share links may already be embed-ready.
 */
export function toEmbeddableUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw;
  }
  const host = url.hostname.replace(/^www\.|^m\./, '');
  let videoId: string | null = null;
  if (host === 'youtu.be') {
    videoId = url.pathname.slice(1).split('/')[0] || null;
  } else if (host === 'youtube.com') {
    if (url.pathname === '/watch') {
      videoId = url.searchParams.get('v');
    } else if (url.pathname.startsWith('/shorts/')) {
      videoId = url.pathname.split('/')[2] || null;
    } else if (url.pathname.startsWith('/embed/')) {
      return raw; // already the right shape
    }
  }
  return videoId ? `https://www.youtube.com/embed/${videoId}` : raw;
}

/** A check that has run longer than this died with its server; allow another. */
const CHECK_STALE_MS = 10 * 60_000;

@Injectable()
export class AssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    private readonly audit: AuditService,
    private readonly scanner: AssetScanService,
  ) {}

  /** Validate the request, create the asset row, and return a presigned PUT URL. */
  async createIntent(principal: Principal, dto: UploadIntent): Promise<UploadIntentResponse> {
    const limit = ASSET_LIMITS[dto.assetType];
    if (!(limit.mime as readonly string[]).includes(dto.mimeType)) {
      throw AppError.conflict(`Unsupported MIME type for ${dto.assetType}: ${dto.mimeType}`);
    }
    if (dto.sizeBytes > limit.maxBytes) {
      throw AppError.conflict(`File exceeds the maximum size for ${dto.assetType}.`);
    }

    const safeName = dto.fileName.replace(/[^\w.-]+/g, '_').slice(0, 120);
    const asset = await this.prisma.mediaAsset.create({
      data: {
        ownerUserId: principal.userId,
        assetType: dto.assetType,
        status: 'UPLOADING',
        mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
      },
    });
    const storageKey = `uploads/${asset.id}/${safeName}`;
    await this.prisma.mediaAsset.update({ where: { id: asset.id }, data: { storageKey } });

    const uploadUrl = await this.s3.presignPut(storageKey, dto.mimeType, dto.sizeBytes, 900);
    return { assetId: asset.id, uploadUrl, storageKey, expiresInSeconds: 900 };
  }

  /**
   * Called after the client PUTs the file. Runs the malware/validity scan
   * synchronously on a sealed copy (AssetScanService.takeIn) and flips to
   * READY or QUARANTINED; PROCESSING means that check is running. Runs once:
   * calling it again on a READY asset just reports it, and a QUARANTINED one
   * stays that way — the user uploads again, as a new asset.
   */
  async complete(principal: Principal, assetId: string, checksum?: string) {
    const asset = await this.requireOwned(principal, assetId);

    if (asset.status === 'READY') return { id: asset.id, status: asset.status };

    const claimed = await this.prisma.mediaAsset.updateMany({
      where: {
        id: asset.id,
        OR: [{ status: 'UPLOADING' }, { status: 'PROCESSING', updatedAt: { lt: new Date(Date.now() - CHECK_STALE_MS) } }],
      },
      data: { status: 'PROCESSING' },
    });
    if (claimed.count === 0) {
      throw AppError.conflict(
        asset.status === 'QUARANTINED' ? 'This file did not pass its check. Please upload it again.' : 'This file is still being checked. Please try again shortly.',
      );
    }

    // Malware / validity scan hook — quarantine on failure (§25).
    // A new key per attempt, so no later attempt can touch a file that passed.
    const uploadKey = asset.storageKey!;
    const storageKey = `files/${asset.id}/${randomUUID()}/${uploadKey.split('/').pop()}`;
    let scan;
    try {
      scan = await this.scanner.takeIn({ from: uploadKey, to: storageKey, assetType: asset.assetType, mimeType: asset.mimeType });
    } catch (e) {
      // Nothing was decided about the file, so the user may simply try again.
      await this.prisma.mediaAsset.update({ where: { id: asset.id }, data: { status: 'UPLOADING' } });
      throw e;
    }
    if (scan.verdict === 'INFECTED') {
      await this.prisma.mediaAsset.update({ where: { id: asset.id }, data: { status: 'QUARANTINED' } });
      await this.audit.record({
        actorUserId: principal.userId,
        action: 'asset.quarantined',
        targetType: 'MediaAsset',
        targetId: asset.id,
        result: 'FAILED',
        after: { detail: scan.detail ?? null },
      });
      throw AppError.conflict('Upload failed a security scan and was quarantined.');
    }

    const updated = await this.prisma.mediaAsset.update({
      where: { id: asset.id },
      data: { status: 'READY', storageKey, sizeBytes: scan.sizeBytes, checksum: checksum ?? null },
    });
    await this.audit.record({
      actorUserId: principal.userId,
      action: 'asset.upload_complete',
      targetType: 'MediaAsset',
      targetId: asset.id,
      result: 'SUCCESS',
      after: { status: 'READY' },
    });
    return { id: updated.id, status: updated.status };
  }

  /**
   * Free-preview-only video source: a MediaAsset backed by an external embed URL
   * instead of S3. No presign, no scan, no separate complete step — ready synchronously.
   * Paid-content enforcement happens where the asset is attached to a lesson version
   * (content-workflow.service.ts attachAsset), not here.
   */
  async createEmbedAsset(principal: Principal, dto: CreateEmbedAsset) {
    const embedUrl = toEmbeddableUrl(dto.embedUrl);
    const asset = await this.prisma.mediaAsset.create({
      data: {
        ownerUserId: principal.userId,
        assetType: dto.assetType,
        provider: 'embed',
        embedUrl,
        status: 'READY',
        mimeType: 'text/uri-list',
      },
    });
    await this.audit.record({
      actorUserId: principal.userId,
      action: 'asset.embed_created',
      targetType: 'MediaAsset',
      targetId: asset.id,
      result: 'SUCCESS',
      after: { embedUrl },
    });
    return { id: asset.id, status: asset.status };
  }

  async status(principal: Principal, assetId: string) {
    const asset = await this.requireOwned(principal, assetId);
    return { id: asset.id, status: asset.status, assetType: asset.assetType };
  }

  /** The staff member's own reusable asset library — lets the content
   *  wizard offer "use existing" instead of forcing a fresh upload every
   *  time. Scoped to READY + owner-only: assets carry no org/tenant field
   *  today, so cross-staff sharing isn't safe to expose yet. */
  async listMine(principal: Principal, assetType?: 'VIDEO' | 'AUDIO' | 'IMAGE' | 'DOCUMENT') {
    return this.prisma.mediaAsset.findMany({
      where: { ownerUserId: principal.userId, status: 'READY', ...(assetType ? { assetType } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, assetType: true, mimeType: true, sizeBytes: true, storageKey: true, embedUrl: true, createdAt: true },
    });
  }

  private async requireOwned(principal: Principal, assetId: string) {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: assetId } });
    if (!asset) throw AppError.notFound('Asset not found.');
    if (asset.ownerUserId !== principal.userId) {
      throw AppError.permissionDenied('You do not own this asset.');
    }
    return asset;
  }
}
