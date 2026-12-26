import { Request, Response, NextFunction } from 'express';
import { VerificationService, VerificationReport } from '../services/VerificationService.js';
import { QrTokenService } from '../services/qrToken.service.js';
import { AppError } from '../errors/AppError.js';

const verificationService = new VerificationService();

function sendVerificationResponse(res: Response, report: VerificationReport, message: string): void {
  const statusLabel =
    report.finalStatus === 'VALID'
      ? 'VERIFIED'
      : report.finalStatus === 'INVALID_HASH'
      ? 'TAMPERED'
      : report.finalStatus;

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).json({
    success: true,
    status: statusLabel,
    certificate: report.certificateId ? report : null,
    data: report,
    message,
    timestamp: new Date().toISOString(),
  });
}

export class VerificationController {
  public static async verifyByHash(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { hash } = req.body || {};
      if (!hash || typeof hash !== 'string') {
        throw new AppError('Canonical SHA-256 hash parameter is required', 400, 'BAD_REQUEST');
      }

      const report = await verificationService.verifyByHash(hash, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        verifiedByUserId: req.user?.id,
      });

      sendVerificationResponse(res, report, 'Verification complete');
    } catch (error) {
      next(error);
    }
  }

  public static async verifyByQR(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { qrData } = req.body || {};
      if (!qrData || typeof qrData !== 'string') {
        throw new AppError('QR code content parameter (qrData) is required', 400, 'BAD_REQUEST');
      }

      const report = await verificationService.verifyByQR(qrData, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        verifiedByUserId: req.user?.id,
      });

      sendVerificationResponse(
        res,
        report,
        report.isAuthentic ? 'Certificate identified successfully' : report.explanation
      );
    } catch (error) {
      next(error);
    }
  }

  public static async verifyByQRImage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const buffer = req.file?.buffer;
      if (!buffer || buffer.length === 0) {
        throw new AppError('QR code image file parameter (image) is required', 400, 'BAD_REQUEST');
      }

      const decodeResult = QrTokenService.decodeQrFromImageBuffer(buffer);
      if (decodeResult.corrupted) {
        throw new AppError(
          'Uploaded file is corrupted or not a valid PNG/JPEG image.',
          400,
          'INVALID_IMAGE'
        );
      }
      if (decodeResult.unsupportedServerFormat) {
        throw new AppError(
          'No readable QR code detected in the WebP image. Upload a PNG or JPEG image for enhanced server-side decoding.',
          422,
          'QR_NOT_FOUND'
        );
      }
      if (!decodeResult.decoded) {
        throw new AppError('No readable QR code could be detected in the uploaded image', 422, 'QR_NOT_FOUND');
      }

      const report = await verificationService.verifyByQR(decodeResult.decoded, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        verifiedByUserId: req.user?.id,
      });

      sendVerificationResponse(
        res,
        report,
        report.isAuthentic ? 'Certificate identified successfully' : report.explanation
      );
    } catch (error) {
      next(error);
    }
  }

  public static async verifyByToken(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { token } = req.params;
      if (!token || typeof token !== 'string') {
        throw new AppError('Verification token parameter is required', 400, 'BAD_REQUEST');
      }

      const report = await verificationService.verifyByToken(token, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        verifiedByUserId: req.user?.id,
      });

      sendVerificationResponse(res, report, 'Verification token lookup complete');
    } catch (error) {
      next(error);
    }
  }

  public static async verifyByJSON(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const payload = req.body?.certificateData || req.body;
      if (!payload || typeof payload !== 'object') {
        throw new AppError('Certificate JSON data parameter is required', 400, 'BAD_REQUEST');
      }

      const report = await verificationService.verifyByJSON(payload, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        verifiedByUserId: req.user?.id,
      });

      sendVerificationResponse(res, report, 'JSON certificate payload verification complete');
    } catch (error) {
      next(error);
    }
  }

  public static async verifyByPDF(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      let buffer: Buffer | null = null;
      if (req.file) {
        buffer = req.file.buffer;
      } else if (req.body?.pdfBase64) {
        buffer = Buffer.from(req.body.pdfBase64, 'base64');
      }

      if (!buffer || buffer.length === 0) {
        throw new AppError('PDF file or pdfBase64 parameter is required', 400, 'BAD_REQUEST');
      }

      const report = await verificationService.verifyByPDFBuffer(buffer, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        verifiedByUserId: req.user?.id,
      });

      sendVerificationResponse(res, report, 'PDF certificate verification complete');
    } catch (error) {
      next(error);
    }
  }

  public static async verifyById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { certificateId } = req.params;
      if (!certificateId) {
        throw new AppError('Certificate identifier parameter is required', 400, 'BAD_REQUEST');
      }

      const report = await verificationService.verifyByCertificateId(certificateId, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        verifiedByUserId: req.user?.id,
      });

      sendVerificationResponse(res, report, 'Certificate ID verification complete');
    } catch (error) {
      next(error);
    }
  }
}
