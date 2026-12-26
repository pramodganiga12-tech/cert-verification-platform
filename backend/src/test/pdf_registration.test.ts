import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import QRCode from 'qrcode';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import initSqlJs from 'sql.js';
import { initDatabaseInstance, closeDb } from '../config/database.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { AuditLogRepository } from '../repositories/AuditLogRepository.js';
import { PdfRegistrationService, MAX_REGISTRATION_PDF_BYTES } from '../services/pdfRegistration.service.js';
import { CryptoSignatureService } from '../services/cryptoSignature.service.js';
import { QrTokenService } from '../services/qrToken.service.js';
import { PdfParserService } from '../services/pdfParser.service.js';

async function buildDigitalCertificatePdf(opts: {
  studentName: string;
  studentId: string;
  degree: string;
  program: string;
  qrUrl?: string;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([841.89, 595.28]);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const reg = await doc.embedFont(StandardFonts.Helvetica);

  page.drawText('SHREE DEVI INSTITUTE OF TECHNOLOGY', { x: 80, y: 500, size: 20, font: bold, color: rgb(0.05, 0.15, 0.35) });
  page.drawText('OFFICIAL ACADEMIC DEGREE CERTIFICATE', { x: 80, y: 470, size: 13, font: bold });
  page.drawText(`This is to certify that ${opts.studentName}`, { x: 80, y: 420, size: 15, font: reg });
  page.drawText(`Student ID: ${opts.studentId}`, { x: 80, y: 392, size: 12, font: reg });
  page.drawText(`Degree: ${opts.degree}`, { x: 80, y: 364, size: 13, font: bold });
  page.drawText(`Program: ${opts.program}`, { x: 80, y: 336, size: 12, font: reg });
  page.drawText('Grade: First Class with Distinction', { x: 80, y: 308, size: 12, font: reg });
  page.drawText('Issued: 2026-07-10', { x: 80, y: 280, size: 11, font: reg });

  if (opts.qrUrl) {
    const qrPng = await QRCode.toBuffer(opts.qrUrl, { type: 'png', width: 280, margin: 2, errorCorrectionLevel: 'H' });
    const img = await doc.embedPng(qrPng);
    page.drawImage(img, { x: 640, y: 60, width: 120, height: 120 });
  }

  return Buffer.from(await doc.save());
}

async function buildScannedImageOnlyPdf(): Promise<Buffer> {
  // Valid PDF containing only a blank/raster rectangle (no embedded text layer) to trigger OCR path
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  page.drawRectangle({ x: 40, y: 40, width: 515, height: 760, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 2 });
  return Buffer.from(await doc.save());
}

test('Phase 7 - Institutional PDF Registration (digital, QR, scanned OCR, duplicates, invalid files & original preservation)', async (t) => {
  const tempDbPath = path.join(os.tmpdir(), `certtrust-phase7-${crypto.randomUUID()}.sqlite`);
  process.env.DATABASE_PATH = tempDbPath;
  process.env.NODE_ENV = 'test';
  closeDb();

  const schemaPath = path.resolve(__dirname, '../../../database/schema.sql');
  const SQL = await initSqlJs();
  const bootstrapDb = new SQL.Database();
  bootstrapDb.exec(fs.readFileSync(schemaPath, 'utf8'));
  fs.writeFileSync(tempDbPath, Buffer.from(bootstrapDb.export()));
  bootstrapDb.close();

  await initDatabaseInstance();

  const instId = `inst-p7-${crypto.randomUUID()}`;
  await InstitutionRepository.create({
    id: instId,
    name: 'Shree Devi Institute of Technology',
    code: 'SDIT',
    email: `p7-${crypto.randomUUID().slice(0, 8)}@sdit.ac.in`,
    address: 'Mangalore',
    wallet_address: null,
    status: 'ACTIVE',
  });

  const cleanupPaths: string[] = [];
  t.after(() => {
    closeDb();
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    for (const p of cleanupPaths) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  });

  const digitalNoQrPdf = await buildDigitalCertificatePdf({
    studentName: 'Sneha Kulkarni',
    studentId: '4SH22CS055',
    degree: 'Bachelor of Engineering',
    program: 'Computer Science and Engineering',
  });
  const digitalNoQrHash = CryptoSignatureService.computeFileSha256(digitalNoQrPdf);
  let stagedNoQrId = '';

  await t.test('rejects empty, non-PDF, corrupted, and oversized uploads cleanly', async () => {
    await assert.rejects(
      () => PdfRegistrationService.inspectAndStagePdf({ buffer: Buffer.alloc(0), originalFilename: 'empty.pdf', institutionId: instId }),
      /empty/i
    );
    await assert.rejects(
      () => PdfRegistrationService.inspectAndStagePdf({ buffer: Buffer.from('not a pdf'), originalFilename: 'fake.pdf', institutionId: instId }),
      /%PDF- header missing/i
    );
    await assert.rejects(
      () =>
        PdfRegistrationService.inspectAndStagePdf({
          buffer: Buffer.from('%PDF-1.4\ntruncated corrupt data'),
          originalFilename: 'corrupt.pdf',
          institutionId: instId,
        }),
      /corrupted|unreadable/i
    );
    const oversized = Buffer.alloc(MAX_REGISTRATION_PDF_BYTES + 10);
    oversized.write('%PDF-1.4', 0, 'latin1');
    await assert.rejects(
      () => PdfRegistrationService.inspectAndStagePdf({ buffer: oversized, originalFilename: 'huge.pdf', institutionId: instId }),
      /maximum allowed size/i
    );
  });

  await t.test('stages QR-free digital PDF as PENDING_REVIEW, extracts fields, preserves original unchanged', async () => {
    const staged = await PdfRegistrationService.inspectAndStagePdf({
      buffer: digitalNoQrPdf,
      originalFilename: 'sneha_degree.pdf',
      institutionId: instId,
    });
    stagedNoQrId = staged.registration.id;
    cleanupPaths.push(staged.registration.original_storage_path);

    assert.equal(staged.registration.status, 'PENDING_REVIEW');
    assert.equal(staged.requiresManualConfirmation, true);
    assert.equal(staged.registration.original_pdf_hash, digitalNoQrHash);
    assert.equal(staged.registration.qr_detected, 0);
    assert.equal(staged.registration.is_duplicate, 0);
    assert.equal(staged.ocrStatus, 'NOT_NEEDED');
    assert.equal(staged.extractedFields.studentName, 'Sneha Kulkarni');
    assert.equal(staged.extractedFields.studentIdentifier, '4SH22CS055');
    assert.equal(staged.extractedFields.issueDate, '2026-07-10');

    const storedOriginal = fs.readFileSync(staged.registration.original_storage_path);
    assert.equal(Buffer.compare(storedOriginal, digitalNoQrPdf), 0, 'Preserved original bytes must match exactly');
  });

  await t.test('confirms registration and creates a SEPARATE QR-stamped & PAdES-signed copy without altering original', async () => {
    const confirmed = await PdfRegistrationService.confirmRegistration(stagedNoQrId, {
      studentName: 'Sneha Kulkarni',
      studentIdentifier: '4SH22CS055',
      programName: 'Computer Science and Engineering',
      degree: 'BACHELOR_OF_ENGINEERING',
      grade: 'FIRST_CLASS_WITH_DISTINCTION',
      issueDate: '2026-07-10',
      addQrCopy: true,
    });

    if (confirmed.registration.stamped_storage_path) {
      cleanupPaths.push(confirmed.registration.stamped_storage_path);
    }

    assert.equal(confirmed.registration.status, 'REGISTERED');
    assert.equal(confirmed.originalPdfHash, digitalNoQrHash);
    assert.ok(confirmed.stampedCopyHash && confirmed.stampedCopyHash !== digitalNoQrHash);
    assert.equal(confirmed.certificate.original_pdf_hash, digitalNoQrHash);
    assert.equal(confirmed.certificate.generated_pdf_hash, confirmed.stampedCopyHash);
    assert.equal(confirmed.certificate.pades_signed, 1);

    // Confirm original file on disk is STILL 100% untouched
    const originalAfter = fs.readFileSync(confirmed.registration.original_storage_path);
    assert.equal(CryptoSignatureService.computeFileSha256(originalAfter), digitalNoQrHash);

    // Confirm separate stamped copy passes PAdES signature check and embeds QR URL
    const copyBuf = fs.readFileSync(confirmed.registration.stamped_storage_path!);
    const decodedQr = await QrTokenService.decodeQrFromPdfBuffer(copyBuf);
    assert.equal(decodedQr, confirmed.verificationUrl);
    const pades = CryptoSignatureService.verifyPdfPAdESSignature(copyBuf);
    assert.equal(pades.isValid, true);
  });

  await t.test('detects duplicate PDF upload and blocks confirmation without explicit authorization', async () => {
    const dup = await PdfRegistrationService.inspectAndStagePdf({
      buffer: digitalNoQrPdf,
      originalFilename: 'sneha_degree_copy.pdf',
      institutionId: instId,
    });
    cleanupPaths.push(dup.registration.original_storage_path);

    assert.equal(dup.registration.is_duplicate, 1);
    assert.equal(dup.registration.status, 'PENDING_REVIEW');

    await assert.rejects(
      () =>
        PdfRegistrationService.confirmRegistration(dup.registration.id, {
          studentName: 'Sneha Kulkarni',
          programName: 'Computer Science and Engineering',
          degree: 'BACHELOR_OF_ENGINEERING',
        }),
      /duplicate document detected/i
    );
  });

  await t.test('detects existing embedded QR code inside uploaded PDF', async () => {
    const existingUrl = QrTokenService.buildVerificationUrl(QrTokenService.generateOpaqueToken());
    const withQrPdf = await buildDigitalCertificatePdf({
      studentName: 'Rohan Joshi',
      studentId: '4SH22CS088',
      degree: 'Bachelor of Engineering',
      program: 'Information Science and Engineering',
      qrUrl: existingUrl,
    });

    const staged = await PdfRegistrationService.inspectAndStagePdf({
      buffer: withQrPdf,
      originalFilename: 'rohan_with_qr.pdf',
      institutionId: instId,
    });
    cleanupPaths.push(staged.registration.original_storage_path);

    assert.equal(staged.registration.qr_detected, 1);
    assert.equal(staged.registration.detected_qr_payload, existingUrl);
    assert.equal(staged.registration.status, 'PENDING_REVIEW');
  });

  await t.test('triggers OCR path on scanned image-only PDF and still requires manual confirmation', async () => {
    const scannedPdf = await buildScannedImageOnlyPdf();
    const parseCheck = await PdfParserService.analyzePdfBuffer(scannedPdf, { strictPdfHeader: true });
    assert.equal(parseCheck.isScannedLikely, true);

    let ocrCalled = false;
    const staged = await PdfRegistrationService.inspectAndStagePdf({
      buffer: scannedPdf,
      originalFilename: 'scanned_diploma.pdf',
      institutionId: instId,
      ocrRunner: async (pngBuf) => {
        ocrCalled = true;
        assert.ok(pngBuf.length > 500);
        return 'CERTIFICATE\nThis is to certify that Vikram Hegde\nStudent ID: 4SH21EC012\nDegree: Bachelor of Engineering\nProgram: Electronics and Communication\nIssued: 2025-06-20';
      },
    });
    cleanupPaths.push(staged.registration.original_storage_path);

    assert.equal(ocrCalled, true);
    assert.equal(staged.ocrStatus, 'COMPLETED');
    assert.equal(staged.registration.ocr_used, 1);
    assert.equal(staged.registration.status, 'PENDING_REVIEW', 'OCR MUST NEVER auto-approve a document');
    assert.equal(staged.extractedFields.studentName, 'Vikram Hegde');
    assert.equal(staged.extractedFields.studentIdentifier, '4SH21EC012');
    assert.equal(staged.extractedFields.issueDate, '2025-06-20');

    // Audit logs recorded staged & confirmed actions
    const logs = await AuditLogRepository.listAll(50, 0);
    assert.ok(logs.some((l) => l.action === 'PDF_REGISTRATION_STAGED'));
    assert.ok(logs.some((l) => l.action === 'PDF_REGISTRATION_CONFIRMED'));
  });
});
