import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { AppError } from '../errors/AppError.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { Logger } from '../utils/logger.js';

export function errorHandlerMiddleware(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        success: false,
        status: 'INVALID_UPLOAD',
        certificate: null,
        message: 'Uploaded file exceeds the maximum allowed size limit (10 MB).',
        error: { code: 'PAYLOAD_TOO_LARGE', details: null },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    res.status(400).json({
      success: false,
      status: 'INVALID_UPLOAD',
      certificate: null,
      message:
        err.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Unexpected file upload field name. Use "image" for QR images or "pdf" for PDF documents.'
          : `Upload error: ${err.message}`,
      error: { code: err.code || 'UPLOAD_ERROR', details: null },
      timestamp: new Date().toISOString(),
    });
    return;
  }

  if (err instanceof AppError) {
    Logger.warn(`[AppError ${err.statusCode} - ${err.errorCode}] ${err.message}`, err.details);
    const mappedStatus =
      err.errorCode === 'QR_NOT_FOUND' || err.errorCode === 'INVALID_IMAGE'
        ? 'INVALID_QR'
        : err.errorCode;
    res.status(err.statusCode).json({
      success: false,
      status: mappedStatus,
      certificate: null,
      message: err.message,
      error: { code: err.errorCode, details: err.details },
      timestamp: new Date().toISOString(),
    });
    return;
  }

  Logger.error(`[Unhandled Error] ${err.message}`, err.stack);
  const isDev = process.env.NODE_ENV !== 'production';
  ApiResponse.error(
    res,
    isDev ? err.message : 'An unexpected internal server error occurred',
    500,
    'INTERNAL_SERVER_ERROR',
    isDev ? { stack: err.stack } : null
  );
}
