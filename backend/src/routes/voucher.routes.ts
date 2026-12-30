import { Router } from 'express';
import { VoucherController } from '../controllers/VoucherController';
import { authMiddleware } from '../middleware/auth';

const router = Router();
router.use(authMiddleware);

router.get('/available', VoucherController.listAvailable);
router.get('/my', VoucherController.listMy);
router.post('/claim', VoucherController.claim);
// Bug wave 3 #2: verify mã + compute discount preview cho booking flow.
router.post('/apply', VoucherController.apply);

export default router;
