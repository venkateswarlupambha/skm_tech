import PDFDocument from 'pdfkit';
import { PRODUCT_NAME, PRODUCT_TAGLINE } from '../config/brand.js';

export interface OfferLetterInput {
  companyName: string;
  companyAddress?: string;
  companyEmail?: string;
  brandColor?: string;
  employeeName: string;
  employeeCode: string;
  jobTitle: string;
  departmentName?: string | null;
  managerName?: string | null;
  employmentType: string;
  startDate: string; // YYYY-MM-DD
  salaryGbp?: number | null;
  salaryPeriod?: 'year' | 'month' | 'hour';
  hoursPerWeek?: number | null;
  workLocation?: string;
  probationMonths?: number | null;
  noticePeriod?: string;
  annualLeaveDays?: number | null;
  additionalTerms?: string;
}

function ukDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(d);
}

function gbp(amount: number): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(amount);
}

const EMPLOYMENT_TYPE_LABELS: Record<string, string> = {
  full_time: 'full-time',
  part_time: 'part-time',
  contract: 'fixed-term contract',
  intern: 'internship',
  temporary: 'temporary',
};

/**
 * Generate a branded offer-letter PDF. This is an offer summary letter, not a
 * substitute for a full UK employment contract / written statement of
 * employment particulars — the letter says so, and admins should have their
 * contract template reviewed for their company.
 */
export function generateOfferLetterPdf(input: OfferLetterInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 56, left: 64, right: 64 } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const brand = /^#[0-9a-fA-F]{6}$/.test(input.brandColor || '') ? (input.brandColor as string) : '#2563eb';
    const today = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());

    doc.fillColor(brand).fontSize(20).font('Helvetica-Bold').text(input.companyName);
    doc.fillColor('#475569').fontSize(10).font('Helvetica');
    if (input.companyAddress) doc.text(input.companyAddress);
    if (input.companyEmail) doc.text(input.companyEmail);
    doc.moveDown(0.5);
    doc.strokeColor(brand).lineWidth(2).moveTo(doc.x, doc.y).lineTo(doc.page.width - 64, doc.y).stroke();
    doc.moveDown(1.2);

    doc.fillColor('#0f172a').fontSize(11).text(today);
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(14).text('Offer of Employment');
    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(11).fillColor('#1e293b');
    doc.text(`Dear ${input.employeeName},`);
    doc.moveDown(0.6);
    doc.text(
      `We are delighted to offer you the position of ${input.jobTitle || 'Employee'}` +
        `${input.departmentName ? ` in our ${input.departmentName} department` : ''} at ${input.companyName}. ` +
        `This letter summarises the main terms of our offer.`
    );
    doc.moveDown(0.8);

    const rows: Array<[string, string]> = [
      ['Employee', `${input.employeeName} (${input.employeeCode})`],
      ['Job title', input.jobTitle || '—'],
      ['Department', input.departmentName || '—'],
      ['Reports to', input.managerName || '—'],
      ['Employment type', EMPLOYMENT_TYPE_LABELS[input.employmentType] || input.employmentType],
      ['Start date', ukDate(input.startDate)],
    ];
    if (input.salaryGbp != null && input.salaryGbp > 0) {
      const period = input.salaryPeriod === 'hour' ? 'per hour' : input.salaryPeriod === 'month' ? 'per month' : 'per year';
      rows.push(['Salary', `${gbp(input.salaryGbp)} ${period}, paid monthly in arrears (subject to UK tax and National Insurance deductions)`]);
    }
    if (input.hoursPerWeek) rows.push(['Hours of work', `${input.hoursPerWeek} hours per week`]);
    if (input.workLocation) rows.push(['Place of work', input.workLocation]);
    if (input.annualLeaveDays) {
      rows.push(['Annual leave', `${input.annualLeaveDays} days per year plus UK bank holidays (pro-rata for part-time/part-year)`]);
    }
    if (input.probationMonths) rows.push(['Probationary period', `${input.probationMonths} month(s)`]);
    if (input.noticePeriod) rows.push(['Notice period', input.noticePeriod]);

    for (const [label, value] of rows) {
      doc.font('Helvetica-Bold').fillColor('#0f172a').text(`${label}: `, { continued: true });
      doc.font('Helvetica').fillColor('#1e293b').text(value);
      doc.moveDown(0.25);
    }

    doc.moveDown(0.6);
    doc.text(
      'This offer is subject to satisfactory references and proof of your right to work in the United Kingdom. ' +
        'Please bring your right-to-work documents (or share code, where applicable) on or before your first day so we can complete the required check.'
    );
    doc.moveDown(0.6);
    doc.text(
      'Your full written statement of employment particulars and contract will be provided separately and will ' +
        'prevail over this summary letter if there is any difference.'
    );
    if (input.additionalTerms?.trim()) {
      doc.moveDown(0.6);
      doc.font('Helvetica-Bold').text('Additional terms');
      doc.font('Helvetica').text(input.additionalTerms.trim());
    }
    doc.moveDown(1);
    doc.text('Please sign and return a copy of this letter to confirm your acceptance of this offer.');
    doc.moveDown(1.6);
    doc.text('Signed for and on behalf of ' + input.companyName + ':');
    doc.moveDown(1.6);
    doc.text('Name / Signature / Date: ________________________________________');
    doc.moveDown(1.2);
    doc.text(`Accepted by ${input.employeeName}:`);
    doc.moveDown(1.6);
    doc.text('Signature / Date: ________________________________________');
    doc.moveDown(2);
    doc.fontSize(8).fillColor('#94a3b8').text(`Generated with ${PRODUCT_NAME} — ${PRODUCT_TAGLINE.toLowerCase()}.`, { align: 'center' });

    doc.end();
  });
}
