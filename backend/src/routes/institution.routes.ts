import { Router } from 'express';
import { InstitutionController } from '../controllers/institution.controller.js';
import { InstitutionKeyRepository } from '../repositories/InstitutionKeyRepository.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { NotFoundError } from '../errors/AppError.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';

const router = Router();

// Public read-only institution signing key endpoint (NEVER exposes private keys)
router.get('/:id/public-key', async (req, res, next) => {
  try {
    const keyRec = await InstitutionKeyRepository.findActiveByInstitution(req.params.id);
    if (!keyRec) {
      throw new NotFoundError('No active public signing key found for this institution');
    }
    ApiResponse.success(res, InstitutionKeyRepository.toPublic(keyRec), 'Institution public signing key retrieved');
  } catch (err) {
    next(err);
  }
});

router.use(requireAuth);

router.post('/', requireRole('ADMIN'), InstitutionController.create);
router.get('/', InstitutionController.list);
router.get('/:id', InstitutionController.getById);
router.put('/:id', requireRole('ADMIN', 'INSTITUTION'), InstitutionController.update);
router.patch('/:id/status', requireRole('ADMIN'), InstitutionController.updateStatus);

export default router;
