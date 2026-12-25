import type { Principal } from '@rajyarank/auth';
import { TUTOR_PHOTOS_PER_DAY } from '@rajyarank/contracts';
import { jpegFixture } from '../../test/jpeg-fixture';
import { TutorPhotosService } from './tutor-photos.service';

const student = { userId: 'u1', kind: 'STUDENT' } as Principal;

function build({ today = 0, found = null as object | null, old = [] as object[] } = {}) {
  const row = { id: 'a1', createdAt: new Date('2026-12-01T00:00:00Z'), status: 'READY', storageKey: 'tutor-photos/a.jpg' };
  const mediaAsset = {
    count: jest.fn().mockResolvedValue(today),
    create: jest.fn().mockResolvedValue(row),
    update: jest.fn().mockResolvedValue(row),
    findFirst: jest.fn().mockResolvedValue(found),
    findMany: jest.fn().mockResolvedValue(old),
    deleteMany: jest.fn(),
  };
  const s3 = { put: jest.fn(), read: jest.fn(), remove: jest.fn(), presignAsset: jest.fn().mockResolvedValue('https://signed') };
  const prisma = { mediaAsset, user: { findUnique: jest.fn().mockResolvedValue({ locale: 'en' }) } };
  return { service: new TutorPhotosService(prisma as never, s3 as never), mediaAsset, s3 };
}

describe('TutorPhotosService (OL-04)', () => {
  it('keeps a photo without its place or other hidden details', async () => {
    const { service, s3 } = build();
    await expect(service.add(student, jpegFixture())).resolves.toEqual({ id: 'a1', createdAt: '2026-12-01T00:00:00.000Z', url: 'https://signed' });
    const [key, stored, type] = s3.put.mock.calls[0];
    expect(key).toMatch(/^tutor-photos\/[0-9a-f-]{36}\.jpg$/);
    expect(type).toBe('image/jpeg');
    expect(stored.includes('SECRET-PLACE')).toBe(false);
  });

  it.each([
    ['a PDF', Buffer.from('%PDF-1.7\n1 0 obj')],
    ['a PNG', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ['nothing', undefined],
  ])('refuses %s and stores nothing', async (_name, file) => {
    const { service, mediaAsset, s3 } = build();
    await expect(service.add(student, file)).rejects.toThrow('Choose a JPEG photo');
    expect(mediaAsset.create).not.toHaveBeenCalled();
    expect(s3.put).not.toHaveBeenCalled();
  });

  it('stops at the daily limit, with something else to do', async () => {
    const { service, s3 } = build({ today: TUTOR_PHOTOS_PER_DAY });
    await expect(service.add(student, jpegFixture())).rejects.toThrow('Type your question');
    expect(s3.put).not.toHaveBeenCalled();
  });

  it('looks only among the student’s own photos', async () => {
    const { service, mediaAsset } = build();
    await expect(service.assertOwn(student, 'x')).rejects.toThrow('no longer here');
    expect(mediaAsset.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'x', ownerUserId: 'u1', storageKey: { startsWith: 'tutor-photos/' } });
  });

  it('deletes photos older than 30 days, and tries a failed one again next time', async () => {
    const { service, mediaAsset, s3 } = build({ old: [{ id: 'a', storageKey: 'tutor-photos/a.jpg' }, { id: 'b', storageKey: 'tutor-photos/b.jpg' }] });
    s3.remove.mockRejectedValueOnce(new Error('S3 is down'));
    await expect(service.deleteOld(new Date('2026-12-31T00:00:00Z'))).resolves.toBe(1);
    expect(mediaAsset.findMany.mock.calls[0][0].where).toEqual({ storageKey: { startsWith: 'tutor-photos/' }, createdAt: { lt: new Date('2026-12-01T00:00:00Z') } });
    expect(mediaAsset.deleteMany.mock.calls).toEqual([[{ where: { id: 'b' } }]]);
  });
});
