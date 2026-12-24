import { renderPdf } from '../../common/pdf';
import { headlines, Overview } from './reporting';

const LEFT = 50;
const PAGE_BOTTOM = 760;

interface Col {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

const money = (v: number) => `UGX ${v.toLocaleString('en-US')}`;
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

function room(doc: PDFKit.PDFDocument, need: number): void {
  if (doc.y + need > PAGE_BOTTOM) doc.addPage();
}

function heading(doc: PDFKit.PDFDocument, text: string): void {
  room(doc, 48);
  doc.moveDown(0.6);
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#000').text(text, LEFT);
  doc.moveDown(0.3);
}

function note(doc: PDFKit.PDFDocument, text: string): void {
  room(doc, 20);
  doc.font('Helvetica').fontSize(9).fillColor('#333').text(text, LEFT, doc.y, { width: 495 });
  doc.fillColor('#000');
}

function table(doc: PDFKit.PDFDocument, cols: Col[], rows: string[][], boldLast = false): void {
  const drawRow = (values: string[], bold: boolean) => {
    room(doc, 18);
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#000');
    let x = LEFT;
    cols.forEach((c, i) => {
      doc.text(values[i] ?? '', x, y, { width: c.width - 6, align: c.align ?? 'left', lineBreak: false, ellipsis: true });
      x += c.width;
    });
    doc.x = LEFT;
    doc.y = y + 16;
  };
  drawRow(
    cols.map((c) => c.label),
    true,
  );
  rows.forEach((r, i) => drawRow(r, boldLast && i === rows.length - 1));
}

// One PDF for the analytics page and the Board pack. The basis section is added only for the Board pack.
export function renderOverviewPdf(opts: { title: string; overview: Overview; basis?: string[] }): Promise<Buffer> {
  return renderPdf((doc) => {
    const ov = opts.overview;
    doc.font('Helvetica-Bold').fontSize(15).text(ov.school, { align: 'center' });
    doc.font('Helvetica').fontSize(11).text(opts.title, { align: 'center' });
    doc.fontSize(9).fillColor('#555').text(`${ov.term.name} · figures as at ${ov.asOf}`, { align: 'center' });
    doc.fillColor('#000');

    heading(doc, 'Key figures');
    for (const line of headlines(ov)) note(doc, `• ${line}`);

    const e = ov.enrolment;
    if (e) {
      heading(doc, 'Enrolment');
      const cols: Col[] = [
        { label: 'Class', width: 195 },
        { label: 'Active', width: 100, align: 'right' },
        { label: 'Female', width: 100, align: 'right' },
        { label: 'Male', width: 100, align: 'right' },
      ];
      const rows = e.byClass.map((c) => [c.className, String(c.active), String(c.female), String(c.male)]);
      rows.push(['School total', String(e.activeLearners), String(e.female), String(e.male)]);
      table(doc, cols, rows, true);
    }

    const a = ov.attendance;
    if (a) {
      heading(doc, `Attendance (${a.daysRecorded} recorded days, school rate ${pct(a.rate)})`);
      const cols: Col[] = [
        { label: 'Class', width: 165 },
        { label: 'Rate', width: 70, align: 'right' },
        { label: 'Present', width: 70, align: 'right' },
        { label: 'Late', width: 65, align: 'right' },
        { label: 'Absent', width: 65, align: 'right' },
        { label: 'Excused', width: 60, align: 'right' },
      ];
      table(
        doc,
        cols,
        a.byClass.map((c) => [c.className, pct(c.rate), String(c.present), String(c.late), String(c.absent), String(c.excused)]),
      );
    }

    const r = ov.academics;
    if (r) {
      heading(doc, 'Academic performance');
      if (r.held) {
        note(doc, 'Held while the school subscription is frozen.');
      } else {
        note(doc, `${r.approvedCards} approved report cards, ${r.draftCards} in draft. Pass mark ${r.passMark}%.`);
        table(
          doc,
          [
            { label: 'Class', width: 175 },
            { label: 'Approved cards', width: 110, align: 'right' },
            { label: 'Average', width: 105, align: 'right' },
            { label: 'Pass rate', width: 105, align: 'right' },
          ],
          r.byClass.map((c) => [c.className, String(c.approved), pct(c.averagePercent), pct(c.passRate)]),
        );
        if (r.byArea.length) {
          heading(doc, 'Learning areas');
          table(
            doc,
            [
              { label: 'Learning area', width: 245 },
              { label: 'Cards', width: 100, align: 'right' },
              { label: 'Average', width: 150, align: 'right' },
            ],
            r.byArea.map((x) => [`${x.name} (${x.code})`, String(x.cards), pct(x.averagePercent)]),
          );
        }
      }
    }

    const f = ov.fees;
    if (f) {
      heading(doc, 'Fees for the term');
      if (f.held) {
        note(doc, 'Held while the school subscription is frozen.');
      } else {
        table(
          doc,
          [
            { label: 'Class', width: 115 },
            { label: 'Invoiced', width: 100, align: 'right' },
            { label: 'Paid', width: 100, align: 'right' },
            { label: 'Balance', width: 100, align: 'right' },
            { label: 'Collected', width: 80, align: 'right' },
          ],
          f.byClass.map((c) => [c.className, money(c.amountDue), money(c.amountPaid), money(c.balance), pct(c.collectionRate)]),
        );
        note(doc, `School: ${money(f.amountPaid)} collected of ${money(f.amountDue)} invoiced (${pct(f.collectionRate)}). ${f.unpaid} unpaid, ${f.partPaid} part paid, ${f.paid} paid.`);
      }
    }

    if (opts.basis) {
      heading(doc, 'Basis of the figures');
      for (const line of opts.basis) note(doc, `• ${line}`);
    }
  });
}
