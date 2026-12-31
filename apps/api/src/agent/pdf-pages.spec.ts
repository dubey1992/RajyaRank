import { PDFDocument } from 'pdf-lib';
import { countPdfPages } from './pdf-pages';

async function makePdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return Buffer.from(await doc.save());
}

describe('countPdfPages', () => {
  it('counts a single-page PDF', async () => {
    expect(await countPdfPages(await makePdf(1))).toBe(1);
  });

  it('counts a many-page PDF', async () => {
    expect(await countPdfPages(await makePdf(37))).toBe(37);
  });

  it('returns null for bytes that are not a readable PDF', async () => {
    expect(await countPdfPages(Buffer.from('not a pdf'))).toBeNull();
  });
});
