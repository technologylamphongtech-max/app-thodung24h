import { Request, Response } from 'express';
import prisma from '../utils/prisma';

export class NotificationController {
  // Lấy danh sách thông báo cho Admin
  static async getAdminNotifications(req: any, res: Response) {
    try {
      const notifications = await prisma.notification.findMany({
        where: { role: 'ADMIN' },
        orderBy: { createdAt: 'desc' },
        take: 50
      });

      const unreadCount = await prisma.notification.count({
        where: { role: 'ADMIN', isRead: false }
      });

      console.log(`[AdminNotify] Fetched ${notifications.length} notifications. Unread: ${unreadCount}`);
      res.json({ success: true, data: { notifications, unreadCount } });
    } catch (error) {
      console.error('[AdminNotify] Error:', error);
      res.status(500).json({ success: false, message: 'Lỗi khi lấy thông báo' });
    }
  }

  // Lấy danh sách thông báo cho Người dùng (Customer/Worker)
  static async getUserNotifications(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const notifications = await prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50
      });

      const unreadCount = await prisma.notification.count({
        where: { userId, isRead: false }
      });

      res.json({ success: true, data: { notifications, unreadCount } });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi lấy thông báo' });
    }
  }

  // Đánh dấu đã đọc
  static async markAsRead(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      await prisma.notification.update({
        where: { id },
        data: { isRead: true }
      });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi cập nhật trạng thái' });
    }
  }

  // Đánh dấu tất cả đã đọc
  static async markAllAsRead(req: any, res: Response) {
    try {
      const { id, role } = req.user;
      
      if (role === 'ADMIN') {
        await prisma.notification.updateMany({
          where: { role: 'ADMIN', isRead: false },
          data: { isRead: true }
        });
      } else {
        await prisma.notification.updateMany({
          where: { userId: id, isRead: false },
          data: { isRead: true }
        });
      }
      
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi cập nhật trạng thái' });
    }
  }

  // Tiện ích để tạo thông báo (sử dụng trong code nội bộ)
  static async create(data: { title: string; content: string; type: string; role?: any; userId?: string; metadata?: string }) {
    try {
      return await prisma.notification.create({
        data: {
          title: data.title,
          content: data.content,
          type: data.type,
          role: data.role || 'ADMIN',
          userId: data.userId,
          metadata: data.metadata
        }
      });
    } catch (error) {
      console.error('Lỗi khi tạo thông báo:', error);
    }
  }
}
