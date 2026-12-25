const segment = (marker: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff]), body]);

/** The smallest thing with a real JPEG's structure. It has EXIF, a comment and
 *  bytes after the end, all of which cleanJpeg must remove. */
export function jpegFixture({ width = 640, height = 480, secret = 'SECRET-PLACE' } = {}): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from('JFIF\0\x01\x02')),
    segment(0xe1, Buffer.from(`Exif\0\0${secret}`)),
    segment(0xee, Buffer.from('Adobe')),
    segment(0xfe, Buffer.from(secret)),
    segment(0xc2, Buffer.from([8, height >> 8, height & 0xff, width >> 8, width & 0xff, 1, 1, 0x11, 0])),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
    segment(0xe5, Buffer.from(secret)),
    segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
    Buffer.from([0x78]),
    Buffer.from([0xff, 0xd9]),
    Buffer.from(secret),
  ]);
}
