import { Router } from 'express';
import { AuthController } from '../controllers/AuthController';
import { validate } from '../middleware/validate';
import { registerSchema, loginSchema, DepositSchema } from '../models/auth.schema';

import { authMiddleware } from '../middleware/auth';
import { loginLimiter, checkPhoneLimiter, registerLimiter, resetPasswordLimiter } from '../middleware/rateLimit';

const router = Router();

// OTP qua Firebase Phone Auth — frontend dùng Firebase SDK (signInWithPhoneNumber).
// Backend chỉ verify ID token trong resetPassword.
router.post('/reset-password', resetPasswordLimiter, AuthController.resetPassword);

// Pre-check phone trước khi gửi OTP đăng ký — tránh user qua hết các bước
// rồi mới biết phone đã có sẵn (bug user phản ánh).
router.post('/check-phone', checkPhoneLimiter, AuthController.checkPhone);

router.post('/register', validate(registerSchema), registerLimiter, AuthController.register);
router.post('/login', validate(loginSchema), loginLimiter, AuthController.login);
router.delete('/account', authMiddleware, AuthController.deleteAccount);
router.get('/profile', authMiddleware, AuthController.getProfile);
router.patch('/profile', authMiddleware, AuthController.updateProfile);
router.get('/my-transactions', authMiddleware, AuthController.getMyTransactions);
router.post('/deposit', authMiddleware, validate(DepositSchema), AuthController.deposit);

export default router;
