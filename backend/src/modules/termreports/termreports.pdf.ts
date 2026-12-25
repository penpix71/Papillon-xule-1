// Drawing only. The service prepares every string and number; this file places them on an A4 page.
// Layout follows the Nile View sample: header, student details, Total / Average / Position, subject table, key,
// comments, next term, fees balance, signatures, stamp and QR. One report per page.
import { renderPdf } from '../../common/pdf';

const NAVY = '#1b3766';
const GREY = '#5c6573';
const RULE = '#9aa3b2';
// The MOT columns on the EOT report are a reference: lighter ink on a pale fill, and a lighter header.
const MOT_FILL = '#f2f4f8';
const MOT_INK = '#6b7383';
const MOT_HEAD = '#5b6f94';
const PAGE_W = 595;

export interface ReportSubjectLine {
  name: string;
  paper1Initials: string; // teachers of paper 1, "J.N. / P.O." when several
  paper2Initials: string;
  // The AOI marks of each paper, AOI 1 first. aoiP1 is paper 1's row, aoiP2 is paper 2's row. AOI 3 is EOT only.
  aoiP1: string[];
  aoiP2: string[];
  avg: string;
  out20: string;
  paper1: string; // MOT or EOT mark for P1, as typed
  paper2: string;
  // EOT report only: the MOT marks carried into the EOT table, read only.
  motPaper1: string;
  motPaper2: string;
  motTotal: string;
  out80: string;
  total: string;
  grade: string;
  descriptor: string;
}

export interface ReportPageData {
  reportType: 'MOT' | 'EOT';
  title: string;
  schoolName: string;
  addressLine: string; // address and phone, with the P.O. Box text when there is one
  motto: string;
  learner: { name: string; className: string; lin: string; term: string; sex: string; inClass: string };
  total: string; // "904 / 1000" or "Pending"
  average: string; // "90.4%" or "Pending"
  position: string; // "15th / 40" or "Pending"
  subjects: ReportSubjectLine[];
  gradeKey: { range: string; grade: string; descriptor: string }[];
  classTeacherComment: string;
  headTeacherComment: string;
  nextTermLine: string; // blank when there is no next term
  feesLine: string; // "Nil" or "UGX 123,000"
  classTeacherName: string;
  headTeacherName: string;
  qrPng: Buffer;
}

interface Col {
  key: string;
  label: string;
  width: number;
  merged: boolean; // true when the cell spans both paper rows
}

function columnsFor(reportType: 'MOT' | 'EOT'): Col[] {
  const aoi3 = reportType === 'EOT';
  const weights: [string, string, number, boolean][] = [
    ['subject', 'Subject', 1.75, true],
    ['paper', 'Paper', 0.6, false],
    // Each AOI has one cell per paper, so the AOI cells are not merged. Values can read "Pending", so they are wide enough for that word.
    ['aoi1', 'AOI 1', 0.85, false],
    ['aoi2', 'AOI 2', 0.85, false],
    ...(aoi3 ? [['aoi3', 'AOI 3', 0.85, false] as [string, string, number, boolean]] : []),
    ['avg', 'Avg', 0.7, true],
    ['out20', 'Out of 20', 0.8, true],
    ['mark', reportType, 0.7, false],
    ['out80', 'Out of 80', 0.8, true],
    ['total', 'Total', 0.85, true],
    ['grade', 'Grade', 0.55, true],
    ['descriptor', 'Descriptor', 1.05, true],
    ['init', 'Init.', 0.9, false], // one value per paper row
    // Reference columns, EOT report only.
    ...(aoi3 ? [['motMark', 'MOT', 0.6, false] as [string, string, number, boolean], ['motTotal', 'MOT Total', 0.85, true] as [string, string, number, boolean]] : []),
  ];
  const sum = weights.reduce((a, w) => a + w[2], 0);
  const width = 512;
  let used = 0;
  return weights.map(([key, label, w, merged], i) => {
    const cw = i === weights.length - 1 ? width - used : Math.round((w / sum) * width);
    used += cw;
    return { key, label, width: cw, merged };
  });
}

// Draws one report on the current page of the document. Call renderReportPdf for the whole file.
export function drawReportPage(doc: PDFKit.PDFDocument, d: ReportPageData): void {
  // Drawing uses absolute positions inside the frame, so the automatic bottom margin is switched off for this page.
  doc.page.margins = { top: 0, left: 0, right: 0, bottom: 0 };
  doc.fillColor('#000');

  // Double frame.
  doc.lineWidth(2.2).strokeColor(NAVY).rect(18, 18, 559, 806).stroke();
  doc.lineWidth(0.6).rect(22, 22, 551, 798).stroke();

  // Crest: a pentagon with a cross.
  doc.lineWidth(2).strokeColor(NAVY);
  doc.moveTo(66, 40).lineTo(90, 58).lineTo(82, 88).lineTo(50, 88).lineTo(42, 58).closePath().stroke();
  doc.lineWidth(2.2).moveTo(66, 52).lineTo(66, 74).stroke().moveTo(55, 63).lineTo(77, 63).stroke();

  doc.fillColor(GREY).font('Helvetica').fontSize(8).text('MINISTRY OF EDUCATION AND SPORTS', 0, 44, { width: PAGE_W, align: 'center', lineBreak: false });
  doc.fillColor(NAVY).font('Times-Bold').fontSize(24).text(d.schoolName, 0, 56, { width: PAGE_W, align: 'center', lineBreak: false, ellipsis: true });
  doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(d.addressLine, 0, 88, { width: PAGE_W, align: 'center', lineBreak: false, ellipsis: true });
  doc.font('Helvetica-Oblique').fontSize(8.5).text(`"${d.motto}"`, 0, 102, { width: PAGE_W, align: 'center', lineBreak: false });

  doc.fillColor('#111').font('Helvetica-Bold').fontSize(11).text(d.title, 0, 122, { width: PAGE_W, align: 'center', lineBreak: false });
  doc.lineWidth(1.4).strokeColor('#111').moveTo(190, 136).lineTo(405, 136).stroke();

  // Student details. Each value sits on a rule.
  const label = (t: string, x: number, y: number) => doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8.5).text(t, x, y, { lineBreak: false });
  const value = (t: string, x: number, y: number, w: number) => {
    doc.fillColor('#111').font('Helvetica').fontSize(9.5).text(t, x, y, { width: w, lineBreak: false, ellipsis: true });
    doc.lineWidth(0.6).strokeColor(RULE).moveTo(x, y + 13).lineTo(x + w, y + 13).stroke();
  };
  label('Name', 40, 148);
  value(d.learner.name, 84, 146, 146);
  label('Class', 240, 148);
  value(d.learner.className, 272, 146, 100);
  label('LIN', 384, 148);
  value(d.learner.lin, 414, 146, 66);
  label('Term', 40, 172);
  value(d.learner.term, 84, 170, 146);
  label('Sex', 240, 172);
  value(d.learner.sex, 272, 170, 100);
  label('In class', 384, 172);
  value(d.learner.inClass, 428, 170, 52);

  // Photo placeholder.
  doc.lineWidth(0.8).strokeColor('#8a919c').dash(3, { space: 2 }).rect(494, 140, 58, 52).stroke().undash();
  doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text('Photo', 494, 160, { width: 58, align: 'center', lineBreak: false });

  // Total / Average / Position box.
  doc.lineWidth(1).strokeColor(NAVY).rect(40, 200, 512, 26).stroke();
  const stat = (t: string, x: number, v: string, vx: number, w: number) => {
    doc.fillColor(GREY).font('Helvetica-Bold').fontSize(9).text(t, x, 209, { lineBreak: false });
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(9.5).text(v, vx, 209, { width: w, lineBreak: false, ellipsis: true });
  };
  stat('Total', 52, d.total, 96, 120);
  stat('Average', 232, d.average, 290, 80);
  stat('Position', 384, d.position, 446, 100);

  // Subject table.
  const cols = columnsFor(d.reportType);
  const tableX = 40;
  const tableTop = 234;
  const headerH = 18;
  const subjectTop = tableTop + headerH;
  const available = 552 - subjectTop;
  const n = Math.max(d.subjects.length, 1);
  const rowH = Math.max(9.5, Math.min(16, available / (2 * n)));

  // Header row.
  let x = tableX;
  doc.save().rect(tableX, tableTop, 512, headerH).fill(NAVY).restore();
  for (const c of cols) {
    if (c.key.startsWith('mot')) doc.save().rect(x, tableTop, c.width, headerH).fill(MOT_HEAD).restore();
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(6.9).text(c.label, x, tableTop + 5.5, { width: c.width, align: 'center', lineBreak: false, ellipsis: true });
    x += c.width;
  }

  let y = subjectTop;
  for (const s of d.subjects) {
    const blockH = rowH * 2;
    x = tableX;
    const vals: Record<string, string> = {
      subject: s.name,
      avg: s.avg,
      out20: s.out20,
      out80: s.out80,
      total: s.total,
      grade: s.grade,
      descriptor: s.descriptor,
      motTotal: s.motTotal,
    };
    for (const c of cols) {
      const cellStroke = (xx: number, yy: number, w: number, h: number) => doc.lineWidth(0.5).strokeColor(RULE).rect(xx, yy, w, h).stroke();
      if (c.key === 'motMark') {
        doc.save().rect(x, y, c.width, blockH).fill(MOT_FILL).restore();
        cellStroke(x, y, c.width, rowH);
        cellStroke(x, y + rowH, c.width, rowH);
        doc.fillColor(MOT_INK).font('Helvetica').fontSize(7.5).text(s.motPaper1, x, y + rowH / 2 - 3.5, { width: c.width, align: 'center', lineBreak: false });
        doc.text(s.motPaper2, x, y + rowH + rowH / 2 - 3.5, { width: c.width, align: 'center', lineBreak: false });
      } else if (c.key === 'paper') {
        cellStroke(x, y, c.width, rowH);
        cellStroke(x, y + rowH, c.width, rowH);
        doc.fillColor('#111').font('Helvetica').fontSize(7.5).text('P1', x, y + rowH / 2 - 3.5, { width: c.width, align: 'center', lineBreak: false });
        doc.text('P2', x, y + rowH + rowH / 2 - 3.5, { width: c.width, align: 'center', lineBreak: false });
      } else if (c.key.startsWith('aoi')) {
        // One AOI value per paper row.
        const idx = Number(c.key.slice(3)) - 1;
        cellStroke(x, y, c.width, rowH);
        cellStroke(x, y + rowH, c.width, rowH);
        doc.fillColor('#111').font('Helvetica').fontSize(7.8);
        doc.text(s.aoiP1[idx] ?? '', x, y + rowH / 2 - 4, { width: c.width, align: 'center', lineBreak: false });
        doc.text(s.aoiP2[idx] ?? '', x, y + rowH + rowH / 2 - 4, { width: c.width, align: 'center', lineBreak: false });
      } else if (c.key === 'init') {
        cellStroke(x, y, c.width, rowH);
        cellStroke(x, y + rowH, c.width, rowH);
        doc.fillColor('#111').font('Helvetica').fontSize(6.5);
        doc.text(s.paper1Initials, x + 1, y + rowH / 2 - 3, { width: c.width - 2, align: 'center', lineBreak: false, ellipsis: true });
        doc.text(s.paper2Initials, x + 1, y + rowH + rowH / 2 - 3, { width: c.width - 2, align: 'center', lineBreak: false, ellipsis: true });
      } else if (c.key === 'mark') {
        cellStroke(x, y, c.width, rowH);
        cellStroke(x, y + rowH, c.width, rowH);
        doc.fillColor('#111').font('Helvetica').fontSize(8).text(s.paper1, x, y + rowH / 2 - 4, { width: c.width, align: 'center', lineBreak: false });
        doc.text(s.paper2, x, y + rowH + rowH / 2 - 4, { width: c.width, align: 'center', lineBreak: false });
      } else {
        const light = c.key === 'motTotal';
        if (light) doc.save().rect(x, y, c.width, blockH).fill(MOT_FILL).restore();
        cellStroke(x, y, c.width, blockH);
        const bold = ['avg', 'out20', 'total', 'grade'].includes(c.key);
        const align = c.key === 'subject' ? 'left' : 'center';
        const size = c.key === 'subject' ? 7.6 : c.key === 'descriptor' ? 6.8 : 7.8;
        const text = vals[c.key] ?? '';
        doc.fillColor(light ? MOT_INK : '#111').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
        const pad = c.key === 'subject' ? 3 : 0;
        const h = doc.heightOfString(text, { width: c.width - pad * 2 - 2 });
        const ty = Math.min(y + (blockH - Math.min(h, blockH)) / 2, y + blockH - size - 1);
        doc.text(text, x + pad + 1, ty, { width: c.width - pad * 2 - 2, height: blockH, align, ellipsis: true });
      }
      x += c.width;
    }
    y += blockH;
  }
  // Thick line under the table.
  doc.lineWidth(1).strokeColor(NAVY).moveTo(tableX, y).lineTo(tableX + 512, y).stroke();

  // Key row.
  const keyTop = 560;
  doc.lineWidth(1).strokeColor(NAVY).rect(40, keyTop, 512, 24).stroke();
  doc.fillColor('#111').font('Helvetica-Bold').fontSize(8).text('Key', 48, keyTop + 8, { lineBreak: false });
  const cellW = 84;
  d.gradeKey.slice(0, 5).forEach((k, i) => {
    const kx = 92 + i * cellW;
    if (i > 0) doc.lineWidth(0.5).strokeColor(RULE).moveTo(kx - 4, keyTop + 4).lineTo(kx - 4, keyTop + 20).stroke();
    doc.fillColor('#111').font('Helvetica').fontSize(7.2).text(`${k.range}  ${k.grade}  ${k.descriptor}`, kx, keyTop + 8, { width: cellW - 8, lineBreak: false, ellipsis: true });
  });

  // Comments and signature lines on the right.
  const commentLine = (lbl: string, ty: number, text: string) => {
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(8.5).text(lbl, 40, ty, { lineBreak: false });
    doc.lineWidth(0.6).strokeColor(RULE).moveTo(170, ty + 13).lineTo(430, ty + 13).stroke();
    doc.fillColor('#111').font('Helvetica').fontSize(8.5).text(text, 172, ty, { width: 256, height: 12, lineBreak: false, ellipsis: true });
  };
  commentLine("Class teacher's comment", 598, d.classTeacherComment);
  commentLine("Head teacher's comment", 622, d.headTeacherComment);
  for (const sy of [611, 635]) {
    doc.fillColor(GREY).font('Helvetica').fontSize(8).text('Signature', 448, sy - 12, { lineBreak: false });
    doc.lineWidth(0.6).strokeColor(RULE).moveTo(480, sy).lineTo(552, sy).stroke();
  }

  // With no next term set in the app, the report says so rather than leaving the line blank.
  doc.fillColor('#111').font('Helvetica').fontSize(9).text(d.nextTermLine || 'Next term begins: date to be announced', 40, 648, { width: 500, lineBreak: false, ellipsis: true });
  doc.fillColor('#111').font('Helvetica').fontSize(9).text(`Fees balance ${d.feesLine}`, 40, 664, { width: 500, lineBreak: false, ellipsis: true });

  // Stamp placeholder (dashed circle).
  doc.lineWidth(0.8).strokeColor('#8a919c').dash(3, { space: 2 }).circle(360, 728, 30).stroke().undash();
  doc.fillColor(GREY).font('Helvetica').fontSize(8).text('Stamp', 330, 725, { width: 60, align: 'center', lineBreak: false });

  // QR box.
  doc.lineWidth(1.2).strokeColor('#111').rect(470, 700, 72, 72).stroke();
  doc.image(d.qrPng, 473, 703, { fit: [66, 66] });
  doc.fillColor(GREY).font('Helvetica-Bold').fontSize(6.5).text('SCAN TO VERIFY', 452, 775, { width: 110, align: 'center', lineBreak: false });

  // Signature names.
  doc.fillColor('#111').font('Helvetica-Bold').fontSize(9).text(`Class teacher – ${d.classTeacherName}`, 40, 782, { width: 200, lineBreak: false, ellipsis: true });
  doc.lineWidth(0.9).moveTo(40, 795).lineTo(232, 795).stroke();
  doc.fillColor('#111').font('Helvetica-Bold').fontSize(9).text(`Head teacher – ${d.headTeacherName}`, 246, 782, { width: 210, lineBreak: false, ellipsis: true });
  doc.lineWidth(0.9).moveTo(246, 795).lineTo(440, 795).stroke();

  doc.fillColor(GREY).font('Helvetica').fontSize(7).text('Not valid without the school stamp', 40, 804, { lineBreak: false });
}

// One PDF with one report per page, in the order given.
export function renderReportPdf(pages: ReportPageData[]): Promise<Buffer> {
  return renderPdf((doc) => {
    pages.forEach((p, i) => {
      if (i > 0) doc.addPage({ size: 'A4', margin: 0 });
      drawReportPage(doc, p);
    });
  });
}
