import { Router } from 'express';
import { PartnerController } from '../controllers/PartnerController';
import { authMiddleware, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { acceptJobSchema, createQuoteSchema, walletDepositSchema, completeJobSchema, kycResubmitSchema, withdrawSchema } from '../models/partner.schema';

const router = Router();

// Auth + role guard cho tất cả routes /api/partner/*
router.use(authMiddleware);
router.use(requireRole('WORKER'));

// Routes cho công việc
router.get('/available-jobs', PartnerController.getAvailableJobs);
router.get('/my-jobs', PartnerController.getMyJobs);
router.get('/recent-jobs', PartnerController.getRecentJobs);
router.post('/accept-job', validate(acceptJobSchema), PartnerController.acceptJob);
router.put('/update-job-status', PartnerController.updateBookingStatus);
router.post('/quote', validate(createQuoteSchema), PartnerController.addQuote);
router.post('/complete-job', validate(completeJobSchema), PartnerController.completeJob);

// Routes cho ví
router.get('/wallet', PartnerController.getWallet);
router.post('/wallet/deposit', validate(walletDepositSchema), PartnerController.deposit);
router.get('/income-chart', PartnerController.getIncomeChart);

// Routes cho cấu hình & trạng thái
router.put('/status', PartnerController.updateStatus);
router.get('/schedule', PartnerController.getSchedule);
router.get('/messages', PartnerController.getMessages);
router.get('/profile', PartnerController.getProfile);
router.patch('/profile', PartnerController.updateProfile);
router.post('/withdraw', validate(withdrawSchema), PartnerController.withdraw);

// Routes mới: KYC re-submit + reviews
router.post('/kyc/resubmit', validate(kycResubmitSchema), PartnerController.resubmitKyc);
router.get('/reviews', PartnerController.getReviews);

export default router;
