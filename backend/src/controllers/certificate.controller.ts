import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { CertificateService } from '../services/certificate.service.js';
import { CertificateRepository } from '../repositories/CertificateRepository.js';
import { PdfStamperService } from '../services/pdfStamper.service.js';
import { QrTokenService } from '../services/qrToken.service.js';
import {
  PdfRegistrationService,
} from '../services/pdfRegistration.service.js';
import { DocumentRegistrationRepository } from '../repositories/DocumentRegistrationRepository.js';
import {
  TEMPLATE_LIST,
  assertNoProtectedOverrides,
  isValidTemplateId,
  sanitizeTemplateCustomization,
} from '../services/certificateTemplates.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { StudentRepository } from '../repositories/StudentRepository.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { ForbiddenError, BadRequestError, NotFoundError } from '../errors/AppError.js';

export class CertificateController {
  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const institutionId = req.user?.roleName === 'INSTITUTION' ? req.user.institutionId! : req.body.institutionId;
      if (!institutionId) {
        throw new BadRequestError('Institution ID is required');
      }

      const cert = await CertificateService.createCertificate({ ...req.body, institutionId }, req.user?.id);
      ApiResponse.success(res, cert, 'Certificate created and pinned to IPFS successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const cert = await CertificateService.getCertificateById(id);

      if (req.user?.roleName === 'INSTITUTION' && cert.institution_id !== req.user.institutionId) {
        throw new ForbiddenError('Access denied to certificates of other institutions');
      }

      ApiResponse.success(res, cert, 'Certificate retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const limit = parseInt((req.query.limit as string) || '50', 10);
      const offset = parseInt((req.query.offset as string) || '0', 10);
      let list = await CertificateService.listCertificates(limit, offset);

      if (req.user?.roleName === 'INSTITUTION') {
        list = list.filter((c) => c.institution_id === req.user!.institutionId);
      }

      ApiResponse.success(res, list, 'Certificates listed successfully');
    } catch (error) {
      next(error);
    }
  }

  static async listByStudent(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { studentId } = req.params;
      const list = await CertificateService.listByStudent(studentId);
      ApiResponse.success(res, list, 'Student certificates retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  static async listByInstitution(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { institutionId } = req.params;
      const isAdmin = req.user?.roleName === 'ADMIN' || req.user?.roleName === 'SUPER_ADMIN';
      if (!isAdmin && req.user?.institutionId && institutionId !== req.user.institutionId) {
        throw new ForbiddenError('Access denied to certificates of other institutions');
      }
      const list = await CertificateService.listByInstitution(institutionId);
      ApiResponse.success(res, list, 'Institution certificates retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  static async revoke(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { reason } = req.body;
      const cert = await CertificateService.getCertificateById(id);

      if (req.user?.roleName === 'INSTITUTION' && cert.institution_id !== req.user.institutionId) {
        throw new ForbiddenError('You can only revoke certificates issued by your institution');
      }

      const revoked = await CertificateService.revokeCertificate(id, reason || 'Administrative Policy', req.user?.id);
      ApiResponse.success(res, revoked, 'Certificate revoked successfully');
    } catch (error) {
      next(error);
    }
  }

  /**
   * List supported A4 landscape certificate templates and protected field metadata
   */
  static async listTemplates(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      ApiResponse.success(res, TEMPLATE_LIST, 'Certificate templates retrieved successfully');
    } catch (error) {
      next(error);
    }
  }

  /**
   * Live PDF preview rendered with the exact PdfStamperService pipeline using authorized DB records
   */
  static async previewTemplate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const {
        templateId,
        templateConfig,
        institutionId: bodyInstitutionId,
        studentId,
        studentName,
        studentIdentifier,
        programName,
        degree,
        grade,
        issueDate,
      } = req.body || {};

      if (templateId !== undefined && !isValidTemplateId(templateId)) {
        throw new BadRequestError(`Unsupported certificate templateId: '${templateId}'`);
      }
      const resolvedTemplateId = isValidTemplateId(templateId) ? templateId : 'traditional_academic';

      if (templateConfig !== undefined) {
        const forbidden = assertNoProtectedOverrides(templateConfig);
        if (forbidden.length > 0) {
          throw new BadRequestError(
            `Template customization cannot override protected fields: ${forbidden.join(', ')}`
          );
        }
      }
      const { config } = sanitizeTemplateCustomization(resolvedTemplateId, templateConfig || null);

      const institutionId = req.user?.roleName === 'INSTITUTION' ? req.user.institutionId! : bodyInstitutionId;
      if (!institutionId) {
        throw new BadRequestError('Institution ID is required for template preview');
      }

      const inst = await InstitutionRepository.findById(institutionId);
      if (!inst) {
        throw new NotFoundError(`Institution with ID '${institutionId}' not found`);
      }

      const student = studentId ? await StudentRepository.findById(studentId) : null;
      const previewStudentName = student
        ? `${student.first_name} ${student.last_name}`
        : (typeof studentName === 'string' && studentName.trim()) || 'Authorized Candidate Preview';
      const previewStudentId = student?.student_identifier || (typeof studentIdentifier === 'string' ? studentIdentifier.trim() : undefined);
      const previewProgram = (typeof programName === 'string' && programName.trim()) || 'Academic Degree Program';
      const previewDegree = (typeof degree === 'string' && degree.trim()) || 'BACHELOR_OF_ENGINEERING';
      const previewDate = (typeof issueDate === 'string' && issueDate.trim()) || new Date().toISOString().split('T')[0];

      // Deterministic non-issuance preview fingerprint (clearly labeled PREVIEW-DRAFT)
      const previewDigest = crypto
        .createHash('sha256')
        .update(JSON.stringify({ preview: true, inst: inst.code, previewStudentName, previewProgram, previewDegree, previewDate, resolvedTemplateId }))
        .digest('hex');

      const generated = await PdfStamperService.generateCertificatePdfWithLayout({
        templateId: resolvedTemplateId,
        templateConfig: config,
        certificateNumber: `PREVIEW-DRAFT-${inst.code}`,
        canonicalHash: previewDigest,
        studentName: previewStudentName,
        studentIdentifier: previewStudentId,
        programName: previewProgram,
        degree: previewDegree,
        grade: typeof grade === 'string' ? grade : null,
        institutionName: inst.name,
        institutionCode: inst.code,
        issueDate: previewDate,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="preview-${resolvedTemplateId}.pdf"`);
      res.setHeader('Content-Length', generated.buffer.length);
      res.setHeader('X-PDF-SHA256', generated.sha256);
      res.setHeader('X-Template-Id', generated.templateId);
      res.setHeader('X-Preview-Mode', 'true');
      res.setHeader('Cache-Control', 'no-store');
      res.send(generated.buffer);
    } catch (error) {
      next(error);
    }
  }

  private static async getOrCreateCertificatePdf(id: string): Promise<{ buffer: Buffer; sha256: string; certificateNumber: string }> {
    const cert = await CertificateService.getCertificateById(id);
    const cached = PdfStamperService.getPdfArtifact(cert.id);
    if (cached) {
      if (!cert.pdf_hash) {
        await CertificateRepository.updatePdfHash(cert.id, cached.sha256);
      }
      return { buffer: cached.buffer, sha256: cached.sha256, certificateNumber: cert.certificate_number };
    }

    const inst = await InstitutionRepository.findById(cert.institution_id);
    const student = await StudentRepository.findById(cert.student_id);

    let parsedTemplateConfig: Record<string, unknown> | null = null;
    if (cert.template_config) {
      try {
        parsedTemplateConfig = JSON.parse(cert.template_config) as Record<string, unknown>;
      } catch {
        parsedTemplateConfig = null;
      }
    }

    const qrToken = await QrTokenService.getOrIssueTokenForCertificate(cert.id);

    const generated = await PdfStamperService.generateCertificatePdfWithLayout({
      templateId: cert.template_id || 'traditional_academic',
      templateConfig: parsedTemplateConfig,
      certificateNumber: cert.certificate_number,
      canonicalHash: cert.canonical_hash,
      studentName: student ? `${student.first_name} ${student.last_name}` : 'Student Candidate',
      studentIdentifier: student?.student_identifier,
      programName: cert.program_name,
      degree: cert.degree,
      grade: cert.grade,
      institutionName: inst ? inst.name : 'Verified Academic Institution',
      institutionCode: inst?.code,
      issueDate: cert.issue_date,
      verificationUrl: qrToken.verificationUrl,
    });

    const saved = PdfStamperService.savePdfArtifact(cert.id, generated.buffer);
    await CertificateRepository.updatePdfHash(cert.id, saved.sha256);

    return { buffer: generated.buffer, sha256: saved.sha256, certificateNumber: cert.certificate_number };
  }

  /**
   * Preview exact finalized PDF Certificate inline (matches downloaded PDF byte-for-byte)
   */
  static async previewPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { buffer, sha256, certificateNumber } = await CertificateController.getOrCreateCertificatePdf(req.params.id);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${certificateNumber}.pdf"`);
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('X-PDF-SHA256', sha256);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Download official QR-stamped PDF Certificate (exact same bytes as preview)
   */
  static async downloadPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { buffer, sha256, certificateNumber } = await CertificateController.getOrCreateCertificatePdf(req.params.id);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${certificateNumber}.pdf"`);
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('X-PDF-SHA256', sha256);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Phase 7: Inspect & stage an institutional PDF for mandatory manual confirmation.
   */
  static async inspectRegistrationPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = req.file;
      if (!file?.buffer) {
        throw new BadRequestError('PDF file upload (field: pdf) is required');
      }
      const institutionId =
        req.user?.roleName === 'ADMIN' || req.user?.roleName === 'SUPER_ADMIN'
          ? (req.body.institutionId || req.user?.institutionId)
          : req.user?.institutionId;
      if (!institutionId) {
        throw new BadRequestError('Institution ID is required');
      }

      const result = await PdfRegistrationService.inspectAndStagePdf({
        buffer: file.buffer,
        originalFilename: file.originalname,
        institutionId,
        uploadedByUserId: req.user?.id,
      });
      ApiResponse.success(res, result, 'PDF inspected and staged for manual institutional confirmation', 201);
    } catch (error) {
      next(error);
    }
  }

  static async listRegistrations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const isAdmin = req.user?.roleName === 'ADMIN' || req.user?.roleName === 'SUPER_ADMIN';
      const records = isAdmin
        ? await DocumentRegistrationRepository.listAll(50)
        : await DocumentRegistrationRepository.listByInstitution(req.user?.institutionId || '', 50);
      ApiResponse.success(res, records, 'Document registrations retrieved');
    } catch (error) {
      next(error);
    }
  }

  static async confirmRegistration(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const reg = await DocumentRegistrationRepository.findById(req.params.id);
      if (!reg) {
        throw new NotFoundError(`Document registration '${req.params.id}' not found`);
      }
      const isAdmin = req.user?.roleName === 'ADMIN' || req.user?.roleName === 'SUPER_ADMIN';
      if (!isAdmin && reg.institution_id !== req.user?.institutionId) {
        throw new ForbiddenError('Access denied to registrations belonging to another institution');
      }
      const result = await PdfRegistrationService.confirmRegistration(req.params.id, req.body, req.user?.id);
      ApiResponse.success(res, result, 'Institutional PDF registration confirmed and attested');
    } catch (error) {
      next(error);
    }
  }

  static async downloadOriginalRegistrationPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const reg = await DocumentRegistrationRepository.findById(req.params.id);
      if (!reg) {
        throw new NotFoundError(`Document registration '${req.params.id}' not found`);
      }
      const isAdmin = req.user?.roleName === 'ADMIN' || req.user?.roleName === 'SUPER_ADMIN';
      if (!isAdmin && reg.institution_id !== req.user?.institutionId) {
        throw new ForbiddenError('Access denied to registrations belonging to another institution');
      }
      const originalBuf = PdfRegistrationService.getOriginalPdfBuffer(reg);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="ORIGINAL-${reg.original_filename}"`);
      res.setHeader('X-Original-PDF-SHA256', reg.original_pdf_hash);
      res.send(originalBuf);
    } catch (error) {
      next(error);
    }
  }
}
