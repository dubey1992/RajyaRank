import { jpegFixture } from '../../test/jpeg-fixture';
import { cleanJpeg } from './jpeg';

it('keeps the picture and removes EXIF, comments and anything after the end', () => {
  const dirty = jpegFixture();
  const clean = cleanJpeg(dirty)!;
  expect(dirty.includes('SECRET-PLACE')).toBe(true);
  expect(clean.includes('SECRET-PLACE')).toBe(false);
  expect(clean.includes('Exif')).toBe(false);
  for (const kept of ['JFIF', 'Adobe']) expect(clean.includes(kept)).toBe(true);
  expect(clean.includes(Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]))).toBe(true);
  expect(clean.subarray(-3)).toEqual(Buffer.from([0x78, 0xff, 0xd9]));
  expect(cleanJpeg(clean)).toEqual(clean);
});

it.each([
  ['nothing', Buffer.alloc(0)],
  ['a PNG', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['a web page named .jpg', Buffer.from('<script>alert(1)</script>')],
  ['a photo cut short', jpegFixture().subarray(0, 60)],
  ['a JPEG header with no picture', Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
  ['a photo wider than Claude accepts', jpegFixture({ width: 8001 })],
])('refuses %s', (_name, file) => expect(cleanJpeg(file)).toBeNull());
