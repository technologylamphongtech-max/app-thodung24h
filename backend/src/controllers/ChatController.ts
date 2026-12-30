import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { NotificationController } from './NotificationController';

export class ChatController {
  // Lấy danh sách tin nhắn trong một đơn hàng
  static async getMessages(req: any, res: Response) {
    try {
      const bookingId = req.params.bookingId as string;
      const { markAsRead } = req.query;
      const userId = req.user.id;

      // Kiểm tra quyền truy cập đơn hàng
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId }
      });

      if (!booking || (booking.customerId !== userId && booking.workerId !== userId)) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập hội thoại này' });
      }

      const messages = await prisma.chatMessage.findMany({
        where: { bookingId },
        orderBy: { createdAt: 'asc' }
      });

      // Đánh dấu tin nhắn từ người kia là đã đọc (trừ khi markAsRead=false)
      if (markAsRead !== 'false') {
        await prisma.chatMessage.updateMany({
          where: {
            bookingId,
            senderId: { not: userId },
            isRead: false
          },
          data: { isRead: true }
        });
      }

      console.log(`Fetched ${messages.length} messages for booking ${bookingId}.`);
      res.json({ success: true, data: messages });
    } catch (error) {
      console.error('Error in getMessages:', error);
      res.status(500).json({ success: false, message: 'Lỗi khi lấy tin nhắn' });
    }
  }

  // Gửi tin nhắn mới
  static async sendMessage(req: any, res: Response) {
    try {
      const { bookingId, content } = req.body;
      const senderId = req.user.id;

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId }
      });

      if (!booking || (booking.customerId !== senderId && booking.workerId !== senderId)) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền gửi tin nhắn cho đơn hàng này' });
      }

      const message = await prisma.chatMessage.create({
        data: {
          bookingId,
          senderId,
          content
        }
      });

      // Tạo thông báo cho người nhận
      const recipientId = booking.customerId === senderId ? booking.workerId : booking.customerId;
      if (recipientId) {
        const senderName = req.user.fullName || 'Người dùng';
        await NotificationController.create({
          userId: recipientId,
          title: 'Tin nhắn mới',
          content: `${senderName}: ${content.substring(0, 50)}${content.length > 50 ? '...' : ''}`,
          type: 'CHAT',
          metadata: JSON.stringify({ bookingId })
        });
      }

      res.json({ success: true, data: message });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi gửi tin nhắn' });
    }
  }

  // Lấy danh sách các cuộc hội thoại gần đây của người dùng
  static async getMyConversations(req: any, res: Response) {
    try {
      const userId = req.user.id;

      const bookings = await prisma.booking.findMany({
        where: {
          OR: [
            { customerId: userId },
            { workerId: userId }
          ],
          messages: { some: {} } // Chỉ lấy các đơn đã có tin nhắn
        },
        include: {
          customer: { select: { fullName: true, avatarUrl: true } },
          worker: { select: { fullName: true, avatarUrl: true } },
          service: { select: { name: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      const conversations = bookings.map(b => {
        const otherUser = b.customerId === userId ? b.worker : b.customer;
        const lastMsg = b.messages[0];
        return {
          id: b.id,
          bookingId: b.id,
          senderName: otherUser?.fullName || 'Người dùng',
          lastMessage: lastMsg?.content || '',
          time: lastMsg?.createdAt || b.createdAt,
          serviceName: b.service.name,
          isUnread: lastMsg?.senderId !== userId && !lastMsg?.isRead
        };
      });

      // Sắp xếp hội thoại theo tin nhắn mới nhất
      conversations.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());

      res.json({ success: true, data: conversations });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi lấy danh sách hội thoại' });
    }
  }

  // Lấy số lượng tin nhắn chưa đọc của một đơn hàng
  static async getUnreadCount(req: any, res: Response) {
    try {
      const bookingId = req.params.bookingId as string;
      const userId = req.user.id;

      const unreadCount = await prisma.chatMessage.count({
        where: {
          bookingId,
          senderId: { not: userId },
          isRead: false
        }
      });

      res.json({ success: true, data: { unreadCount } });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi đếm tin nhắn chưa đọc' });
    }
  }
}
