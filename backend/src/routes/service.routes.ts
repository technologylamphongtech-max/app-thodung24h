import { Router } from 'express';
import { ServiceController } from '../controllers/ServiceController';

const router = Router();

router.get('/categories', ServiceController.getCategories);
router.get('/featured', ServiceController.getFeaturedServices);
router.get('/all', ServiceController.getAllServices);
router.get('/category/:categoryId', ServiceController.getServicesByCategory);
router.get('/:id', ServiceController.getServiceById);

export default router;
