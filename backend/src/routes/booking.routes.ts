import { Router } from 'express';
import { BookingController } from '../controllers/BookingController';
import { authMiddleware, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { createBookingSchema } from '../models/booking.schema';

const router = Router();

router.use(authMiddleware);

// Customer-only actions
router.post('/', requireRole('CUSTOMER'), validate(createBookingSchema), BookingController.createBooking);
router.post('/:id/accept-quote', requireRole('CUSTOMER'), BookingController.acceptQuote);
router.post('/:id/reject-quote', requireRole('CUSTOMER'), BookingController.rejectQuote);
router.post('/:id/cancel', requireRole('CUSTOMER'), BookingController.cancelBooking);

// Any role có thể xem nếu là participant (logic check trong controller)
router.get('/my', BookingController.getMyBookings);
router.get('/:id', BookingController.getBookingDetails);

export default router;
