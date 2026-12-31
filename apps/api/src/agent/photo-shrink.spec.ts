import sharp from 'sharp';
import { shrinkPhoto } from './photo-shrink';

describe('shrinkPhoto', () => {
  it('shrinks a photo bigger than the working size down to it', async () => {
    const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 10, g: 20, b: 30 } } })
      .jpeg()
      .toBuffer();
    const out = await shrinkPhoto(big);
    expect(out).not.toBeNull();
    expect(out!.mimeType).toBe('image/jpeg');
    const meta = await sharp(out!.bytes).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(1568);
    expect(out!.bytes.length).toBeLessThan(big.length);
  });

  it('turns a sideways (EXIF-rotated) photo upright', async () => {
    const portrait = await sharp({ create: { width: 200, height: 400, channels: 3, background: { r: 5, g: 5, b: 5 } } })
      .withMetadata({ orientation: 6 }) // rotate 90° CW on read
      .jpeg()
      .toBuffer();
    const out = await shrinkPhoto(portrait);
    const meta = await sharp(out!.bytes).metadata();
    // Orientation 6 on a 200x400 source should read upright as 400x200.
    expect(meta.width).toBe(400);
    expect(meta.height).toBe(200);
  });

  it('leaves a small photo unshrunk in size but still re-encoded', async () => {
    const small = await sharp({ create: { width: 100, height: 100, channels: 3, background: { r: 1, g: 1, b: 1 } } })
      .jpeg()
      .toBuffer();
    const out = await shrinkPhoto(small);
    const meta = await sharp(out!.bytes).metadata();
    expect(meta.width).toBe(100);
    expect(meta.height).toBe(100);
  });

  it('returns null for bytes that are not a readable image', async () => {
    const out = await shrinkPhoto(Buffer.from('not an image at all'));
    expect(out).toBeNull();
  });
});
