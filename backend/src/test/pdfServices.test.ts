import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import { PDFParse } from 'pdf-parse';
import zlib from 'zlib';
import { PdfParserService } from '../services/pdfParser.service.js';
import {
  PdfStamperService,
  A4_LANDSCAPE_WIDTH,
  A4_LANDSCAPE_HEIGHT,
  OUTER_BORDER_MARGIN,
  PdfBoundingBox,
} from '../services/pdfStamper.service.js';

function createSolidPng(width: number, height: number, rgba: [number, number, number, number]): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = 1 + width * 4;
  const raw = Buffer.alloc(rowStride * height);
  for (let y = 0; y < height; y++) {
    const base = y * rowStride;
    raw[base] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const px = base + 1 + x * 4;
      raw[px] = rgba[0];
      raw[px + 1] = rgba[1];
      raw[px + 2] = rgba[2];
      raw[px + 3] = rgba[3];
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function boxesOverlap(a: PdfBoundingBox, b: PdfBoundingBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

const SAMPLE_HASH = '5f604d1fa9f54748911b1509c1f949ef036db653cec54538ac1ebd2076ff4014';

test('PdfParserService - validates academic certificate text', async () => {
  const dummyText =
    'THIS IS TO CERTIFY THAT PRAMOD M GOWDAR HAS COMPLETED BACHELOR OF ENGINEERING AT SHREE DEVI INSTITUTE OF TECHNOLOGY';
  const buffer = Buffer.from(dummyText, 'utf-8');

  const result = await PdfParserService.analyzePdfBuffer(buffer);
  assert.equal(result.isValid, true);
});

test('PdfParserService - rejects unsupported standard non-academic documents', async () => {
  const randomText =
    'Random shopping receipt total amount $50.00 store item grocery list for market purchase details items list balance';
  const buffer = Buffer.from(randomText, 'utf-8');

  const result = await PdfParserService.analyzePdfBuffer(buffer);
  assert.equal(result.isValid, false);
  assert.match(result.rejectionReason || '', /Unsupported Standard/);
});

test('PdfStamperService - generates exact A4 landscape PDF with embedded fonts and metadata', async () => {
  const generated = await PdfStamperService.generateCertificatePdfWithLayout({
    certificateNumber: 'CERT-2026-SDIT-A1667359',
    canonicalHash: SAMPLE_HASH,
    studentName: 'Pramod M Gowdar',
    studentIdentifier: '4SH22CS001',
    programName: 'Computer Science and Engineering',
    degree: 'BACHELOR_OF_ENGINEERING',
    grade: 'FIRST_CLASS_WITH_DISTINCTION',
    institutionName: 'Shree Devi Institute of Technology',
    institutionCode: 'SDIT',
    issueDate: '2026-08-12T00:00:00.000Z',
  });

  // Valid PDF header & size
  assert.equal(generated.buffer.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(generated.buffer.length > 5000);
  assert.equal(generated.pageCount, 1);

  // Exact A4 landscape dimensions (297mm × 210mm)
  const pdfDoc = await PDFDocument.load(generated.buffer);
  const { width, height } = pdfDoc.getPage(0).getSize();
  assert.ok(Math.abs(width - A4_LANDSCAPE_WIDTH) < 0.1, `Expected A4 landscape width ${A4_LANDSCAPE_WIDTH}, got ${width}`);
  assert.ok(Math.abs(height - A4_LANDSCAPE_HEIGHT) < 0.1, `Expected A4 landscape height ${A4_LANDSCAPE_HEIGHT}, got ${height}`);
  assert.ok(width > height, 'Certificate PDF must be landscape orientation');

  // Verify embedded TrueType font streams (/FontFile2) and DejaVu names
  const rawLatin = generated.buffer.toString('latin1');
  assert.match(rawLatin, /\/FontFile2/, 'Expected embedded TrueType font stream (/FontFile2)');
  assert.match(rawLatin, /DejaVuSerif/, 'Expected DejaVuSerif embedded font');
  assert.match(rawLatin, /DejaVuSans/, 'Expected DejaVuSans embedded font');

  // Verify metadata
  assert.equal(pdfDoc.getTitle(), 'Academic Certificate - CERT-2026-SDIT-A1667359');
  assert.equal(pdfDoc.getAuthor(), 'Shree Devi Institute of Technology');
  assert.equal(pdfDoc.getSubject(), SAMPLE_HASH);
  assert.match(pdfDoc.getCreator() || '', /CertTrust EVM/);
  assert.match(pdfDoc.getProducer() || '', /pdf-lib/);
  assert.match(pdfDoc.getKeywords() || '', /CERT-2026-SDIT-A1667359/);
});

test('PdfStamperService - generated PDF has complete selectable text via pdf-parse v2', async () => {
  const generated = await PdfStamperService.generateCertificatePdfWithLayout({
    certificateNumber: 'CERT-2026-SDIT-READ01',
    canonicalHash: SAMPLE_HASH,
    studentName: 'Ananya Rao',
    studentIdentifier: '4SH22CS042',
    programName: 'Artificial Intelligence and Machine Learning',
    degree: 'MASTER_OF_TECHNOLOGY',
    grade: 'FIRST_CLASS_WITH_DISTINCTION',
    institutionName: 'Shree Devi Institute of Technology',
    institutionCode: 'SDIT',
    issueDate: '2026-08-12T00:00:00.000Z',
    primarySignatoryName: 'Dr. K. Sharma',
    primarySignatoryTitle: 'Registrar',
    secondarySignatoryName: 'Dr. R. Nair',
    secondarySignatoryTitle: 'Principal',
  });

  const parser = new PDFParse({ data: generated.buffer });
  try {
    const textResult = await parser.getText();
    const text = textResult.text;
    assert.ok(text.includes('SHREE DEVI INSTITUTE OF TECHNOLOGY'), 'Missing institution name');
    assert.ok(text.includes('Ananya Rao'), 'Missing student name');
    assert.ok(text.includes('4SH22CS042'), 'Missing student identifier');
    assert.ok(text.includes('Master of Technology'), 'Missing formatted degree');
    assert.ok(text.includes('Artificial Intelligence and Machine Learning'), 'Missing program name');
    assert.ok(text.includes('CERT-2026-SDIT-READ01'), 'Missing certificate number');
    assert.ok(text.includes(SAMPLE_HASH), 'Missing full SHA-256 hash');
    assert.ok(text.includes('Dr. K. Sharma'), 'Missing primary signatory');
    assert.ok(text.includes('Dr. R. Nair'), 'Missing secondary signatory');
    assert.ok(text.includes('SCAN TO VERIFY'), 'Missing QR scan label');

    const info = await parser.getInfo();
    assert.equal(info.total, 1);
  } finally {
    await parser.destroy();
  }
});

test('PdfStamperService - renders custom logo, seal, and signature PNG images with zero overlaps', async () => {
  const logoPng = createSolidPng(120, 120, [15, 35, 80, 255]);
  const sealPng = createSolidPng(140, 140, [185, 145, 45, 255]);
  const sigPng = createSolidPng(200, 60, [20, 20, 20, 255]);
  const sig2Png = createSolidPng(200, 60, [20, 20, 60, 255]);

  const generated = await PdfStamperService.generateCertificatePdfWithLayout({
    certificateNumber: 'CERT-2026-LONG-0001',
    canonicalHash: SAMPLE_HASH,
    studentName: 'Venkateshwara Subramania Krishnamurthy Narayanan',
    studentIdentifier: '4SH22CS999999',
    programName:
      'Computer Science and Engineering with Specialization in Distributed Systems, Blockchain Architecture and Applied Cryptography',
    degree: 'BACHELOR_OF_ENGINEERING',
    grade: 'FIRST_CLASS_WITH_DISTINCTION',
    institutionName: 'Shree Devi Institute of Technology and Applied Sciences Research Center',
    institutionCode: 'SDIT-AS',
    issueDate: '2026-08-12T00:00:00.000Z',
    logoBuffer: logoPng,
    sealBuffer: sealPng,
    signatureBuffer: sigPng,
    secondarySignatureBuffer: sig2Png,
  });

  // 1 QR + 1 logo + 1 seal + 2 signatures = 5 embedded raster images
  assert.equal(generated.imagesEmbedded, 5);

  // Every content bounding box must stay strictly inside outer border margins
  for (const box of generated.layoutBoxes) {
    assert.ok(box.x >= OUTER_BORDER_MARGIN + 12, `${box.name} violates left border margin`);
    assert.ok(box.y >= OUTER_BORDER_MARGIN + 12, `${box.name} violates bottom border margin`);
    assert.ok(
      box.x + box.width <= A4_LANDSCAPE_WIDTH - (OUTER_BORDER_MARGIN + 12),
      `${box.name} violates right border margin`
    );
    assert.ok(
      box.y + box.height <= A4_LANDSCAPE_HEIGHT - (OUTER_BORDER_MARGIN + 12),
      `${box.name} violates top border margin`
    );
  }

  // Zero pairwise overlap among all content regions
  const contentBoxes = generated.layoutBoxes.filter((b) => b.group === 'content');
  for (let i = 0; i < contentBoxes.length; i++) {
    for (let j = i + 1; j < contentBoxes.length; j++) {
      assert.equal(
        boxesOverlap(contentBoxes[i], contentBoxes[j]),
        false,
        `Layout overlap detected between ${contentBoxes[i].name} and ${contentBoxes[j].name}`
      );
    }
  }
});

test('PdfStamperService - stamps existing multi-page PDF preserving dimensions and count without clipping', async () => {
  const baseDoc = await PDFDocument.create();
  baseDoc.addPage([595.28, 841.89]); // A4 portrait page 1
  baseDoc.addPage([595.28, 841.89]); // A4 portrait page 2
  const baseBytes = Buffer.from(await baseDoc.save());

  const stamped = await PdfStamperService.generateCertificatePdfWithLayout({
    pdfBuffer: baseBytes,
    certificateNumber: 'CERT-2026-STAMP-001',
    canonicalHash: SAMPLE_HASH,
    studentName: 'Rahul Verma',
    programName: 'Computer Science',
    degree: 'BACHELOR_OF_ENGINEERING',
    institutionName: 'Shree Devi Institute of Technology',
    issueDate: '2026-08-12T00:00:00.000Z',
  });

  assert.equal(stamped.pageCount, 2);
  assert.ok(Math.abs(stamped.width - 595.28) < 0.1);
  assert.ok(Math.abs(stamped.height - 841.89) < 0.1);
  assert.equal(stamped.layoutBoxes.length, 2);
  assert.equal(boxesOverlap(stamped.layoutBoxes[0], stamped.layoutBoxes[1]), false);
});

test('PdfStamperService - rejects corrupted, empty, and invalid PDF inputs cleanly', async () => {
  await assert.rejects(
    () =>
      PdfStamperService.stampQrCodeOntoPdf({
        pdfBuffer: Buffer.from('not a pdf file at all — completely corrupted data'),
        certificateNumber: 'CERT-BAD-1',
        canonicalHash: SAMPLE_HASH,
        studentName: 'Test Student',
        programName: 'CS',
        degree: 'BS',
        institutionName: 'Test University',
        issueDate: '2026-08-12',
      }),
    /missing %PDF- header/i
  );

  await assert.rejects(
    () =>
      PdfStamperService.stampQrCodeOntoPdf({
        pdfBuffer: Buffer.from('%PDF-1.4\ntruncated garbage bytes without xref or trailer'),
        certificateNumber: 'CERT-BAD-2',
        canonicalHash: SAMPLE_HASH,
        studentName: 'Test Student',
        programName: 'CS',
        degree: 'BS',
        institutionName: 'Test University',
        issueDate: '2026-08-12',
      }),
    /Corrupted or unreadable PDF/i
  );
});

test('PdfStamperService - deterministic output & artifact persistence match byte-for-byte', async () => {
  const input = {
    certificateNumber: 'CERT-2026-DET-001',
    canonicalHash: SAMPLE_HASH,
    studentName: 'Maya Patel',
    programName: 'Data Science',
    degree: 'MASTER_OF_SCIENCE',
    institutionName: 'Shree Devi Institute of Technology',
    institutionCode: 'SDIT',
    issueDate: '2026-08-12T00:00:00.000Z',
  };

  const first = await PdfStamperService.generateCertificatePdfWithLayout(input);
  const second = await PdfStamperService.generateCertificatePdfWithLayout(input);

  assert.equal(first.sha256, second.sha256, 'Identical inputs must produce identical PDF SHA-256');
  assert.equal(Buffer.compare(first.buffer, second.buffer), 0, 'PDF bytes must match exactly');

  const tempCertId = `pdf-test-${crypto.randomUUID()}`;
  const saved = PdfStamperService.savePdfArtifact(tempCertId, first.buffer);
  try {
    const retrieved = PdfStamperService.getPdfArtifact(tempCertId);
    assert.ok(retrieved);
    assert.equal(retrieved.sha256, saved.sha256);
    assert.equal(Buffer.compare(retrieved.buffer, first.buffer), 0);
  } finally {
    if (fs.existsSync(saved.path)) {
      fs.unlinkSync(saved.path);
    }
  }
});

test('PdfStamperService - print rendering via pdf-parse produces valid landscape PNG', async () => {
  const generated = await PdfStamperService.generateCertificatePdfWithLayout({
    certificateNumber: 'CERT-2026-SDIT-PRINT01',
    canonicalHash: SAMPLE_HASH,
    studentName: 'Pramod M Gowdar',
    studentIdentifier: '4SH22CS001',
    programName: 'Computer Science and Engineering',
    degree: 'BACHELOR_OF_ENGINEERING',
    grade: 'FIRST_CLASS_WITH_DISTINCTION',
    institutionName: 'Shree Devi Institute of Technology',
    institutionCode: 'SDIT',
    issueDate: '2026-08-12T00:00:00.000Z',
    primarySignatoryName: 'Dr. K. Sharma',
    primarySignatoryTitle: 'Registrar',
    secondarySignatoryName: 'Dr. R. Nair',
    secondarySignatoryTitle: 'Principal',
  });

  const parser = new PDFParse({ data: generated.buffer });
  try {
    const shot = await parser.getScreenshot({ scale: 1.5 });
    assert.equal(shot.total, 1);
    const pageImg = shot.pages[0];
    assert.ok(pageImg.width > pageImg.height, `Expected landscape render, got ${pageImg.width}x${pageImg.height}`);
    const pngBuf = Buffer.from(pageImg.data);
    assert.deepEqual(
      [...pngBuf.subarray(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      'Rendered output must be a valid PNG'
    );
    assert.ok(pngBuf.length > 20000, `Rendered PNG looks unexpectedly blank/small (${pngBuf.length} bytes)`);

    // Save sample PNG to temp path so visual QA can inspect it
    const outPath = path.join(os.tmpdir(), 'certtrust-phase2-sample.png');
    fs.writeFileSync(outPath, pngBuf);
    assert.ok(fs.existsSync(outPath));
  } finally {
    await parser.destroy();
  }
});

import {
  TEMPLATE_LIST,
  assertNoProtectedOverrides,
  sanitizeTemplateCustomization,
  CertificateTemplateId,
} from '../services/certificateTemplates.js';
import { LOCKED_FOOTER_BOX, LOCKED_QR_CARD_BOX } from '../services/pdfStamper.service.js';

test('Templates - all 4 templates generate valid A4 landscape PDFs with locked QR/footer & zero overlap', async () => {
  const expectedIds: CertificateTemplateId[] = [
    'traditional_academic',
    'modern_professional',
    'institution_customizable',
    'digital_credential',
  ];
  assert.deepEqual(
    TEMPLATE_LIST.map((t) => t.id),
    expectedIds
  );

  for (const templateId of expectedIds) {
    const result = await PdfStamperService.generateCertificatePdfWithLayout({
      templateId,
      templateConfig:
        templateId === 'institution_customizable'
          ? {
              primaryColor: '#1f2937',
              accentColor: '#0f766e',
              backgroundTint: '#f8fafc',
              borderStyle: 'double',
              headerTitle: 'Honor Roll Distinction',
              subtitle: 'Dean of Academic Affairs Award',
              footerNote: 'Official University Convocation Edition',
              primarySignatoryName: 'Dr. K. Sharma',
              primarySignatoryTitle: 'Registrar',
              secondarySignatoryName: 'Dr. R. Nair',
              secondarySignatoryTitle: 'Principal',
            }
          : {
              primarySignatoryName: 'Dr. K. Sharma',
              primarySignatoryTitle: 'Registrar',
              secondarySignatoryName: 'Dr. R. Nair',
              secondarySignatoryTitle: 'Principal',
            },
      certificateNumber: `CERT-2026-SDIT-${templateId.slice(0, 6).toUpperCase()}`,
      canonicalHash: SAMPLE_HASH,
      studentName: 'Pramod M Gowdar',
      studentIdentifier: '4SH22CS001',
      programName: 'Computer Science and Engineering',
      degree: 'BACHELOR_OF_ENGINEERING',
      grade: 'FIRST_CLASS_WITH_DISTINCTION',
      institutionName: 'Shree Devi Institute of Technology',
      institutionCode: 'SDIT',
      issueDate: '2026-08-12T00:00:00.000Z',
    });

    assert.equal(result.templateId, templateId);
    assert.ok(Math.abs(result.width - A4_LANDSCAPE_WIDTH) < 0.1, `${templateId} width mismatch`);
    assert.ok(Math.abs(result.height - A4_LANDSCAPE_HEIGHT) < 0.1, `${templateId} height mismatch`);
    assert.equal(result.pageCount, 1);

    // Locked QR card and footer coordinates must match identically across all 4 templates
    const qrBox = result.layoutBoxes.find((b) => b.name === 'qr_card');
    const footerBox = result.layoutBoxes.find((b) => b.name === 'footer_strip');
    assert.deepEqual(
      qrBox && { x: qrBox.x, y: qrBox.y, width: qrBox.width, height: qrBox.height },
      LOCKED_QR_CARD_BOX,
      `${templateId} moved locked QR card region`
    );
    assert.deepEqual(
      footerBox && { x: footerBox.x, y: footerBox.y, width: footerBox.width, height: footerBox.height },
      LOCKED_FOOTER_BOX,
      `${templateId} moved locked footer region`
    );

    // Zero overlaps across all content boxes
    const boxes = result.layoutBoxes.filter((b) => b.group === 'content');
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        assert.equal(
          boxesOverlap(boxes[i], boxes[j]),
          false,
          `${templateId} overlap between ${boxes[i].name} and ${boxes[j].name}`
        );
      }
    }

    // Readability & print rendering verification
    const parser = new PDFParse({ data: result.buffer });
    try {
      const text = (await parser.getText()).text;
      assert.ok(text.includes('Pramod M Gowdar'), `${templateId} missing student name`);
      assert.ok(text.includes('SHREE DEVI INSTITUTE OF TECHNOLOGY'), `${templateId} missing institution`);
      assert.ok(text.includes('Bachelor of Engineering'), `${templateId} missing degree`);
      assert.ok(text.includes('Computer Science and Engineering'), `${templateId} missing program`);
      assert.ok(text.includes(SAMPLE_HASH), `${templateId} missing canonical hash`);
      assert.ok(text.includes('SCAN TO VERIFY'), `${templateId} missing QR label`);
      assert.ok(text.includes('Dr. K. Sharma'), `${templateId} missing primary signatory`);
      assert.ok(text.includes('Dr. R. Nair'), `${templateId} missing secondary signatory`);

      if (templateId === 'institution_customizable') {
        assert.ok(text.includes('Honor Roll Distinction'), 'Missing custom header title');
        assert.ok(text.includes('Official University Convocation Edition'), 'Missing custom footer note');
      }

      const shot = await parser.getScreenshot({ scale: 1.25 });
      assert.equal(shot.total, 1);
      assert.ok(shot.pages[0].width > shot.pages[0].height, `${templateId} rendered non-landscape`);
      const pngBuf = Buffer.from(shot.pages[0].data);
      assert.ok(pngBuf.length > 20000, `${templateId} rendered PNG unexpectedly small`);
      fs.writeFileSync(path.join(os.tmpdir(), `certtrust-phase3-${templateId}.png`), pngBuf);
    } finally {
      await parser.destroy();
    }
  }
});

test('Templates - customization cannot override identity, QR, hash, or verification data', async () => {
  const maliciousOverride = {
    certificateNumber: 'CERT-FAKE-0000',
    canonicalHash: '0'.repeat(64),
    verificationUrl: 'https://evil.example.com/fake',
    studentName: 'Fake Impostor',
    institutionName: 'Fake University',
    degree: 'DOCTOR_OF_PHILOSOPHY',
    issueDate: '1999-01-01',
    qrData: 'https://phishing.example.com',
    primaryColor: '#ffffff', // too light for print contrast
    backgroundTint: '#000000', // too dark for print
    borderStyle: 'invalid_border',
    headerTitle: 'Valid Custom Title',
  };

  const forbidden = assertNoProtectedOverrides(maliciousOverride);
  assert.ok(forbidden.includes('certificateNumber'));
  assert.ok(forbidden.includes('canonicalHash'));
  assert.ok(forbidden.includes('verificationUrl'));
  assert.ok(forbidden.includes('studentName'));
  assert.ok(forbidden.includes('institutionName'));
  assert.ok(forbidden.includes('qrData'));

  const sanitized = sanitizeTemplateCustomization('institution_customizable', maliciousOverride);
  assert.equal(sanitized.config.headerTitle, 'Valid Custom Title');
  // Rejected unsafe colors & invalid border fell back to safe defaults
  assert.equal(sanitized.config.primaryColor, '#1e293b');
  assert.equal(sanitized.config.backgroundTint, '#fcfcfd');
  assert.equal(sanitized.config.borderStyle, 'double');

  // Even if caller passes forbidden fields directly to PdfStamperService, real identity/security fields win
  const generated = await PdfStamperService.generateCertificatePdfWithLayout({
    templateId: 'institution_customizable',
    templateConfig: maliciousOverride,
    certificateNumber: 'CERT-2026-REAL-9999',
    canonicalHash: SAMPLE_HASH,
    studentName: 'Real Authorized Student',
    programName: 'Data Engineering',
    degree: 'MASTER_OF_SCIENCE',
    institutionName: 'Shree Devi Institute of Technology',
    institutionCode: 'SDIT',
    issueDate: '2026-08-12T00:00:00.000Z',
  });

  const parser = new PDFParse({ data: generated.buffer });
  try {
    const text = (await parser.getText()).text;
    assert.ok(text.includes('CERT-2026-REAL-9999'), 'Real cert number must be preserved');
    assert.ok(text.includes('Real Authorized Student'), 'Real student name must be preserved');
    assert.ok(text.includes(SAMPLE_HASH), 'Real SHA-256 hash must be preserved');
    assert.equal(text.includes('CERT-FAKE-0000'), false, 'Overridden cert number leaked into PDF');
    assert.equal(text.includes('Fake Impostor'), false, 'Overridden student name leaked into PDF');
    assert.equal(text.includes('evil.example.com'), false, 'Overridden verification URL leaked into PDF');
    assert.equal(text.includes('phishing.example.com'), false, 'Overridden QR data leaked into PDF');
  } finally {
    await parser.destroy();
  }
});

test('Templates - preview and finalized PDF match identically when given same inputs and template', async () => {
  const input = {
    templateId: 'digital_credential' as const,
    templateConfig: {
      primarySignatoryName: 'Dr. K. Sharma',
      primarySignatoryTitle: 'Registrar',
    },
    certificateNumber: 'CERT-2026-CONSIST-001',
    canonicalHash: SAMPLE_HASH,
    studentName: 'Maya Patel',
    studentIdentifier: '4SH22DS014',
    programName: 'Data Science and Analytics',
    degree: 'MASTER_OF_SCIENCE',
    grade: 'FIRST_CLASS_WITH_DISTINCTION',
    institutionName: 'Shree Devi Institute of Technology',
    institutionCode: 'SDIT',
    issueDate: '2026-08-12T00:00:00.000Z',
  };

  const preview = await PdfStamperService.generateCertificatePdfWithLayout(input);
  const finalized = await PdfStamperService.generateCertificatePdfWithLayout(input);

  assert.equal(preview.sha256, finalized.sha256);
  assert.equal(Buffer.compare(preview.buffer, finalized.buffer), 0);
});
