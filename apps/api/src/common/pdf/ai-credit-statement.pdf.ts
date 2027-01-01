import path from 'node:path';
import PDFDocument from 'pdfkit';
import { creditStatementLines, creditStatementText, creditStatementUse, type CreditStatementFacts } from '../../notifications/email-templates/ai-credits';
import { collect } from './pdf.util';

// PDFKit's built-in fonts have no Hindi. The API always starts in apps/api,
// and Dockerfile.api copies this folder there.
const FONT = path.join(process.cwd(), 'assets/fonts/NotoSansDevanagari.ttf');
const [LEFT, RIGHT, BOTTOM] = [50, 545, 770];
const [NAVY, GREY, TEXT, LINE] = ['#0b2f4f', '#65798c', '#374151', '#dbe5ed'];

/** One month of an institute's AI credits, all in one language. */
export function renderAiCreditStatementPdf(s: CreditStatementFacts & { createdAt: Date }, locale: 'hi' | 'en'): Promise<Buffer> {
  const L = (hi: string, en: string) => (locale === 'hi' ? hi : en);
  const doc = new PDFDocument({ size: 'A4', margin: LEFT, info: { Title: creditStatementText(s, locale).title } });
  doc.font(FONT);
  const write = (text: string, size: number, color: string) => doc.fontSize(size).fillColor(color).text(text, LEFT, doc.y, { width: RIGHT - LEFT });
  const row = (label: string, value: string, strong = false) => {
    doc.fontSize(strong ? 12 : 11);
    const height = doc.heightOfString(label, { width: 380 }) + 10;
    if (doc.y + height > BOTTOM) doc.addPage();
    const y = doc.y;
    doc.moveTo(LEFT, y).lineTo(RIGHT, y).strokeColor(LINE).stroke();
    doc.fillColor(strong ? NAVY : TEXT).text(label, LEFT, y + 5, { width: 380 });
    doc.text(value, 445, y + 5, { width: 100, align: 'right' });
    doc.y = y + height;
  };

  write('RajyaRank', 22, NAVY);
  write('support@rajyarank.com', 9, GREY);
  doc.moveDown(1);
  write(creditStatementText(s, locale).title, 18, NAVY);
  write(s.orgName, 12, TEXT);
  doc.moveDown(1);
  for (const { label, value, strong } of creditStatementLines(s, locale)) row(label, value, strong);
  for (const part of creditStatementUse(s, locale)) {
    if (doc.y > BOTTOM - 70) doc.addPage(); // keep a title with its first row
    doc.moveDown(1.2);
    write(part.title, 13, NAVY);
    doc.moveDown(0.3);
    for (const { label, value } of part.rows) row(label, value);
  }
  if (doc.y > BOTTOM - 60) doc.addPage();
  doc.moveDown(1.5);
  const made = new Date(s.createdAt.getTime() + 330 * 60_000).toISOString().slice(0, 10).split('-').reverse().join('/');
  write(L('एक क्रेडिट = एक जवाब। विफल सवालों के लौटाए गए क्रेडिट नहीं गिने गए हैं। महीना भारतीय समय के अनुसार है।', 'One credit is one answer. Credits given back for failed questions aren’t counted. The month is in Indian time.'), 9, GREY);
  write(L(`विवरण बनने की तारीख़: ${made}`, `Statement made on ${made}`), 9, GREY);
  return collect(doc);
}
