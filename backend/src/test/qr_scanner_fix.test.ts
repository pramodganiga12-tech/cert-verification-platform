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
import jpeg from 'jpeg-js';
import initSqlJs from 'sql.js';
import { pathToFileURL } from 'url';
import { initDatabaseInstance, closeDb } from '../config/database.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { StudentRepository } from '../repositories/StudentRepository.js';
import { QrTokenRepository } from '../repositories/QrTokenRepository.js';
import { CertificateService } from '../services/certificate.service.js';
import { QrTokenService } from '../services/qrToken.service.js';
import { PdfStamperService } from '../services/pdfStamper.service.js';

function pngBufferToJpegBuffer(pngBuf: Buffer, quality = 90): Buffer {
  const png = PNG.sync.read(pngBuf);
  const raw = { data: png.data, width: png.width, height: png.height };
  return Buffer.from(jpeg.encode(raw, quality).data);
}

test('QR Image Scanner Bug Fix — Safe Parser, PNG/JPG/WebP, Error Contract & Regressions', async (t) => {
  const tempDbPath = path.join(os.tmpdir(), `certtrust-qrfix-${crypto.randomUUID()}.sqlite`);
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

  const instId = `inst-qrfix-${crypto.randomUUID()}`;
  const studentId = `stu-qrfix-${crypto.randomUUID()}`;
  await InstitutionRepository.create({
    id: instId,
    name: 'Shree Devi Institute of Technology',
    code: 'SDIT',
    email: `qrfix-${crypto.randomUUID().slice(0, 6)}@sdit.ac.in`,
    address: 'Mangalore',
    wallet_address: null,
    status: 'ACTIVE',
  });
  await StudentRepository.create({
    id: studentId,
    user_id: null,
    institution_id: instId,
    student_identifier: '4SH22CS301',
    first_name: 'Divya',
    last_name: 'Kamath',
    email: 'divya.kamath@sdit.ac.in',
    dob: '2004-04-12',
  });

  const cert = await CertificateService.createCertificate({
    institutionId: instId,
    studentId,
    programName: 'Computer Science and Engineering',
    degree: 'BACHELOR_OF_ENGINEERING',
    grade: 'FIRST_CLASS_WITH_DISTINCTION',
    issueDate: '2026-08-22',
    templateId: 'traditional_academic',
  });

  const activeToken = await QrTokenRepository.findActiveByCertificateId(cert.id);
  assert.ok(activeToken);
  const qrUrl = QrTokenService.buildVerificationUrl(activeToken.token);
  const qrPng = await QRCode.toBuffer(qrUrl, { type: 'png', width: 320, margin: 2, errorCorrectionLevel: 'H' });
  const qrJpg = pngBufferToJpegBuffer(qrPng, 92);

  const appModule = await import('../index.js');
  const expressApp = appModule.default as unknown as import('express').Express;
  const server = await new Promise<Server>((resolve) => {
    const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/verify`;
  const art = PdfStamperService.getPdfArtifact(cert.id);

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    if (art && fs.existsSync(art.path)) fs.unlinkSync(art.path);
  });

  await t.test('parseSafeApiResponse handles empty, HTML, malformed JSON, HTTP errors, and valid JSON', async () => {
    const parserUrl = pathToFileURL(
      path.resolve(__dirname, '../../../frontend/src/utils/safeApiResponse.ts')
    ).href;
    const mod = (await import(parserUrl)) as {
      parseSafeApiResponse: <T>(res: Response, fallback?: string) => Promise<T>;
    };
    const parseSafeApiResponse = mod.parseSafeApiResponse;

    await assert.rejects(
      () => parseSafeApiResponse(new Response('', { status: 200 })),
      /empty response/i
    );
    await assert.rejects(
      () => parseSafeApiResponse(new Response('', { status: 502 })),
      /unavailable/i
    );
    await assert.rejects(
      () =>
        parseSafeApiResponse(
          new Response('<!DOCTYPE html><html><body>404 Not Found</body></html>', {
            status: 404,
            headers: { 'Content-Type': 'text/html' },
          })
        ),
      /unexpected HTML page/i
    );
    await assert.rejects(
      () =>
        parseSafeApiResponse(
          new Response('{broken json', {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          })
        ),
      /malformed JSON/i
    );
    await assert.rejects(
      () =>
        parseSafeApiResponse(
          new Response(JSON.stringify({ success: false, message: 'No readable QR code' }), {
            status: 422,
            headers: { 'Content-Type': 'application/json' },
          })
        ),
      /No readable QR code/i
    );

    const ok = await parseSafeApiResponse<{ finalStatus: string }>(
      new Response(
        JSON.stringify({
          success: true,
          status: 'VERIFIED',
          certificate: { finalStatus: 'VALID' },
          data: { finalStatus: 'VALID' },
          message: 'ok',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    assert.equal(ok.finalStatus, 'VALID');
  });

  await t.test('PNG QR image upload returns VERIFIED with consistent JSON contract', async () => {
    const form = new FormData();
    form.append('image', new Blob([qrPng], { type: 'image/png' }), 'valid.png');
    const res = await fetch(`${baseUrl}/qr-image`, { method: 'POST', body: form });
    assert.match(res.headers.get('content-type') || '', /application\/json/i);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; status: string; certificate: { certificateId: string } | null; data: { certificateId: string } };
    assert.equal(body.success, true);
    assert.equal(body.status, 'VERIFIED');
    assert.equal(body.certificate?.certificateId, cert.id);
    assert.equal(body.data.certificateId, cert.id);
  });

  await t.test('JPG/JPEG QR image upload decodes server-side and returns VERIFIED', async () => {
    const form = new FormData();
    form.append('image', new Blob([qrJpg], { type: 'image/jpeg' }), 'valid.jpg');
    const res = await fetch(`${baseUrl}/qr-image`, { method: 'POST', body: form });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; status: string; certificate: { certificateId: string } | null };
    assert.equal(body.success, true);
    assert.equal(body.status, 'VERIFIED');
    assert.equal(body.certificate?.certificateId, cert.id);
  });

  await t.test('WebP upload, empty upload, wrong field name, corrupted image, and >10MB return clean JSON', async () => {
    // WebP header stub
    const webpStub = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 \x18\x00\x00\x00', 'binary');
    const webpForm = new FormData();
    webpForm.append('image', new Blob([webpStub], { type: 'image/webp' }), 'test.webp');
    const webpRes = await fetch(`${baseUrl}/qr-image`, { method: 'POST', body: webpForm });
    assert.equal(webpRes.status, 422);
    const webpBody = (await webpRes.json()) as { success: boolean; status: string; certificate: null };
    assert.equal(webpBody.success, false);
    assert.equal(webpBody.status, 'INVALID_QR');
    assert.equal(webpBody.certificate, null);

    // Empty upload
    const emptyRes = await fetch(`${baseUrl}/qr-image`, { method: 'POST' });
    assert.equal(emptyRes.status, 400);
    const emptyBody = (await emptyRes.json()) as { success: boolean; certificate: null };
    assert.equal(emptyBody.success, false);
    assert.equal(emptyBody.certificate, null);

    // Wrong field name (previously returned 500 with stack trace!)
    const wrongFieldForm = new FormData();
    wrongFieldForm.append('file', new Blob([qrPng], { type: 'image/png' }), 'wrong.png');
    const wrongFieldRes = await fetch(`${baseUrl}/qr-image`, { method: 'POST', body: wrongFieldForm });
    assert.equal(wrongFieldRes.status, 400);
    const wrongFieldBody = (await wrongFieldRes.json()) as { success: boolean; status: string; certificate: null };
    assert.equal(wrongFieldBody.success, false);
    assert.equal(wrongFieldBody.status, 'INVALID_UPLOAD');
    assert.equal(wrongFieldBody.certificate, null);

    // Corrupted image bytes
    const badForm = new FormData();
    badForm.append('image', new Blob([Buffer.from('not-an-image-at-all')], { type: 'image/png' }), 'corrupt.png');
    const badRes = await fetch(`${baseUrl}/qr-image`, { method: 'POST', body: badForm });
    assert.equal(badRes.status, 400);
    const badBody = (await badRes.json()) as { success: boolean; status: string; certificate: null };
    assert.equal(badBody.success, false);
    assert.equal(badBody.status, 'INVALID_QR');
    assert.equal(badBody.certificate, null);

    // Oversized upload (> 10 MB) -> 413 JSON
    const huge = Buffer.alloc(10 * 1024 * 1024 + 512);
    huge.writeUInt32BE(0x89504e47, 0);
    const hugeForm = new FormData();
    hugeForm.append('image', new Blob([huge], { type: 'image/png' }), 'huge.png');
    const hugeRes = await fetch(`${baseUrl}/qr-image`, { method: 'POST', body: hugeForm });
    assert.equal(hugeRes.status, 413);
    const hugeBody = (await hugeRes.json()) as { success: boolean; status: string; certificate: null };
    assert.equal(hugeBody.success, false);
    assert.equal(hugeBody.status, 'INVALID_UPLOAD');
    assert.equal(hugeBody.certificate, null);
  });

  await t.test('Unknown QR, PDF QR extraction, manual ID lookup & revoked QR image all return valid JSON', async () => {
    // Unknown token QR image
    const unknownUrl = QrTokenService.buildVerificationUrl(QrTokenService.generateOpaqueToken());
    const unknownPng = await QRCode.toBuffer(unknownUrl, { type: 'png', width: 280, margin: 2, errorCorrectionLevel: 'H' });
    const unkForm = new FormData();
    unkForm.append('image', new Blob([unknownPng], { type: 'image/png' }), 'unknown.png');
    const unkRes = await fetch(`${baseUrl}/qr-image`, { method: 'POST', body: unkForm });
    assert.equal(unkRes.status, 200);
    const unkBody = (await unkRes.json()) as { success: boolean; status: string; certificate: null; data: { isAuthentic: boolean } };
    assert.equal(unkBody.status, 'NOT_FOUND');
    assert.equal(unkBody.certificate, null);
    assert.equal(unkBody.data.isAuthentic, false);

    // PDF QR extraction regression
    assert.ok(art);
    const pdfForm = new FormData();
    pdfForm.append('pdf', new Blob([art.buffer], { type: 'application/pdf' }), 'cert.pdf');
    const pdfRes = await fetch(`${baseUrl}/pdf`, { method: 'POST', body: pdfForm });
    assert.equal(pdfRes.status, 200);
    const pdfBody = (await pdfRes.json()) as { status: string; data: { isAuthentic: boolean } };
    assert.equal(pdfBody.status, 'VERIFIED');
    assert.equal(pdfBody.data.isAuthentic, true);

    // Manual certificate ID lookup regression
    const idRes = await fetch(`${baseUrl}/${encodeURIComponent(cert.certificate_number)}`);
    assert.equal(idRes.status, 200);
    const idBody = (await idRes.json()) as { status: string; certificate: { certificateId: string } };
    assert.equal(idBody.status, 'VERIFIED');
    assert.equal(idBody.certificate.certificateId, cert.id);

    // Revoke and re-scan valid PNG QR image -> REVOKED
    await CertificateService.revokeCertificate(cert.id, 'QR fix test revocation');
    const revForm = new FormData();
    revForm.append('image', new Blob([qrPng], { type: 'image/png' }), 'revoked.png');
    const revRes = await fetch(`${baseUrl}/qr-image`, { method: 'POST', body: revForm });
    assert.equal(revRes.status, 200);
    const revBody = (await revRes.json()) as { status: string; data: { finalStatus: string; isAuthentic: boolean } };
    assert.equal(revBody.status, 'REVOKED');
    assert.equal(revBody.data.finalStatus, 'REVOKED');
    assert.equal(revBody.data.isAuthentic, false);
  });
});
