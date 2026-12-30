import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../utils/prisma';

interface AuthRequest extends Request {
  user?: any;
}

// Đọc & xác nhận JWT_SECRET ngay khi khởi động để không chạy với secret rỗng/đoán được.
const _envSecret = process.env.JWT_SECRET;
if (!_envSecret) {
  throw new Error('JWT_SECRET environment variable must be set');
}
const JWT_SECRET: string = _envSecret;

export const authMiddleware = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập để tiếp tục' });
  }

  const token = authHeader.split(' ')[1];
  if (!token || token === 'null' || token === 'undefined') {
    return res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as any;

    // Kiểm tra xem user còn tồn tại trong DB không
    const userExists = await prisma.user.findUnique({
      where: { id: decoded.id }
    });

    if (!userExists) {
      return res.status(401).json({ success: false, message: 'Tài khoản không tồn tại hoặc đã bị xóa. Vui lòng đăng nhập lại.' });
    }

    if (userExists.status === 'BANNED') {
      return res.status(403).json({ success: false, message: 'Tài khoản của bạn đã bị khóa.' });
    }

    req.user = decoded;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Phiên đăng nhập hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.' });
  }
};

// Generic role guard. Dùng sau authMiddleware. Hỗ trợ truyền 1 role hoặc mảng role.
export const requireRole = (role: 'ADMIN' | 'WORKER' | 'CUSTOMER' | Array<'ADMIN' | 'WORKER' | 'CUSTOMER'>) => {
  const allowed = Array.isArray(role) ? role : [role];
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const userRole = req.user?.role;
    if (!userRole || !allowed.includes(userRole)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: requires role ${allowed.join(' or ')}`,
      });
    }
    return next();
  };
};
