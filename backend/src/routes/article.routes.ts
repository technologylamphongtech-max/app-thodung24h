import { Router } from 'express';
import { ArticleController } from '../controllers/ArticleController';

const router = Router();

// Public — không cần auth
router.get('/', ArticleController.list);
router.get('/:slug', ArticleController.getBySlug);

export default router;
