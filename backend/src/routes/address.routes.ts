import { Router } from 'express';
import { AddressController } from '../controllers/AddressController';
import { authMiddleware } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

router.get('/', AddressController.list);
router.post('/', AddressController.create);
router.patch('/:id', AddressController.update);
router.delete('/:id', AddressController.remove);

export default router;
