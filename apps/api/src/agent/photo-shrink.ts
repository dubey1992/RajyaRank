import sharp from 'sharp';

/** Claude reads an image best under about 1568px on its long side — above
 *  that it's downscaled on Anthropic's side anyway, so sending it already
 *  shrunk means a smaller upload and a faster, cheaper read. */
const MAX_SIDE = 1568;
/** Re-encoded at this JPEG quality — plenty for reading printed text, far
 *  smaller than a phone camera's own 90+. */
const JPEG_QUALITY = 82;

/** Shrinks a photo to Claude's own working size and turns it upright by its
 *  own EXIF orientation (a phone photo is very often sideways or upside
 *  down as stored) — shared between the paper reader (AU-05) and
 *  written-answer marking (AU-06), the two places a student's own photo
 *  goes to the model. Always re-encodes as JPEG when it can: smaller than
 *  PNG/WebP for a photo of a printed or handwritten page, and the model
 *  reads it the same either way. Returns null if sharp can't read the file
 *  as an image at all — the caller falls back to the original bytes and its
 *  own mime type; this never turns a readable-but-odd photo into a hard
 *  failure. The caller is expected to have already checked the asset's own
 *  mime type is one of the three this product accepts. */
export async function shrinkPhoto(bytes: Buffer): Promise<{ bytes: Buffer; mimeType: 'image/jpeg' } | null> {
  try {
    const shrunk = await sharp(bytes)
      .rotate() // reads EXIF orientation, bakes it in, then strips it below
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer();
    return { bytes: shrunk, mimeType: 'image/jpeg' };
  } catch {
    return null;
  }
}
