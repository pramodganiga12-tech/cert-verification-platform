import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFImage, PDFFont, PDFPage, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import {
  CertificateTemplateId,
  NormalizedTemplateConfig,
  TemplateCustomization,
  hexToRgb,
  resolveTemplateId,
  sanitizeTemplateCustomization,
} from './certificateTemplates.js';

export const A4_LANDSCAPE_WIDTH = 841.89;
export const A4_LANDSCAPE_HEIGHT = 595.28;
export const SAFE_MARGIN_X = 52;
export const SAFE_MARGIN_Y = 48;
export const OUTER_BORDER_MARGIN = 20;

// Locked system-controlled coordinates (identical across all 4 templates)
export const LOCKED_FOOTER_BOX = { x: SAFE_MARGIN_X, y: SAFE_MARGIN_Y, width: 596, height: 64 };
export const LOCKED_QR_CARD_BOX = { x: 674, y: SAFE_MARGIN_Y, width: 112, height: 106 };

export interface PdfBoundingBox {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  group: 'chrome' | 'content';
}

export interface StampPdfInput {
  pdfBuffer?: Buffer;
  templateId?: CertificateTemplateId | string;
  templateConfig?: TemplateCustomization | Record<string, unknown> | null;
  certificateNumber: string;
  canonicalHash: string;
  studentName: string;
  studentIdentifier?: string;
  programName: string;
  degree: string;
  grade?: string | null;
  institutionName: string;
  institutionCode?: string;
  issueDate: string;
  verificationUrl?: string;
  subtitle?: string;
  logoBuffer?: Buffer;
  sealBuffer?: Buffer;
  signatureBuffer?: Buffer;
  secondarySignatureBuffer?: Buffer;
  primarySignatoryName?: string;
  primarySignatoryTitle?: string;
  secondarySignatoryName?: string;
  secondarySignatoryTitle?: string;
}

export interface GeneratedPdfResult {
  buffer: Buffer;
  sha256: string;
  templateId: CertificateTemplateId;
  rejectedCustomizationFields: string[];
  width: number;
  height: number;
  pageCount: number;
  layoutBoxes: PdfBoundingBox[];
  embeddedFonts: string[];
  imagesEmbedded: number;
}

interface EmbeddedFontFamily {
  serif: PDFFont;
  serifBold: PDFFont;
  serifItalic: PDFFont;
  sans: PDFFont;
  sansBold: PDFFont;
  mono: PDFFont;
  monoBold: PDFFont;
}

const FONT_FILE_MAP = {
  serif: 'DejaVuSerif.ttf',
  serifBold: 'DejaVuSerif-Bold.ttf',
  serifItalic: 'DejaVuSerif-Italic.ttf',
  sans: 'DejaVuSans.ttf',
  sansBold: 'DejaVuSans-Bold.ttf',
  mono: 'DejaVuSansMono.ttf',
  monoBold: 'DejaVuSansMono-Bold.ttf',
} as const;

const cachedFontBytes = new Map<string, Uint8Array>();

function resolveFontDir(): string {
  const candidates = [
    path.resolve(__dirname, '../../node_modules/dejavu-fonts-ttf/ttf'),
    path.resolve(__dirname, '../../../node_modules/dejavu-fonts-ttf/ttf'),
    path.resolve(process.cwd(), 'node_modules/dejavu-fonts-ttf/ttf'),
    path.resolve(process.cwd(), 'backend/node_modules/dejavu-fonts-ttf/ttf'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, FONT_FILE_MAP.serif))) {
      return dir;
    }
  }
  throw new Error('Required embedded TrueType font directory (dejavu-fonts-ttf/ttf) not found');
}

function loadFontBytes(key: keyof typeof FONT_FILE_MAP): Uint8Array {
  const existing = cachedFontBytes.get(key);
  if (existing) return existing;
  const fontPath = path.join(resolveFontDir(), FONT_FILE_MAP[key]);
  const bytes = new Uint8Array(fs.readFileSync(fontPath));
  cachedFontBytes.set(key, bytes);
  return bytes;
}

async function embedFontFamily(pdfDoc: PDFDocument): Promise<EmbeddedFontFamily> {
  pdfDoc.registerFontkit(fontkit);
  const [serif, serifBold, serifItalic, sans, sansBold, mono, monoBold] = await Promise.all([
    pdfDoc.embedFont(loadFontBytes('serif'), { subset: true }),
    pdfDoc.embedFont(loadFontBytes('serifBold'), { subset: true }),
    pdfDoc.embedFont(loadFontBytes('serifItalic'), { subset: true }),
    pdfDoc.embedFont(loadFontBytes('sans'), { subset: true }),
    pdfDoc.embedFont(loadFontBytes('sansBold'), { subset: true }),
    pdfDoc.embedFont(loadFontBytes('mono'), { subset: true }),
    pdfDoc.embedFont(loadFontBytes('monoBold'), { subset: true }),
  ]);
  return { serif, serifBold, serifItalic, sans, sansBold, mono, monoBold };
}

function formatDegreeLabel(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'Academic Degree';
  if (/^[A-Z0-9_]+$/.test(trimmed)) {
    const minorWords = new Set(['of', 'in', 'and', 'with', 'for', 'the']);
    return trimmed
      .toLowerCase()
      .split('_')
      .map((part, idx) => {
        if (idx > 0 && minorWords.has(part)) return part;
        return part.charAt(0).toUpperCase() + part.slice(1);
      })
      .join(' ');
  }
  return trimmed;
}

function formatIssueDate(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return (raw || '').trim() || 'Date Unavailable';
  }
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function getDeterministicDate(raw: string): Date {
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed;
  }
  return new Date('2026-01-01T00:00:00.000Z');
}

function sanitizeText(text: string): string {
  return (text || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function fitFontSize(text: string, font: PDFFont, maxSize: number, minSize: number, maxWidth: number): number {
  let size = maxSize;
  while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) {
    size = Number((size - 0.5).toFixed(2));
  }
  return size;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number, maxLines: number): string[] {
  const clean = sanitizeText(text);
  if (!clean) return [''];
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) {
    return [clean];
  }

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else if (current) {
      lines.push(current);
      current = word;
    } else {
      let chunk = '';
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) {
          chunk += ch;
        } else {
          if (chunk) lines.push(chunk);
          chunk = ch;
        }
      }
      current = chunk;
    }
  }
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 3 && font.widthOfTextAtSize(`${last}...`, size) > maxWidth) {
      last = last.slice(0, -1);
    }
    kept[maxLines - 1] = `${last}...`;
    return kept;
  }

  return lines;
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  centerX: number,
  y: number,
  font: PDFFont,
  size: number,
  color: ReturnType<typeof rgb>
): number {
  const width = font.widthOfTextAtSize(text, size);
  page.drawText(text, {
    x: centerX - width / 2,
    y,
    size,
    font,
    color,
  });
  return width;
}

function isPng(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  );
}

function isJpeg(buffer: Buffer): boolean {
  return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

async function embedRasterImage(pdfDoc: PDFDocument, buffer: Buffer, label: string): Promise<PDFImage> {
  if (!buffer || buffer.length === 0) {
    throw new Error(`Invalid empty ${label} image buffer`);
  }
  if (isPng(buffer)) {
    return pdfDoc.embedPng(buffer);
  }
  if (isJpeg(buffer)) {
    return pdfDoc.embedJpg(buffer);
  }
  throw new Error(`Unsupported ${label} image format: expected PNG or JPEG`);
}

function drawImageContained(
  page: PDFPage,
  image: PDFImage,
  boxX: number,
  boxY: number,
  boxWidth: number,
  boxHeight: number
): void {
  const dims = image.scaleToFit(boxWidth, boxHeight);
  page.drawImage(image, {
    x: boxX + (boxWidth - dims.width) / 2,
    y: boxY + (boxHeight - dims.height) / 2,
    width: dims.width,
    height: dims.height,
  });
}

function drawCornerOrnament(
  page: PDFPage,
  x: number,
  y: number,
  sx: number,
  sy: number,
  primary: ReturnType<typeof rgb>,
  accent: ReturnType<typeof rgb>
): void {
  const len = 18;
  page.drawLine({ start: { x, y }, end: { x: x + sx * len, y }, thickness: 1.5, color: accent });
  page.drawLine({ start: { x, y }, end: { x, y: y + sy * len }, thickness: 1.5, color: accent });
  page.drawLine({
    start: { x: x + sx * 4, y: y + sy * 4 },
    end: { x: x + sx * 12, y: y + sy * 4 },
    thickness: 0.7,
    color: primary,
  });
  page.drawLine({
    start: { x: x + sx * 4, y: y + sy * 4 },
    end: { x: x + sx * 4, y: y + sy * 12 },
    thickness: 0.7,
    color: primary,
  });
  page.drawCircle({ x: x + sx * 7, y: y + sy * 7, size: 1.6, color: accent });
}

function drawVectorCrest(
  page: PDFPage,
  cx: number,
  cy: number,
  radius: number,
  primary: ReturnType<typeof rgb>,
  accent: ReturnType<typeof rgb>
): void {
  page.drawCircle({ x: cx, y: cy, size: radius, color: rgb(0.96, 0.94, 0.88), borderColor: accent, borderWidth: 1.5 });
  page.drawCircle({ x: cx, y: cy, size: radius - 4, color: primary, borderColor: accent, borderWidth: 0.8 });

  const s = radius * 0.42;
  page.drawRectangle({
    x: cx - s,
    y: cy - s * 0.65,
    width: s * 2,
    height: s * 1.15,
    borderColor: accent,
    borderWidth: 1.1,
  });
  page.drawLine({
    start: { x: cx, y: cy - s * 0.65 },
    end: { x: cx, y: cy + s * 0.5 },
    thickness: 1,
    color: accent,
  });
  page.drawLine({ start: { x: cx, y: cy + s * 1.15 }, end: { x: cx + s * 0.9, y: cy + s * 0.8 }, thickness: 1.1, color: accent });
  page.drawLine({ start: { x: cx + s * 0.9, y: cy + s * 0.8 }, end: { x: cx, y: cy + s * 0.55 }, thickness: 1.1, color: accent });
  page.drawLine({ start: { x: cx, y: cy + s * 0.55 }, end: { x: cx - s * 0.9, y: cy + s * 0.8 }, thickness: 1.1, color: accent });
  page.drawLine({ start: { x: cx - s * 0.9, y: cy + s * 0.8 }, end: { x: cx, y: cy + s * 1.15 }, thickness: 1.1, color: accent });
}

function drawVectorSeal(
  page: PDFPage,
  cx: number,
  cy: number,
  radius: number,
  fonts: EmbeddedFontFamily,
  code: string,
  primary: ReturnType<typeof rgb>,
  accent: ReturnType<typeof rgb>,
  variant: 'classic' | 'modern' | 'digital'
): void {
  const displayCode = sanitizeText(code || 'SEAL').toUpperCase().slice(0, 10);

  if (variant === 'classic') {
    const spokes = 24;
    for (let i = 0; i < spokes; i++) {
      const angle = (i * 2 * Math.PI) / spokes;
      page.drawCircle({
        x: cx + Math.cos(angle) * (radius - 1),
        y: cy + Math.sin(angle) * (radius - 1),
        size: 2.2,
        color: accent,
      });
    }
    page.drawCircle({ x: cx, y: cy, size: radius - 2, color: rgb(0.985, 0.96, 0.88), borderColor: accent, borderWidth: 1.2 });
    page.drawCircle({ x: cx, y: cy, size: radius - 7, borderColor: accent, borderWidth: 0.9 });
    page.drawCircle({ x: cx, y: cy, size: radius - 10, borderColor: primary, borderWidth: 0.5 });
    drawCenteredText(page, 'OFFICIAL', cx, cy + 9, fonts.sansBold, 6.2, accent);
    const codeSize = fitFontSize(displayCode, fonts.serifBold, 8.5, 5.5, (radius - 12) * 1.85);
    drawCenteredText(page, displayCode, cx, cy - 2, fonts.serifBold, codeSize, primary);
    drawCenteredText(page, 'SEAL', cx, cy - 12, fonts.sansBold, 6.2, accent);
    return;
  }

  if (variant === 'modern') {
    page.drawCircle({ x: cx, y: cy, size: radius - 1, color: rgb(0.95, 0.98, 0.98), borderColor: primary, borderWidth: 1.8 });
    page.drawCircle({ x: cx, y: cy, size: radius - 7, borderColor: accent, borderWidth: 1.1 });
    drawCenteredText(page, 'VERIFIED', cx, cy + 9, fonts.sansBold, 6, accent);
    const codeSize = fitFontSize(displayCode, fonts.sansBold, 8.5, 5.5, (radius - 11) * 1.85);
    drawCenteredText(page, displayCode, cx, cy - 2, fonts.sansBold, codeSize, primary);
    drawCenteredText(page, 'AUTHORITY', cx, cy - 12, fonts.sans, 5.3, primary);
    return;
  }

  // Digital variant: crisp octagonal-inspired double badge
  page.drawCircle({ x: cx, y: cy, size: radius - 1, color: primary, borderColor: accent, borderWidth: 1.8 });
  page.drawCircle({ x: cx, y: cy, size: radius - 6, borderColor: rgb(0.8, 0.92, 1), borderWidth: 0.7 });
  drawCenteredText(page, 'CERTTRUST', cx, cy + 10, fonts.monoBold, 5.3, rgb(0.49, 0.85, 1));
  const codeSize = fitFontSize(displayCode, fonts.monoBold, 8.5, 5.5, (radius - 11) * 1.85);
  drawCenteredText(page, displayCode, cx, cy - 1, fonts.monoBold, codeSize, rgb(1, 1, 1));
  drawCenteredText(page, 'EVM SEAL', cx, cy - 12, fonts.mono, 5.3, rgb(0.75, 0.88, 0.98));
}

function drawBorderChrome(
  page: PDFPage,
  width: number,
  height: number,
  borderStyle: 'double' | 'modern' | 'minimal',
  primary: ReturnType<typeof rgb>,
  accent: ReturnType<typeof rgb>
): void {
  if (borderStyle === 'double') {
    page.drawRectangle({
      x: OUTER_BORDER_MARGIN,
      y: OUTER_BORDER_MARGIN,
      width: width - OUTER_BORDER_MARGIN * 2,
      height: height - OUTER_BORDER_MARGIN * 2,
      borderColor: primary,
      borderWidth: 3,
    });
    page.drawRectangle({
      x: OUTER_BORDER_MARGIN + 7,
      y: OUTER_BORDER_MARGIN + 7,
      width: width - (OUTER_BORDER_MARGIN + 7) * 2,
      height: height - (OUTER_BORDER_MARGIN + 7) * 2,
      borderColor: accent,
      borderWidth: 1.4,
    });
    page.drawRectangle({
      x: OUTER_BORDER_MARGIN + 12,
      y: OUTER_BORDER_MARGIN + 12,
      width: width - (OUTER_BORDER_MARGIN + 12) * 2,
      height: height - (OUTER_BORDER_MARGIN + 12) * 2,
      borderColor: primary,
      borderWidth: 0.6,
    });
    drawCornerOrnament(page, OUTER_BORDER_MARGIN + 16, height - OUTER_BORDER_MARGIN - 16, 1, -1, primary, accent);
    drawCornerOrnament(page, width - OUTER_BORDER_MARGIN - 16, height - OUTER_BORDER_MARGIN - 16, -1, -1, primary, accent);
    drawCornerOrnament(page, OUTER_BORDER_MARGIN + 16, OUTER_BORDER_MARGIN + 16, 1, 1, primary, accent);
    drawCornerOrnament(page, width - OUTER_BORDER_MARGIN - 16, OUTER_BORDER_MARGIN + 16, -1, 1, primary, accent);
    return;
  }

  if (borderStyle === 'modern') {
    // Crisp architectural outer frame + top/bottom edge bands + left spine accent
    page.drawRectangle({ x: 0, y: 0, width: 22, height, color: primary });
    page.drawRectangle({ x: 22, y: 0, width: 4, height, color: accent });
    page.drawRectangle({ x: 26, y: height - 8, width: width - 26, height: 8, color: accent });
    page.drawRectangle({ x: 26, y: 0, width: width - 26, height: 6, color: primary });
    page.drawRectangle({
      x: 34,
      y: 26,
      width: width - 58,
      height: height - 52,
      borderColor: rgb(0.82, 0.86, 0.90),
      borderWidth: 0.8,
    });
    return;
  }

  // Minimal clean hairline frame
  page.drawRectangle({
    x: 24,
    y: 24,
    width: width - 48,
    height: height - 48,
    borderColor: primary,
    borderWidth: 1.2,
  });
  page.drawRectangle({
    x: 30,
    y: 30,
    width: width - 60,
    height: height - 60,
    borderColor: accent,
    borderWidth: 0.5,
  });
}

function drawLockedSignaturesAndSeal(params: {
  page: PDFPage;
  fonts: EmbeddedFontFamily;
  config: NormalizedTemplateConfig;
  institutionCode?: string;
  primary: ReturnType<typeof rgb>;
  accent: ReturnType<typeof rgb>;
  sealVariant: 'classic' | 'modern' | 'digital';
  sigImg1?: PDFImage;
  sigImg2?: PDFImage;
  sealImg?: PDFImage;
  layoutBoxes: PdfBoundingBox[];
}): void {
  const { page, fonts, config, institutionCode, primary, accent, sealVariant, sigImg1, sigImg2, sealImg, layoutBoxes } = params;
  const slate = rgb(0.38, 0.43, 0.52);

  const leftSig = { x: 64, width: 180, labelTop: 150, lineY: 164 };
  const rightSig = { x: 456, width: 180, labelTop: 150, lineY: 164 };

  if (sigImg1) {
    drawImageContained(page, sigImg1, leftSig.x + 20, leftSig.lineY + 4, leftSig.width - 40, 38);
  }
  page.drawLine({
    start: { x: leftSig.x, y: leftSig.lineY },
    end: { x: leftSig.x + leftSig.width, y: leftSig.lineY },
    thickness: 0.9,
    color: primary,
  });
  drawCenteredText(page, config.primarySignatoryName, leftSig.x + leftSig.width / 2, leftSig.labelTop, fonts.sansBold, 8.5, primary);
  drawCenteredText(page, config.primarySignatoryTitle, leftSig.x + leftSig.width / 2, leftSig.labelTop - 12, fonts.sans, 7.5, slate);
  layoutBoxes.push({ name: 'primary_signature', x: leftSig.x, y: 132, width: leftSig.width, height: 76, group: 'content' });

  const sealCx = 350;
  const sealCy = 169;
  const sealRadius = 35;
  if (sealImg) {
    drawImageContained(page, sealImg, sealCx - sealRadius, sealCy - sealRadius, sealRadius * 2, sealRadius * 2);
  } else {
    drawVectorSeal(page, sealCx, sealCy, sealRadius, fonts, institutionCode || 'VERIFIED', primary, accent, sealVariant);
  }
  layoutBoxes.push({
    name: 'seal',
    x: sealCx - sealRadius,
    y: sealCy - sealRadius,
    width: sealRadius * 2,
    height: sealRadius * 2,
    group: 'content',
  });

  if (sigImg2) {
    drawImageContained(page, sigImg2, rightSig.x + 20, rightSig.lineY + 4, rightSig.width - 40, 38);
  }
  page.drawLine({
    start: { x: rightSig.x, y: rightSig.lineY },
    end: { x: rightSig.x + rightSig.width, y: rightSig.lineY },
    thickness: 0.9,
    color: primary,
  });
  drawCenteredText(page, config.secondarySignatoryName, rightSig.x + rightSig.width / 2, rightSig.labelTop, fonts.sansBold, 8.5, primary);
  drawCenteredText(page, config.secondarySignatoryTitle, rightSig.x + rightSig.width / 2, rightSig.labelTop - 12, fonts.sans, 7.5, slate);
  layoutBoxes.push({ name: 'secondary_signature', x: rightSig.x, y: 132, width: rightSig.width, height: 76, group: 'content' });
}

function drawLockedVerificationRegion(params: {
  page: PDFPage;
  fonts: EmbeddedFontFamily;
  certificateNumber: string;
  canonicalHash: string;
  issueDate: string;
  verifyUrl: string;
  footerNote: string;
  qrImage: PDFImage;
  primary: ReturnType<typeof rgb>;
  accent: ReturnType<typeof rgb>;
  darkFooter: boolean;
  layoutBoxes: PdfBoundingBox[];
}): void {
  const { page, fonts, certificateNumber, canonicalHash, issueDate, verifyUrl, footerNote, qrImage, primary, accent, darkFooter, layoutBoxes } = params;
  const f = LOCKED_FOOTER_BOX;
  const q = LOCKED_QR_CARD_BOX;

  page.drawRectangle({
    x: f.x,
    y: f.y,
    width: f.width,
    height: f.height,
    color: darkFooter ? primary : rgb(0.965, 0.972, 0.985),
    borderColor: accent,
    borderWidth: 0.9,
  });
  page.drawRectangle({
    x: f.x,
    y: f.y,
    width: 4,
    height: f.height,
    color: darkFooter ? accent : primary,
  });

  const labelColor = darkFooter ? rgb(0.95, 0.97, 1) : primary;
  const textColor = darkFooter ? rgb(0.80, 0.87, 0.96) : rgb(0.24, 0.29, 0.37);
  const urlColor = darkFooter ? rgb(0.49, 0.85, 1) : rgb(0.08, 0.32, 0.64);
  const noteColor = darkFooter ? rgb(0.89, 0.76, 0.43) : accent;

  const certLine = `CERT NO: ${sanitizeText(certificateNumber)}`;
  page.drawText(certLine, {
    x: f.x + 12,
    y: f.y + 49,
    size: fitFontSize(certLine, fonts.monoBold, 7.5, 5.5, 340),
    font: fonts.monoBold,
    color: labelColor,
  });

  const dateLabel = `ISSUED: ${formatIssueDate(issueDate)}`;
  const dateWidth = fonts.monoBold.widthOfTextAtSize(dateLabel, 7.5);
  page.drawText(dateLabel, {
    x: f.x + f.width - dateWidth - 10,
    y: f.y + 49,
    size: 7.5,
    font: fonts.monoBold,
    color: textColor,
  });

  const hashLine = `SHA-256: ${sanitizeText(canonicalHash)}`;
  page.drawText(hashLine, {
    x: f.x + 12,
    y: f.y + 35,
    size: fitFontSize(hashLine, fonts.mono, 7, 5.3, f.width - 22),
    font: fonts.mono,
    color: textColor,
  });

  const urlDisplay = wrapText(`VERIFY AT: ${sanitizeText(verifyUrl)}`, fonts.mono, 6.3, f.width - 22, 1)[0];
  page.drawText(urlDisplay, {
    x: f.x + 12,
    y: f.y + 22,
    size: 6.3,
    font: fonts.mono,
    color: urlColor,
  });

  page.drawText(wrapText(footerNote, fonts.sansBold, 6, f.width - 22, 1)[0], {
    x: f.x + 12,
    y: f.y + 9,
    size: 6,
    font: fonts.sansBold,
    color: noteColor,
  });

  layoutBoxes.push({ name: 'footer_strip', ...f, group: 'content' });

  // Dedicated locked high-contrast white QR Card (always dark-on-white for reliable scanning)
  page.drawRectangle({
    x: q.x,
    y: q.y,
    width: q.width,
    height: q.height,
    color: rgb(1, 1, 1),
    borderColor: primary,
    borderWidth: 1.1,
  });
  page.drawRectangle({
    x: q.x,
    y: q.y + q.height - 3,
    width: q.width,
    height: 3,
    color: accent,
  });
  page.drawImage(qrImage, {
    x: q.x + 15,
    y: q.y + 18,
    width: 82,
    height: 82,
  });
  drawCenteredText(page, 'SCAN TO VERIFY', q.x + q.width / 2, q.y + 7, fonts.monoBold, 6.5, primary);

  layoutBoxes.push({ name: 'qr_card', ...q, group: 'content' });
}

function validateExistingPdfBuffer(buffer: Buffer): void {
  if (!buffer || buffer.length < 16) {
    throw new Error('Invalid PDF buffer: file is empty or too short');
  }
  const header = buffer.subarray(0, 8).toString('latin1');
  if (!header.includes('%PDF-')) {
    throw new Error('Invalid PDF buffer: missing %PDF- header signature');
  }
}

function getArtifactStorageDir(): string {
  const dir = path.resolve(__dirname, '../../../database/pdf_artifacts');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export class PdfStamperService {
  /**
   * Persist finalized PDF bytes for deterministic preview and download parity.
   */
  static savePdfArtifact(certificateId: string, pdfBuffer: Buffer): { path: string; sha256: string } {
    const safeId = certificateId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) {
      throw new Error('Invalid certificate ID for PDF artifact storage');
    }
    const artifactPath = path.join(getArtifactStorageDir(), `${safeId}.pdf`);
    fs.writeFileSync(artifactPath, pdfBuffer);
    const sha256 = crypto.createHash('sha256').update(pdfBuffer).digest('hex');
    return { path: artifactPath, sha256 };
  }

  /**
   * Retrieve persisted PDF bytes if available.
   */
  static getPdfArtifact(certificateId: string): { buffer: Buffer; sha256: string; path: string } | null {
    const safeId = certificateId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safeId) return null;
    const artifactPath = path.join(getArtifactStorageDir(), `${safeId}.pdf`);
    if (!fs.existsSync(artifactPath)) {
      return null;
    }
    const buffer = fs.readFileSync(artifactPath);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return { buffer, sha256, path: artifactPath };
  }

  /**
   * Generate a print-ready A4 landscape academic certificate PDF using one of 4 templates
   * (or stamp an existing PDF) with embedded fonts, logo, signatures, seal, and locked QR/footer.
   */
  static async generateCertificatePdfWithLayout(input: StampPdfInput): Promise<GeneratedPdfResult> {
    if (!input.certificateNumber || !input.canonicalHash || !input.studentName || !input.institutionName) {
      throw new Error('Certificate number, canonical hash, student name, and institution name are required');
    }

    const templateId = resolveTemplateId(input.templateId);
    const mergedRawConfig: Record<string, unknown> = {
      ...(input.templateConfig && typeof input.templateConfig === 'object' ? input.templateConfig : {}),
      ...(input.subtitle ? { subtitle: input.subtitle } : {}),
      ...(input.primarySignatoryName ? { primarySignatoryName: input.primarySignatoryName } : {}),
      ...(input.primarySignatoryTitle ? { primarySignatoryTitle: input.primarySignatoryTitle } : {}),
      ...(input.secondarySignatoryName ? { secondarySignatoryName: input.secondarySignatoryName } : {}),
      ...(input.secondarySignatoryTitle ? { secondarySignatoryTitle: input.secondarySignatoryTitle } : {}),
    };

    const { config, rejectedFields } = sanitizeTemplateCustomization(templateId, mergedRawConfig);

    const verifyUrl = input.verificationUrl || `http://localhost:3000/verify?hash=${input.canonicalHash}`;
    const qrPngBuffer = await QRCode.toBuffer(verifyUrl, {
      type: 'png',
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: { dark: '#0f172a', light: '#ffffff' },
    });

    const isExistingPdf = Boolean(input.pdfBuffer && input.pdfBuffer.length > 0);
    let pdfDoc: PDFDocument;
    if (isExistingPdf) {
      validateExistingPdfBuffer(input.pdfBuffer!);
      try {
        pdfDoc = await PDFDocument.load(input.pdfBuffer!, { updateMetadata: false });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Corrupted or unreadable PDF input: ${message}`);
      }
      if (pdfDoc.getPageCount() === 0) {
        throw new Error('Invalid PDF input: document contains no pages');
      }
    } else {
      pdfDoc = await PDFDocument.create();
    }

    const fonts = await embedFontFamily(pdfDoc);
    const qrImage = await pdfDoc.embedPng(qrPngBuffer);
    let imagesEmbedded = 1;
    const layoutBoxes: PdfBoundingBox[] = [];

    let logoImg: PDFImage | undefined;
    let sealImg: PDFImage | undefined;
    let sigImg1: PDFImage | undefined;
    let sigImg2: PDFImage | undefined;

    if (!isExistingPdf) {
      if (input.logoBuffer) {
        logoImg = await embedRasterImage(pdfDoc, input.logoBuffer, 'logo');
        imagesEmbedded++;
      }
      if (input.sealBuffer) {
        sealImg = await embedRasterImage(pdfDoc, input.sealBuffer, 'seal');
        imagesEmbedded++;
      }
      if (input.signatureBuffer) {
        sigImg1 = await embedRasterImage(pdfDoc, input.signatureBuffer, 'signature');
        imagesEmbedded++;
      }
      if (input.secondarySignatureBuffer) {
        sigImg2 = await embedRasterImage(pdfDoc, input.secondarySignatureBuffer, 'secondary signature');
        imagesEmbedded++;
      }
    }

    const primary = hexToRgb(config.primaryColor);
    const accent = hexToRgb(config.accentColor);
    const bgTint = hexToRgb(config.backgroundTint);
    const slate = rgb(0.24, 0.29, 0.37);
    const muted = rgb(0.42, 0.47, 0.55);

    let firstPage: PDFPage;

    if (!isExistingPdf) {
      firstPage = pdfDoc.addPage([A4_LANDSCAPE_WIDTH, A4_LANDSCAPE_HEIGHT]);
      const width = A4_LANDSCAPE_WIDTH;
      const height = A4_LANDSCAPE_HEIGHT;
      const cx = width / 2;

      firstPage.drawRectangle({ x: 0, y: 0, width, height, color: bgTint });

      const instText = sanitizeText(input.institutionName).toUpperCase();
      const studentDisplay = sanitizeText(input.studentName);
      const degreeLabel = formatDegreeLabel(input.degree);

      if (templateId === 'modern_professional') {
        drawBorderChrome(firstPage, width, height, 'modern', primary, accent);

        // Clean left-aligned masthead with emblem
        const logoBox = { x: 52, y: 472, width: 56, height: 56 };
        if (logoImg) {
          drawImageContained(firstPage, logoImg, logoBox.x, logoBox.y, logoBox.width, logoBox.height);
        } else {
          drawVectorCrest(firstPage, logoBox.x + 28, logoBox.y + 28, 24, primary, accent);
        }
        const instSize = fitFontSize(instText, fonts.sansBold, 17, 11, 560);
        firstPage.drawText(instText, { x: 124, y: 506, size: instSize, font: fonts.sansBold, color: primary });
        firstPage.drawText(config.subtitle.toUpperCase(), {
          x: 124,
          y: 488,
          size: fitFontSize(config.subtitle.toUpperCase(), fonts.sansBold, 8.5, 6.5, 520),
          font: fonts.sansBold,
          color: accent,
        });
        firstPage.drawLine({ start: { x: 52, y: 454 }, end: { x: 786, y: 454 }, thickness: 1.2, color: accent });
        layoutBoxes.push({ name: 'header', x: SAFE_MARGIN_X, y: 452, width: 734, height: 80, group: 'content' });

        // Title
        firstPage.drawText(config.headerTitle.toUpperCase(), {
          x: SAFE_MARGIN_X,
          y: 416,
          size: fitFontSize(config.headerTitle.toUpperCase(), fonts.sansBold, 22, 13, 660),
          font: fonts.sansBold,
          color: primary,
        });
        firstPage.drawText('AWARDED TO', { x: SAFE_MARGIN_X, y: 394, size: 8.5, font: fonts.sansBold, color: muted });
        layoutBoxes.push({ name: 'title', x: SAFE_MARGIN_X, y: 388, width: 680, height: 48, group: 'content' });

        // Recipient
        const stuSize = fitFontSize(studentDisplay, fonts.sansBold, 29, 14, 700);
        firstPage.drawText(studentDisplay, { x: SAFE_MARGIN_X, y: 350, size: stuSize, font: fonts.sansBold, color: primary });
        firstPage.drawRectangle({ x: SAFE_MARGIN_X, y: 338, width: 220, height: 3, color: accent });
        if (input.studentIdentifier) {
          firstPage.drawText(`STUDENT ID: ${sanitizeText(input.studentIdentifier)}`, {
            x: SAFE_MARGIN_X,
            y: 322,
            size: 8.5,
            font: fonts.mono,
            color: muted,
          });
        }
        layoutBoxes.push({ name: 'recipient', x: SAFE_MARGIN_X, y: 318, width: 720, height: 58, group: 'content' });

        // Qualification card band
        firstPage.drawRectangle({
          x: SAFE_MARGIN_X,
          y: 230,
          width: 734,
          height: 76,
          color: rgb(0.945, 0.975, 0.975),
          borderColor: rgb(0.76, 0.87, 0.87),
          borderWidth: 0.9,
        });
        firstPage.drawRectangle({ x: SAFE_MARGIN_X, y: 230, width: 5, height: 76, color: accent });
        firstPage.drawText('QUALIFICATION CONFERRED', { x: 70, y: 290, size: 7.5, font: fonts.sansBold, color: accent });
        firstPage.drawText(degreeLabel, {
          x: 70,
          y: 270,
          size: fitFontSize(degreeLabel, fonts.sansBold, 17, 11, 690),
          font: fonts.sansBold,
          color: primary,
        });
        const progLines = wrapText(input.programName, fonts.sans, 11, 690, 2);
        let py = 253;
        for (const line of progLines) {
          firstPage.drawText(line, { x: 70, y: py, size: 11, font: fonts.sans, color: slate });
          py -= 13;
        }
        if (input.grade && sanitizeText(input.grade)) {
          firstPage.drawText(`Standing: ${formatDegreeLabel(input.grade)}`, {
            x: 70,
            y: 234,
            size: 8.5,
            font: fonts.sansBold,
            color: primary,
          });
        }
        layoutBoxes.push({ name: 'body', x: SAFE_MARGIN_X, y: 228, width: 734, height: 80, group: 'content' });

        drawLockedSignaturesAndSeal({
          page: firstPage,
          fonts,
          config,
          institutionCode: input.institutionCode,
          primary,
          accent,
          sealVariant: 'modern',
          sigImg1,
          sigImg2,
          sealImg,
          layoutBoxes,
        });

        drawLockedVerificationRegion({
          page: firstPage,
          fonts,
          certificateNumber: input.certificateNumber,
          canonicalHash: input.canonicalHash,
          issueDate: input.issueDate,
          verifyUrl,
          footerNote: config.footerNote,
          qrImage,
          primary,
          accent,
          darkFooter: false,
          layoutBoxes,
        });
      } else if (templateId === 'digital_credential') {
        // Dark obsidian-navy masthead banner (high contrast, crisp print-ready platinum body)
        firstPage.drawRectangle({ x: 0, y: 468, width, height: height - 468, color: primary });
        // Subtle geometric grid lines on masthead
        for (let gx = 60; gx < width; gx += 60) {
          firstPage.drawLine({
            start: { x: gx, y: 468 },
            end: { x: gx, y: height },
            thickness: 0.35,
            color: rgb(0.22, 0.52, 0.78),
            opacity: 0.25,
          });
        }
        firstPage.drawRectangle({ x: 0, y: 464, width, height: 4, color: accent });
        firstPage.drawRectangle({
          x: OUTER_BORDER_MARGIN,
          y: OUTER_BORDER_MARGIN,
          width: width - OUTER_BORDER_MARGIN * 2,
          height: height - OUTER_BORDER_MARGIN * 2,
          borderColor: accent,
          borderWidth: 1,
          borderOpacity: 0.55,
        });

        const logoBox = { x: 52, y: 488, width: 56, height: 56 };
        if (logoImg) {
          drawImageContained(firstPage, logoImg, logoBox.x, logoBox.y, logoBox.width, logoBox.height);
        } else {
          drawVectorCrest(firstPage, logoBox.x + 28, logoBox.y + 28, 24, primary, accent);
        }

        const instSize = fitFontSize(instText, fonts.sansBold, 16, 10.5, 510);
        firstPage.drawText(instText, { x: 122, y: 522, size: instSize, font: fonts.sansBold, color: rgb(1, 1, 1) });
        firstPage.drawText(config.subtitle.toUpperCase(), {
          x: 122,
          y: 502,
          size: fitFontSize(config.subtitle.toUpperCase(), fonts.mono, 8, 6.2, 500),
          font: fonts.mono,
          color: rgb(0.49, 0.85, 1),
        });

        // Right badge inside dark masthead
        firstPage.drawRectangle({
          x: 642,
          y: 500,
          width: 144,
          height: 30,
          color: rgb(0.03, 0.22, 0.36),
          borderColor: accent,
          borderWidth: 1,
        });
        drawCenteredText(firstPage, 'EVM VERIFIED CREDENTIAL', 714, 512, fonts.monoBold, 7, rgb(0.7, 0.92, 1));
        layoutBoxes.push({ name: 'header', x: SAFE_MARGIN_X, y: 478, width: 734, height: 74, group: 'content' });

        // Title strip
        firstPage.drawText(config.headerTitle.toUpperCase(), {
          x: SAFE_MARGIN_X,
          y: 428,
          size: fitFontSize(config.headerTitle.toUpperCase(), fonts.monoBold, 16, 11, 660),
          font: fonts.monoBold,
          color: accent,
        });
        firstPage.drawText('CREDENTIAL HOLDER', { x: SAFE_MARGIN_X, y: 406, size: 7.5, font: fonts.monoBold, color: muted });
        layoutBoxes.push({ name: 'title', x: SAFE_MARGIN_X, y: 402, width: 660, height: 42, group: 'content' });

        // Recipient display
        const stuSize = fitFontSize(studentDisplay, fonts.sansBold, 30, 14, 700);
        firstPage.drawText(studentDisplay, { x: SAFE_MARGIN_X, y: 364, size: stuSize, font: fonts.sansBold, color: primary });
        if (input.studentIdentifier) {
          firstPage.drawText(`HOLDER ID: ${sanitizeText(input.studentIdentifier)}`, {
            x: SAFE_MARGIN_X,
            y: 344,
            size: 8.5,
            font: fonts.monoBold,
            color: accent,
          });
        }
        firstPage.drawLine({ start: { x: SAFE_MARGIN_X, y: 332 }, end: { x: 786, y: 332 }, thickness: 0.9, color: rgb(0.78, 0.84, 0.90) });
        layoutBoxes.push({ name: 'recipient', x: SAFE_MARGIN_X, y: 328, width: 734, height: 64, group: 'content' });

        // Structured 2-column digital credential tiles
        const tileY = 236;
        const tileH = 82;
        firstPage.drawRectangle({
          x: SAFE_MARGIN_X,
          y: tileY,
          width: 470,
          height: tileH,
          color: rgb(1, 1, 1),
          borderColor: rgb(0.78, 0.84, 0.90),
          borderWidth: 0.9,
        });
        firstPage.drawText('DEGREE & ACADEMIC PROGRAM', { x: 66, y: tileY + 64, size: 7.2, font: fonts.monoBold, color: accent });
        firstPage.drawText(degreeLabel, {
          x: 66,
          y: tileY + 44,
          size: fitFontSize(degreeLabel, fonts.sansBold, 15, 10.5, 444),
          font: fonts.sansBold,
          color: primary,
        });
        const pLines = wrapText(input.programName, fonts.sans, 10.5, 444, 2);
        let tilePy = tileY + 27;
        for (const line of pLines) {
          firstPage.drawText(line, { x: 66, y: tilePy, size: 10.5, font: fonts.sans, color: slate });
          tilePy -= 12.5;
        }

        firstPage.drawRectangle({
          x: 540,
          y: tileY,
          width: 246,
          height: tileH,
          color: rgb(1, 1, 1),
          borderColor: rgb(0.78, 0.84, 0.90),
          borderWidth: 0.9,
        });
        firstPage.drawText('DISTINCTION & ISSUANCE', { x: 554, y: tileY + 64, size: 7.2, font: fonts.monoBold, color: accent });
        const standingText = input.grade && sanitizeText(input.grade) ? formatDegreeLabel(input.grade) : 'Completed in Good Standing';
        firstPage.drawText(wrapText(standingText, fonts.sansBold, 10.5, 218, 2)[0], {
          x: 554,
          y: tileY + 44,
          size: 10.5,
          font: fonts.sansBold,
          color: primary,
        });
        firstPage.drawText(`Issued: ${formatIssueDate(input.issueDate)}`, {
          x: 554,
          y: tileY + 26,
          size: 9,
          font: fonts.mono,
          color: slate,
        });
        firstPage.drawText(`Code: ${sanitizeText(input.institutionCode || 'VERIFIED')}`, {
          x: 554,
          y: tileY + 11,
          size: 8,
          font: fonts.monoBold,
          color: muted,
        });
        layoutBoxes.push({ name: 'body', x: SAFE_MARGIN_X, y: tileY, width: 734, height: tileH, group: 'content' });

        drawLockedSignaturesAndSeal({
          page: firstPage,
          fonts,
          config,
          institutionCode: input.institutionCode,
          primary,
          accent,
          sealVariant: 'digital',
          sigImg1,
          sigImg2,
          sealImg,
          layoutBoxes,
        });

        drawLockedVerificationRegion({
          page: firstPage,
          fonts,
          certificateNumber: input.certificateNumber,
          canonicalHash: input.canonicalHash,
          issueDate: input.issueDate,
          verifyUrl,
          footerNote: config.footerNote,
          qrImage,
          primary,
          accent,
          darkFooter: true,
          layoutBoxes,
        });
      } else {
        // 'traditional_academic' and 'institution_customizable' share formal centered composition with template styling
        drawBorderChrome(firstPage, width, height, config.borderStyle, primary, accent);

        // Faint center medallion watermark
        firstPage.drawCircle({ x: cx, y: 300, size: 130, borderColor: accent, borderWidth: 1.5, borderOpacity: 0.09 });
        firstPage.drawCircle({ x: cx, y: 300, size: 112, borderColor: primary, borderWidth: 0.8, borderOpacity: 0.06 });

        const logoBox = { x: cx - 27, y: 484, width: 54, height: 54 };
        if (logoImg) {
          drawImageContained(firstPage, logoImg, logoBox.x, logoBox.y, logoBox.width, logoBox.height);
        } else {
          drawVectorCrest(firstPage, cx, logoBox.y + logoBox.height / 2, 24, primary, accent);
        }

        const instSize = fitFontSize(instText, fonts.serifBold, 17, 11, 680);
        drawCenteredText(firstPage, instText, cx, 460, fonts.serifBold, instSize, primary);
        const subText = config.subtitle.toUpperCase();
        drawCenteredText(firstPage, subText, cx, 444, fonts.sansBold, fitFontSize(subText, fonts.sansBold, 8.5, 6.5, 620), accent);

        layoutBoxes.push({ name: 'header', x: SAFE_MARGIN_X, y: 440, width: width - SAFE_MARGIN_X * 2, height: 98, group: 'content' });

        // Ornate divider rule
        firstPage.drawLine({ start: { x: 180, y: 432 }, end: { x: cx - 14, y: 432 }, thickness: 0.8, color: accent });
        firstPage.drawLine({ start: { x: cx + 14, y: 432 }, end: { x: width - 180, y: 432 }, thickness: 0.8, color: accent });
        firstPage.drawRectangle({ x: cx - 3.5, y: 428.5, width: 7, height: 7, color: accent });

        const titleSize = fitFontSize(config.headerTitle, fonts.serifItalic, 25, 15, 660);
        drawCenteredText(firstPage, config.headerTitle, cx, 398, fonts.serifItalic, titleSize, primary);
        drawCenteredText(firstPage, 'THIS IS TO CERTIFY THAT', cx, 378, fonts.sansBold, 9, muted);
        layoutBoxes.push({ name: 'title', x: 140, y: 374, width: width - 280, height: 48, group: 'content' });

        const studentSize = fitFontSize(studentDisplay, fonts.serifBold, 28, 14, 650);
        drawCenteredText(firstPage, studentDisplay, cx, 342, fonts.serifBold, studentSize, primary);
        firstPage.drawLine({ start: { x: cx - 190, y: 332 }, end: { x: cx + 190, y: 332 }, thickness: 1, color: accent });
        if (input.studentIdentifier) {
          drawCenteredText(firstPage, `Student ID: ${sanitizeText(input.studentIdentifier)}`, cx, 320, fonts.mono, 8, muted);
        }
        layoutBoxes.push({ name: 'recipient', x: 80, y: 318, width: width - 160, height: 48, group: 'content' });

        const degreeSize = fitFontSize(degreeLabel, fonts.serifBold, 16, 11, 640);
        drawCenteredText(
          firstPage,
          'has successfully completed all prescribed academic requirements for the award of',
          cx,
          298,
          fonts.serifItalic,
          10.5,
          slate
        );
        drawCenteredText(firstPage, degreeLabel, cx, 276, fonts.serifBold, degreeSize, primary);

        const programLines = wrapText(input.programName, fonts.sans, 11.5, 620, 2);
        let progY = 258;
        for (const line of programLines) {
          drawCenteredText(firstPage, line, cx, progY, fonts.sans, 11.5, slate);
          progY -= 14;
        }
        if (input.grade && sanitizeText(input.grade)) {
          const gradeDisplay = `Standing / Grade: ${formatDegreeLabel(input.grade)}`;
          drawCenteredText(firstPage, gradeDisplay, cx, Math.max(progY - 2, 232), fonts.sansBold, fitFontSize(gradeDisplay, fonts.sansBold, 9.5, 7.5, 580), accent);
        }
        layoutBoxes.push({ name: 'body', x: 90, y: 228, width: width - 180, height: 82, group: 'content' });

        drawLockedSignaturesAndSeal({
          page: firstPage,
          fonts,
          config,
          institutionCode: input.institutionCode,
          primary,
          accent,
          sealVariant: 'classic',
          sigImg1,
          sigImg2,
          sealImg,
          layoutBoxes,
        });

        drawLockedVerificationRegion({
          page: firstPage,
          fonts,
          certificateNumber: input.certificateNumber,
          canonicalHash: input.canonicalHash,
          issueDate: input.issueDate,
          verifyUrl,
          footerNote: config.footerNote,
          qrImage,
          primary,
          accent,
          darkFooter: false,
          layoutBoxes,
        });
      }
    } else {
      // Stamp QR & verification footer cleanly onto an existing uploaded PDF without clipping
      firstPage = pdfDoc.getPages()[0];
      const { width } = firstPage.getSize();
      const margin = Math.min(20, Math.max(12, width * 0.03));
      const qrCardWidth = Math.min(96, Math.max(72, width * 0.14));
      const qrCardHeight = qrCardWidth + 14;
      const qrImgSize = qrCardWidth - 16;

      const qrCard = { x: width - qrCardWidth - margin, y: margin, width: qrCardWidth, height: qrCardHeight };
      const footerGap = 12;
      const footerWidth = Math.max(120, qrCard.x - margin - footerGap);
      const footerBox = { x: margin, y: margin, width: footerWidth, height: 50 };

      firstPage.drawRectangle({
        x: footerBox.x,
        y: footerBox.y,
        width: footerBox.width,
        height: footerBox.height,
        color: rgb(0.97, 0.98, 0.99),
        borderColor: primary,
        borderWidth: 0.9,
      });
      firstPage.drawText(`CERT NO: ${sanitizeText(input.certificateNumber)}`, {
        x: footerBox.x + 8,
        y: footerBox.y + 35,
        size: fitFontSize(`CERT NO: ${sanitizeText(input.certificateNumber)}`, fonts.monoBold, 7, 5, footerBox.width - 16),
        font: fonts.monoBold,
        color: primary,
      });
      const hashText = `SHA-256: ${sanitizeText(input.canonicalHash)}`;
      firstPage.drawText(hashText, {
        x: footerBox.x + 8,
        y: footerBox.y + 22,
        size: fitFontSize(hashText, fonts.mono, 6.2, 4.5, footerBox.width - 16),
        font: fonts.mono,
        color: slate,
      });
      const urlText = wrapText(`VERIFY: ${sanitizeText(verifyUrl)}`, fonts.mono, 5.5, footerBox.width - 16, 1)[0];
      firstPage.drawText(urlText, {
        x: footerBox.x + 8,
        y: footerBox.y + 10,
        size: 5.5,
        font: fonts.mono,
        color: rgb(0.08, 0.32, 0.64),
      });

      firstPage.drawRectangle({
        x: qrCard.x,
        y: qrCard.y,
        width: qrCard.width,
        height: qrCard.height,
        color: rgb(1, 1, 1),
        borderColor: primary,
        borderWidth: 1,
      });
      firstPage.drawImage(qrImage, {
        x: qrCard.x + (qrCard.width - qrImgSize) / 2,
        y: qrCard.y + 14,
        width: qrImgSize,
        height: qrImgSize,
      });
      drawCenteredText(firstPage, 'SCAN TO VERIFY', qrCard.x + qrCard.width / 2, qrCard.y + 4, fonts.monoBold, 6, primary);

      layoutBoxes.push({ name: 'footer_strip', ...footerBox, group: 'content' });
      layoutBoxes.push({ name: 'qr_card', ...qrCard, group: 'content' });
    }

    // Standard PDF Metadata (reproducible timestamps from issueDate)
    const docDate = getDeterministicDate(input.issueDate);
    pdfDoc.setTitle(`Academic Certificate - ${sanitizeText(input.certificateNumber)}`);
    pdfDoc.setAuthor(sanitizeText(input.institutionName));
    pdfDoc.setSubject(sanitizeText(input.canonicalHash));
    pdfDoc.setKeywords([
      sanitizeText(input.certificateNumber),
      sanitizeText(input.canonicalHash),
      sanitizeText(input.institutionName),
      sanitizeText(input.studentName),
      templateId,
    ]);
    pdfDoc.setCreator(`CertTrust EVM Certificate Engine (${templateId})`);
    pdfDoc.setProducer('CertTrust EVM (pdf-lib + fontkit)');
    pdfDoc.setCreationDate(docDate);
    pdfDoc.setModificationDate(docDate);

    const pdfBytes = await pdfDoc.save({ useObjectStreams: false });
    const buffer = Buffer.from(pdfBytes);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const pageSize = firstPage.getSize();

    return {
      buffer,
      sha256,
      templateId,
      rejectedCustomizationFields: rejectedFields,
      width: Number(pageSize.width.toFixed(2)),
      height: Number(pageSize.height.toFixed(2)),
      pageCount: pdfDoc.getPageCount(),
      layoutBoxes,
      embeddedFonts: Object.values(FONT_FILE_MAP),
      imagesEmbedded,
    };
  }

  /**
   * Backward-compatible entrypoint returning the finalized PDF Buffer.
   */
  static async stampQrCodeOntoPdf(input: StampPdfInput): Promise<Buffer> {
    const result = await this.generateCertificatePdfWithLayout(input);
    return result.buffer;
  }
}
