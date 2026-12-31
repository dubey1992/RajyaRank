import { PDFDocument } from 'pdf-lib';

/** How many pages a PDF has, or null when it can't be parsed as one (the
 *  caller's own later checks — the model's own refusal — still apply, so an
 *  odd-but-real PDF is never silently dropped here). Used before a paper or
 *  a written answer is ever sent to the model, so a long scan gets a clear
 *  message instead of a slow, expensive read that's likely to time out. */
export async function countPdfPages(bytes: Buffer): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return doc.getPageCount();
  } catch {
    return null;
  }
}
