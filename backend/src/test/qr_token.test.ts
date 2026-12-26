import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import QRCode from 'qrcode';
import { PNG } from 'pngjs';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { PDFParse } from 'pdf-parse';
import initSqlJs from 'sql.js';
import { initDatabaseInstance, closeDb } from '../config/database.js';
import { QrTokenService } from '../services/qrToken.service.js';
import { QrTokenRepository } from '../repositories/QrTokenRepository.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { StudentRepository } from '../repositories/StudentRepository.js';
import { CertificateService } from '../services/certificate.service.js';
import { PdfStamperService } from '../services/pdfStamper.service.js';
import { VerificationService } from '../services/VerificationService.js';

function simulateLowResPrintedScan(pngBuffer: Buffer): Buffer {
  const src = PNG.sync.read(pngBuffer);
  const dstW = Math.max(1, Math.floor(src.width / 2));
  const dstH = Math.max(1, Math.floor(src.height / 2));
  const dst = new PNG({ width: dstW, height: dstH });

  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const idx = ((y * 2 + dy) * src.width + (x * 2 + dx)) * 4;
          r += src.data[idx];
          g += src.data[idx + 1];
          b += src.data[idx + 2];
        }
      }
      const outIdx = (y * dstW + x) * 4;
      const noise = ((x * 31 + y * 17) % 15) - 7;
      dst.data[outIdx] = Math.max(0, Math.min(255, Math.round(r / 4) * 0.94 + 10 + noise));
      dst.data[outIdx + 1] = Math.max(0, Math.min(255, Math.round(g / 4) * 0.94 + 10 + noise));
      dst.data[outIdx + 2] = Math.max(0, Math.min(255, Math.round(b / 4) * 0.94 + 10 + noise));
      dst.data[outIdx + 3] = 255;
    }
  }
  return PNG.sync.write(dst);
}

test('Phase 4 & 5 - QR Token generation, domain validation, decoding, revocation, copied-QR defense & qr-image API', async (t) => {
  const tempDbPath = path.join(os.tmpdir(), `certtrust-phase4-${crypto.randomUUID()}.sqlite`);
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

  const instId = `inst-qr-${crypto.randomUUID()}`;
  const studentId = `stu-qr-${crypto.randomUUID()}`;
  await InstitutionRepository.create({
    id: instId,
    name: 'Shree Devi Institute of Technology',
    code: 'SDIT',
    email: `qrtest-${crypto.randomUUID().slice(0, 8)}@sdit.ac.in`,
    address: 'Mangalore, Karnataka',
    wallet_address: null,
    status: 'ACTIVE',
  });
  await StudentRepository.create({
    id: studentId,
    user_id: null,
    institution_id: instId,
    student_identifier: '4SH22CS077',
    first_name: 'Priya',
    last_name: 'Menon',
    email: 'priya.menon@sdit.ac.in',
    dob: '2004-05-11',
  });

  const verificationService = new VerificationService();
  let issuedCertId = '';
  let issuedCertArtifactPath = '';

  t.after(() => {
    closeDb();
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    if (issuedCertArtifactPath && fs.existsSync(issuedCertArtifactPath)) fs.unlinkSync(issuedCertArtifactPath);
  });

  await t.test('generates 200 unique CSPRNG opaque tokens with zero student PII', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const token = QrTokenService.generateOpaqueToken();
      assert.ok(QrTokenService.isValidTokenFormat(token), `Invalid token format: ${token}`);
      assert.equal(token.length, 32, 'Expected 24 random bytes encoded as 32-char base64url');
      assert.equal(tokens.has(token), false, 'Duplicate token generated');
      tokens.add(token);

      const url = QrTokenService.buildVerificationUrl(token);
      assert.ok(url.startsWith('http://localhost:3000/verify?token='));
      assert.equal(/priya|menon|sdit|4sh22cs077|email/i.test(url), false, 'QR URL leaked PII');
    }
  });

  await t.test('validates trusted origins and rejects phishing/untrusted domains and invalid tokens', async () => {
    const validToken = QrTokenService.generateOpaqueToken();
    const okParsed = QrTokenService.parseQrPayload(`http://localhost:3000/verify?token=${validToken}`);
    assert.equal(okParsed.kind, 'TOKEN');

    const badDomain = QrTokenService.parseQrPayload(`https://evil.example.com/verify?token=${validToken}`);
    assert.equal(badDomain.kind, 'UNTRUSTED_DOMAIN');

    const badDomainReport = await verificationService.verifyByQR(`https://evil.example.com/verify?token=${validToken}`);
    assert.equal(badDomainReport.finalStatus, 'SUSPICIOUS');
    assert.equal(badDomainReport.isAuthentic, false);
    assert.match(badDomainReport.explanation, /untrusted domain/i);

    const invalidTokenReport = await verificationService.verifyByQR('http://localhost:3000/verify?token=too-short');
    assert.equal(invalidTokenReport.finalStatus, 'NOT_FOUND');
    assert.equal(invalidTokenReport.isAuthentic, false);

    const unknownTokenReport = await verificationService.verifyByToken(QrTokenService.generateOpaqueToken());
    assert.equal(unknownTokenReport.finalStatus, 'NOT_FOUND');
    assert.equal(unknownTokenReport.isAuthentic, false);
  });

  await t.test('rejects duplicate token insertion via SQLite UNIQUE constraint', async () => {
    const cert = await CertificateService.createCertificate({
      institutionId: instId,
      studentId,
      programName: 'Computer Science and Engineering',
      degree: 'BACHELOR_OF_ENGINEERING',
      grade: 'FIRST_CLASS_WITH_DISTINCTION',
      issueDate: '2026-08-12T00:00:00.000Z',
      templateId: 'traditional_academic',
    });
    issuedCertId = cert.id;
    const artifact = PdfStamperService.getPdfArtifact(cert.id);
    assert.ok(artifact, 'Finalized PDF artifact must be persisted at issuance');
    issuedCertArtifactPath = artifact.path;
    assert.equal(cert.pdf_hash, artifact.sha256, 'Database pdf_hash must match persisted PDF bytes');

    const activeToken = await QrTokenRepository.findActiveByCertificateId(cert.id);
    assert.ok(activeToken, 'Active QR token must be created during issuance');

    await assert.rejects(
      () =>
        QrTokenRepository.create({
          token: activeToken.token,
          certificate_id: cert.id,
        }),
      /UNIQUE constraint/i
    );
  });

  await t.test('decodes QR accurately from uploaded PNG, PDF page (2x), screenshot (1x), and simulated printed low-res scan', async () => {
    const tokenRecord = await QrTokenRepository.findActiveByCertificateId(issuedCertId);
    assert.ok(tokenRecord);
    const expectedUrl = QrTokenService.buildVerificationUrl(tokenRecord.token);

    const standaloneQrPng = await QRCode.toBuffer(expectedUrl, { type: 'png', width: 320, margin: 2, errorCorrectionLevel: 'H' });
    assert.equal(QrTokenService.decodeQrFromPngBuffer(standaloneQrPng), expectedUrl);

    const artifact = PdfStamperService.getPdfArtifact(issuedCertId);
    assert.ok(artifact);
    const parser = new PDFParse({ data: artifact.buffer });
    try {
      const highRes = await parser.getScreenshot({ scale: 2.0 });
      assert.equal(QrTokenService.decodeQrFromPngBuffer(Buffer.from(highRes.pages[0].data)), expectedUrl);

      const screenshot = await parser.getScreenshot({ scale: 1.0 });
      assert.equal(QrTokenService.decodeQrFromPngBuffer(Buffer.from(screenshot.pages[0].data)), expectedUrl);

      const printedScan = simulateLowResPrintedScan(Buffer.from(highRes.pages[0].data));
      assert.equal(QrTokenService.decodeQrFromPngBuffer(printedScan), expectedUrl);
    } finally {
      await parser.destroy();
    }

    const report = await verificationService.verifyByQR(expectedUrl);
    assert.equal(report.finalStatus, 'VALID');
    assert.equal(report.isAuthentic, true);
    assert.equal(report.certificateId, issuedCertId);
    assert.equal(report.studentDetails?.studentName, 'Priya Menon');

    const updatedToken = await QrTokenRepository.findByToken(tokenRecord.token);
    assert.ok((updatedToken?.scan_count || 0) >= 1, 'QR scan_count should increment on lookup');
  });

  await t.test('authentic PDF verifies VALID, while copied QR on fake/modified PDF is rejected as TAMPERED (INVALID_HASH)', async () => {
    const artifact = PdfStamperService.getPdfArtifact(issuedCertId);
    assert.ok(artifact);

    const authenticReport = await verificationService.verifyByPDFBuffer(artifact.buffer);
    assert.equal(authenticReport.finalStatus, 'VALID');
    assert.equal(authenticReport.isAuthentic, true);
    assert.equal(authenticReport.pdfIntegrityMatch, true);

    const tokenRecord = await QrTokenRepository.findActiveByCertificateId(issuedCertId);
    assert.ok(tokenRecord);
    const genuineUrl = QrTokenService.buildVerificationUrl(tokenRecord.token);
    const copiedQrPng = await QRCode.toBuffer(genuineUrl, { type: 'png', width: 320, margin: 2, errorCorrectionLevel: 'H' });

    const fakeDoc = await PDFDocument.create();
    const fakePage = fakeDoc.addPage([841.89, 595.28]);
    const font = await fakeDoc.embedFont(StandardFonts.HelveticaBold);
    fakePage.drawText('FORGED DEGREE CERTIFICATE - IMPOSTOR STUDENT', {
      x: 80,
      y: 420,
      size: 22,
      font,
      color: rgb(0.1, 0.1, 0.1),
    });
    const embeddedQr = await fakeDoc.embedPng(copiedQrPng);
    fakePage.drawImage(embeddedQr, { x: 640, y: 60, width: 140, height: 140 });
    const fakePdfBuffer = Buffer.from(await fakeDoc.save());

    const copiedQrReport = await verificationService.verifyByPDFBuffer(fakePdfBuffer);
    assert.equal(copiedQrReport.finalStatus, 'INVALID_HASH', 'Copied QR on fake PDF MUST NOT verify as VALID');
    assert.equal(copiedQrReport.isAuthentic, false);
    assert.equal(copiedQrReport.pdfIntegrityMatch, false);
    assert.equal(copiedQrReport.certificateId, issuedCertId, 'Should still identify which cert QR was copied from');
    assert.match(copiedQrReport.explanation, /QR code alone never proves PDF authenticity/i);
  });

  await t.test('revoked token and revoked certificate both return REVOKED', async () => {
    const extraToken = await QrTokenService.issueTokenForCertificate(issuedCertId);
    await QrTokenService.revokeToken(extraToken.token, 'Printed copy reported lost');

    const revokedTokenReport = await verificationService.verifyByToken(extraToken.token);
    assert.equal(revokedTokenReport.finalStatus, 'REVOKED');
    assert.equal(revokedTokenReport.isAuthentic, false);

    await CertificateService.revokeCertificate(issuedCertId, 'Academic integrity review');
    const primaryToken = await QrTokenRepository.findLatestByCertificateId(issuedCertId);
    assert.ok(primaryToken);
    const certRevokedReport = await verificationService.verifyByQR(
      QrTokenService.buildVerificationUrl(primaryToken.token)
    );
    assert.equal(certRevokedReport.finalStatus, 'REVOKED');
    assert.equal(certRevokedReport.isAuthentic, false);
  });

  await t.test('POST /api/verify/qr-image decodes uploaded PNG QR and rejects blank image', async () => {
    const appModule = await import('../index.js');
    const expressApp = appModule.default as unknown as import('express').Express;
    const server = await new Promise<Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}/api/verify/qr-image`;

      const tokenRec = await QrTokenRepository.findLatestByCertificateId(issuedCertId);
      assert.ok(tokenRec);
      const qrUrl = QrTokenService.buildVerificationUrl(tokenRec.token);
      const qrPng = await QRCode.toBuffer(qrUrl, { type: 'png', width: 280, margin: 2, errorCorrectionLevel: 'H' });

      const form = new FormData();
      form.append('image', new Blob([qrPng], { type: 'image/png' }), 'qr.png');
      const okRes = await fetch(baseUrl, { method: 'POST', body: form });
      const okJson = (await okRes.json()) as { success: boolean; data: { certificateId: string; finalStatus: string } };
      assert.equal(okRes.status, 200);
      assert.equal(okJson.success, true);
      assert.equal(okJson.data.certificateId, issuedCertId);
      assert.equal(okJson.data.finalStatus, 'REVOKED');

      const blankPng = new PNG({ width: 120, height: 120 });
      blankPng.data.fill(255);
      const blankForm = new FormData();
      blankForm.append('image', new Blob([PNG.sync.write(blankPng)], { type: 'image/png' }), 'blank.png');
      const badRes = await fetch(baseUrl, { method: 'POST', body: blankForm });
      const badJson = (await badRes.json()) as { success: boolean; message: string };
      assert.equal(badRes.status, 422);
      assert.equal(badJson.success, false);
      assert.match(badJson.message, /no readable qr code/i);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
