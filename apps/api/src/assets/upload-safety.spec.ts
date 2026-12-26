import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { AuditService } from '../audit/audit.service';
import type { NotifierService } from '../notifications/notifier.service';
import type { RazorpayService } from '../payments/razorpay.service';
import type { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { SettlementsService } from '../settlements/settlements.service';
import { AssetScanService } from './asset-scan.service';
import { AssetsService } from './assets.service';

const PDF = Buffer.from('%PDF-1.7 a perfectly normal paper');
const PROGRAM = Buffer.from('MZ this is a Windows program, not a PDF');

/** A bucket in memory. `onCopy` lets a test act in the middle of a check. */
class FakeS3 extends S3Service {
  objects = new Map<string, Buffer>();
  onCopy: () => void = () => undefined;
  constructor() {
    super({ S3_BUCKET_PRIVATE: 'b', S3_REGION: 'ap-south-1', S3_ACCESS_KEY: 'x', S3_SECRET_KEY: 'x', S3_ENDPOINT: 'http://localhost:1' } as unknown as ApiEnv);
  }
  override async sizeOf(key: string) {
    return this.objects.get(key)?.length ?? null;
  }
  override async copy(from: string, to: string) {
    this.onCopy();
    this.objects.set(to, this.objects.get(from)!);
  }
  override async getObjectHeadBytes(key: string, n: number) {
    return this.objects.get(key)!.subarray(0, n);
  }
}

type Row = { id: string; ownerUserId: string; assetType: string; status: string; mimeType: string; sizeBytes: number; storageKey: string; updatedAt: Date };
const me = { userId: 'u1', orgId: 'org1', roleKeys: ['ACADEMIC_HEAD'] } as unknown as Principal;
const audit = { record: jest.fn(async () => undefined) } as unknown as AuditService;

function setup(row: Partial<Row> = {}) {
  const s3 = new FakeS3();
  const asset: Row = { id: 'a1', ownerUserId: 'u1', assetType: 'DOCUMENT', status: 'UPLOADING', mimeType: 'application/pdf', sizeBytes: 10, storageKey: 'uploads/a1/paper.pdf', updatedAt: new Date(), ...row };
  const kycDocs: { id: string; storageKey: string; sizeBytes: number }[] = [];
  const prisma = {
    mediaAsset: {
      findUnique: async () => ({ ...asset }),
      update: async ({ data }: { data: Partial<Row> }) => Object.assign(asset, data),
      updateMany: async ({ where, data }: { where: { OR: { status: string; updatedAt?: { lt: Date } }[] }; data: Partial<Row> }) => {
        const ok = where.OR.some((c) => c.status === asset.status && (!c.updatedAt || asset.updatedAt < c.updatedAt.lt));
        if (ok) Object.assign(asset, data, { updatedAt: new Date() });
        return { count: ok ? 1 : 0 };
      },
    },
    instituteLinkedAccount: { findUnique: async () => ({ id: 'la1', orgId: 'org1' }) },
    instituteKycDocument: {
      deleteMany: async () => void kycDocs.splice(0),
      create: async ({ data }: { data: (typeof kycDocs)[number] }) => (kycDocs.push(data), data),
    },
    organization: { findUnique: async () => ({ id: 'org1', name: 'Org' }), findUniqueOrThrow: async () => ({ id: 'org1', name: 'Org' }) },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
  } as unknown as PrismaService;
  const scanner = new AssetScanService(s3);
  return {
    s3,
    asset,
    kycDocs,
    assets: new AssetsService(prisma, s3, audit, scanner),
    settlements: new SettlementsService({} as ApiEnv, prisma, audit, {} as RazorpayService, s3, {} as NotifierService, scanner),
  };
}

describe('an upload can only be opened as the file that was checked', () => {
  it('serves a sealed copy, so replacing the upload afterwards changes nothing', async () => {
    const t = setup();
    t.s3.objects.set('uploads/a1/paper.pdf', PDF);
    expect(await t.assets.complete(me, 'a1')).toEqual({ id: 'a1', status: 'READY' });
    t.s3.objects.set('uploads/a1/paper.pdf', PROGRAM);
    expect(t.asset.storageKey).toMatch(/^files\/a1\/[\w-]+\/paper\.pdf$/);
    expect(t.s3.objects.get(t.asset.storageKey)).toEqual(PDF);
    expect(t.asset.sizeBytes).toBe(PDF.length);
    await expect(t.s3.presignAsset(t.asset)).resolves.toContain(t.asset.storageKey);
  });

  it('checks the copy itself, so a swap in the middle of the check is caught', async () => {
    const t = setup();
    t.s3.objects.set('uploads/a1/paper.pdf', PDF);
    t.s3.onCopy = () => void t.s3.objects.set('uploads/a1/paper.pdf', PROGRAM);
    await expect(t.assets.complete(me, 'a1')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(t.asset.status).toBe('QUARANTINED');
  });

  it('completing a READY file again does not check or replace it', async () => {
    const t = setup();
    t.s3.objects.set('uploads/a1/paper.pdf', PDF);
    await t.assets.complete(me, 'a1');
    const key = t.asset.storageKey;
    t.s3.objects.set('uploads/a1/paper.pdf', PROGRAM);
    expect(await t.assets.complete(me, 'a1')).toEqual({ id: 'a1', status: 'READY' });
    expect(t.asset.storageKey).toBe(key);
  });

  it('a rejected file stays rejected, even if a good one is put in its place', async () => {
    const t = setup();
    t.s3.objects.set('uploads/a1/paper.pdf', PROGRAM);
    await expect(t.assets.complete(me, 'a1')).rejects.toMatchObject({ code: 'CONFLICT' });
    t.s3.objects.set('uploads/a1/paper.pdf', PDF);
    await expect(t.assets.complete(me, 'a1')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(t.asset.status).toBe('QUARANTINED');
  });

  it('two calls at once run one check', async () => {
    const t = setup();
    t.s3.objects.set('uploads/a1/paper.pdf', PDF);
    const results = await Promise.allSettled([t.assets.complete(me, 'a1'), t.assets.complete(me, 'a1')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect([...t.s3.objects.keys()].filter((k) => k.startsWith('files/'))).toHaveLength(1);
    expect(t.asset.status).toBe('READY');
  });

  it('can be tried again when storage failed, or when an earlier check died', async () => {
    const t = setup();
    await expect(t.assets.complete(me, 'a1')).rejects.toMatchObject({ code: 'CONFLICT' }); // nothing uploaded yet
    expect(t.asset.status).toBe('UPLOADING');
    t.s3.objects.set('uploads/a1/paper.pdf', PDF);
    Object.assign(t.asset, { status: 'PROCESSING', updatedAt: new Date(Date.now() - 11 * 60_000) });
    expect((await t.assets.complete(me, 'a1')).status).toBe('READY');
  });

  it('measures the real file instead of trusting the size the browser gave', async () => {
    const t = setup({ assetType: 'IMAGE', mimeType: 'image/png', sizeBytes: 10 });
    t.s3.objects.set('uploads/a1/paper.pdf', Buffer.alloc(10 * 1024 * 1024 + 1));
    await expect(t.assets.complete(me, 'a1')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(t.asset.status).toBe('QUARANTINED');
  });

  it.each(['UPLOADING', 'PROCESSING', 'QUARANTINED', 'FAILED', 'ARCHIVED'])('gives no link to a file that is %s', async (status) => {
    await expect(new FakeS3().presignAsset({ status, storageKey: 'files/x' })).rejects.toMatchObject({ code: 'ASSET_NOT_READY' });
  });

  it('refuses uploads when a scanner is asked for that does not exist', async () => {
    process.env.ASSET_SCAN_PROVIDER = 'clamav';
    try {
      const t = setup();
      t.s3.objects.set('uploads/a1/paper.pdf', PDF);
      await expect(t.assets.complete(me, 'a1')).rejects.toThrow();
      expect(t.asset.status).toBe('UPLOADING');
    } finally {
      delete process.env.ASSET_SCAN_PROVIDER;
    }
  });

  // Every plain presignGet skips the READY check, so each caller is listed
  // here with its reason. For an uploaded MediaAsset use presignAsset.
  it('no other code opens stored files without the check', () => {
    const allowed = [
      's3/s3.service.ts',
      'courses/courses.service.ts', // one fixed explainer video, not an upload
      'mobile-releases/mobile-releases.service.ts', // Super Admin app builds, own status
      'settlements/settlements.service.ts', // KYC rows exist only after the check
    ];
    const src = join(__dirname, '..');
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
    const callers = walk(src)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts') && readFileSync(f, 'utf8').includes('presignGet('))
      .map((f) => relative(src, f).replace(/\\/g, '/'));
    expect(callers.sort()).toEqual(allowed.sort());
  });
});

describe('KYC documents', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const key = `kyc/la1/${id}/pan.pdf`;
  const dto = { documentId: id, storageKey: key, docType: 'PAN_CARD' as const, originalFilename: 'pan.pdf', mimeType: 'application/pdf', sizeBytes: 5 };

  it('gives an upload link for one file of the stated type and size only', async () => {
    const t = setup();
    const sign = jest.spyOn(t.s3, 'presignPut');
    const { uploadUrl } = await t.settlements.createKycDocumentUploadIntent(me, { docType: 'PAN_CARD', fileName: 'pan.pdf', mimeType: 'application/pdf', sizeBytes: 1234 });
    expect(sign).toHaveBeenCalledWith(expect.any(String), 'application/pdf', 1234, 900);
    expect(new URL(uploadUrl).searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host');
  });

  it('stores a sealed copy with its real size', async () => {
    const t = setup();
    t.s3.objects.set(key, PDF);
    await t.settlements.confirmKycDocumentUpload(me, dto);
    t.s3.objects.set(key, PROGRAM);
    expect(t.kycDocs).toHaveLength(1);
    expect(t.s3.objects.get(t.kycDocs[0]!.storageKey)).toEqual(PDF);
    expect(t.kycDocs[0]!.sizeBytes).toBe(PDF.length);
  });

  it('keeps the earlier document when the new file fails its check', async () => {
    const t = setup();
    t.kycDocs.push({ id: 'old', storageKey: 'kyc-files/old', sizeBytes: 1 });
    t.s3.objects.set(key, PROGRAM);
    await expect(t.settlements.confirmKycDocumentUpload(me, dto)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(t.kycDocs.map((d) => d.id)).toEqual(['old']);
  });

  it.each([
    ['another institute', `kyc/la2/${id}/pan.pdf`],
    ['another document', 'kyc/la1/22222222-2222-4222-8222-222222222222/pan.pdf'],
    ["a student's upload", 'uploads/a1/paper.pdf'],
    ['a path that climbs out', `kyc/la1/${id}/../../la2/x.pdf`],
    ['no file name', `kyc/la1/${id}/`],
  ])('does not accept a file of %s', async (_name, storageKey) => {
    const t = setup();
    t.s3.objects.set(storageKey, PDF);
    await expect(t.settlements.confirmKycDocumentUpload(me, { ...dto, storageKey })).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(t.kycDocs).toHaveLength(0);
  });
});
