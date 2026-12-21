import PDFDocument from 'pdfkit';

// Builds a PDF in memory. The caller draws the pages through the callback.
export function renderPdf(draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      draw(doc);
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

// Large diagonal word across the page. Used on report cards that are not yet approved.
export function watermark(doc: PDFKit.PDFDocument, word: string): void {
  doc.save();
  doc.fillColor('#b00020').fillOpacity(0.12).fontSize(110);
  doc.rotate(-35, { origin: [300, 420] }).text(word, 80, 380, { lineBreak: false });
  doc.restore();
}
