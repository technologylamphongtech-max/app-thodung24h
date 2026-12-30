import { Router } from 'express';
import { AdminController, ApproveKYCSchema, UpdateServiceSchema, CreateServiceSchema, RefundSchema } from '../controllers/AdminController';
import { ArticleController, CreateArticleSchema, UpdateArticleSchema } from '../controllers/ArticleController';
import { authMiddleware, requireRole } from '../middleware/auth';
import { validate } from '../middleware/validate';

const router = Router();

// Apply auth + role guard (ADMIN) cho tất cả routes
router.use(authMiddleware);
router.use(requireRole('ADMIN'));

// Dashboard
router.get('/stats', AdminController.getDashboardStats);

// KYC
router.get('/kyc/pending', AdminController.getPendingKYC);
router.post('/kyc/approve', validate(ApproveKYCSchema), AdminController.approveKYC);

// Financials
router.get('/finance/stats', AdminController.getFinanceStats);
router.get('/finance/transactions', AdminController.getFinanceTransactions);
router.get('/transactions', AdminController.getTransactions);
router.get('/bookings', AdminController.getAllBookings);
router.post('/bookings/:id/refund', validate(RefundSchema), AdminController.refundBooking);
router.get('/finance/pending', AdminController.getPendingTransactions);
router.post('/finance/approve-transaction', AdminController.handleTransactionApproval);

// Pricing & Services
router.get('/categories', AdminController.getCategories);
// Bug wave 3 #7: thêm CRUD danh mục cho admin (FE đã có nút Thêm danh mục).
router.post('/categories', AdminController.createCategory);
router.patch('/categories/:id', AdminController.updateCategory);
router.delete('/categories/:id', AdminController.deleteCategory);
router.get('/services', AdminController.getServices);
router.post('/services', validate(CreateServiceSchema), AdminController.createService);
// Bug wave 3 #10: hỗ trợ thêm PATCH cho toggle nhanh `isActive` mà không
// cần gửi full payload. Giữ PUT cho legacy compatibility.
router.put('/services/:id', validate(UpdateServiceSchema), AdminController.updateService);
router.patch('/services/:id', validate(UpdateServiceSchema), AdminController.updateService);
router.delete('/services/:id', AdminController.deleteService);

// Bug wave 3 #11: System Logs endpoint — trả mock empty list (project chưa có
// bảng logs riêng). Sau này có thể đọc từ file/db log thật.
router.get('/logs', AdminController.getSystemLogs);

// Profile
router.get('/profile', AdminController.getProfile);
router.patch('/profile', AdminController.updateProfile);

// User Management
router.get('/users', AdminController.getUsers);
router.patch('/users/:id/status', AdminController.updateUserStatus);
router.get('/users/:id', AdminController.getUserDetails);

// Notifications
import { NotificationController } from '../controllers/NotificationController';
import { VoucherController } from '../controllers/VoucherController';
router.get('/notifications', NotificationController.getAdminNotifications);
router.post('/notifications/mark-all-read', NotificationController.markAllAsRead);
router.patch('/notifications/:id/read', NotificationController.markAsRead);

// Voucher CRUD (Admin only)
router.get('/vouchers', VoucherController.adminList);
router.post('/vouchers', VoucherController.adminCreate);
router.patch('/vouchers/:id', VoucherController.adminUpdate);
router.delete('/vouchers/:id', VoucherController.adminDelete);

// Article (Tin tức) CRUD (Admin only)
router.get('/articles', ArticleController.adminList);
router.get('/articles/:id', ArticleController.adminGet);
router.post('/articles', validate(CreateArticleSchema), ArticleController.create);
router.put('/articles/:id', validate(UpdateArticleSchema), ArticleController.update);
router.delete('/articles/:id', ArticleController.remove);

export default router;
