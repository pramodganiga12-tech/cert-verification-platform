import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PDFParse } from 'pdf-parse';
import { createWorker } from 'tesseract.js';
import { BadRequestError, ConflictError, NotFoundError } from '../errors/AppError.js';
import { AuditLogRepository } from '../repositories/AuditLogRepository.js';
import { CertificateRepository, CertificateRecord } from '../repositories/CertificateRepository.js';
import {
  DocumentRegistrationRecord,
  DocumentRegistrationRepository,
} from '../repositories/DocumentRegistrationRepository.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { StudentRepository, StudentRecord } from '../repositories/StudentRepository.js';
import { generateCertificateNumber } from '../utils/certNumberGenerator.js';
import { CertificateHashService } from './certificateHash.service.js';
import { CryptoSignatureService, PAdESVerificationResult } from './cryptoSignature.service.js';
import { IpfsService } from './ipfs.service.js';
import { PdfMetadataInfo, PdfParserService } from './pdfParser.service.js';
import { PdfStamperService } from './pdfStamper.service.js';
import { QrTokenService } from './qrToken.service.js';

export const MAX_REGISTRATION_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

export type OcrStatus = 'NOT_NEEDED' | 'COMPLETED' | 'UNAVAILABLE' | 'FAILED';

export interface ExtractedCertificateFields {
  studentName?: string;
  studentIdentifier?: string;
  programName?: string;
  degree?: string;
  grade?: string;
  certificateNumber?: string;
  issueDate?: string;
  metadata?: PdfMetadataInfo;
  textPreview: string;
}

export interface StagedRegistrationSummary {
  registration: DocumentRegistrationRecord;
  extractedFields: ExtractedCertificateFields;
  existingSignature: PAdESVerificationResult;
  ocrStatus: OcrStatus;
  ocrWarning?: string;
  requiresManualConfirmation: true;
}

export interface ConfirmRegistrationInput {
  studentName: string;
  studentIdentifier?: string;
  studentEmail?: string;
  studentId?: string;
  programName: string;
  degree: string;
  grade?: string;
  issueDate?: string;
  addQrCopy?: boolean;
  allowDuplicate?: boolean;
}

export type OcrRunner = (imagePngBuffer: Buffer) => Promise<string>;

function getOriginalStorageDir(): string {
  const dir = path.resolve(__dirname, '../../../database/original_pdfs');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function sanitizeFilename(name: string): string {
  const base = path.basename(name || 'certificate.pdf');
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'certificate.pdf';
}

async function runDefaultTesseractOcr(pngBuffer: Buffer): Promise<string> {
  const worker = await createWorker('eng');
  try {
    const result = await worker.recognize(pngBuffer);
    return (result.data?.text || '').trim();
  } finally {
    await worker.terminate();
  }
}

export class PdfRegistrationService {
  /**
   * Stage an uploaded institutional PDF for mandatory manual review.
   * Preserves original bytes verbatim, computes SHA-256, extracts text/OCR, detects QR & existing signatures,
   * checks duplicates, and NEVER auto-approves the document.
   */
  static async inspectAndStagePdf(params: {
    buffer: Buffer;
    originalFilename: string;
    institutionId: string;
    uploadedByUserId?: string;
    ocrRunner?: OcrRunner;
  }): Promise<StagedRegistrationSummary> {
    const { buffer, institutionId, uploadedByUserId } = params;
    const safeName = sanitizeFilename(params.originalFilename);

    // 1. Upload validation (size, non-empty, %PDF- header)
    if (!buffer || buffer.length === 0) {
      throw new BadRequestError('Uploaded PDF file is empty');
    }
    if (buffer.length > MAX_REGISTRATION_PDF_BYTES) {
      throw new BadRequestError(
        `PDF exceeds maximum allowed size of ${Math.round(MAX_REGISTRATION_PDF_BYTES / (1024 * 1024))} MB`
      );
    }
    if (!buffer.subarray(0, 8).toString('latin1').includes('%PDF-')) {
      throw new BadRequestError('Invalid file format: uploaded file is not a valid PDF (%PDF- header missing)');
    }

    const inst = await InstitutionRepository.findById(institutionId);
    if (!inst) {
      throw new NotFoundError(`Institution '${institutionId}' not found`);
    }

    // 2. Compute exact original PDF SHA-256 before touching anything
    const originalPdfHash = CryptoSignatureService.computeFileSha256(buffer);

    // 3. Duplicate detection across certificates and previous staged registrations
    const existingCert = await CertificateRepository.findByPdfHash(originalPdfHash);
    const existingReg = await DocumentRegistrationRepository.findByOriginalHash(originalPdfHash);
    const isDuplicate = Boolean(existingCert || existingReg);

    // 4. Parse text & metadata via pdf-parse v2
    const analysis = await PdfParserService.analyzePdfBuffer(buffer, { strictPdfHeader: true });
    if (!analysis.isValid && !analysis.isScannedLikely) {
      // Allow non-text corrupted PDF rejection cleanly
      throw new BadRequestError(analysis.rejectionReason || 'Uploaded PDF could not be parsed');
    }

    let combinedText = analysis.extractedText;
    let ocrUsed = false;
    let ocrStatus: OcrStatus = 'NOT_NEEDED';
    let ocrWarning: string | undefined;

    // 5. Run OCR for scanned / image-only PDFs
    if (analysis.isScannedLikely) {
      const parser = new PDFParse({ data: buffer });
      try {
        const shot = await parser.getScreenshot({ scale: 2.0 });
        if (shot.pages.length > 0) {
          const pngBuf = Buffer.from(shot.pages[0].data);
          const runner = params.ocrRunner || runDefaultTesseractOcr;
          const ocrText = await runner(pngBuf);
          ocrUsed = true;
          ocrStatus = 'COMPLETED';
          combinedText = ocrText;
        } else {
          ocrStatus = 'FAILED';
          ocrWarning = 'No renderable page found for OCR.';
        }
      } catch (err: unknown) {
        ocrStatus = 'UNAVAILABLE';
        ocrWarning = `OCR could not complete automatically (${err instanceof Error ? err.message : String(err)}). Enter details manually for review.`;
      } finally {
        await parser.destroy();
      }
    }

    // 6. Detect embedded QR code (PDFs with OR without QR are supported)
    const detectedQrPayload = await QrTokenService.decodeQrFromPdfBuffer(buffer);
    const qrDetected = Boolean(detectedQrPayload);

    // 7. Inspect existing PDF-native digital signatures
    const existingSignature = CryptoSignatureService.verifyPdfPAdESSignature(buffer);

    // 8. Extract candidate certificate fields (strictly unapproved until staff confirms)
    const heuristic = PdfParserService.extractFieldsFromText(combinedText);
    const extractedFields: ExtractedCertificateFields = {
      studentName: heuristic.detectedStudentName || analysis.detectedStudentName,
      studentIdentifier: heuristic.detectedStudentIdentifier || analysis.detectedStudentIdentifier,
      programName: heuristic.detectedProgram || analysis.detectedProgram,
      degree: heuristic.detectedDegree || analysis.detectedDegree,
      grade: heuristic.detectedGrade || analysis.detectedGrade,
      certificateNumber: heuristic.detectedCertificateNumber || analysis.detectedCertificateNumber,
      issueDate: heuristic.detectedIssueDate || analysis.detectedIssueDate,
      metadata: analysis.metadata,
      textPreview: combinedText.slice(0, 1200),
    };

    // 9. Preserve exact original PDF bytes unchanged on disk
    const registrationId = crypto.randomUUID();
    const originalStoragePath = path.join(getOriginalStorageDir(), `${registrationId}.pdf`);
    fs.writeFileSync(originalStoragePath, buffer);

    const registration = await DocumentRegistrationRepository.create({
      id: registrationId,
      institution_id: institutionId,
      uploaded_by_user_id: uploadedByUserId || null,
      original_filename: safeName,
      original_size_bytes: buffer.length,
      original_pdf_hash: originalPdfHash,
      original_storage_path: originalStoragePath,
      status: 'PENDING_REVIEW', // MANDATORY manual confirmation — never auto-approved
      extracted_metadata_json: JSON.stringify(extractedFields),
      qr_detected: qrDetected,
      detected_qr_payload: detectedQrPayload,
      existing_signature_json: JSON.stringify(existingSignature),
      ocr_used: ocrUsed,
      ocr_status: ocrStatus,
      is_duplicate: isDuplicate,
      duplicate_of_certificate_id: existingCert?.id || null,
      duplicate_of_registration_id: existingReg?.id || null,
    });

    await AuditLogRepository.create({
      id: crypto.randomUUID(),
      user_id: uploadedByUserId || null,
      action: 'PDF_REGISTRATION_STAGED',
      entity_type: 'DOCUMENT_REGISTRATION',
      entity_id: registration.id,
      ip_address: null,
      details: JSON.stringify({
        originalFilename: safeName,
        originalPdfHash,
        qrDetected,
        ocrUsed,
        ocrStatus,
        isDuplicate,
        hasExistingSignature: existingSignature.hasSignature,
      }),
    });

    return {
      registration,
      extractedFields,
      existingSignature,
      ocrStatus,
      ocrWarning,
      requiresManualConfirmation: true,
    };
  }

  /**
   * Manually confirm and register a staged PDF document.
   * Preserves original PDF untouched; optionally creates a separate QR-stamped + PAdES-signed verification copy.
   */
  static async confirmRegistration(
    registrationId: string,
    input: ConfirmRegistrationInput,
    reviewerUserId?: string
  ): Promise<{
    registration: DocumentRegistrationRecord;
    certificate: CertificateRecord;
    qrToken: string;
    verificationUrl: string;
    originalPdfHash: string;
    stampedCopyHash: string | null;
  }> {
    const reg = await DocumentRegistrationRepository.findById(registrationId);
    if (!reg) {
      throw new NotFoundError(`Document registration '${registrationId}' not found`);
    }
    if (reg.status !== 'PENDING_REVIEW') {
      throw new BadRequestError(`Document registration is already ${reg.status}`);
    }
    if (reg.is_duplicate && !input.allowDuplicate) {
      throw new ConflictError(
        'Duplicate document detected matching an existing certificate or registration hash. Confirm explicitly only if re-registration is intended.'
      );
    }

    if (!input.studentName?.trim() || !input.programName?.trim() || !input.degree?.trim()) {
      throw new BadRequestError('Confirmed studentName, programName, and degree are required');
    }

    const inst = await InstitutionRepository.findById(reg.institution_id);
    if (!inst) {
      throw new NotFoundError(`Institution '${reg.institution_id}' not found`);
    }

    if (!fs.existsSync(reg.original_storage_path)) {
      throw new NotFoundError('Preserved original PDF file could not be located on storage');
    }
    const originalBuffer = fs.readFileSync(reg.original_storage_path);
    const verifiedOriginalHash = CryptoSignatureService.computeFileSha256(originalBuffer);
    if (verifiedOriginalHash !== reg.original_pdf_hash) {
      throw new ConflictError('CRITICAL: Preserved original PDF integrity mismatch detected before registration');
    }

    // Resolve or create student profile
    let student: StudentRecord | null = input.studentId ? await StudentRepository.findById(input.studentId) : null;
    if (!student) {
      const identifier =
        (input.studentIdentifier && input.studentIdentifier.trim()) ||
        `REG-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const existingById = await StudentRepository.findByIdentifier(inst.id, identifier);
      if (existingById) {
        student = existingById;
      } else {
        const parts = input.studentName.trim().split(/\s+/);
        const firstName = parts[0];
        const lastName = parts.slice(1).join(' ') || 'Candidate';
        const email =
          (input.studentEmail && input.studentEmail.trim().toLowerCase()) ||
          `${identifier.toLowerCase().replace(/[^a-z0-9]/g, '')}@${inst.code.toLowerCase()}.edu`;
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
    }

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

    const ipfsRes = await IpfsService.uploadJSON(JSON.parse(canonicalJson));

    const certId = crypto.randomUUID();
    await CertificateRepository.create({
      id: certId,
      certificate_number: certNumber,
      institution_id: inst.id,
      student_id: student.id,
      program_name: input.programName.trim(),
      degree: input.degree.trim(),
      grade: input.grade ? input.grade.trim() : null,
      issue_date: issueDate,
      canonical_hash: canonicalHash,
      pdf_hash: verifiedOriginalHash,
      original_pdf_hash: verifiedOriginalHash,
      generated_pdf_hash: null,
      ipfs_cid: ipfsRes.cid,
      template_id: 'traditional_academic',
      status: 'ISSUED',
    });

    // Issue CSPRNG opaque QR verification token
    const qrTokenResult = await QrTokenService.issueTokenForCertificate(certId);

    let stampedCopyHash: string | null = null;
    let stampedStoragePath: string | null = null;
    let padesSigned = false;

    // Optionally generate a SEPARATE QR-stamped + PAdES-signed verification copy (original stays untouched)
    if (input.addQrCopy) {
      const stamped = await PdfStamperService.stampQrCodeOntoPdf({
        pdfBuffer: originalBuffer,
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

      const signed = await CryptoSignatureService.signPdfWithPAdES(stamped, {
        institutionId: inst.id,
        institutionName: inst.name,
        institutionCode: inst.code,
        reason: `Verified Registration Copy ${certNumber}`,
      });

      const savedCopy = PdfStamperService.savePdfArtifact(certId, signed.signedPdfBuffer);
      stampedCopyHash = savedCopy.sha256;
      stampedStoragePath = savedCopy.path;
      padesSigned = true;
    }

    // Sign Ed25519 issuer attestation binding original hash (+ separate copy hash if generated)
    const attestation = await CryptoSignatureService.signAttestation(inst.id, inst.name, inst.code, {
      certificateId: certId,
      certificateNumber: certNumber,
      institutionId: inst.id,
      institutionCode: inst.code,
      canonicalHash,
      originalPdfHash: verifiedOriginalHash,
      generatedPdfHash: stampedCopyHash || verifiedOriginalHash,
      issuedAt: issueDate,
    });

    const certificate = await CertificateRepository.updateCryptoArtifacts(certId, {
      pdfHash: stampedCopyHash || verifiedOriginalHash,
      generatedPdfHash: stampedCopyHash || verifiedOriginalHash,
      originalPdfHash: verifiedOriginalHash,
      signature: attestation.signatureBase64,
      attestationPayload: attestation.attestationJson,
      signingKeyId: attestation.signingKeyId,
      padesSigned,
    });

    const updatedReg = await DocumentRegistrationRepository.markRegistered(reg.id, {
      certificate_id: certId,
      stamped_copy_hash: stampedCopyHash,
      stamped_storage_path: stampedStoragePath,
      reviewer_user_id: reviewerUserId || null,
    });

    await AuditLogRepository.create({
      id: crypto.randomUUID(),
      user_id: reviewerUserId || null,
      action: 'PDF_REGISTRATION_CONFIRMED',
      entity_type: 'DOCUMENT_REGISTRATION',
      entity_id: reg.id,
      ip_address: null,
      details: JSON.stringify({
        certificateId: certId,
        certificateNumber: certNumber,
        originalPdfHash: verifiedOriginalHash,
        stampedCopyHash,
        addQrCopy: Boolean(input.addQrCopy),
      }),
    });

    return {
      registration: updatedReg,
      certificate,
      qrToken: qrTokenResult.token,
      verificationUrl: qrTokenResult.verificationUrl,
      originalPdfHash: verifiedOriginalHash,
      stampedCopyHash,
    };
  }

  static async rejectRegistration(registrationId: string, reason: string, reviewerUserId?: string): Promise<DocumentRegistrationRecord> {
    const reg = await DocumentRegistrationRepository.findById(registrationId);
    if (!reg) {
      throw new NotFoundError(`Document registration '${registrationId}' not found`);
    }
    const updated = await DocumentRegistrationRepository.markRejected(
      registrationId,
      reason || 'Rejected during institutional manual review',
      reviewerUserId
    );
    await AuditLogRepository.create({
      id: crypto.randomUUID(),
      user_id: reviewerUserId || null,
      action: 'PDF_REGISTRATION_REJECTED',
      entity_type: 'DOCUMENT_REGISTRATION',
      entity_id: registrationId,
      ip_address: null,
      details: JSON.stringify({ reason }),
    });
    return updated;
  }

  static getOriginalPdfBuffer(record: DocumentRegistrationRecord): Buffer {
    if (!fs.existsSync(record.original_storage_path)) {
      throw new NotFoundError('Preserved original PDF file not found');
    }
    return fs.readFileSync(record.original_storage_path);
  }
}
