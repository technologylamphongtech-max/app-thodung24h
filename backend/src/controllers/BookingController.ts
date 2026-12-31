import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { NotificationController } from './NotificationController';
import { getPackagePrice } from '../utils/bookingPrice';

export class BookingController {
  static async createBooking(req: Request, res: Response) {
    try {
      const { serviceId, address, lat, lng, scheduledAt, notes, images, paymentMethod, voucherCode } = req.body;

      const customerId = (req as any).user?.id;
      if (!customerId) {
        return res.status(401).json({ success: false, message: 'Bạn cần đăng nhập để đặt lịch' });
      }

      const serviceExists = await prisma.service.findUnique({ where: { id: serviceId } });
      if (!serviceExists) {
        return res.status(400).json({ success: false, message: 'Dịch vụ không tồn tại hoặc đã ngừng cung cấp.' });
      }

      // Bug wave 3 #2: tính voucher discount nếu khách áp mã. Verify lại server-side
      // để tránh FE bypass discount tự do.
      // Giá luôn lấy từ bảng dịch vụ, không tin totalPrice do client gửi lên.
      const rawTotal = serviceExists.basePrice;
      let finalTotal = rawTotal;
      let voucherClaim: any = null;
      if (voucherCode) {
        const code = String(voucherCode).trim().toUpperCase();
        const voucher = await prisma.voucher.findUnique({ where: { code } });
        if (!voucher || !voucher.isActive || voucher.expiresAt < new Date()) {
          return res.status(400).json({ success: false, message: 'Voucher không hợp lệ hoặc đã hết hạn' });
        }
        if (voucher.minOrder && rawTotal < voucher.minOrder) {
          return res.status(400).json({ success: false, message: `Đơn tối thiểu ${voucher.minOrder.toLocaleString('vi-VN')}đ` });
        }
        voucherClaim = await prisma.voucherClaim.findUnique({
          where: { voucherId_userId: { voucherId: voucher.id, userId: customerId } },
        });
        if (!voucherClaim) {
          // Auto-claim — UX mượt khi user nhập mã trực tiếp trên booking.
          voucherClaim = await prisma.voucherClaim.create({ data: { voucherId: voucher.id, userId: customerId } });
        } else if (voucherClaim.usedAt) {
          return res.status(400).json({ success: false, message: 'Bạn đã dùng mã này rồi' });
        }
        let discount = 0;
        if (voucher.discountType === 'PERCENT') {
          discount = (rawTotal * voucher.discountValue) / 100;
          if (voucher.maxDiscount && discount > voucher.maxDiscount) discount = voucher.maxDiscount;
        } else {
          discount = Math.min(voucher.discountValue, rawTotal);
        }
        finalTotal = Math.max(0, rawTotal - Math.floor(discount));
      }

      // Check customer balance if paymentMethod is WALLET (sau khi áp voucher).
      if (paymentMethod === 'WALLET') {
        const customer = await prisma.user.findUnique({ where: { id: customerId } });
        if (!customer || customer.balance < finalTotal) {
          return res.status(400).json({
            success: false,
            message: `Số dư ví không đủ để thanh toán đơn hàng này. Bạn cần nạp thêm ít nhất ${( finalTotal - (customer?.balance || 0) ).toLocaleString('vi-VN')}đ.`
          });
        }
      }

      const booking = await prisma.booking.create({
        data: {
          customerId,
          paymentMethod: paymentMethod || 'CASH',
          serviceId,
          address,
          lat,
          lng,
          scheduledAt: new Date(scheduledAt || new Date()),
          notes: notes || '',
          images: images ? JSON.stringify(images) : null,
          totalPrice: finalTotal,
          status: 'PENDING',
        },
      });

      // Mark voucher đã dùng + gán bookingId. Thực hiện sau khi booking đã được tạo
      // (race-free vì atomic update theo claim.id).
      if (voucherClaim) {
        await prisma.voucherClaim.update({
          where: { id: voucherClaim.id },
          data: { usedAt: new Date(), bookingId: booking.id },
        });
      }

      // Thông báo cho Admin có đơn hàng mới — dùng finalTotal (đã trừ voucher).
      await NotificationController.create({
        title: 'Đơn đặt lịch mới',
        content: `Khách hàng vừa đặt một dịch vụ mới trị giá ${finalTotal.toLocaleString('vi-VN')}đ`,
        type: 'ORDER',
        metadata: JSON.stringify({ bookingId: booking.id })
      });

      // Thông báo cho Khách hàng
      await NotificationController.create({
        title: 'Đặt lịch thành công',
        content: `Đơn hàng của bạn đã được ghi nhận. Chúng tôi đang tìm thợ gần nhất.`,
        type: 'ORDER',
        userId: customerId,
        role: 'CUSTOMER',
        metadata: JSON.stringify({ bookingId: booking.id })
      });

      res.status(201).json({
        success: true,
        data: booking,
        message: 'Đặt lịch thành công! Hệ thống đang tìm thợ gần nhất.',
      });
    } catch (error: any) {
      console.error('Create Booking Error:', error);
      res.status(500).json({ success: false, message: error.message });
    }
  }

  static async getMyBookings(req: any, res: Response) {
    try {
      const customerId = req.user.id;
      if (!customerId) {
        return res.status(401).json({ success: false, message: 'Người dùng chưa đăng nhập' });
      }

      const bookings = await prisma.booking.findMany({
        where: { customerId },
        include: {
          service: true,
          worker: {
            select: {
              fullName: true,
              avatarUrl: true
            }
          }
        },
        orderBy: { createdAt: 'desc' },
      });

      res.json({ success: true, data: bookings });
    } catch (error: any) {
      console.error('Lỗi lấy lịch sử đơn hàng:', error);
      res.status(500).json({ success: false, message: 'Lỗi server khi lấy lịch sử đơn hàng' });
    }
  }

  static async acceptQuote(req: any, res: Response) {
    try {
      const id = req.params.id as string;
      const customerId = req.user?.id;

      if (!customerId) {
        return res.status(401).json({ success: false, message: 'Bạn cần đăng nhập để xác nhận báo giá' });
      }

      const booking = await prisma.booking.findUnique({ where: { id } });
      if (!booking) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
      }
      if (booking.customerId !== customerId) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền xác nhận đơn hàng này' });
      }
      if (booking.status !== 'QUOTED') {
        return res.status(400).json({ success: false, message: 'Đơn hàng không ở trạng thái cần xác nhận báo giá' });
      }

      // Nếu thanh toán bằng ví, đảm bảo số dư đủ để tránh việc thợ làm xong nhưng khách không trả được.
      if (booking.paymentMethod === 'WALLET') {
        const customer = await prisma.user.findUnique({ where: { id: customerId }, select: { balance: true } });
        if (!customer || customer.balance < booking.totalPrice) {
          const shortfall = booking.totalPrice - (customer?.balance || 0);
          return res.status(400).json({
            success: false,
            message: `Số dư ví không đủ để xác nhận báo giá. Bạn cần nạp thêm ${shortfall.toLocaleString('vi-VN')}đ.`
          });
        }
      }

      const updated = await prisma.booking.update({
        where: { id },
        data: { status: 'IN_PROGRESS' },
      });

      // Thông báo cho thợ
      if (booking.workerId) {
        await NotificationController.create({
          title: 'Khách đã đồng ý báo giá',
          content: `Khách hàng đã xác nhận báo giá đơn #${id.slice(-4).toUpperCase()}. Bạn có thể bắt đầu sửa chữa.`,
          type: 'ORDER',
          userId: booking.workerId,
          role: 'WORKER',
          metadata: JSON.stringify({ bookingId: id }),
        });
      }

      res.json({ success: true, data: updated, message: 'Đã xác nhận báo giá. Thợ có thể bắt đầu sửa chữa.' });
    } catch (error: any) {
      console.error('Accept Quote Error:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xác nhận báo giá' });
    }
  }

  // Customer từ chối báo giá. Chỉ owner customer; chỉ khi status = QUOTED.
  // Khi từ chối → rollback về ARRIVING để thợ có thể báo giá lại (sửa số liệu).
  static async rejectQuote(req: any, res: Response) {
    try {
      const id = req.params.id as string;
      const customerId = req.user?.id;
      const { reason } = req.body || {};

      if (!customerId) {
        return res.status(401).json({ success: false, message: 'Bạn cần đăng nhập để từ chối báo giá' });
      }

      const booking = await prisma.booking.findUnique({ where: { id } });
      if (!booking) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
      }
      if (booking.customerId !== customerId) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền từ chối đơn hàng này' });
      }
      if (booking.status !== 'QUOTED') {
        return res.status(400).json({ success: false, message: 'Đơn hàng không ở trạng thái cần xác nhận báo giá' });
      }

      // Xoá items vật tư cũ + đưa totalPrice về giá gói đã trừ mã giảm giá + rollback status ARRIVING
      // để thợ có cơ hội báo giá lại với mức giá phù hợp hơn.
      const updated = await prisma.$transaction(async (tx) => {
        const held = await tx.booking.updateMany({
          where: { id, status: 'QUOTED' },
          data: { status: 'ARRIVING' },
        });
        if (held.count === 0) return null;

        const packagePrice = await getPackagePrice(tx, id);
        await tx.orderItem.deleteMany({ where: { bookingId: id, type: 'MATERIAL' } });
        return tx.booking.update({
          where: { id },
          data: {
            totalPrice: packagePrice,
            notes: reason ? `${booking.notes || ''}\n[Từ chối báo giá] ${reason}`.trim() : booking.notes,
          },
        });
      });

      if (!updated) {
        return res.status(400).json({ success: false, message: 'Đơn hàng không ở trạng thái cần xác nhận báo giá' });
      }

      // Thông báo cho thợ để báo giá lại
      if (booking.workerId) {
        await NotificationController.create({
          title: 'Khách từ chối báo giá',
          content: `Khách hàng đã từ chối báo giá đơn #${id.slice(-4).toUpperCase()}.${reason ? ' Lý do: ' + reason : ''} Vui lòng gửi báo giá lại.`,
          type: 'ORDER',
          userId: booking.workerId,
          role: 'WORKER',
          metadata: JSON.stringify({ bookingId: id }),
        });
      }

      res.json({ success: true, data: updated, message: 'Đã từ chối báo giá. Thợ sẽ lập lại báo giá.' });
    } catch (error: any) {
      console.error('Reject Quote Error:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi từ chối báo giá' });
    }
  }

  // Customer huỷ đơn. Chỉ owner customer; chỉ khi status PENDING hoặc ACCEPTED (chưa QUOTED/IN_PROGRESS).
  static async cancelBooking(req: any, res: Response) {
    try {
      const id = req.params.id as string;
      const customerId = req.user?.id;
      const { reason } = req.body || {};

      if (!customerId) {
        return res.status(401).json({ success: false, message: 'Bạn cần đăng nhập để huỷ đơn' });
      }

      const booking = await prisma.booking.findUnique({ where: { id } });
      if (!booking) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
      }
      if (booking.customerId !== customerId) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền huỷ đơn hàng này' });
      }
      if (booking.status !== 'PENDING' && booking.status !== 'ACCEPTED') {
        return res.status(400).json({
          success: false,
          message: 'Chỉ có thể huỷ đơn khi đang tìm thợ hoặc thợ vừa nhận (chưa báo giá).',
        });
      }

      const updated = await prisma.$transaction(async (tx) => {
        const cancelled = await tx.booking.updateMany({
          where: { id, status: { in: ['PENDING', 'ACCEPTED'] } },
          data: {
            status: 'CANCELLED',
            notes: reason ? `${booking.notes || ''}\n[Huỷ] ${reason}`.trim() : booking.notes,
          },
        });
        if (cancelled.count === 0) return null;

        // Trả lại mã giảm giá đã dùng cho đơn này để khách dùng cho đơn khác.
        await tx.voucherClaim.updateMany({
          where: { bookingId: id },
          data: { usedAt: null, bookingId: null },
        });
        return tx.booking.findUniqueOrThrow({ where: { id } });
      });
      if (!updated) {
        return res.status(400).json({
          success: false,
          message: 'Chỉ có thể huỷ đơn khi đang tìm thợ hoặc thợ vừa nhận (chưa báo giá).',
        });
      }

      // Nếu đã có thợ nhận thì thông báo cho thợ
      if (updated.workerId) {
        await NotificationController.create({
          title: 'Khách đã huỷ đơn',
          content: `Đơn hàng #${id.slice(-4).toUpperCase()} đã bị khách huỷ.${reason ? ' Lý do: ' + reason : ''}`,
          type: 'ORDER',
          userId: updated.workerId,
          role: 'WORKER',
          metadata: JSON.stringify({ bookingId: id }),
        });
      }

      // Thông báo Admin
      await NotificationController.create({
        title: 'Đơn hàng bị huỷ',
        content: `Khách đã huỷ đơn #${id.slice(-4).toUpperCase()}.`,
        type: 'ORDER',
        metadata: JSON.stringify({ bookingId: id }),
      });

      res.json({ success: true, message: 'Đã huỷ đơn hàng.', data: updated });
    } catch (error: any) {
      console.error('Cancel Booking Error:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi huỷ đơn hàng' });
    }
  }

  static async getBookingDetails(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const booking = await prisma.booking.findUnique({
        where: { id },
        include: {
          service: true,
          review: true,
          worker: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              avatarUrl: true,
              workerProfile: {
                // Cần `isOnline` để ChatRoom hiển thị trạng thái trực tuyến thật của
                // thợ (bug wave 3 #6: trước đây thiếu field → UI luôn cho rằng offline
                // hoặc luôn online tuỳ check).
                select: {
                  avgRating: true,
                  isOnline: true,
                }
              }
            },
          },
          customer: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              avatarUrl: true
            }
          },
          items: true,
          transactions: {
            select: { type: true, status: true, amount: true, createdAt: true },
            orderBy: { createdAt: 'desc' }
          }
        },
      });

      if (!booking) {
        return res.status(404).json({ success: false, message: 'Booking not found' });
      }

      const viewer = (req as any).user;
      const canViewAll =
        viewer.role === 'ADMIN' || booking.customerId === viewer.id || booking.workerId === viewer.id;

      if (!canViewAll) {
        // Thợ được xem trước đơn đang chờ để quyết định nhận, nhưng chưa thấy SĐT khách và giao dịch.
        const isOpenJob = viewer.role === 'WORKER' && booking.status === 'PENDING' && !booking.workerId;
        if (!isOpenJob) {
          return res.status(404).json({ success: false, message: 'Booking not found' });
        }
        return res.json({
          success: true,
          data: { ...booking, customer: { ...booking.customer, phone: null }, transactions: [] },
        });
      }

      res.json({ success: true, data: booking });
    } catch (error: any) {
      console.error('Get Booking Details Error:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy chi tiết đơn hàng' });
    }
  }
}
