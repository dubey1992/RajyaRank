import { Inject, Injectable } from '@nestjs/common';
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { AppError } from '../common/errors/app-error';

/**
 * Private S3-compatible storage access. Uploads and reads always go through
 * short-lived presigned URLs — the platform never exposes permanent public
 * URLs for protected content.
 */
@Injectable()
export class S3Service {
  private readonly client: S3Client;
  readonly bucket: string;

  constructor(@Inject(ENV) private readonly env: ApiEnv) {
    this.bucket = env.S3_BUCKET_PRIVATE;
    // S3_ACCESS_KEY is only ever set for local dev against MinIO, which needs
    // an explicit endpoint, path-style requests, and a static credential pair.
    // On real AWS (staging/production) these are left unset — omitting
    // `credentials`/`endpoint` here lets the AWS SDK fall back to its default
    // credential chain, which on ECS resolves to the task's IAM role. No
    // long-lived access key ever exists for the deployed app.
    const isLocalDev = Boolean(env.S3_ACCESS_KEY);
    this.client = new S3Client({
      region: env.S3_REGION,
      ...(isLocalDev
        ? {
            endpoint: env.S3_ENDPOINT,
            forcePathStyle: true,
            credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
          }
        : {}),
    });
  }

  /** Upload link for one file of exactly this type and size. Both are signed,
   *  so storage refuses anything else before a byte is kept. */
  presignPut(key: string, contentType: string, sizeBytes: number, expiresIn = 900): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: sizeBytes }),
      // The signer leaves content-type out unless asked.
      { expiresIn, signableHeaders: new Set(['host', 'content-type', 'content-length']) },
    );
  }

  presignGet(key: string, expiresIn = 300): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn,
    });
  }

  /** Read URL for an uploaded MediaAsset. The one way to open such a file:
   *  it refuses anything that has not passed its upload check. */
  async presignAsset(asset: { status: string; storageKey: string | null }, expiresIn = 300): Promise<string> {
    if (asset.status !== 'READY' || !asset.storageKey) throw AppError.assetNotReady('This file is not available yet.');
    return this.presignGet(asset.storageKey, expiresIn);
  }

  /** The object's real size, or null when nothing was uploaded under the key. */
  async sizeOf(key: string): Promise<number | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return head.ContentLength ?? 0;
    } catch (e) {
      const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NotFound' || err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async read(key: string): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  /** Succeeds when the object is already gone. */
  async remove(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /** Copies inside the bucket, without the bytes passing through this server. */
  async copy(from: string, to: string): Promise<void> {
    const source = `${this.bucket}/${from.split('/').map(encodeURIComponent).join('/')}`;
    await this.client.send(new CopyObjectCommand({ Bucket: this.bucket, Key: to, CopySource: source }));
  }

  /** Fetches just the first `byteCount` bytes of an object — used to sniff
   *  real file content (magic bytes) without downloading the whole file. */
  async getObjectHeadBytes(key: string, byteCount: number): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: `bytes=0-${byteCount - 1}` }),
    );
    const chunks: Buffer[] = [];
    for await (const chunk of res.Body as AsyncIterable<Buffer>) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
}
