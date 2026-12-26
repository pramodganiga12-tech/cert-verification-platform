import crypto from 'crypto';
import { CertificateRepository, CertificateRecord } from '../repositories/CertificateRepository.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { StudentRepository, StudentRecord } from '../repositories/StudentRepository.js';
import { AuditLogRepository } from '../repositories/AuditLogRepository.js';
import { CertificateHashService } from './certificateHash.service.js';
import { IpfsService } from './ipfs.service.js';
import { BlockchainService } from './BlockchainService.js';
import { PdfStamperService } from './pdfStamper.service.js';
import { QrTokenService } from './qrToken.service.js';
import { CryptoSignatureService } from './cryptoSignature.service.js';
import {
  assertNoProtectedOverrides,
  isValidTemplateId,
  sanitizeTemplateCustomization,
} from './certificateTemplates.js';
import { env } from '../config/env.js';
import { Logger } from '../utils/logger.js';
import { generateCertificateNumber } from '../utils/certNumberGenerator.js';
import { BadRequestError, NotFoundError } from '../errors/AppError.js';

const getBlockchainService = () => BlockchainService.getInstance();

export interface CreateCertificateInput {
  institutionId: string;
  studentId?: string;
  studentName?: string;
  studentIdentifier?: string;
  studentEmail?: string;
  programName: string;
  degree: string;
  grade?: string;
  issueDate?: string;
  pdfHash?: string;
  originalPdfHash?: string;
  templateId?: string;
  templateConfig?: Record<string, unknown>;
}

export class CertificateService {
  static async createCertificate(input: CreateCertificateInput, actorUserId?: string): Promise<CertificateRecord> {
    if (!input.institutionId || !input.programName || !input.degree) {
      throw new BadRequestError('Institution ID, program name, and degree are required');
    }

    const inst = await InstitutionRepository.findById(input.institutionId);
    if (!inst) {
      throw new NotFoundError(`Institution with ID '${input.institutionId}' not found`);
    }

    let student: StudentRecord | null = null;
    if (input.studentId) {
      student = await StudentRepository.findById(input.studentId);
    }

    if (!student) {
      // Auto-create student profile if studentId is not specified or not found
      const identifier = (input.studentIdentifier && input.studentIdentifier.trim()) || `STU-${Date.now().toString().slice(-6)}`;
      const fullName = (input.studentName && input.studentName.trim()) || 'Scholar Student';
      const parts = fullName.split(' ');
      const firstName = parts[0];
      const lastName = parts.slice(1).join(' ') || 'Candidate';
      const email = (input.studentEmail && input.studentEmail.trim().toLowerCase()) || `${identifier.toLowerCase()}@${inst.code.toLowerCase()}.edu`;

      student = await StudentRepository.create({
        id: crypto.randomUUID(),
        user_id: null,
        institution_id: inst.id,
        student_identifier: identifier,
        first_name: firstName,
        last_name: lastName,
        email,
        dob: null,
      });
    }

    if (input.templateId !== undefined && !isValidTemplateId(input.templateId)) {
      throw new BadRequestError(`Unsupported certificate templateId: '${input.templateId}'`);
    }
    const templateId = isValidTemplateId(input.templateId) ? input.templateId : 'traditional_academic';

    if (input.templateConfig !== undefined) {
      const forbidden = assertNoProtectedOverrides(input.templateConfig);
      if (forbidden.length > 0) {
        throw new BadRequestError(
          `Template customization cannot override protected fields: ${forbidden.join(', ')}`
        );
      }
    }
    const { config: sanitizedTemplateConfig } = sanitizeTemplateCustomization(templateId, input.templateConfig || null);
    const templateConfigJson = JSON.stringify(sanitizedTemplateConfig);

    const certNumber = generateCertificateNumber(inst.code);
    const issueDate = input.issueDate || new Date().toISOString();

    const { canonicalHash, canonicalJson } = CertificateHashService.computeCanonicalHash({
      certificateNumber: certNumber,
      institutionId: inst.id,
      institutionCode: inst.code,
      studentId: student.id,
      studentIdentifier: student.student_identifier,
      studentFirstName: student.first_name,
      studentLastName: student.last_name,
      studentEmail: student.email,
      programName: input.programName.trim(),
      degree: input.degree.trim(),
      grade: input.grade ? input.grade.trim() : null,
      issueDate,
    });

    // Pin canonical metadata payload to IPFS
    const ipfsRes = await IpfsService.uploadJSON(JSON.parse(canonicalJson));

    // Create DB record first so opaque QR token and attestation can reference certificate ID via FK
    const originalPdfHash = input.originalPdfHash || input.pdfHash || null;
    const id = crypto.randomUUID();
    await CertificateRepository.create({
      id,
      certificate_number: certNumber,
      institution_id: inst.id,
      student_id: student.id,
      program_name: input.programName.trim(),
      degree: input.degree.trim(),
      grade: input.grade ? input.grade.trim() : null,
      issue_date: issueDate,
      canonical_hash: canonicalHash,
      pdf_hash: null,
      original_pdf_hash: originalPdfHash,
      generated_pdf_hash: null,
      ipfs_cid: ipfsRes.cid,
      template_id: templateId,
      template_config: templateConfigJson,
      status: 'ISSUED',
    });

    // 1. Issue unique CSPRNG opaque verification token (zero student PII)
    const qrTokenResult = await QrTokenService.issueTokenForCertificate(id);

    // 2. Finalize A4 landscape PDF document with template + token-backed QR
    const finalizedPdf = await PdfStamperService.generateCertificatePdfWithLayout({
      templateId,
      templateConfig: sanitizedTemplateConfig,
      certificateNumber: certNumber,
      canonicalHash,
      studentName: `${student.first_name} ${student.last_name}`,
      studentIdentifier: student.student_identifier,
      programName: input.programName.trim(),
      degree: input.degree.trim(),
      grade: input.grade ? input.grade.trim() : null,
      institutionName: inst.name,
      institutionCode: inst.code,
      issueDate,
      verificationUrl: qrTokenResult.verificationUrl,
    });

    // 3. Apply PDF-native PAdES/CMS detached ByteRange signature with institution X.509 cert
    const padesResult = await CryptoSignatureService.signPdfWithPAdES(finalizedPdf.buffer, {
      institutionId: inst.id,
      institutionName: inst.name,
      institutionCode: inst.code,
      reason: `Official Academic Credential ${certNumber}`,
    });

    // 4. Persist final signed PDF bytes and compute exact SHA-256 over finalized signed file
    const savedPdf = PdfStamperService.savePdfArtifact(id, padesResult.signedPdfBuffer);
    const generatedPdfHash = savedPdf.sha256;

    // 5. Sign Ed25519 detached issuer attestation binding canonical + original + generated hashes
    const attestation = await CryptoSignatureService.signAttestation(inst.id, inst.name, inst.code, {
      certificateId: id,
      certificateNumber: certNumber,
      institutionId: inst.id,
      institutionCode: inst.code,
      canonicalHash,
      originalPdfHash,
      generatedPdfHash,
      issuedAt: issueDate,
    });

    const created = await CertificateRepository.updateCryptoArtifacts(id, {
      pdfHash: generatedPdfHash,
      generatedPdfHash,
      originalPdfHash,
      signature: attestation.signatureBase64,
      attestationPayload: attestation.attestationJson,
      signingKeyId: attestation.signingKeyId,
      padesSigned: true,
    });

    // Notarize on EVM Smart Contract (strict/production mode MUST NOT swallow failures)
    try {
      await getBlockchainService().issueCertificateOnChain(canonicalHash, ipfsRes.cid, created.id);
    } catch (err: unknown) {
      if (env.BLOCKCHAIN_STRICT) {
        throw err;
      }
      Logger.warn('[CertificateService] Blockchain notarization warning (non-strict dev):', err instanceof Error ? err.message : String(err));
    }

    await AuditLogRepository.create({
      id: crypto.randomUUID(),
      user_id: actorUserId || null,
      action: 'CERTIFICATE_ISSUED',
      entity_type: 'CERTIFICATE',
      entity_id: created.id,
      ip_address: null,
      details: JSON.stringify({
        certificateNumber: certNumber,
        canonicalHash,
        pdfHash: input.pdfHash || null,
        ipfsCid: ipfsRes.cid,
      }),
    });

    return created;
  }

  static async getCertificateById(id: string): Promise<CertificateRecord> {
    const cert = await CertificateRepository.findById(id);
    if (!cert) {
      throw new NotFoundError(`Certificate with ID '${id}' not found`);
    }
    return cert;
  }

  static async listCertificates(limit = 50, offset = 0): Promise<CertificateRecord[]> {
    return CertificateRepository.listAll(limit, offset);
  }

  static async listByStudent(studentId: string): Promise<CertificateRecord[]> {
    return CertificateRepository.listByStudent(studentId);
  }

  static async listByInstitution(institutionId: string): Promise<CertificateRecord[]> {
    return CertificateRepository.listByInstitution(institutionId);
  }

  static async revokeCertificate(id: string, reason: string, actorUserId?: string): Promise<CertificateRecord> {
    const cert = await this.getCertificateById(id);
    if (cert.status === 'REVOKED') {
      throw new BadRequestError('Certificate is already revoked');
    }

    const updated = await CertificateRepository.updateStatus(id, 'REVOKED', reason);

    // Revoke all active QR verification tokens linked to this certificate
    await QrTokenService.revokeTokensForCertificate(id, reason);

    // Revoke on EVM Smart Contract (always pass cert id; strict mode fails loudly)
    try {
      await getBlockchainService().revokeCertificateOnChain(cert.canonical_hash, reason, id);
    } catch (err: unknown) {
      if (env.BLOCKCHAIN_STRICT) {
        throw err;
      }
      Logger.warn('[CertificateService] Blockchain on-chain revocation warning (non-strict dev):', err instanceof Error ? err.message : String(err));
    }

    await AuditLogRepository.create({
      id: crypto.randomUUID(),
      user_id: actorUserId || null,
      action: 'CERTIFICATE_REVOKED',
      entity_type: 'CERTIFICATE',
      entity_id: id,
      ip_address: null,
      details: JSON.stringify({ reason }),
    });

    return updated;
  }

  /**
   * Supersede an existing certificate with a newly issued replacement (preserves immutable history).
   */
  static async supersedeCertificate(
    oldCertificateId: string,
    replacementInput: CreateCertificateInput,
    reason: string,
    actorUserId?: string
  ): Promise<{ superseded: CertificateRecord; replacement: CertificateRecord }> {
    const oldCert = await this.getCertificateById(oldCertificateId);
    const replacement = await this.createCertificate(replacementInput, actorUserId);
    await CertificateRepository.markSuperseded(oldCert.id, replacement.id);
    const superseded = await this.revokeCertificate(
      oldCert.id,
      `Superseded by ${replacement.certificate_number}: ${reason || 'Reissued credential'}`,
      actorUserId
    );
    return { superseded, replacement };
  }
}
