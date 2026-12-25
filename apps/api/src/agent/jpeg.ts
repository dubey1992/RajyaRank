/** Claude refuses images with a longer side than this. */
const MAX_SIDE = 8000;

/** A JPEG with everything but the picture taken out: no EXIF (place, time,
 *  phone model), captions, comments, or data hidden after the end. Null when
 *  the file isn't a whole JPEG, or is larger than Claude accepts. */
export function cleanJpeg(file: Buffer): Buffer | null {
  if (file.length < 4 || file.readUInt16BE(0) !== 0xffd8) return null;
  const keep: Buffer[] = [file.subarray(0, 2)];
  let sized = false;
  let scanned = false;
  let at = 2;
  while (at + 1 < file.length) {
    if (file[at] !== 0xff) return null;
    const marker = file[at + 1]!;
    if (marker === 0xff) {
      at += 1; // padding
      continue;
    }
    if (marker === 0xd9) return sized && scanned ? Buffer.concat([...keep, file.subarray(at, at + 2)]) : null;
    if (at + 4 > file.length) return null;
    let end = at + 2 + file.readUInt16BE(at + 2);
    if (end < at + 4 || end > file.length) return null;
    // SOF0 to SOF15, apart from the three that aren't frame headers.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (end < at + 9) return null;
      const [height, width] = [file.readUInt16BE(at + 5), file.readUInt16BE(at + 7)];
      if (!height || !width || Math.max(height, width) > MAX_SIDE) return null;
      sized = true;
    }
    if (marker === 0xda) {
      // The picture data runs until a marker that isn't FF00 or a restart.
      while (end + 1 < file.length && !(file[end] === 0xff && file[end + 1] !== 0 && !(file[end + 1]! >= 0xd0 && file[end + 1]! <= 0xd7))) end += 1;
      scanned = true;
    }
    // APP0 and APP14 say how to read the colours. The other APPs and comments go.
    const extra = marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && marker !== 0xee);
    if (!extra) keep.push(file.subarray(at, end));
    at = end;
  }
  return null;
}
