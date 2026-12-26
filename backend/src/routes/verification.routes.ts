import { Router } from 'express';
import multer from 'multer';
import { VerificationController } from '../controllers/VerificationController.js';

export const MAX_VERIFICATION_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_VERIFICATION_UPLOAD_BYTES,
    files: 1,
  },
});

export const verificationRoutes = Router();

// Publicly accessible verification routes (Page 10 & 13 of PDF Presentation)
verificationRoutes.post('/hash', VerificationController.verifyByHash);
verificationRoutes.post('/qr', VerificationController.verifyByQR);
verificationRoutes.post('/qr-image', upload.single('image'), VerificationController.verifyByQRImage);
verificationRoutes.post('/json', VerificationController.verifyByJSON);
verificationRoutes.post('/pdf', upload.single('pdf'), VerificationController.verifyByPDF);
verificationRoutes.post('/file', upload.single('file'), VerificationController.verifyByPDF);
verificationRoutes.get('/token/:token', VerificationController.verifyByToken);
verificationRoutes.get('/:certificateId', VerificationController.verifyById);
