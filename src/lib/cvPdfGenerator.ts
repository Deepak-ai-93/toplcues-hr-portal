/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { StaffCvData, StaffDocument, StaffProfile } from '../types';

export function buildDefaultCvData(staff: StaffProfile): StaffCvData {
  if (staff.cvData) {
    return {
      name: staff.cvData.name || staff.fullName || '',
      address: staff.cvData.address || staff.workLocation || '',
      cityStateZip: staff.cvData.cityStateZip || staff.workLocation || '',
      phone: staff.cvData.phone || staff.mobile || '',
      email: staff.cvData.email || staff.personalEmail || staff.googleEmail || '',
      linkedIn: staff.cvData.linkedIn || staff.fullName || '',
      objective: staff.cvData.objective || '',
      education: Array.isArray(staff.cvData.education) ? staff.cvData.education : [],
      experience: Array.isArray(staff.cvData.experience) ? staff.cvData.experience : [],
      skills: staff.cvData.skills || '',
      certifications: Array.isArray(staff.cvData.certifications) ? staff.cvData.certifications : [],
      projects: Array.isArray(staff.cvData.projects) ? staff.cvData.projects : [],
      referencesText: staff.cvData.referencesText || 'Available upon request.',
    };
  }

  return {
    name: staff.fullName || '',
    address: staff.workLocation || '',
    cityStateZip: staff.workLocation || '',
    phone: staff.mobile || '',
    email: staff.personalEmail || staff.googleEmail || '',
    linkedIn: staff.fullName || '',
    objective: '',
    education: [
      {
        degreeTitle: '',
        institutionName: '',
        datesAttended: '',
        relevantCoursework: '',
        thesisProjectTitle: '',
      },
    ],
    experience: [
      {
        jobTitle: staff.designation || '',
        companyName: 'Topclues Solutions',
        cityState: staff.workLocation || '',
        datesOfEmployment: staff.dateOfJoining ? `${staff.dateOfJoining} to present` : '',
        responsibilities: ['', '', ''],
      },
    ],
    skills: '',
    certifications: [
      {
        certificationName: '',
        issuingOrganization: '',
        date: '',
      },
    ],
    projects: [
      {
        projectTitle: '',
        description: '',
      },
    ],
    referencesText: 'Available upon request.',
  };
}

function safePdfStr(val: string | undefined | null): string {
  return String(val ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();
}

/**
 * Generates an A4 PDF formatted to match the reference CV (`1. Deepak Bagada.pdf`).
 */
export function generateReferenceCvPdf(
  cv: StaffCvData,
  signaturePngBytes?: Uint8Array | null
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 22;
  const contentWidth = pageWidth - marginX * 2; // 166mm
  const bottomLimit = pageHeight - 20;
  const lineH = 4.6;
  let y = 20;

  const ensureSpace = (needed: number) => {
    if (y + needed > bottomLimit) {
      doc.addPage('a4', 'portrait');
      y = 20;
    }
  };

  const drawSectionHeading = (title: string, withGrayBar = true) => {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(title, marginX, y);
    y += 2.5;
    if (withGrayBar) {
      doc.setFillColor(240, 240, 240);
      doc.rect(marginX, y, contentWidth, 4.5, 'F');
      y += 8;
    } else {
      y += 3;
    }
  };

  const drawBorderedRow = (
    cells: { text: string; width: number; bold?: boolean }[],
    minHeight = 6.2
  ) => {
    doc.setFontSize(9.5);
    const wrappedPerCell = cells.map((cell) => {
      doc.setFont('helvetica', cell.bold ? 'bold' : 'normal');
      const lines = doc.splitTextToSize(safePdfStr(cell.text) || '-', cell.width - 3) as string[];
      return lines.length > 0 ? lines : ['-'];
    });
    const maxLines = Math.max(...wrappedPerCell.map((l) => l.length), 1);
    const rowHeight = Math.max(minHeight, maxLines * lineH + 2.2);

    ensureSpace(rowHeight + 1);

    let x = marginX;
    doc.setDrawColor(90, 90, 90);
    doc.setLineWidth(0.25);
    doc.setTextColor(20, 20, 20);

    cells.forEach((cell, idx) => {
      doc.rect(x, y, cell.width, rowHeight);
      doc.setFont('helvetica', cell.bold ? 'bold' : 'normal');
      doc.setFontSize(9.5);
      const lines = wrappedPerCell[idx];
      lines.forEach((line, lineIdx) => {
        doc.text(line, x + 1.5, y + 4.3 + lineIdx * lineH);
      });
      x += cell.width;
    });

    y += rowHeight;
  };

  // Centered Personal Information pill header
  const headerLabel = 'Personal Information';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  const pillW = doc.getTextWidth(headerLabel) + 12;
  doc.setFillColor(238, 238, 238);
  doc.rect((pageWidth - pillW) / 2, y - 4.5, pillW, 6.5, 'F');
  doc.setTextColor(40, 40, 40);
  doc.text(headerLabel, pageWidth / 2, y, { align: 'center' });
  y += 6;

  // Personal Information 2-column table
  const labelW = 30;
  const valW = contentWidth - labelW;
  const personalRows: [string, string][] = [
    ['Name:', cv.name],
    ['Address:', cv.address],
    ['City, State, Zip:', cv.cityStateZip],
    ['Phone:', cv.phone],
    ['Email:', cv.email],
    ['LinkedIn:', cv.linkedIn],
  ];
  for (const [k, v] of personalRows) {
    drawBorderedRow([
      { text: k, width: labelW },
      { text: v, width: valW },
    ]);
  }
  y += 6;

  // Objective
  if (safePdfStr(cv.objective)) {
    drawSectionHeading('Objective');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(20, 20, 20);
    const objLines = doc.splitTextToSize(safePdfStr(cv.objective), contentWidth) as string[];
    ensureSpace(objLines.length * lineH + 4);
    objLines.forEach((line) => {
      doc.text(line, marginX, y);
      y += lineH;
    });
    y += 5;
  }

  // Education
  const eduList = cv.education.filter(
    (e) => safePdfStr(e.degreeTitle) || safePdfStr(e.institutionName) || safePdfStr(e.datesAttended)
  );
  if (eduList.length > 0) {
    drawSectionHeading('Education');
    const c1 = 44;
    const c2 = 66;
    const c3 = contentWidth - c1 - c2;
    drawBorderedRow([
      { text: 'Degree Title', width: c1 },
      { text: 'University/Institution Name', width: c2 },
      { text: 'Dates Attended', width: c3 },
    ]);
    for (const edu of eduList) {
      drawBorderedRow([
        { text: edu.degreeTitle, width: c1, bold: true },
        { text: edu.institutionName, width: c2 },
        { text: edu.datesAttended, width: c3 },
      ]);
      if (safePdfStr(edu.relevantCoursework) || safePdfStr(edu.thesisProjectTitle)) {
        drawBorderedRow([
          { text: 'Relevant Coursework/Honors', width: c1 },
          { text: edu.relevantCoursework || '-', width: c2 },
          {
            text: edu.thesisProjectTitle ? `Thesis/Project Title: ${edu.thesisProjectTitle}` : '-',
            width: c3,
          },
        ]);
      }
    }
    y += 6;
  }

  // Professional Experience
  const expList = cv.experience.filter(
    (e) => safePdfStr(e.jobTitle) || safePdfStr(e.companyName) || safePdfStr(e.datesOfEmployment)
  );
  if (expList.length > 0) {
    drawSectionHeading('Professional Experience');
    const e1 = 40;
    const e2 = 42;
    const e3 = 42;
    const e4 = contentWidth - e1 - e2 - e3;
    drawBorderedRow([
      { text: 'Job Title', width: e1 },
      { text: 'Company Name', width: e2 },
      { text: 'City, State', width: e3 },
      { text: 'Dates of Employment', width: e4 },
    ]);
    for (const exp of expList) {
      drawBorderedRow([
        { text: exp.jobTitle, width: e1, bold: true },
        { text: exp.companyName, width: e2 },
        { text: exp.cityState, width: e3 },
        { text: exp.datesOfEmployment, width: e4 },
      ]);
      const resp = (exp.responsibilities || []).filter((r) => safePdfStr(r));
      if (resp.length > 0) {
        drawBorderedRow([
          { text: 'Responsibilities/Achievements', width: e1 },
          { text: resp[0] || '-', width: e2 },
          { text: resp[1] || '-', width: e3 },
          { text: resp[2] || '-', width: e4 },
        ]);
      }
    }
    y += 6;
  }

  // Skills
  if (safePdfStr(cv.skills)) {
    drawSectionHeading('Skills');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(20, 20, 20);
    const skillLines = doc.splitTextToSize(safePdfStr(cv.skills), contentWidth) as string[];
    ensureSpace(skillLines.length * lineH + 4);
    skillLines.forEach((line) => {
      doc.text(line, marginX, y);
      y += lineH;
    });
    y += 5;
  }

  // Certifications
  const certList = cv.certifications.filter(
    (c) => safePdfStr(c.certificationName) || safePdfStr(c.issuingOrganization) || safePdfStr(c.date)
  );
  if (certList.length > 0) {
    drawSectionHeading('Certifications');
    const c1 = 68;
    const c2 = 62;
    const c3 = contentWidth - c1 - c2;
    drawBorderedRow([
      { text: 'Certification Name', width: c1 },
      { text: 'Issuing Organization', width: c2 },
      { text: 'Date', width: c3 },
    ]);
    for (const cert of certList) {
      drawBorderedRow([
        { text: cert.certificationName, width: c1 },
        { text: cert.issuingOrganization || '-', width: c2 },
        { text: cert.date || '-', width: c3 },
      ]);
    }
    y += 6;
  }

  // Projects
  const projList = cv.projects.filter(
    (p) => safePdfStr(p.projectTitle) || safePdfStr(p.description)
  );
  if (projList.length > 0) {
    drawSectionHeading('Projects');
    const p1 = 58;
    const p2 = contentWidth - p1;
    drawBorderedRow([
      { text: 'Project Title', width: p1 },
      { text: 'Description', width: p2 },
    ]);
    for (const proj of projList) {
      drawBorderedRow([
        { text: proj.projectTitle, width: p1, bold: true },
        { text: proj.description, width: p2 },
      ]);
    }
    y += 6;
  }

  // References
  if (safePdfStr(cv.referencesText)) {
    drawSectionHeading('References', false);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(20, 20, 20);
    const refLines = doc.splitTextToSize(safePdfStr(cv.referencesText), contentWidth) as string[];
    ensureSpace(refLines.length * lineH + 2);
    refLines.forEach((line) => {
      doc.text(line, marginX, y);
      y += lineH;
    });
  }

  // Signature block (if PNG signature is uploaded)
  if (signaturePngBytes && signaturePngBytes.length > 0) {
    ensureSpace(30);
    y += 8;
    const sigBoxW = 44;
    const sigBoxH = 16;
    const sigX = marginX + contentWidth - sigBoxW;

    try {
      const props = doc.getImageProperties(signaturePngBytes);
      const ratio = props.width > 0 && props.height > 0 ? props.width / props.height : 2.5;
      let drawW = sigBoxW;
      let drawH = drawW / ratio;
      if (drawH > sigBoxH) {
        drawH = sigBoxH;
        drawW = drawH * ratio;
      }
      const drawX = sigX + (sigBoxW - drawW) / 2;
      const drawY = y + (sigBoxH - drawH);
      doc.addImage(signaturePngBytes, 'PNG', drawX, drawY, drawW, drawH);
    } catch {
      // Fallback: skip image if corrupt PNG
    }

    y += sigBoxH + 1.5;
    doc.setDrawColor(120, 120, 120);
    doc.setLineWidth(0.25);
    doc.line(sigX, y, sigX + sigBoxW, y);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(40, 40, 40);
    doc.text(safePdfStr(cv.name) || 'Signature', sigX + sigBoxW / 2, y, { align: 'center' });
  }

  return doc;
}

/**
 * Generates a single combined PDF containing the formatted CV followed by
 * all uploaded supporting documents (PDFs and images, up to 4).
 */
export async function generateMergedCvAndDocumentsPdf(
  cvData: StaffCvData,
  documents: StaffDocument[],
  fetchBytes: (filePath: string) => Promise<ArrayBuffer>,
  signatureDoc?: StaffDocument | null
): Promise<Blob> {
  let signaturePngBytes: Uint8Array | null = null;
  if (signatureDoc) {
    try {
      const sigBuf = await fetchBytes(signatureDoc.filePath);
      signaturePngBytes = new Uint8Array(sigBuf);
    } catch {
      signaturePngBytes = null;
    }
  }

  const cvDoc = generateReferenceCvPdf(cvData, signaturePngBytes);
  const cvBytes = cvDoc.output('arraybuffer');

  const mergedPdf = await PDFDocument.load(cvBytes);
  const helvetica = await mergedPdf.embedFont(StandardFonts.HelveticaBold);

  const attached = documents.slice(0, 4);
  for (const docMeta of attached) {
    const bytes = await fetchBytes(docMeta.filePath);
    const mime = (docMeta.mimeType || '').toLowerCase();
    const lowerName = (docMeta.fileName || '').toLowerCase();

    if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
      const donorPdf = await PDFDocument.load(bytes);
      const copiedPages = await mergedPdf.copyPages(donorPdf, donorPdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
      continue;
    }

    if (
      mime === 'image/png' ||
      mime === 'image/jpeg' ||
      mime === 'image/jpg' ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg')
    ) {
      const page = mergedPdf.addPage([595.28, 841.89]); // A4 in points
      const { width, height } = page.getSize();
      const margin = 36;
      const headerLabel = `Attached Document: ${docMeta.fileName}`;
      page.drawText(headerLabel, {
        x: margin,
        y: height - 32,
        size: 11,
        font: helvetica,
        color: rgb(0.1, 0.14, 0.2),
      });

      const image =
        mime === 'image/png' || lowerName.endsWith('.png')
          ? await mergedPdf.embedPng(bytes)
          : await mergedPdf.embedJpg(bytes);

      const maxW = width - margin * 2;
      const maxH = height - 84;
      const scale = Math.min(maxW / image.width, maxH / image.height, 1);
      const drawW = image.width * scale;
      const drawH = image.height * scale;

      page.drawImage(image, {
        x: (width - drawW) / 2,
        y: height - 52 - drawH,
        width: drawW,
        height: drawH,
      });
      continue;
    }

    // Fallback summary page for non-PDF/non-image files (e.g. Word/Excel)
    const page = mergedPdf.addPage([595.28, 841.89]);
    const { height } = page.getSize();
    page.drawText(`Attached Document: ${docMeta.fileName}`, {
      x: 40,
      y: height - 60,
      size: 12,
      font: helvetica,
      color: rgb(0.1, 0.14, 0.2),
    });
    page.drawText(`File type (${docMeta.mimeType || 'unknown'}) cannot be embedded directly in PDF.`, {
      x: 40,
      y: height - 82,
      size: 10,
      font: helvetica,
      color: rgb(0.4, 0.45, 0.52),
    });
  }

  const finalBytes = await mergedPdf.save();
  return new Blob([finalBytes as unknown as BlobPart], { type: 'application/pdf' });
}

export function getMergedCvFileName(fullName: string): string {
  const safeName = (fullName || 'Employee').replace(/[\\/:*?"<>|]/g, '').trim();
  return `${safeName} - CV & Documents.pdf`;
}
