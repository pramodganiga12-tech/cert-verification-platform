import { Router } from 'express';
import multer from 'multer';
import { CertificateController } from '../controllers/certificate.controller.js';
import { MAX_REGISTRATION_PDF_BYTES } from '../services/pdfRegistration.service.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';

const uploadPdf = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_REGISTRATION_PDF_BYTES },
});

const router = Router();

// Template catalog (read-only metadata)
router.get('/templates', CertificateController.listTemplates);

// Public / Recipient Certificate Preview & Download Routes (exact persisted artifact)
router.get('/:id/preview-pdf', CertificateController.previewPdf);
router.get('/:id/download-pdf', CertificateController.downloadPdf);
router.get('/:id/pdf', CertificateController.downloadPdf);

router.use(requireAuth);

// Phase 7: Institutional PDF Registration Workflow (mandatory manual confirmation)
router.post(
  '/registrations/inspect',
  requireRole('SUPER_ADMIN', 'ADMIN', 'INSTITUTION_ADMIN', 'ISSUER', 'INSTITUTION'),
  uploadPdf.single('pdf'),
  CertificateController.inspectRegistrationPdf
);
router.get(
  '/registrations',
  requireRole('SUPER_ADMIN', 'ADMIN', 'INSTITUTION_ADMIN', 'ISSUER', 'INSTITUTION'),
  CertificateController.listRegistrations
);
router.post(
  '/registrations/:id/confirm',
  requireRole('SUPER_ADMIN', 'ADMIN', 'INSTITUTION_ADMIN', 'ISSUER', 'INSTITUTION'),
  CertificateController.confirmRegistration
);
router.get(
  '/registrations/:id/original',
  requireRole('SUPER_ADMIN', 'ADMIN', 'INSTITUTION_ADMIN', 'ISSUER', 'INSTITUTION'),
  CertificateController.downloadOriginalRegistrationPdf
);

router.post(
  '/preview-template',
  requireRole('SUPER_ADMIN', 'ADMIN', 'INSTITUTION_ADMIN', 'ISSUER', 'INSTITUTION'),
  CertificateController.previewTemplate
);
router.post('/', requireRole('SUPER_ADMIN', 'ADMIN', 'INSTITUTION_ADMIN', 'ISSUER', 'INSTITUTION'), CertificateController.create);
router.get('/', CertificateController.list);
router.get('/student/:studentId', CertificateController.listByStudent);
router.get('/institution/:institutionId', CertificateController.listByInstitution);
router.get('/:id', CertificateController.getById);
router.post('/:id/revoke', requireRole('SUPER_ADMIN', 'ADMIN', 'INSTITUTION_ADMIN', 'ISSUER', 'REVOKER', 'INSTITUTION'), CertificateController.revoke);

export default router;
