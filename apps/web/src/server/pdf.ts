import path from 'node:path';
import PDFDocument from 'pdfkit';

export type Doc = InstanceType<typeof PDFDocument>;
const font = (f: string) => path.join(/* turbopackIgnore: true */ process.cwd(), 'assets', 'fonts', f);

export function buildPdf(draw: (d: Doc) => void | Promise<void>, opts: PDFKit.PDFDocumentOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const d = new PDFDocument({ size: 'A4', margin: 40, compress: true, ...opts, font: font('DejaVuSans.ttf') });
    d.registerFont('R', font('DejaVuSans.ttf')).registerFont('B', font('DejaVuSans-Bold.ttf')).font('R');
    const out: Buffer[] = [];
    d.on('data', (b: Buffer) => out.push(b)).on('end', () => resolve(Buffer.concat(out))).on('error', reject);
    Promise.resolve(draw(d)).then(() => d.end(), reject);
  });
}
export interface Col<T> { head: string; width: number; align?: 'left' | 'right'; get(r: T): string; }
/** Simple table with wrapping cells and page breaks that repeat the header. */
export function table<T>(d: Doc, cols: Col<T>[], rows: T[], size = 8.5) {
  const x0 = d.page.margins.left;
  const bottom = () => d.page.height - d.page.margins.bottom;
  const row = (cells: string[], f: string) => {
    d.font(f).fontSize(size);
    const h = Math.max(...cells.map((t, i) => d.heightOfString(t || ' ', { width: cols[i].width - 6 }))) + 6;
    if (d.y + h > bottom()) { d.addPage(); if (f === 'R') row(cols.map((c) => c.head), 'B'); d.font(f).fontSize(size); }
    const y = d.y;
    let x = x0;
    cells.forEach((t, i) => { d.text(t, x + 3, y + 3, { width: cols[i].width - 6, align: cols[i].align ?? 'left' }); x += cols[i].width; });
    d.moveTo(x0, y + h).lineTo(x, y + h).lineWidth(0.5).strokeColor('#cccccc').stroke();
    d.x = x0; d.y = y + h;
  };
  row(cols.map((c) => c.head), 'B');
  if (rows.length) rows.forEach((r) => row(cols.map((c) => c.get(r)), 'R'));
  else d.font('R').fontSize(size).fillColor('#666666').text('No records.', x0 + 3, d.y + 4).fillColor('black');
  d.x = x0; d.moveDown(0.6);
}
export function heading(d: Doc, t: string, size = 12) {
  if (d.y > d.page.height - 120) d.addPage();
  d.moveDown(0.5).font('B').fontSize(size).fillColor('#17352b').text(t).fillColor('black').font('R').fontSize(9).moveDown(0.3);
}
