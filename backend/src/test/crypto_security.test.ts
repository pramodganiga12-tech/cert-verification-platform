import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import initSqlJs from 'sql.js';
import { initDatabaseInstance, closeDb } from '../config/database.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { InstitutionKeyRepository } from '../repositories/InstitutionKeyRepository.js';
import { StudentRepository } from '../repositories/StudentRepository.js';
import { CertificateRepository } from '../repositories/CertificateRepository.js';
import { CertificateService } from '../services/certificate.service.js';
import { CryptoSignatureService } from '../services/cryptoSignature.service.js';
import { PdfStamperService } from '../services/pdfStamper.service.js';
import { VerificationService } from '../services/VerificationService.js';

test('Phase 6 - SHA-256 finalization order, Ed25519 attestations, PAdES ByteRange signing & tamper detection', async (t) => {
  const tempDbPath = path.join(os.tmpdir(), `certtrust-phase6-${crypto.randomUUID()}.sqlite`);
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

  const instAId = `inst-a-${crypto.randomUUID()}`;
  const instBId = `inst-b-${crypto.randomUUID()}`;
  const studentId = `stu-p6-${crypto.randomUUID()}`;

  await InstitutionRepository.create({
    id: instAId,
    name: 'Shree Devi Institute of Technology',
    code: 'SDIT',
    email: `sec-a-${crypto.randomUUID().slice(0, 8)}@sdit.ac.in`,
    address: 'Mangalore',
    wallet_address: null,
    status: 'ACTIVE',
  });
  await InstitutionRepository.create({
    id: instBId,
    name: 'Other University Authority',
    code: 'OTHER',
    email: `sec-b-${crypto.randomUUID().slice(0, 8)}@other.edu`,
    address: 'Bengaluru',
    wallet_address: null,
    status: 'ACTIVE',
  });
  await StudentRepository.create({
    id: studentId,
    user_id: null,
    institution_id: instAId,
    student_identifier: '4SH22CS108',
    first_name: 'Karthik',
    last_name: 'Shetty',
    email: 'karthik.shetty@sdit.ac.in',
    dob: '2004-03-22',
  });

  const artifactPaths: string[] = [];
  const originalSourcePdfHash = crypto.createHash('sha256').update(Buffer.from('ORIGINAL_INSTITUTION_PDF_BYTES')).digest('hex');
  const verificationService = new VerificationService();

  let issuedCertId = '';
  let signedPdfBytes: Buffer = Buffer.alloc(0);

  t.after(() => {
    closeDb();
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    for (const p of artifactPaths) {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
  });

  await t.test('generates AES-256-GCM encrypted institution keys and never leaks private keys', async () => {
    const keyA = await CryptoSignatureService.getOrCreateInstitutionKeys(instAId, 'Shree Devi Institute of Technology', 'SDIT');
    const keyB = await CryptoSignatureService.getOrCreateInstitutionKeys(instBId, 'Other University Authority', 'OTHER');

    assert.notEqual(keyA.key_id, keyB.key_id);
    assert.ok(keyA.public_key_pem.includes('BEGIN PUBLIC KEY'));
    assert.ok(keyA.signing_cert_pem?.includes('BEGIN CERTIFICATE'));

    // Private keys must be stored as AES-256-GCM encrypted envelopes (iv:authTag:ciphertext), NEVER PEM plaintext
    assert.equal(keyA.encrypted_private_key.includes('PRIVATE KEY'), false);
    assert.equal(keyA.encrypted_private_key.split(':').length, 3);
    assert.equal((keyA.encrypted_rsa_private_key || '').includes('PRIVATE KEY'), false);
    assert.equal((keyA.encrypted_rsa_private_key || '').split(':').length, 3);

    const pub = InstitutionKeyRepository.toPublic(keyA);
    assert.equal('encrypted_private_key' in pub, false);
    assert.equal('encrypted_rsa_private_key' in pub, false);
  });

  await t.test('finalizes, signs PDF with PAdES, signs Ed25519 attestation, and separates original vs generated PDF hashes', async () => {
    const cert = await CertificateService.createCertificate({
      institutionId: instAId,
      studentId,
      programName: 'Computer Science and Engineering',
      degree: 'BACHELOR_OF_ENGINEERING',
      grade: 'FIRST_CLASS_WITH_DISTINCTION',
      issueDate: '2026-08-15T00:00:00.000Z',
      originalPdfHash: originalSourcePdfHash,
      templateId: 'traditional_academic',
    });
    issuedCertId = cert.id;

    const artifact = PdfStamperService.getPdfArtifact(cert.id);
    assert.ok(artifact, 'Signed PDF artifact must exist');
    artifactPaths.push(artifact.path);
    signedPdfBytes = artifact.buffer;

    const exactSha256 = CryptoSignatureService.computeFileSha256(signedPdfBytes);
    assert.equal(cert.original_pdf_hash, originalSourcePdfHash, 'original_pdf_hash must be preserved separately');
    assert.equal(cert.generated_pdf_hash, exactSha256, 'generated_pdf_hash must equal exact SHA-256 of signed PDF');
    assert.equal(cert.pdf_hash, exactSha256, 'pdf_hash must stay synced with finalized signed PDF');
    assert.notEqual(cert.original_pdf_hash, cert.generated_pdf_hash, 'original and generated PDF hashes must differ');
    assert.equal(cert.pades_signed, 1);
    assert.ok(cert.signature && cert.attestation_payload && cert.signing_key_id);
  });

  await t.test('verifies valid Ed25519 issuer attestation and rejects tampered payload or wrong issuer key', async () => {
    const cert = await CertificateRepository.findById(issuedCertId);
    assert.ok(cert && cert.signature && cert.attestation_payload && cert.signing_key_id);

    const keyA = await InstitutionKeyRepository.findActiveByInstitution(instAId);
    const keyB = await InstitutionKeyRepository.findActiveByInstitution(instBId);
    assert.ok(keyA && keyB);

    assert.equal(
      CryptoSignatureService.verifyAttestationSignature(cert.attestation_payload, cert.signature, keyA.public_key_pem),
      true
    );

    const tamperedPayload = cert.attestation_payload.replace(cert.certificate_number, 'CERT-FORGED-9999');
    assert.equal(
      CryptoSignatureService.verifyAttestationSignature(tamperedPayload, cert.signature, keyA.public_key_pem),
      false
    );

    // Wrong institution key must fail verification
    assert.equal(
      CryptoSignatureService.verifyAttestationSignature(cert.attestation_payload, cert.signature, keyB.public_key_pem),
      false
    );
  });

  await t.test('validates PDF-native PAdES ByteRange signature and detects every tamper vector', async () => {
    const keyA = await InstitutionKeyRepository.findActiveByInstitution(instAId);
    const keyB = await InstitutionKeyRepository.findActiveByInstitution(instBId);
    assert.ok(keyA?.signing_cert_pem && keyB?.signing_cert_pem);

    // 1. Valid unmodified signed PDF
    const valid = CryptoSignatureService.verifyPdfPAdESSignature(signedPdfBytes, keyA.signing_cert_pem);
    assert.equal(valid.hasSignature, true);
    assert.equal(valid.byteRangeValid, true);
    assert.equal(valid.digestMatches, true);
    assert.equal(valid.cryptoSignatureValid, true);
    assert.equal(valid.signedRevisionIntact, true);
    assert.equal(valid.issuerMatched, true);
    assert.equal(valid.isValid, true);
    assert.equal(valid.signerCommonName, 'Shree Devi Institute of Technology');

    // 2. Wrong issuing institution certificate
    const wrongIssuer = CryptoSignatureService.verifyPdfPAdESSignature(signedPdfBytes, keyB.signing_cert_pem);
    assert.equal(wrongIssuer.isValid, false);
    assert.equal(wrongIssuer.issuerMatched, false);

    // 3. Single-byte edit inside the signed PDF body
    const modifiedBody = Buffer.from(signedPdfBytes);
    const editIdx = Math.min(200, Math.floor(valid.byteRange![1] / 2));
    modifiedBody[editIdx] = modifiedBody[editIdx] ^ 0x01;
    const modCheck = CryptoSignatureService.verifyPdfPAdESSignature(modifiedBody, keyA.signing_cert_pem);
    assert.equal(modCheck.isValid, false);
    assert.equal(modCheck.digestMatches, false);

    // 4. Unsigned trailing bytes appended after %%EOF
    const appended = Buffer.concat([signedPdfBytes, Buffer.from('\n% unauthorized trailing edit\n')]);
    const appendedCheck = CryptoSignatureService.verifyPdfPAdESSignature(appended, keyA.signing_cert_pem);
    assert.equal(appendedCheck.isValid, false);
    assert.equal(appendedCheck.byteRangeValid, false);
    assert.equal(appendedCheck.signedRevisionIntact, false);

    // 5. Tampered signature byte inside /Contents <...>
    const badSig = Buffer.from(signedPdfBytes);
    const sigPos = valid.byteRange![1] + 20;
    badSig[sigPos] = badSig[sigPos] === 0x41 ? 0x42 : 0x41;
    const badSigCheck = CryptoSignatureService.verifyPdfPAdESSignature(badSig, keyA.signing_cert_pem);
    assert.equal(badSigCheck.isValid, false);
  });

  await t.test('VerificationService verifies authentic signed PDF and rejects modified PDF bytes', async () => {
    const okReport = await verificationService.verifyByPDFBuffer(signedPdfBytes);
    assert.equal(okReport.finalStatus, 'VALID');
    assert.equal(okReport.isAuthentic, true);
    assert.equal(okReport.pdfIntegrityMatch, true);
    assert.equal(okReport.signatureValid, true);
    assert.equal(okReport.padesValid, true);

    const tamperedPdf = Buffer.concat([signedPdfBytes, Buffer.from(' ')]);
    const badReport = await verificationService.verifyByPDFBuffer(tamperedPdf);
    assert.equal(badReport.finalStatus, 'INVALID_HASH');
    assert.equal(badReport.isAuthentic, false);
    assert.equal(badReport.padesValid, false);
  });

  await t.test('supersedes certificate cleanly preserving old record history', async () => {
    const { superseded, replacement } = await CertificateService.supersedeCertificate(
      issuedCertId,
      {
        institutionId: instAId,
        studentId,
        programName: 'Computer Science and Engineering (Revised)',
        degree: 'BACHELOR_OF_ENGINEERING',
        grade: 'FIRST_CLASS_WITH_DISTINCTION',
        issueDate: '2026-08-20T00:00:00.000Z',
        templateId: 'traditional_academic',
      },
      'Corrected program title'
    );
    const replArtifact = PdfStamperService.getPdfArtifact(replacement.id);
    if (replArtifact) artifactPaths.push(replArtifact.path);

    assert.equal(superseded.status, 'REVOKED');
    assert.equal(superseded.superseded_by, replacement.id);
    assert.equal(replacement.status, 'ISSUED');
  });

  await t.test('GET /api/institutions/:id/public-key exposes only public key and X.509 certificate', async () => {
    const appModule = await import('../index.js');
    const expressApp = appModule.default as unknown as import('express').Express;
    const server = await new Promise<Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/institutions/${instAId}/public-key`);
      const body = (await res.json()) as { success: boolean; data: Record<string, unknown> };
      assert.equal(res.status, 200);
      assert.equal(body.success, true);
      assert.ok(String(body.data.publicKeyPem).includes('BEGIN PUBLIC KEY'));
      assert.ok(String(body.data.signingCertPem).includes('BEGIN CERTIFICATE'));
      assert.equal('encrypted_private_key' in body.data, false);
      assert.equal('encrypted_rsa_private_key' in body.data, false);
      assert.equal(JSON.stringify(body.data).includes('PRIVATE KEY'), false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
