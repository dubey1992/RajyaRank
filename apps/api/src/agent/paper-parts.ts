import { PDFDocument } from 'pdf-lib';
import type { StudentPaperQuestion } from '@rajyarank/contracts';
import { plainNumber } from '../student/paper-answer-key';

/** Pages read in one call. About 100 questions of a printed paper don't fit in
 *  one answer, and a few pages at a time also finish sooner. */
export const PAGES_PER_PART = 4;

/** Pages `from` to `to`, counted from 0, `to` not included. */
export interface PageRange { from: number; to: number }

export function partsOf(pages: number): PageRange[] {
  const out: PageRange[] = [];
  for (let from = 0; from < pages; from += PAGES_PER_PART) out.push({ from, to: Math.min(from + PAGES_PER_PART, pages) });
  return out;
}

export function halvesOf({ from, to }: PageRange): PageRange[] {
  const middle = Math.ceil((from + to) / 2);
  return [{ from, to: middle }, { from: middle, to }];
}

/** A PDF that can be cut into pages, or null when it can't be opened or is
 *  encrypted: its pages come out blank. The caller then sends it whole. */
export async function openPdf(bytes: Buffer): Promise<PDFDocument | null> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    return doc.getPageCount() ? doc : null;
  } catch {
    return null;
  }
}

/** One part as its own PDF, with the page after it, so a question that runs
 *  over the page end is seen whole. */
export async function cutPdf(doc: PDFDocument, { from, to }: PageRange): Promise<{ bytes: Buffer; nextPage: boolean }> {
  const end = Math.min(to + 1, doc.getPageCount());
  const part = await PDFDocument.create();
  for (const page of await part.copyPages(doc, Array.from({ length: end - from }, (_, i) => from + i))) part.addPage(page);
  return { bytes: Buffer.from(await part.save()), nextPage: end > to };
}

const size = (q: StudentPaperQuestion) => q.text.length + (q.options ?? []).reduce((n, o) => n + o.text.length, 0);

/** The parts' questions in paper order, each number once. Two parts that touch
 *  can both see the question at the page end: the fuller one is kept. */
export function joinQuestions(parts: StudentPaperQuestion[][]): StudentPaperQuestion[] {
  const kept: { part: number; q: StudentPaperQuestion }[] = [];
  parts.forEach((questions, part) => {
    for (const q of questions) {
      const same = kept.find((k) => k.q.number === q.number || (k.part !== part && plainNumber(k.q.number) !== '' && plainNumber(k.q.number) === plainNumber(q.number)));
      if (!same) kept.push({ part, q });
      else if (same.part === part - 1 && size(q) > size(same.q)) same.q = { ...q, number: same.q.number };
    }
  });
  return kept.map((k) => k.q);
}

/** Runs the jobs a few at a time and gives the results in the same order. */
export async function inTurns<T, R>(items: T[], atOnce: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]!);
      }
    }),
  );
  return out;
}
