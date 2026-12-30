import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { NotificationController } from './NotificationController';
import { verifyFirebasePhone } from '../services/firebaseAdmin';

const _envSecret = process.env.JWT_SECRET;
if (!_envSecret) {
  throw new Error('JWT_SECRET environment variable must be set');
}
const JWT_SECRET: string = _envSecret;

export class AuthController {
  static async register(req: Request, res: Response) {
    try {
      const { phone, fullName, password, role } = req.body;

      // Check if user already exists
      const existingUser = await prisma.user.findUnique({
        where: { phone }
      });

      if (existingUser) {
        return res.status(400).json({ success: false, message: 'Số điện thoại này đã được đăng ký' });
      }

      // Hash password
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);

      // Create user
      const user = await prisma.user.create({
        data: {
          phone,
          fullName,
          password: hashedPassword,
          role: role === 'WORKER' ? 'WORKER' : 'CUSTOMER',
        }
      });

      // If worker, create profile
      if (user.role === 'WORKER') {
        const { specialty, identityNumber, idImageFront, idImageBack, portraitImage } = req.body;
        if (!identityNumber || !idImageFront || !idImageBack || !portraitImage) {
          // Hồ sơ tạo rồi nhưng KYC chưa đủ; vẫn cho phép thợ bổ sung sau. Đặt PENDING.
        }
        await prisma.workerProfile.create({
          data: {
            id: user.id,
            identityNumber: identityNumber || `PENDING_${user.id.slice(0, 8)}`,
            idImageFront: idImageFront || '',
            idImageBack: idImageBack || '',
            portraitImage: portraitImage || null,
            kycStatus: 'PENDING',
            specialty: specialty || ''
          }
        });

        // Thông báo cho Admin có hồ sơ KYC mới
        await NotificationController.create({
          title: 'Hồ sơ KYC mới',
          content: `Thợ ${fullName} vừa đăng ký tài khoản. Vui lòng kiểm tra hồ sơ.`,
          type: 'KYC'
        });
      }

      // If worker, we don't auto-login yet, wait for Admin approval
      if (user.role === 'WORKER') {
        return res.status(201).json({
          success: true,
          message: 'Đăng ký thành công, vui lòng chờ Admin phê duyệt tài khoản.',
          data: {
            id: user.id,
            phone: user.phone,
            fullName: user.fullName,
            role: user.role
          }
        });
      }

      // Create token for Customers
      const token = jwt.sign(
        { id: user.id, role: user.role, fullName: user.fullName },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      res.status(201).json({
        success: true,
        message: 'Đăng ký tài khoản thành công',
        token,
        user: {
          id: user.id,
          phone: user.phone,
          fullName: user.fullName,
          role: user.role
        }
      });
    } catch (error) {
      console.error('Lỗi đăng ký:', error);
      res.status(500).json({ success: false, message: 'Lỗi server khi đăng ký' });
    }
  }

  static async login(req: Request, res: Response) {
    try {
      const { phone, password } = req.body;

      const user = await prisma.user.findUnique({
        where: { phone },
        include: { workerProfile: true },
        omit: { password: false }
      });

      if (!user) {
        return res.status(400).json({ success: false, message: 'Số điện thoại hoặc mật khẩu không chính xác' });
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(400).json({ success: false, message: 'Số điện thoại hoặc mật khẩu không chính xác' });
      }

      // Check if user is banned
      if (user.status === 'BANNED') {
        return res.status(403).json({ success: false, message: 'Tài khoản của bạn đã bị khóa' });
      }

      // Check Worker Approval Status
      if (user.role === 'WORKER' && user.workerProfile) {
        if (user.workerProfile.kycStatus === 'PENDING') {
          return res.status(403).json({ 
            success: false, 
            message: 'Tài khoản của bạn đang chờ phê duyệt từ Admin. Vui lòng quay lại sau.' 
          });
        }
        if (user.workerProfile.kycStatus === 'REJECTED') {
          return res.status(403).json({ 
            success: false, 
            message: 'Tài khoản của bạn đã bị từ chối phê duyệt. Vui lòng liên hệ hỗ trợ.' 
          });
        }
      }

      // Create token
      const token = jwt.sign(
        { id: user.id, role: user.role, fullName: user.fullName },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      res.json({
        success: true,
        message: 'Đăng nhập thành công',
        token,
        user: {
          id: user.id,
          phone: user.phone,
          fullName: user.fullName,
          role: user.role
        }
      });
    } catch (error) {
      console.error('Lỗi đăng nhập:', error);
      res.status(500).json({ success: false, message: 'Lỗi server khi đăng nhập' });
    }
  }

  // PATCH /api/auth/profile — update profile cho Customer (worker dùng /partner/profile, admin dùng /admin/profile)
  static async updateProfile(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const { fullName, avatarUrl } = req.body as { fullName?: string; avatarUrl?: string };

      const data: any = {};
      if (typeof fullName === 'string' && fullName.trim()) data.fullName = fullName.trim();
      if (typeof avatarUrl === 'string') data.avatarUrl = avatarUrl;

      if (Object.keys(data).length === 0) {
        return res.status(400).json({ success: false, message: 'Không có dữ liệu cập nhật' });
      }

      const user = await prisma.user.update({
        where: { id: userId },
        data,
        select: {
          id: true,
          phone: true,
          fullName: true,
          role: true,
          balance: true,
          avatarUrl: true,
          status: true,
        },
      });

      res.json({ success: true, data: user });
    } catch (error) {
      console.error('updateProfile error:', error);
      res.status(500).json({ success: false, message: 'Lỗi cập nhật profile' });
    }
  }

  // POST /auth/check-phone { phone } — trả {exists: boolean}. Không trả role để tránh dò số của admin.
  // Dùng trước OTP để báo sớm cho user nếu phone đã đăng ký (bug fix).
  static async checkPhone(req: Request, res: Response) {
    try {
      const phone = String(req.body.phone || '').trim();
      if (!/^0[0-9]{9}$/.test(phone)) {
        return res.status(400).json({ success: false, message: 'Số điện thoại không hợp lệ' });
      }
      const user = await prisma.user.findUnique({ where: { phone }, select: { id: true } });
      res.json({
        success: true,
        exists: !!user,
      });
    } catch (error: any) {
      console.error('checkPhone error:', error);
      res.status(500).json({ success: false, message: 'Lỗi kiểm tra số điện thoại' });
    }
  }

  // Đặt lại mật khẩu — xác thực bằng Firebase ID token (OTP qua Firebase Phone Auth).
  static async resetPassword(req: Request, res: Response) {
    try {
      const { phone, password, idToken } = req.body;
      if (!phone || !password || String(password).length < 6) {
        return res.status(400).json({ success: false, message: 'Mật khẩu tối thiểu 6 ký tự' });
      }
      if (!idToken) {
        return res.status(400).json({ success: false, message: 'Thiếu xác thực OTP' });
      }
      // Verify token Firebase → lấy SĐT thực sự đã xác thực
      const tokenPhone = await verifyFirebasePhone(idToken);
      if (!tokenPhone) {
        return res.status(401).json({ success: false, message: 'Xác thực OTP không hợp lệ hoặc đã hết hạn' });
      }
      const normalized = tokenPhone.replace(/^\+84/, '0'); // +84xxx → 0xxx
      if (normalized !== phone) {
        return res.status(400).json({ success: false, message: 'Số điện thoại không khớp với mã xác thực' });
      }
      const user = await prisma.user.findUnique({ where: { phone } });
      if (!user) {
        return res.status(404).json({ success: false, message: 'Số điện thoại chưa được đăng ký' });
      }
      const hashedPassword = await bcrypt.hash(password, await bcrypt.genSalt(10));
      await prisma.user.update({ where: { phone }, data: { password: hashedPassword } });
      res.json({ success: true, message: 'Đặt lại mật khẩu thành công' });
    } catch (error: any) {
      console.error('resetPassword error:', error);
      res.status(500).json({ success: false, message: 'Lỗi đặt lại mật khẩu' });
    }
  }

  // Xóa tài khoản vĩnh viễn (Apple 5.1.1(v)). Xóa user + toàn bộ dữ liệu liên quan.
  static async deleteAccount(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const bookings = await prisma.booking.findMany({
        where: { OR: [{ customerId: userId }, { workerId: userId }] },
        select: { id: true },
      });
      const bookingIds = bookings.map(b => b.id);

      await prisma.$transaction(async (tx) => {
        if (bookingIds.length) {
          await tx.chatMessage.deleteMany({ where: { bookingId: { in: bookingIds } } });
          await tx.orderItem.deleteMany({ where: { bookingId: { in: bookingIds } } });
          await tx.review.deleteMany({ where: { bookingId: { in: bookingIds } } });
          await tx.paymentTransaction.deleteMany({ where: { bookingId: { in: bookingIds } } });
        }
        await tx.review.deleteMany({ where: { OR: [{ customerId: userId }, { workerId: userId }] } });
        await tx.paymentTransaction.deleteMany({ where: { userId } });
        await tx.voucherClaim.deleteMany({ where: { userId } });
        await tx.address.deleteMany({ where: { userId } });
        await tx.booking.deleteMany({ where: { OR: [{ customerId: userId }, { workerId: userId }] } });
        await tx.workerProfile.deleteMany({ where: { id: userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.user.delete({ where: { id: userId } });
      });

      res.json({ success: true, message: 'Đã xóa tài khoản vĩnh viễn' });
    } catch (error: any) {
      console.error('deleteAccount error:', error);
      res.status(500).json({ success: false, message: 'Lỗi xóa tài khoản', error: error.message });
    }
  }

  static async getProfile(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          phone: true,
          fullName: true,
          role: true,
          balance: true,
          avatarUrl: true,
          status: true,
          createdAt: true
        }
      });

      if (!user) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
      }

      res.json({
        success: true,
        data: user
      });
    } catch (error) {
      console.error('Lỗi lấy profile:', error);
      res.status(500).json({ success: false, message: 'Lỗi server khi lấy thông tin cá nhân' });
    }
  }

  static async getMyTransactions(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const transactions = await prisma.paymentTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' }
      });
      res.json({ success: true, data: transactions });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi lấy lịch sử giao dịch' });
    }
  }

  static async deposit(req: any, res: Response) {
    try {
      const { amount } = req.body;
      const userId = req.user.id;

      if (!amount || amount < 10000) {
        return res.status(400).json({ success: false, message: 'Số tiền nạp tối thiểu là 10,000đ' });
      }

      // Tạo yêu cầu nạp tiền ở trạng thái PENDING để Admin duyệt
      // (đồng bộ với luồng nạp của thợ trong PartnerController.deposit).
      const transaction = await prisma.paymentTransaction.create({
        data: {
          userId,
          amount,
          type: 'DEPOSIT',
          status: 'PENDING',
          notes: 'Nạp tiền vào ví (Đang chờ Admin duyệt)'
        }
      });

      await NotificationController.create({
        title: 'Yêu cầu nạp tiền mới',
        content: `Khách hàng vừa gửi yêu cầu nạp ${amount.toLocaleString('vi-VN')}đ vào ví`,
        type: 'FINANCE'
      });

      res.json({
        success: true,
        message: `Yêu cầu nạp ${amount.toLocaleString('vi-VN')}đ đã được gửi. Vui lòng chờ Admin phê duyệt.`,
        data: transaction
      });
    } catch (error: any) {
      console.error('Lỗi nạp tiền:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi nạp tiền' });
    }
  }
}
