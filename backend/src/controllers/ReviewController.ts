import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { NotificationController } from './NotificationController';

export class ReviewController {
  static async createReview(req: Request, res: Response) {
    try {
      const { bookingId, rating, comment } = req.body;
      const customerId = (req as any).user.id;

      // 1. Kiểm tra đơn hàng
      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: { review: true }
      });

      if (!booking) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
      }

      if (booking.customerId !== customerId) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền đánh giá đơn hàng này' });
      }

      if (booking.status !== 'COMPLETED') {
        return res.status(400).json({ success: false, message: 'Chỉ có thể đánh giá đơn hàng đã hoàn tất' });
      }

      if (booking.review) {
        return res.status(400).json({ success: false, message: 'Đơn hàng này đã được đánh giá trước đó' });
      }

      if (!booking.workerId) {
        return res.status(400).json({ success: false, message: 'Đơn hàng không có kỹ thuật viên' });
      }

      const workerId = booking.workerId;

      // 2. Tạo review và cập nhật rating thợ trong 1 transaction
      const { newReview, avgRating, autoBanned } = await prisma.$transaction(async (tx) => {
        // Tạo review
        const newReview = await tx.review.create({
          data: {
            bookingId,
            customerId,
            workerId,
            rating,
            comment
          }
        });

        // Tính toán lại rating trung bình (Chỉ lấy 50 đánh giá gần nhất - Phương án 1)
        const latestReviews = await tx.review.findMany({
          where: { workerId },
          orderBy: { createdAt: 'desc' },
          take: 50
        });

        const avgRating = latestReviews.reduce((sum, r) => sum + r.rating, 0) / latestReviews.length;

        // Cập nhật profile thợ
        await tx.workerProfile.update({
          where: { id: workerId },
          data: { avgRating, isOnline: avgRating < 3 ? false : undefined }
        });

        // Tự động khoá tài khoản thợ nếu avgRating < 3 sau ít nhất 5 đánh giá.
        let autoBanned = false;
        if (avgRating < 3 && latestReviews.length >= 5) {
          await tx.user.update({
            where: { id: workerId },
            data: { status: 'BANNED' },
          });
          autoBanned = true;
        }

        return { newReview, avgRating, autoBanned };
      });
      const review = newReview;

      // 3. Thông báo cho Thợ
      await NotificationController.create({
        title: 'Bạn nhận được đánh giá mới',
        content: `Khách hàng vừa đánh giá ${rating} sao cho dịch vụ của bạn.`,
        type: 'ORDER',
        userId: workerId,
        role: 'WORKER',
        metadata: JSON.stringify({ bookingId, reviewId: review.id })
      });

      if (autoBanned) {
        // Thông báo cho Admin
        await NotificationController.create({
          title: 'Tự động khoá tài khoản thợ',
          content: `Thợ có điểm trung bình ${avgRating.toFixed(2)} sao (< 3) đã bị khoá theo chính sách.`,
          type: 'SYSTEM',
          metadata: JSON.stringify({ workerId }),
        });
        // Thông báo cho Thợ
        await NotificationController.create({
          title: 'Tài khoản đã bị khoá',
          content: `Điểm trung bình của bạn hiện ${avgRating.toFixed(2)} sao, dưới ngưỡng 3 sao. Tài khoản đã bị khoá theo quy định.`,
          type: 'SYSTEM',
          userId: workerId,
          role: 'WORKER',
        });
      }

      res.status(201).json({
        success: true,
        data: review,
        message: 'Cảm ơn bạn đã gửi đánh giá!'
      });
    } catch (error: any) {
      console.error('Create Review Error:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi gửi đánh giá' });
    }
  }

  static async getReviewByBooking(req: Request, res: Response) {
    try {
      const bookingId = req.params.bookingId as string;
      const review = await prisma.review.findUnique({
        where: { bookingId }
      });

      res.json({ success: true, data: review });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy thông tin đánh giá' });
    }
  }
}
