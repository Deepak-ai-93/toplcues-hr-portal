/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { CompanySettings, PayrollRecord, PayrollRuleConfig, TermsVersion } from '../types';
import {
  amountToIndianWords,
  formatIndianCurrency,
  formatKolkataDate,
  formatKolkataDateTime
} from './payrollCalculator';
import { COMPANY_LOGO_DATA_URL } from './companyLogo';

export interface SalarySlipPDFData {
  record: PayrollRecord;
  monthName: string;
  year: number;
  company: CompanySettings;
  terms?: TermsVersion;
  slipNumber: string;
  version: number;
  rules?: PayrollRuleConfig;
}

/**
 * Generate sanitized filename: `[Employee Full Name] - Salary Slip - [MMMM YYYY].pdf`
 */
export function getSalarySlipFileName(fullName: string, monthName: string, year: number): string {
  const sanitizedName = fullName.replace(/[\\/:*?"<>|]/g, '').trim();
  return `${sanitizedName} - Salary Slip - ${monthName} ${year}.pdf`;
}

/**
 * jsPDF's built-in Helvetica font uses WinAnsi encoding, which has no glyph for
 * the Indian Rupee sign or several typographic characters. Replace them with
 * safe equivalents so text never renders as a broken/overlapping glyph.
 */
function pdfSafeText(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Currency formatted for the PDF (no ₹ glyph). */
function pdfCurrency(amount: number): string {
  return pdfSafeText(formatIndianCurrency(amount));
}

/**
 * Rasterizes a line of text with the browser's text shaper. jsPDF's built-in
 * fonts have no Devanagari glyphs or shaping, so Sanskrit footers would render
 * broken if drawn with doc.text().
 */
const SHLOKA_LINES = [
  'कर्मण्येवाधिकारस्ते मा फलेषु कदाचन।',
  'मा कर्मफलहेतुर्भूर्मा ते सङ्गोऽस्त्वकर्मणि॥',
];

/**
 * Removes the Gita shloka from configured footer text so it is not rendered
 * twice (once as the fixed bottom-center shloka and once as the footer).
 */
function stripShloka(text: string): string {
  let result = text;
  for (const line of SHLOKA_LINES) {
    const pattern = line
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\s+/g, '\\s*');
    result = result.replace(new RegExp(pattern, 'g'), ' ');
  }
  return result.replace(/\s+/g, ' ').trim();
}

function renderTextImage(
  text: string,
  fontPx: number,
  maxWidthMm: number,
  color = '#94a3b8'
): { dataUrl: string; widthMm: number; heightMm: number } | null {
  if (typeof document === 'undefined') return null;

  try {
    const fontStack =
      '"Noto Sans Devanagari", "Nirmala UI", "Mangal", "Kohinoor Devanagari", "Devanagari Sangam MN", sans-serif';
    const paddingPx = 8;
    const canvas = document.createElement('canvas');
    const measureCtx = canvas.getContext('2d');
    if (!measureCtx) return null;

    measureCtx.font = `${fontPx}px ${fontStack}`;
    const textWidth = Math.ceil(measureCtx.measureText(text).width);
    const lineHeight = Math.ceil(fontPx * 1.45);

    canvas.width = textWidth + paddingPx * 2;
    canvas.height = lineHeight + paddingPx * 2;

    // Resizing the canvas resets its context, so the font must be set again.
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.font = `${fontPx}px ${fontStack}`;
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, paddingPx, canvas.height / 2);

    // Target 7pt in the PDF, scaled down if the line would exceed the margin.
    const mmPerPx = (7 * 0.3528) / fontPx;
    let widthMm = canvas.width * mmPerPx;
    let heightMm = canvas.height * mmPerPx;

    if (widthMm > maxWidthMm) {
      const scale = maxWidthMm / widthMm;
      widthMm *= scale;
      heightMm *= scale;
    }

    return { dataUrl: canvas.toDataURL('image/png'), widthMm, heightMm };
  } catch {
    return null;
  }
}

/**
 * Deterministically generates an A4 PDF Salary Slip
 */
export function generateSalarySlipPDF(data: SalarySlipPDFData): jsPDF {
  const { record, monthName, year, company, terms, slipNumber, version, rules } = data;

  const extraHoursRate = rules?.extraHoursRatePerHour ?? 100;
  const holidayMultiplier = rules?.holidayWorkingDayMultiplier ?? 1.5;
  const outdoorRate = rules?.outdoorWorkRatePerDay ?? 500;
  const outstationNightStayRate = rules?.outstationNightStayRate ?? 500;
  const holidayHourlyRate = rules?.holidayHourlyRate ?? 150;
  const extraBreakRate = rules?.extraBreakRatePerHour ?? 50;
  const earlyLeaveRate = rules?.earlyLeaveRatePerHour ?? 50;
  const elMultiplier = rules?.excessELMultiplier ?? 1.5;

  // Create A4 portrait document (210mm x 297mm)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2; // 182mm
  const innerLeft = margin + 4; // 18mm
  const innerRight = margin + contentWidth - 4; // 192mm
  const innerWidth = contentWidth - 8; // 174mm

  // Outer border
  doc.setDrawColor(200, 205, 215);
  doc.setLineWidth(0.4);
  doc.rect(margin, margin, contentWidth, pageHeight - margin * 2);

  let y = margin + 6;

  // ---------------------------------------------------------------------------
  // Header (company logo, then name)
  // ---------------------------------------------------------------------------
  const logoSource =
    company.companyLogoUrl && company.companyLogoUrl.trim().startsWith('data:')
      ? company.companyLogoUrl
      : COMPANY_LOGO_DATA_URL;

  try {
    const logoProps = doc.getImageProperties(logoSource);
    if (logoProps.width > 0 && logoProps.height > 0) {
      const logoWidth = 36;
      const logoHeight = (logoProps.height / logoProps.width) * logoWidth;
      doc.addImage(
        logoSource,
        'PNG',
        pageWidth / 2 - logoWidth / 2,
        y,
        logoWidth,
        logoHeight
      );
      y += logoHeight + 6;
    }
  } catch {
    // If the logo cannot be decoded, continue with the text header only.
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(pdfSafeText(company.companyName || 'Topclues Solutions'), pageWidth / 2, y, {
    align: 'center',
  });

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const addressLine = pdfSafeText(
    company.registeredAddress || 'Registered Office: Topclues Solutions, India'
  );
  const addressLines = doc.splitTextToSize(addressLine, innerWidth - 8) as string[];
  addressLines.forEach((line) => {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += 4;
  });

  const contactLine = pdfSafeText(
    `Email: ${company.companyEmail || 'marketing@topclues.in'}  |  Phone: ${company.companyPhone || '+91 96623 11895'}`
  );
  const contactLines = doc.splitTextToSize(contactLine, innerWidth - 8) as string[];
  contactLines.forEach((line) => {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += 4;
  });

  doc.setDrawColor(226, 232, 240);
  doc.line(innerLeft, y, innerRight, y);

  // ---------------------------------------------------------------------------
  // Title
  // ---------------------------------------------------------------------------
  y += 6;
  doc.setFillColor(248, 250, 252);
  doc.rect(innerLeft, y, innerWidth, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    pdfSafeText(`PAYSLIP FOR THE MONTH OF ${monthName.toUpperCase()} ${year}`),
    pageWidth / 2,
    y + 5.4,
    { align: 'center' }
  );

  // Slip metadata strip
  y += 13;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(pdfSafeText(`Slip No: ${slipNumber}`), innerLeft + 2, y);
  doc.text(pdfSafeText(`Version: v${version}`), pageWidth / 2, y, { align: 'center' });
  doc.text(
    pdfSafeText(`Generated: ${formatKolkataDateTime(new Date())}`),
    innerRight - 2,
    y,
    { align: 'right' }
  );

  y += 4;
  doc.line(innerLeft, y, innerRight, y);

  // ---------------------------------------------------------------------------
  // Employee information grid
  // ---------------------------------------------------------------------------
  y += 6;

  const col1LabelX = innerLeft + 2; // 20
  const col1ValX = innerLeft + 40; // 58
  const col2LabelX = innerLeft + 88; // 106
  const col2ValX = innerLeft + 128; // 146
  const col1ValMax = col2LabelX - 4 - col1ValX;
  const col2ValMax = innerRight - col2ValX;

  const fitValue = (value: string, maxWidth: number): string => {
    let text = pdfSafeText(value);
    if (doc.getTextWidth(text) <= maxWidth) return text;
    while (text.length > 1 && doc.getTextWidth(`${text}...`) > maxWidth) {
      text = text.slice(0, -1);
    }
    return `${text.trimEnd()}...`;
  };

  const infoRow = (label1: string, val1: string, label2: string, val2: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(8.5);
    doc.text(pdfSafeText(label1), col1LabelX, y);
    doc.text(pdfSafeText(label2), col2LabelX, y);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(fitValue(val1, col1ValMax), col1ValX, y);
    doc.text(fitValue(val2, col2ValMax), col2ValX, y);
    y += 5.2;
  };

  infoRow(
    'Employee Code:',
    record.employeeCode || '-',
    'Date of Joining:',
    formatKolkataDate(record.dateOfJoining)
  );
  infoRow('Employee Name:', record.fullName || '-', 'Department:', record.department || '-');
  infoRow('Designation:', record.designation || '-', 'Bank Name:', record.bankName || 'HDFC Bank');
  infoRow(
    'Bank Account:',
    record.accountNumberMasked || 'XXXXXX1234',
    'IFSC Code:',
    record.ifsc || 'HDFC0001234'
  );
  infoRow(
    'Payroll Days:',
    String(record.payrollDays),
    'Monthly Salary:',
    pdfCurrency(record.monthlySalary)
  );

  y += 1;
  doc.line(innerLeft, y, innerRight, y);

  // ---------------------------------------------------------------------------
  // Earnings / Deductions table
  // ---------------------------------------------------------------------------
  y += 6;

  const tableW = innerWidth; // 174
  const halfW = tableW / 2; // 87
  const leftBoxX = innerLeft; // 18
  const rightBoxX = innerLeft + halfW + 2; // 107
  const leftLabelX = innerLeft + 2; // 20
  const rightLabelX = innerLeft + halfW + 6; // 111
  const leftAmountRight = innerLeft + halfW - 4; // 97
  const rightAmountRight = innerRight - 2; // 190
  const amountReserve = 24;
  const leftLabelW = leftAmountRight - amountReserve - leftLabelX;
  const rightLabelW = rightAmountRight - amountReserve - rightLabelX;

  // Headers
  doc.setFillColor(241, 245, 249);
  doc.rect(leftBoxX, y - 1, halfW - 2, 8, 'F');
  doc.rect(rightBoxX, y - 1, halfW - 2, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('EARNINGS / ADDITIONS', leftLabelX, y + 4.2);
  doc.text('AMOUNT (INR)', leftAmountRight, y + 4.2, { align: 'right' });
  doc.text('DEDUCTIONS', rightLabelX, y + 4.2);
  doc.text('AMOUNT (INR)', rightAmountRight, y + 4.2, { align: 'right' });

  y += 10;

  const earningsList: [string, number][] = [
    ['Basic Monthly Salary', record.monthlySalary],
    [`Extra Working Hours (${record.extraHours || 0} hrs @ Rs. ${extraHoursRate}/hr)`, record.extraHoursPayment],
    ...((record.extraHoursClaim || 0) > 0
      ? ([['Extra Hours Claim', record.extraHoursClaim || 0]] as [string, number][])
      : []),
    [`Full Holiday Working (${record.holidayWorkingDays || 0} days @ ${holidayMultiplier}x)`, record.holidayDayPayment],
    [`Outdoor Duty (${record.outdoorWorkingDays || 0} days @ Rs. ${outdoorRate}/day)`, record.outdoorPayment],
    ...((record.outstationNightStayPayment || 0) > 0
      ? ([
          [
            `Outdoor Night Stay (${record.outstationNightStayDays || 0} nights @ Rs. ${outstationNightStayRate}/night)`,
            record.outstationNightStayPayment || 0,
          ],
        ] as [string, number][])
      : []),
    ...((record.outdoorClaim || 0) > 0
      ? ([['Outdoor Claim', record.outdoorClaim || 0]] as [string, number][])
      : []),
    [`Holiday Hourly Duty (${record.holidayWorkingHours || 0} hrs @ Rs. ${holidayHourlyRate}/hr)`, record.holidayHourlyPayment],
    ...((record.expenseClaimsTotal || 0) > 0
      ? ([['Approved Expenses & Incentives', record.expenseClaimsTotal || 0]] as [string, number][])
      : []),
    ['Extra Payment / Allowance', record.extraPayment],
  ];

  const deductionsList: [string, number][] = [
    [`LWP Days (${record.lwpDays || 0} days)`, record.lwpDeduction],
    [`Excess CL (${record.excessCLDays || 0} days beyond quota)`, record.excessCLDeduction],
    [`Excess EL (${record.extraELCount || 0} count @ ${elMultiplier}x)`, record.extraELDeduction],
    [`Late Arrivals (${record.lateCount || 0} count, ${record.chargeableLateDays || 0} days chg)`, record.lateDeduction],
    [`Extra Break (${record.extraBreakHours || 0} hrs @ Rs. ${extraBreakRate}/hr)`, record.extraBreakDeduction],
    [`Early Leave (${record.earlyLeaveHours || 0} hrs @ Rs. ${earlyLeaveRate}/hr)`, record.earlyLeaveDeduction],
  ];

  const maxRows = Math.max(earningsList.length, deductionsList.length);
  const rowFontSize = 7.5;
  const lineHeight = 3.7;

  doc.setFontSize(rowFontSize);

  for (let i = 0; i < maxRows; i++) {
    const earning = earningsList[i];
    const deduction = deductionsList[i];

    const earningLines = earning
      ? (doc.splitTextToSize(pdfSafeText(earning[0]), leftLabelW) as string[])
      : [];
    const deductionLines = deduction
      ? (doc.splitTextToSize(pdfSafeText(deduction[0]), rightLabelW) as string[])
      : [];
    const rowLines = Math.max(earningLines.length, deductionLines.length, 1);
    const rowHeight = rowLines * lineHeight + 1.4;

    if (i % 2 === 1) {
      doc.setFillColor(250, 250, 252);
      doc.rect(leftBoxX, y - 2.8, halfW - 2, rowHeight, 'F');
      doc.rect(rightBoxX, y - 2.8, halfW - 2, rowHeight, 'F');
    }

    doc.setTextColor(51, 65, 85);

    if (earning) {
      doc.setFont('helvetica', 'normal');
      earningLines.forEach((line, idx) => {
        doc.text(line, leftLabelX, y + idx * lineHeight);
      });
      doc.setFont('helvetica', 'bold');
      doc.text(pdfCurrency(earning[1]), leftAmountRight, y, { align: 'right' });
    }

    if (deduction) {
      doc.setFont('helvetica', 'normal');
      deductionLines.forEach((line, idx) => {
        doc.text(line, rightLabelX, y + idx * lineHeight);
      });
      doc.setFont('helvetica', 'bold');
      doc.text(pdfCurrency(deduction[1]), rightAmountRight, y, { align: 'right' });
    }

    y += rowHeight;
  }

  // Totals
  y += 2;
  doc.setFillColor(241, 245, 249);
  doc.rect(leftBoxX, y - 3, halfW - 2, 7.5, 'F');
  doc.rect(rightBoxX, y - 3, halfW - 2, 7.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Gross Earnings:', leftLabelX, y + 2);
  doc.text(pdfCurrency(record.grossEarnings), leftAmountRight, y + 2, { align: 'right' });
  doc.text('Total Deductions:', rightLabelX, y + 2);
  doc.text(pdfCurrency(record.totalDeductions), rightAmountRight, y + 2, { align: 'right' });

  y += 13;

  // ---------------------------------------------------------------------------
  // Net pay highlight
  // ---------------------------------------------------------------------------
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  doc.rect(innerLeft, y, innerWidth, 15, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 27, 75);
  doc.text('NET SALARY PAYABLE:', innerLeft + 4, y + 9);

  doc.setFontSize(13);
  doc.setTextColor(67, 56, 202);
  doc.text(pdfCurrency(record.netSalary), innerRight - 4, y + 9, { align: 'right' });

  y += 20;

  // ---------------------------------------------------------------------------
  // Amount in words
  // ---------------------------------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Amount in Words:', innerLeft + 2, y);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  const words = pdfSafeText(amountToIndianWords(record.netSalary));
  const wordLines = doc.splitTextToSize(words, innerRight - (innerLeft + 32)) as string[];
  wordLines.forEach((line, idx) => {
    doc.text(line, innerLeft + 32, y + idx * 4.2);
  });

  y += (wordLines.length - 1) * 4.2 + 8;

  // ---------------------------------------------------------------------------
  // Attendance & remarks
  // ---------------------------------------------------------------------------
  doc.setFontSize(8);
  const attendanceText = pdfSafeText(
    `CL: ${record.clDays || 0}  |  EL: ${record.elCount || 0}  |  LWP: ${record.lwpDays || 0}  |  Late Count: ${record.lateCount || 0}  |  Extra Breaks: ${record.extraBreakHours || 0}h  |  Early Leave: ${record.earlyLeaveHours || 0}h`
  );
  const attendanceLines = doc.splitTextToSize(attendanceText, innerWidth - 8) as string[];
  const remarksLines = record.remarks
    ? (doc.splitTextToSize(pdfSafeText(`Remarks: ${record.remarks}`), innerWidth - 8) as string[])
    : [];

  const attendanceBoxHeight =
    8 + attendanceLines.length * 3.7 + (remarksLines.length > 0 ? remarksLines.length * 3.7 + 1 : 0);

  doc.setFillColor(248, 250, 252);
  doc.rect(innerLeft, y - 3, innerWidth, attendanceBoxHeight, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Attendance & Permissions Summary:', innerLeft + 2, y + 1);

  doc.setFont('helvetica', 'normal');
  let attendanceY = y + 5.2;
  attendanceLines.forEach((line) => {
    doc.text(line, innerLeft + 2, attendanceY);
    attendanceY += 3.7;
  });
  remarksLines.forEach((line) => {
    doc.text(line, innerLeft + 2, attendanceY);
    attendanceY += 3.7;
  });

  y += attendanceBoxHeight + 4;

  // ---------------------------------------------------------------------------
  // Terms & note
  // ---------------------------------------------------------------------------
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const termsText = pdfSafeText(
    terms
      ? `Governed by Topclues Solutions Terms & Conditions v${terms.versionNumber} (Effective: ${terms.effectiveDate}).`
      : 'Governed by Topclues Solutions Employee & Payroll Policies.'
  );
  const termsLines = doc.splitTextToSize(termsText, innerWidth - 8) as string[];
  termsLines.forEach((line, idx) => {
    doc.text(line, innerLeft + 2, y + idx * 3.6);
  });
  y += (termsLines.length - 1) * 3.6 + 4;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.2);
  const noteText = pdfSafeText(
    'Note: This is a computer-generated salary slip and requires no physical signature under company policy.'
  );
  const noteLines = doc.splitTextToSize(noteText, innerWidth - 8) as string[];
  noteLines.forEach((line, idx) => {
    doc.text(line, innerLeft + 2, y + idx * 3.4);
  });
  y += (noteLines.length - 1) * 3.4;

  // ---------------------------------------------------------------------------
  // Signatory block (kept above the footer)
  // ---------------------------------------------------------------------------
  const signY = Math.max(y + 22, pageHeight - margin - 45); // 238mm default
  const signatureCenterX = innerRight - 40; // 152mm

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('For Topclues Solutions', signatureCenterX, signY - 16, { align: 'center' });

  const signatoryName = pdfSafeText(company.authorizedSignatoryName || 'Authorized Signatory');
  const signatoryDesig = pdfSafeText(
    company.authorizedSignatoryDesignation || 'Director / HR Manager'
  );

  // Uploaded signature image sits directly above the signature line.
  const signatureImage = company.authorizedSignatorySignatureUrl;
  if (signatureImage) {
    try {
      const props = doc.getImageProperties(signatureImage);
      if (props.width > 0 && props.height > 0) {
        const scale = Math.min(44 / props.width, 12 / props.height);
        const imgW = props.width * scale;
        const imgH = props.height * scale;
        doc.addImage(
          signatureImage,
          'PNG',
          signatureCenterX - imgW / 2,
          signY - 2 - imgH,
          imgW,
          imgH
        );
      }
    } catch {
      // Unreadable image data: fall back to the signature line only.
    }
  }

  doc.setDrawColor(148, 163, 184);
  doc.line(signatureCenterX - 28, signY, signatureCenterX + 28, signY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(signatoryName, signatureCenterX, signY + 4, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(signatoryDesig, signatureCenterX, signY + 8, { align: 'center' });

  // ---------------------------------------------------------------------------
  // Footer
  // ---------------------------------------------------------------------------
  const footerY = pageHeight - margin - 4; // 279mm

  // Bhagavad Gita shloka, shaped via canvas so Devanagari renders correctly
  // and stays centered just above the footer.
  const shlokaImages = SHLOKA_LINES
    .map((line) => renderTextImage(line, 40, contentWidth - 40, '#64748b'))
    .filter(
      (img): img is { dataUrl: string; widthMm: number; heightMm: number } => img !== null
    );

  if (shlokaImages.length > 0) {
    const gap = 1.6;
    const totalHeight =
      shlokaImages.reduce((sum, img) => sum + img.heightMm, 0) + gap * (shlokaImages.length - 1);
    let shlokaY = footerY - 9 - totalHeight;
    shlokaImages.forEach((img) => {
      doc.addImage(
        img.dataUrl,
        'PNG',
        pageWidth / 2 - img.widthMm / 2,
        shlokaY,
        img.widthMm,
        img.heightMm
      );
      shlokaY += img.heightMm + gap;
    });
  }

  const configuredFooter =
    company.salarySlipFooter?.trim() ||
    'Confidential - Strictly for employee reference only. Topclues Solutions.';
  const footerNoteRaw = stripShloka(configuredFooter);

  if (footerNoteRaw) {
    const footerImage = /[\u0900-\u097F]/.test(footerNoteRaw)
      ? renderTextImage(footerNoteRaw, 40, contentWidth - 8)
      : null;

    if (footerImage) {
      doc.addImage(
        footerImage.dataUrl,
        'PNG',
        pageWidth / 2 - footerImage.widthMm / 2,
        footerY - footerImage.heightMm / 2,
        footerImage.widthMm,
        footerImage.heightMm
      );
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      const footerLines = doc.splitTextToSize(
        pdfSafeText(footerNoteRaw),
        innerWidth - 8
      ) as string[];
      const footerStartY = footerY - (footerLines.length - 1) * 3.2;
      footerLines.forEach((line, idx) => {
        doc.text(line, pageWidth / 2, footerStartY + idx * 3.2, { align: 'center' });
      });
    }
  }

  return doc;
}

/**
 * Generate sanitized ZIP filename for bulk salary slip downloads.
 */
export function getBulkSalarySlipsZipFileName(monthName: string, year: number): string {
  return `Topclues Salary Slips - ${monthName} ${year}.zip`;
}

/**
 * Generate a ZIP archive containing individual A4 PDF salary slips for all provided records.
 */
export async function generateBulkSalarySlipsZip(items: SalarySlipPDFData[]): Promise<Blob> {
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (const item of items) {
    const doc = generateSalarySlipPDF(item);
    const pdfBytes = doc.output('arraybuffer');

    const baseName = getSalarySlipFileName(item.record.fullName, item.monthName, item.year);
    let fileName = baseName;
    if (usedNames.has(fileName.toLowerCase())) {
      const code = (item.record.employeeCode || item.record.staffId).replace(/[\\/:*?"<>|]/g, '').trim();
      fileName = baseName.replace(/\.pdf$/i, ` (${code}).pdf`);
    }
    usedNames.add(fileName.toLowerCase());
    zip.file(fileName, pdfBytes);
  }

  return zip.generateAsync({ type: 'blob' });
}
