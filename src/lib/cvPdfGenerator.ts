/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { StaffCvData, StaffDocument, StaffProfile } from '../types';

export function buildDefaultCvData(staff: StaffProfile): StaffCvData {
  if (staff.cvData) {
    return {
      name: staff.cvData.name || staff.fullName || '',
      address: staff.cvData.address || '',
      cityStateZip: staff.cvData.cityStateZip || '',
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
    address: '',
    cityStateZip: '',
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
        cityState:
          staff.workLocation && !staff.workLocation.toLowerCase().includes('topclues')
            ? staff.workLocation
            : '',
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
    .replace(/\r\n/g, '\n')
    .replace(/₹/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/([a-zA-Z0-9.])\(/g, '$1 (')
    .replace(/[^\S\n]+/g, ' ')
    .trim();
}

/**
 * Wraps text strictly within maxWidthMm using the active jsPDF font/size,
 * including breaking ultra-long unbroken tokens so text never overflows or overlaps.
 */
function wrapTextStrict(doc: jsPDF, rawText: string, maxWidthMm: number): string[] {
  const cleaned = safePdfStr(rawText);
  if (!cleaned) return ['-'];

  const result: string[] = [];
  const paragraphs = cleaned.split('\n');

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) {
      result.push('');
      continue;
    }

    const words = trimmedPara.split(' ');
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (doc.getTextWidth(candidate) <= maxWidthMm) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          result.push(currentLine);
          currentLine = '';
        }
        if (doc.getTextWidth(word) <= maxWidthMm) {
          currentLine = word;
        } else {
          // Break overlong unbroken token character-by-character
          let chunk = '';
          for (const ch of word) {
            if (doc.getTextWidth(chunk + ch) <= maxWidthMm) {
              chunk += ch;
            } else {
              if (chunk) result.push(chunk);
              chunk = ch;
            }
          }
          currentLine = chunk;
        }
      }
    }

    if (currentLine) {
      result.push(currentLine);
    }
  }

  return result.length > 0 ? result : ['-'];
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

  const drawSectionHeading = (title: string, withGrayBar = true, minContentSpace = 12) => {
    ensureSpace(16 + minContentSpace);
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
    minHeight = 7.2
  ) => {
    const cellPadX = 2.5; // 2.5mm left + 2.5mm right = 5mm total horizontal padding
    doc.setFontSize(9.5);
    const wrappedPerCell = cells.map((cell) => {
      doc.setFont('helvetica', cell.bold ? 'bold' : 'normal');
      return wrapTextStrict(doc, cell.text, cell.width - cellPadX * 2);
    });
    const maxLines = Math.max(...wrappedPerCell.map((l) => l.length), 1);
    const rowHeight = Math.max(minHeight, maxLines * lineH + 3.6);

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
        if (line) {
          doc.text(line, x + cellPadX, y + 4.8 + lineIdx * lineH);
        }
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
  const labelW = 34;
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
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const objLines = wrapTextStrict(doc, cv.objective, contentWidth);
    drawSectionHeading('Objective', true, Math.min(objLines.length, 3) * lineH);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(20, 20, 20);
    objLines.forEach((line) => {
      ensureSpace(lineH + 1);
      if (line) doc.text(line, marginX, y);
      y += lineH;
    });
    y += 5;
  }

  // Education
  const eduList = cv.education.filter(
    (e) => safePdfStr(e.degreeTitle) || safePdfStr(e.institutionName) || safePdfStr(e.datesAttended)
  );
  if (eduList.length > 0) {
    drawSectionHeading('Education', true, 16);
    const c1 = 74;
    const c2 = 60;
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
    drawSectionHeading('Professional Experience', true, 16);
    const e1 = 44;
    const e2 = 42;
    const e3 = 40;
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
          { text: 'Responsibilities / Achievements', width: e1 },
          { text: resp[0] || '-', width: e2 },
          { text: resp[1] || '-', width: e3 },
          { text: resp[2] || '-', width: e4 },
        ]);
      }
    }
    y += 6;
  }

  // Skills (supports multi-line & "Category: details" formatting without orphaned heading)
  if (safePdfStr(cv.skills)) {
    const rawSkillLines = safePdfStr(cv.skills).split('\n');
    drawSectionHeading('Skills', true, 12);
    doc.setFontSize(10);
    doc.setTextColor(20, 20, 20);

    for (const rawLine of rawSkillLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        y += lineH * 0.6;
        continue;
      }

      const colonIdx = trimmed.indexOf(':');
      if (colonIdx > 0 && colonIdx <= 32) {
        const keyPart = `${trimmed.slice(0, colonIdx).trim()}: `;
        const valPart = trimmed
          .slice(colonIdx + 1)
          .trim()
          .replace(/,([^\s])/g, ', $1');
        doc.setFont('helvetica', 'bold');
        const keyW = Math.min(doc.getTextWidth(keyPart), contentWidth * 0.48);
        doc.setFont('helvetica', 'normal');
        const valLines = wrapTextStrict(doc, valPart || '-', contentWidth - keyW);

        ensureSpace(valLines.length * lineH + 1);
        doc.setFont('helvetica', 'bold');
        doc.text(keyPart, marginX, y);
        doc.setFont('helvetica', 'normal');
        valLines.forEach((vLine, idx) => {
          if (idx > 0) ensureSpace(lineH + 1);
          doc.text(vLine, idx === 0 ? marginX + keyW : marginX + keyW, y);
          y += lineH;
        });
      } else {
        const formatted = trimmed.replace(/,([^\s])/g, ', $1');
        doc.setFont('helvetica', 'normal');
        const lines = wrapTextStrict(doc, formatted, contentWidth);
        lines.forEach((l) => {
          ensureSpace(lineH + 1);
          doc.text(l, marginX, y);
          y += lineH;
        });
      }
    }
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
 * all uploaded supporting documents (PDFs and images, up to 6).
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

  const A4_PORTRAIT: [number, number] = [595.28, 841.89];
  const A4_LANDSCAPE: [number, number] = [841.89, 595.28];
  const attachMargin = 16;

  const attached = documents.slice(0, 6);
  for (const docMeta of attached) {
    const bytes = await fetchBytes(docMeta.filePath);
    const mime = (docMeta.mimeType || '').toLowerCase();
    const lowerName = (docMeta.fileName || '').toLowerCase();

    if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
      const donorPdf = await PDFDocument.load(bytes);
      for (const donorPage of donorPdf.getPages()) {
        const { width: rawW, height: rawH } = donorPage.getSize();
        const rot = ((donorPage.getRotation().angle % 360) + 360) % 360;
        const isQuarterTurn = rot === 90 || rot === 270;
        const visualW = isQuarterTurn ? rawH : rawW;
        const visualH = isQuarterTurn ? rawW : rawH;
        const isLandscape = visualW > visualH * 1.05;

        const page = mergedPdf.addPage(isLandscape ? A4_LANDSCAPE : A4_PORTRAIT);
        const { width: pageW, height: pageH } = page.getSize();

        const embedded = await mergedPdf.embedPage(donorPage);
        const maxW = pageW - attachMargin * 2;
        const maxH = pageH - attachMargin * 2;
        const scale = Math.min(maxW / visualW, maxH / visualH);
        const drawW = rawW * scale;
        const drawH = rawH * scale;

        if (rot === 0) {
          page.drawPage(embedded, {
            x: (pageW - drawW) / 2,
            y: (pageH - drawH) / 2,
            width: drawW,
            height: drawH,
          });
        } else {
          // Center rotated embedded page inside A4 bounds without clipping
          const boxW = visualW * scale;
          const boxH = visualH * scale;
          const cx = pageW / 2;
          const cy = pageH / 2;
          const rad = (rot * Math.PI) / 180;
          const offsetX = (drawW / 2) * Math.cos(rad) - (drawH / 2) * Math.sin(rad);
          const offsetY = (drawW / 2) * Math.sin(rad) + (drawH / 2) * Math.cos(rad);
          void boxW;
          void boxH;
          page.drawPage(embedded, {
            x: cx - offsetX,
            y: cy - offsetY,
            width: drawW,
            height: drawH,
            rotate: degrees(rot),
          });
        }
      }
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
      const image =
        mime === 'image/png' || lowerName.endsWith('.png')
          ? await mergedPdf.embedPng(bytes)
          : await mergedPdf.embedJpg(bytes);

      const isLandscape = image.width > image.height * 1.05;
      const page = mergedPdf.addPage(isLandscape ? A4_LANDSCAPE : A4_PORTRAIT);
      const { width: pageW, height: pageH } = page.getSize();

      const maxW = pageW - attachMargin * 2;
      const maxH = pageH - attachMargin * 2;
      const scale = Math.min(maxW / image.width, maxH / image.height);
      const drawW = image.width * scale;
      const drawH = image.height * scale;

      page.drawImage(image, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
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

export function getBulkResumesZipFileName(): string {
  return 'Topclues Staff Resumes & CVs.zip';
}

export interface BulkResumeItem {
  staff: StaffProfile;
  documents: StaffDocument[];
  signatureDoc?: StaffDocument | null;
}

/**
 * Generate a ZIP archive containing individual merged CV + signature + supporting document PDFs
 * for all provided staff profiles.
 */
export async function generateBulkResumesZip(
  items: BulkResumeItem[],
  fetchBytes: (filePath: string) => Promise<ArrayBuffer>,
  onProgress?: (done: number, total: number) => void
): Promise<Blob> {
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const cvData = buildDefaultCvData(item.staff);

    let pdfBlob: Blob;
    try {
      pdfBlob = await generateMergedCvAndDocumentsPdf(
        cvData,
        item.documents,
        fetchBytes,
        item.signatureDoc
      );
    } catch {
      // Fallback to CV + signature without attachments if any attachment fails to load/embed
      pdfBlob = await generateMergedCvAndDocumentsPdf(cvData, [], fetchBytes, item.signatureDoc);
    }

    const pdfBytes = await pdfBlob.arrayBuffer();
    const baseName = getMergedCvFileName(item.staff.fullName);
    let fileName = baseName;
    if (usedNames.has(fileName.toLowerCase())) {
      const code = (item.staff.employeeCode || item.staff.id).replace(/[\\/:*?"<>|]/g, '').trim();
      fileName = baseName.replace(/\.pdf$/i, ` (${code}).pdf`);
    }
    usedNames.add(fileName.toLowerCase());
    zip.file(fileName, pdfBytes);
    onProgress?.(i + 1, items.length);
  }

  return zip.generateAsync({ type: 'blob' });
}
