import { Router } from 'express';
import { ReviewController } from '../controllers/ReviewController';
import { authMiddleware } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createReviewSchema } from '../models/review.schema';

const router = Router();

router.use(authMiddleware);

router.post('/', validate(createReviewSchema), ReviewController.createReview);
router.get('/booking/:bookingId', ReviewController.getReviewByBooking);

export default router;
