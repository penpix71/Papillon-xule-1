// Drawing helpers for the library printouts. Plain tables with a repeated header row on each page.

export interface PdfColumn {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

export function pdfHeading(doc: PDFKit.PDFDocument, school: string, title: string, subtitle: string): void {
  doc.font('Helvetica-Bold').fontSize(15).text(school, { align: 'center' });
  doc.font('Helvetica-Bold').fontSize(12).text(title, { align: 'center' });
  doc.font('Helvetica').fontSize(9).text(subtitle, { align: 'center' });
  doc.moveDown(0.8);
}

export function pdfTable(doc: PDFKit.PDFDocument, columns: PdfColumn[], rows: string[][]): void {
  const left = doc.page.margins.left;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const labels = columns.map((c) => c.label);

  const line = (cells: string[], bold: boolean): void => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    const h = Math.max(12, ...cells.map((t, i) => doc.heightOfString(t, { width: columns[i].width - 6 })));
    if (doc.y + h > bottom) {
      doc.addPage();
      if (!bold) line(labels, true);
    }
    const y = doc.y;
    let x = left;
    cells.forEach((t, i) => {
      doc.text(t, x + 3, y, { width: columns[i].width - 6, align: columns[i].align ?? 'left' });
      x += columns[i].width;
    });
    doc.y = y + h + 4;
    doc.x = left;
  };

  line(labels, true);
  if (rows.length === 0) line(['Nothing to show.'], false);
  rows.forEach((r) => line(r, false));
}

export function money(n: number): string {
  return `UGX ${n.toLocaleString('en-US')}`;
}
