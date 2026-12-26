import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import QRCode from 'qrcode';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import initSqlJs from 'sql.js';
import { initDatabaseInstance, closeDb } from '../config/database.js';
import { UserRepository } from '../repositories/UserRepository.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { CertificateRepository } from '../repositories/CertificateRepository.js';
import { InstitutionKeyRepository } from '../repositories/InstitutionKeyRepository.js';
import { hashPassword } from '../utils/password.js';
import { QrTokenService } from '../services/qrToken.service.js';
import { CryptoSignatureService } from '../services/cryptoSignature.service.js';
import { PdfStamperService } from '../services/pdfStamper.service.js';
import { BlockchainService } from '../services/BlockchainService.js';
import { IpfsService } from '../services/ipfs.service.js';
import { env } from '../config/env.js';

test('Phase 10/11 - Complete E2E HTTP User Journey & Negative Security Matrix', async (t) => {
  const tempDbPath = path.join(os.tmpdir(), `certtrust-e2e-${crypto.randomUUID()}.sqlite`);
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

  const passHash = await hashPassword('InstPass@2026');
  const instAId = `e2e-inst-a-${crypto.randomUUID()}`;
  const instBId = `e2e-inst-b-${crypto.randomUUID()}`;
  const instACode = `E2EA${Date.now().toString().slice(-4)}`;
  const instBCode = `E2EB${Date.now().toString().slice(-4)}`;

  await InstitutionRepository.create({
    id: instAId,
    name: 'Shree Devi Institute of Technology',
    code: instACode,
    email: `e2ea-${crypto.randomUUID().slice(0, 6)}@sdit.ac.in`,
    address: 'Mangalore',
    wallet_address: null,
    status: 'ACTIVE',
  });
  await InstitutionRepository.create({
    id: instBId,
    name: 'Rival External College',
    code: instBCode,
    email: `e2eb-${crypto.randomUUID().slice(0, 6)}@rival.edu`,
    address: 'Mysuru',
    wallet_address: null,
    status: 'ACTIVE',
  });

  const userAEmail = `issuer-a-${crypto.randomUUID().slice(0, 6)}@sdit.ac.in`;
  const userBEmail = `issuer-b-${crypto.randomUUID().slice(0, 6)}@rival.edu`;
  await UserRepository.create({
    id: `user-a-${crypto.randomUUID()}`,
    email: userAEmail,
    password_hash: passHash,
    full_name: 'Dr. K. Sharma',
    role_id: 'ISSUER',
    institution_id: instAId,
    status: 'ACTIVE',
  });
  await UserRepository.create({
    id: `user-b-${crypto.randomUUID()}`,
    email: userBEmail,
    password_hash: passHash,
    full_name: 'External Issuer',
    role_id: 'ISSUER',
    institution_id: instBId,
    status: 'ACTIVE',
  });

  const appModule = await import('../index.js');
  const expressApp = appModule.default as unknown as import('express').Express;
  const server = await new Promise<Server>((resolve) => {
    const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const cleanupPaths: string[] = [];

  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    for (const p of cleanupPaths) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  });

  // Step 1: Login as Institution A and Institution B
  const login = async (email: string, password: string) => {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const json = (await res.json()) as { success: boolean; data?: { accessToken: string } };
    assert.equal(res.status, 200);
    assert.equal(json.success, true);
    return json.data!.accessToken;
  };

  const tokenA = await login(userAEmail, 'InstPass@2026');
  const tokenB = await login(userBEmail, 'InstPass@2026');
  const headersA = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` };
  const headersB = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` };

  // Unauthenticated access blocked
  const unauthRes = await fetch(`${baseUrl}/certificates`);
  assert.equal(unauthRes.status, 401);

  // Step 2: Register Student
  const stuRes = await fetch(`${baseUrl}/students`, {
    method: 'POST',
    headers: headersA,
    body: JSON.stringify({
      institutionId: instAId,
      studentIdentifier: '4SH22CS200',
      firstName: 'Aarav',
      lastName: 'Bhat',
      email: `aarav-${crypto.randomUUID().slice(0, 6)}@sdit.ac.in`,
      dob: '2004-09-12',
    }),
  });
  const stuJson = (await stuRes.json()) as { success: boolean; data: { id: string } };
  assert.equal(stuRes.status, 201);
  const studentId = stuJson.data.id;

  // Step 3: Issue Certificate (A4 landscape PDF + template + CSPRNG QR + PAdES + Ed25519 + SHA-256 + DB + IPFS/Chain)
  const certRes = await fetch(`${baseUrl}/certificates`, {
    method: 'POST',
    headers: headersA,
    body: JSON.stringify({
      institutionId: instAId,
      studentId,
      programName: 'Computer Science and Engineering',
      degree: 'BACHELOR_OF_ENGINEERING',
      grade: 'FIRST_CLASS_WITH_DISTINCTION',
      issueDate: '2026-08-18',
      templateId: 'modern_professional',
    }),
  });
  const certJson = (await certRes.json()) as {
    success: boolean;
    data: {
      id: string;
      certificate_number: string;
      canonical_hash: string;
      generated_pdf_hash: string;
      pdf_hash: string;
      ipfs_cid: string;
      pades_signed: number;
      signature: string;
      attestation_payload: string;
      signing_key_id: string;
    };
  };
  assert.equal(certRes.status, 201);
  const cert = certJson.data;
  assert.equal(cert.pades_signed, 1);
  assert.ok(cert.ipfs_cid.startsWith('Qm') && !cert.ipfs_cid.startsWith('QmQm'));
  assert.equal(cert.pdf_hash, cert.generated_pdf_hash);
  const art = PdfStamperService.getPdfArtifact(cert.id);
  if (art) cleanupPaths.push(art.path);

  // Step 4: Preview PDF & Download PDF must be byte-for-byte identical
  const previewRes = await fetch(`${baseUrl}/certificates/${cert.id}/preview-pdf`);
  const downloadRes = await fetch(`${baseUrl}/certificates/${cert.id}/download-pdf`);
  assert.equal(previewRes.status, 200);
  assert.equal(downloadRes.status, 200);
  const previewBuf = Buffer.from(await previewRes.arrayBuffer());
  const downloadBuf = Buffer.from(await downloadRes.arrayBuffer());
  assert.equal(Buffer.compare(previewBuf, downloadBuf), 0, 'Preview and Download PDFs must match byte-for-byte');
  assert.equal(CryptoSignatureService.computeFileSha256(downloadBuf), cert.generated_pdf_hash);

  // Step 5: Decode QR from rendered downloaded PDF & verify via /api/verify/qr
  const scannedQrUrl = await QrTokenService.decodeQrFromPdfBuffer(downloadBuf);
  assert.ok(scannedQrUrl && scannedQrUrl.includes('/verify?token='), 'QR must encode opaque verification token URL');

  const qrVerifyRes = await fetch(`${baseUrl}/verify/qr`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qrData: scannedQrUrl }),
  });
  const qrVerifyJson = (await qrVerifyRes.json()) as {
    data: { finalStatus: string; isAuthentic: boolean; certificateId: string; signatureValid: boolean };
  };
  assert.equal(qrVerifyRes.status, 200);
  assert.equal(qrVerifyJson.data.finalStatus, 'VALID');
  assert.equal(qrVerifyJson.data.isAuthentic, true);
  assert.equal(qrVerifyJson.data.certificateId, cert.id);
  assert.equal(qrVerifyJson.data.signatureValid, true);

  // Step 6: Upload authentic downloaded PDF -> VALID with pdfIntegrityMatch & padesValid
  const pdfForm = new FormData();
  pdfForm.append('pdf', new Blob([downloadBuf], { type: 'application/pdf' }), 'authentic.pdf');
  const pdfVerifyRes = await fetch(`${baseUrl}/verify/pdf`, { method: 'POST', body: pdfForm });
  const pdfVerifyJson = (await pdfVerifyRes.json()) as {
    data: { finalStatus: string; isAuthentic: boolean; pdfIntegrityMatch: boolean; signatureValid: boolean; padesValid: boolean };
  };
  assert.equal(pdfVerifyJson.data.finalStatus, 'VALID');
  assert.equal(pdfVerifyJson.data.isAuthentic, true);
  assert.equal(pdfVerifyJson.data.pdfIntegrityMatch, true);
  assert.equal(pdfVerifyJson.data.signatureValid, true);
  assert.equal(pdfVerifyJson.data.padesValid, true);

  // Step 7: Hash verification -> VALID
  const hashRes = await fetch(`${baseUrl}/verify/hash`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hash: cert.canonical_hash }),
  });
  const hashJson = (await hashRes.json()) as { data: { finalStatus: string; isAuthentic: boolean } };
  assert.equal(hashJson.data.finalStatus, 'VALID');
  assert.equal(hashJson.data.isAuthentic, true);

  // Step 8a: Invalid QR & untrusted domain QR rejected
  const invalidQrRes = await fetch(`${baseUrl}/verify/qr`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ qrData: 'https://phishing.example.com/verify?token=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }),
  });
  const invalidQrJson = (await invalidQrRes.json()) as { data: { finalStatus: string; isAuthentic: boolean } };
  assert.equal(invalidQrJson.data.finalStatus, 'SUSPICIOUS');
  assert.equal(invalidQrJson.data.isAuthentic, false);

  // Step 8b: Copied genuine QR onto fake PDF rejected
  const fakeDoc = await PDFDocument.create();
  const fakePage = fakeDoc.addPage([841.89, 595.28]);
  const font = await fakeDoc.embedFont(StandardFonts.HelveticaBold);
  fakePage.drawText('FORGED CERTIFICATE', { x: 100, y: 400, size: 28, font, color: rgb(0, 0, 0) });
  const copiedQr = await fakeDoc.embedPng(
    await QRCode.toBuffer(scannedQrUrl, { type: 'png', width: 320, margin: 2, errorCorrectionLevel: 'H' })
  );
  fakePage.drawImage(copiedQr, { x: 640, y: 60, width: 140, height: 140 });
  const fakePdfForm = new FormData();
  fakePdfForm.append('pdf', new Blob([Buffer.from(await fakeDoc.save())], { type: 'application/pdf' }), 'fake.pdf');
  const fakeRes = await fetch(`${baseUrl}/verify/pdf`, { method: 'POST', body: fakePdfForm });
  const fakeJson = (await fakeRes.json()) as { data: { finalStatus: string; isAuthentic: boolean; pdfIntegrityMatch: boolean } };
  assert.equal(fakeJson.data.finalStatus, 'INVALID_HASH');
  assert.equal(fakeJson.data.isAuthentic, false);
  assert.equal(fakeJson.data.pdfIntegrityMatch, false);

  // Step 8c: Modified PDF (1 byte appended) rejected
  const modForm = new FormData();
  modForm.append('pdf', new Blob([Buffer.concat([downloadBuf, Buffer.from(' ')])], { type: 'application/pdf' }), 'modified.pdf');
  const modRes = await fetch(`${baseUrl}/verify/pdf`, { method: 'POST', body: modForm });
  const modJson = (await modRes.json()) as { data: { finalStatus: string; isAuthentic: boolean; padesValid: boolean } };
  assert.equal(modJson.data.finalStatus, 'INVALID_HASH');
  assert.equal(modJson.data.isAuthentic, false);
  assert.equal(modJson.data.padesValid, false);

  // Step 8d: Invalid Ed25519 signature rejected
  const keyA = await InstitutionKeyRepository.findActiveByInstitution(instAId);
  assert.ok(keyA);
  assert.equal(
    CryptoSignatureService.verifyAttestationSignature(cert.attestation_payload + 'x', cert.signature, keyA.public_key_pem),
    false
  );

  // Step 8e: Duplicate PDF registration detected and blocked (409)
  const dupForm = new FormData();
  dupForm.append('pdf', new Blob([downloadBuf], { type: 'application/pdf' }), 'dup.pdf');
  const dupInspectRes = await fetch(`${baseUrl}/certificates/registrations/inspect`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: dupForm,
  });
  const dupInspectJson = (await dupInspectRes.json()) as {
    data: { registration: { id: string; is_duplicate: number; original_storage_path: string } };
  };
  assert.equal(dupInspectRes.status, 201);
  cleanupPaths.push(dupInspectJson.data.registration.original_storage_path);
  assert.equal(dupInspectJson.data.registration.is_duplicate, 1);

  const dupConfirmRes = await fetch(
    `${baseUrl}/certificates/registrations/${dupInspectJson.data.registration.id}/confirm`,
    {
      method: 'POST',
      headers: headersA,
      body: JSON.stringify({
        studentName: 'Aarav Bhat',
        programName: 'Computer Science and Engineering',
        degree: 'BACHELOR_OF_ENGINEERING',
      }),
    }
  );
  assert.equal(dupConfirmRes.status, 409);

  // Step 8f: Cross-tenant unauthorized institution blocked (403)
  const crossConfirm = await fetch(
    `${baseUrl}/certificates/registrations/${dupInspectJson.data.registration.id}/confirm`,
    {
      method: 'POST',
      headers: headersB,
      body: JSON.stringify({ studentName: 'Hijack', programName: 'CS', degree: 'BE', allowDuplicate: true }),
    }
  );
  assert.equal(crossConfirm.status, 403);

  // Step 8g: Strict blockchain & IPFS outage rejections (503)
  const strictBc = new BlockchainService({ rpcUrl: 'http://127.0.0.1:59991', strictMode: true });
  await assert.rejects(
    () => strictBc.verifyCertificateOnChain(cert.canonical_hash),
    (err: unknown) =>
      typeof err === 'object' &&
      err !== null &&
      (err as { errorCode?: string; statusCode?: number }).errorCode === 'BLOCKCHAIN_UNAVAILABLE' &&
      (err as { statusCode?: number }).statusCode === 503
  );

  const prevStrictIpfs = env.IPFS_STRICT;
  const prevApi = env.IPFS_API_URL;
  try {
    env.IPFS_STRICT = true;
    env.IPFS_API_URL = 'http://127.0.0.1:59992';
    await assert.rejects(
      () => IpfsService.uploadBuffer(Buffer.from('outage')),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        (err as { errorCode?: string; statusCode?: number }).errorCode === 'IPFS_UNAVAILABLE' &&
        (err as { statusCode?: number }).statusCode === 503
    );
  } finally {
    env.IPFS_STRICT = prevStrictIpfs;
    env.IPFS_API_URL = prevApi;
  }

  // Step 9: Revoke certificate and verify revoked status across QR token, PDF, and hash
  const revokeRes = await fetch(`${baseUrl}/certificates/${cert.id}/revoke`, {
    method: 'POST',
    headers: headersA,
    body: JSON.stringify({ reason: 'E2E QA revocation test' }),
  });
  assert.equal(revokeRes.status, 200);

  const revokedQrJson = (await (
    await fetch(`${baseUrl}/verify/qr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qrData: scannedQrUrl }),
    })
  ).json()) as { data: { finalStatus: string; isAuthentic: boolean } };
  assert.equal(revokedQrJson.data.finalStatus, 'REVOKED');
  assert.equal(revokedQrJson.data.isAuthentic, false);

  const revokedHashJson = (await (
    await fetch(`${baseUrl}/verify/hash`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hash: cert.canonical_hash }),
    })
  ).json()) as { data: { finalStatus: string; isAuthentic: boolean } };
  assert.equal(revokedHashJson.data.finalStatus, 'REVOKED');
  assert.equal(revokedHashJson.data.isAuthentic, false);

  const dbCert = await CertificateRepository.findById(cert.id);
  assert.equal(dbCert?.status, 'REVOKED');
});
