import { Response } from 'express';
import prisma from '../utils/prisma';
import { NotificationController } from './NotificationController';
import { getPackagePrice } from '../utils/bookingPrice';

// Khoảng cách Haversine (km) giữa hai toạ độ.
function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export class PartnerController {
  // Lấy danh sách đơn hàng đang chờ gần thợ.
  // Yêu cầu query: lat, lng. Tuỳ chọn: radius (km, mặc định 10, giới hạn 50).
  static async getAvailableJobs(req: any, res: Response) {
    try {
      const lat = parseFloat(req.query.lat as string);
      const lng = parseFloat(req.query.lng as string);
      const radiusKm = Math.min(50, Math.max(1, parseFloat((req.query.radius as string) || '10')));

      const jobs = await prisma.booking.findMany({
        where: { status: 'PENDING', workerId: null },
        include: {
          service: true,
          customer: { select: { fullName: true, avatarUrl: true } },
        },
        orderBy: { createdAt: 'desc' },
      });

      // Nếu thợ chưa gửi vị trí, trả về toàn bộ (FE cũng phải có cảnh báo).
      if (Number.isNaN(lat) || Number.isNaN(lng)) {
        return res.json({ success: true, data: jobs, meta: { filteredByRadius: false } });
      }

      // KHÔNG lọc theo bán kính: toạ độ khách hiện là giá trị mặc định (chưa
      // geocode địa chỉ thật) nên lọc bán kính sẽ loại nhầm hết đơn. Thợ thấy
      // TẤT CẢ đơn PENDING, chỉ SẮP XẾP theo khoảng cách (gần trước).
      const sorted = jobs
        .map(j => ({ ...j, distanceKm: haversine(lat, lng, j.lat, j.lng) }))
        .sort((a, b) => a.distanceKm - b.distanceKm);

      res.json({ success: true, data: sorted, meta: { filteredByRadius: false, radiusKm } });
    } catch (error: any) {
      console.error('Error in getAvailableJobs:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy danh sách đơn hàng' });
    }
  }

  // Lấy danh sách việc làm của tôi (Đang thực hiện)
  static async getMyJobs(req: any, res: Response) {
    try {
      const workerId = req.user.id;
      const jobs = await prisma.booking.findMany({
        where: {
          workerId,
          status: {
            in: ['ACCEPTED', 'ARRIVING', 'IN_PROGRESS', 'QUOTED']
          }
        },
        include: {
          service: true,
          customer: {
            select: {
              fullName: true,
              phone: true,
              avatarUrl: true
            }
          },
          items: true
        },
        orderBy: {
          createdAt: 'desc'
        }
      });

      res.json({ success: true, data: jobs });
    } catch (error: any) {
      console.error('Error in getMyJobs:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy việc làm của bạn' });
    }
  }

  // Lấy danh sách đơn đã hoàn thành gần đây (Khi thợ Offline)
  static async getRecentJobs(req: any, res: Response) {
    try {
      const workerId = req.user.id;
      const jobs = await prisma.booking.findMany({
        where: {
          workerId,
          status: 'COMPLETED'
        },
        include: {
          service: true,
          customer: {
            select: {
              fullName: true,
              phone: true
            }
          }
        },
        orderBy: {
          createdAt: 'desc'
        },
        take: 5
      });

      res.json({ success: true, data: jobs });
    } catch (error: any) {
      console.error('Error in getRecentJobs:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy đơn hàng cũ' });
    }
  }

  // Chấp nhận đơn hàng — chỉ cho phép thợ ĐÃ KYC + ĐANG ONLINE.
  static async acceptJob(req: any, res: Response) {
    try {
      const { bookingId } = req.body;
      const workerId = req.user.id;

      // Bọc toàn bộ logic accept trong transaction để chặn race-condition
      // khi nhiều thợ cùng bấm nhận một đơn.
      let booking: any;
      let updatedBooking: any;
      try {
        const result = await prisma.$transaction(async (tx) => {
          // Bug user #26: thợ TẮT trạng thái online vẫn nhận đơn được.
          // Cũng check KYC để tránh thợ chưa duyệt cướp đơn.
          const profile = await tx.workerProfile.findUnique({ where: { id: workerId } });
          if (!profile) {
            throw Object.assign(new Error('Bạn chưa có hồ sơ thợ'), { __status: 403 });
          }
          if (profile.kycStatus !== 'APPROVED') {
            const msg = profile.kycStatus === 'PENDING'
              ? 'Hồ sơ KYC đang chờ Admin duyệt. Không thể nhận đơn lúc này.'
              : 'Hồ sơ KYC bị từ chối. Vui lòng liên hệ Admin.';
            throw Object.assign(new Error(msg), { __status: 403 });
          }
          if (!profile.isOnline) {
            throw Object.assign(new Error('Bạn đang Offline. Bật trạng thái hoạt động trước khi nhận đơn.'), { __status: 403 });
          }

          const current = await tx.booking.findUnique({ where: { id: bookingId } });
          if (!current) {
            throw Object.assign(new Error('Đơn hàng không tồn tại'), { __status: 404 });
          }
          if (current.status !== 'PENDING' || current.workerId) {
            throw Object.assign(new Error('Đơn đã có thợ khác nhận'), { __status: 409 });
          }
          const updated = await tx.booking.update({
            where: { id: bookingId },
            data: { workerId, status: 'ACCEPTED' },
          });
          return { current, updated };
        });
        booking = result.current;
        updatedBooking = result.updated;
      } catch (txErr: any) {
        if (txErr?.__status) {
          return res.status(txErr.__status).json({ success: false, message: txErr.message });
        }
        throw txErr;
      }

      // Thông báo cho Admin
      await NotificationController.create({
        title: 'Đơn hàng đã được nhận',
        content: `Thợ vừa chấp nhận đơn hàng #${bookingId.slice(-4).toUpperCase()}`,
        type: 'ORDER',
        metadata: JSON.stringify({ bookingId })
      });

      // Thông báo cho Khách hàng
      await NotificationController.create({
        title: 'Thợ đã nhận đơn',
        content: `Kỹ thuật viên đã tiếp nhận yêu cầu của bạn và sẽ đến sớm.`,
        type: 'ORDER',
        userId: booking.customerId,
        role: 'CUSTOMER',
        metadata: JSON.stringify({ bookingId })
      });

      res.json({ 
        success: true, 
        message: 'Nhận đơn thành công! Hãy bắt đầu di chuyển đến khách hàng.',
        data: updatedBooking 
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi nhận đơn' });
    }
  }

  // Cập nhật trạng thái đơn hàng (Đang di chuyển, Đang thực hiện)
  static async updateBookingStatus(req: any, res: Response) {
    try {
      const { bookingId, status } = req.body;
      const workerId = req.user.id;

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId }
      });

      if (!booking || booking.workerId !== workerId) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền cập nhật đơn hàng này' });
      }

      // Chỉ cho phép cập nhật sang các trạng thái hợp lệ.
      // IN_PROGRESS được set qua /bookings/:id/accept-quote khi khách đồng ý báo giá.
      const allowedStatuses = ['ARRIVING', 'QUOTED'];
      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({ success: false, message: 'Trạng thái không hợp lệ. Để chuyển sang Đang sửa, khách hàng cần xác nhận báo giá.' });
      }

      const updatedBooking = await prisma.booking.update({
        where: { id: bookingId },
        data: { status }
      });

      // Thông báo cho Khách hàng về trạng thái mới
      let notifyTitle = 'Cập nhật đơn hàng';
      let notifyContent = 'Trạng thái đơn hàng của bạn đã thay đổi.';

      if (status === 'ARRIVING') {
        notifyTitle = 'Thợ đang đến';
        notifyContent = 'Kỹ thuật viên đang di chuyển đến địa chỉ của bạn.';
      } else if (status === 'IN_PROGRESS') {
        notifyTitle = 'Đang thực hiện';
        notifyContent = 'Kỹ thuật viên đã bắt đầu công việc sửa chữa.';
      }

      await NotificationController.create({
        title: notifyTitle,
        content: notifyContent,
        type: 'ORDER',
        userId: booking.customerId,
        role: 'CUSTOMER',
        metadata: JSON.stringify({ bookingId })
      });

      res.json({ 
        success: true, 
        message: `Cập nhật trạng thái thành công!`,
        data: updatedBooking 
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi cập nhật trạng thái' });
    }
  }

  // Thêm báo giá vật tư
  static async addQuote(req: any, res: Response) {
    try {
      const { bookingId, items } = req.body;
      const workerId = req.user.id;

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: { items: true, service: true }
      });

      if (!booking || booking.workerId !== workerId) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền báo giá cho đơn hàng này' });
      }

      // Chỉ cho phép báo giá khi đã tới nơi (ARRIVING) hoặc đang sửa báo giá hiện tại (QUOTED).
      if (booking.status !== 'ARRIVING' && booking.status !== 'QUOTED') {
        return res.status(400).json({
          success: false,
          message: 'Chỉ có thể lập báo giá khi đơn ở trạng thái Đang đến hoặc Đã báo giá.'
        });
      }

      const materialTotal = items.reduce((sum: number, item: any) => sum + (item.price * item.quantity), 0);

      // Chạy trong transaction để đảm bảo tính nhất quán
      const result = await prisma.$transaction(async (tx) => {
        // Ghi trước để giữ đơn, rồi mới đọc giá: hai lần gửi sát nhau không tính trên số cũ,
        // và không ghi đè đơn khách vừa đồng ý.
        const held = await tx.booking.updateMany({
          where: { id: bookingId, workerId, status: { in: ['ARRIVING', 'QUOTED'] } },
          data: { status: 'QUOTED' }
        });
        if (held.count === 0) return null;

        // Tổng tiền mới = giá gói đã trừ mã giảm giá + giá vật tư
        const packagePrice = await getPackagePrice(tx, bookingId);

        // Xóa các vật tư cũ
        await tx.orderItem.deleteMany({
          where: { bookingId, type: 'MATERIAL' }
        });

        // Tạo các item vật tư mới
        if (items.length > 0) {
          await tx.orderItem.createMany({
            data: items.map((item: any) => ({
              bookingId,
              name: item.name,
              price: item.price,
              quantity: item.quantity,
              type: 'MATERIAL'
            }))
          });
        }

        // Cập nhật trạng thái booking và tổng tiền
        return await tx.booking.update({
          where: { id: bookingId },
          data: {
            status: 'QUOTED',
            totalPrice: packagePrice + materialTotal
          },
          include: { items: true }
        });
      });

      if (!result) {
        return res.status(400).json({
          success: false,
          message: 'Đơn vừa thay đổi trạng thái. Vui lòng tải lại đơn trước khi báo giá.'
        });
      }

      // Thông báo cho Khách hàng
      await NotificationController.create({
        title: 'Thợ đã gửi báo giá',
        content: `Báo giá ${result.totalPrice.toLocaleString('vi-VN')}đ cho đơn ${booking.service?.name || ''}. Vui lòng xác nhận để thợ tiến hành sửa chữa.`,
        type: 'ORDER',
        userId: booking.customerId,
        role: 'CUSTOMER',
        metadata: JSON.stringify({ bookingId })
      });

      res.json({
        success: true,
        message: 'Gửi báo giá thành công! Đang chờ khách hàng xác nhận.',
        data: result
      });
    } catch (error: any) {
      console.error(error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi gửi báo giá' });
    }
  }

  // Hoàn thành đơn hàng & Xử lý tài chính
  static async completeJob(req: any, res: Response) {
    try {
      const { bookingId } = req.body;
      const workerId = req.user.id;

      const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: { service: true }
      });

      if (!booking || booking.workerId !== workerId) {
        return res.status(403).json({ success: false, message: 'Bạn không có quyền hoàn thành đơn hàng này' });
      }

      if (booking.status === 'COMPLETED') {
        return res.status(400).json({ success: false, message: 'Đơn hàng đã hoàn thành trước đó' });
      }

      if (booking.status !== 'IN_PROGRESS') {
        return res.status(400).json({
          success: false,
          message: 'Chỉ có thể hoàn thành đơn đang ở trạng thái Đang sửa (IN_PROGRESS). Khách hàng cần xác nhận báo giá trước.'
        });
      }

      if (booking.paymentMethod === 'WALLET') {
        const customer = await prisma.user.findUnique({ where: { id: booking.customerId }, select: { balance: true } });
        if (!customer || customer.balance < booking.totalPrice) {
          return res.status(400).json({ success: false, message: 'Khách hàng không đủ số dư ví để thanh toán đơn hàng này.' });
        }
      }

      const commissionRate = (booking.service.commissionRate || 10) / 100;
      const commissionAmount = booking.totalPrice * commissionRate;
      const workerEarnings = booking.totalPrice - commissionAmount;

      // Với CASH: thợ nhận tiền mặt ngoài app, hệ thống sẽ TRỪ commission từ ví thợ.
      // Phải đảm bảo ví thợ đủ trả phí nền tảng — nếu không sẽ tạo số dư âm.
      if (booking.paymentMethod !== 'WALLET') {
        const workerProfile = await prisma.workerProfile.findUnique({
          where: { id: workerId },
          select: { balance: true },
        });
        if (!workerProfile || workerProfile.balance < commissionAmount) {
          return res.status(400).json({
            success: false,
            message: 'Số dư ví không đủ trả phí nền tảng. Vui lòng nạp ví trước.',
          });
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        // 1. Cập nhật trạng thái đơn hàng
        const updatedBooking = await tx.booking.update({
          where: { id: bookingId },
          data: { status: 'COMPLETED' }
        });

        // 2. Xử lý tài chính theo phương thức thanh toán
        if (booking.paymentMethod === 'WALLET') {
          // Trừ tiền ví Khách hàng
          await tx.user.update({
            where: { id: booking.customerId },
            data: { balance: { decrement: booking.totalPrice } }
          });

          // Cộng tiền ví Thợ (sau khi trừ hoa hồng)
          await tx.workerProfile.update({
            where: { id: workerId },
            data: { balance: { increment: workerEarnings } }
          });

          // Tạo lịch sử giao dịch Khách hàng
          await tx.paymentTransaction.create({
            data: {
              bookingId,
              userId: booking.customerId,
              amount: -booking.totalPrice,
              type: 'PAYMENT',
              notes: `Thanh toán đơn hàng ${booking.service.name}`
            }
          });

          // Tạo lịch sử giao dịch Thợ
          await tx.paymentTransaction.create({
            data: {
              bookingId,
              userId: workerId,
              amount: workerEarnings,
              type: 'INCOME',
              notes: `Thu nhập từ đơn hàng ${booking.service.name} (Đã trừ hoa hồng)`
            }
          });

        } else {
          // Trường hợp thanh toán tiền mặt (CASH)
          // Thợ nhận tiền mặt bên ngoài, hệ thống trừ hoa hồng từ ví thợ
          await tx.workerProfile.update({
            where: { id: workerId },
            data: { balance: { decrement: commissionAmount } }
          });
        }

        // 3. Luôn ghi nhận phí hoa hồng cho Admin (từ phía thợ)
        await tx.paymentTransaction.create({
          data: {
            bookingId,
            userId: workerId,
            amount: -commissionAmount,
            type: 'COMMISSION',
            status: 'COMPLETED',
            notes: `Phí hoa hồng đơn hàng ${booking.service.name}`
          }
        });

        return updatedBooking;
      });

      // Thông báo cho Admin
      await NotificationController.create({
        title: 'Đơn hàng hoàn thành',
        content: `Đơn hàng #${bookingId.slice(-4).toUpperCase()} đã được thợ hoàn thành xuất sắc`,
        type: 'ORDER',
        metadata: JSON.stringify({ bookingId })
      });

      // Thông báo cho Khách hàng
      await NotificationController.create({
        title: 'Dịch vụ hoàn tất',
        content: `Đơn hàng của bạn đã hoàn thành. Cảm ơn bạn đã sử dụng Thợ Đụng 24h!`,
        type: 'ORDER',
        userId: booking.customerId,
        role: 'CUSTOMER',
        metadata: JSON.stringify({ bookingId })
      });

      res.json({ 
        success: true, 
        message: 'Chúc mừng! Bạn đã hoàn thành công việc và cập nhật thu nhập.',
        data: result 
      });
    } catch (error: any) {
      console.error('Lỗi hoàn thành đơn:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi hoàn thành đơn: ' + error.message });
    }
  }

  // Lấy thông tin ví và lịch sử giao dịch
  static async getWallet(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const now = new Date();
      const startOfDay = new Date(now.setHours(0, 0, 0, 0));
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      const profile = await prisma.workerProfile.findUnique({
        where: { id: userId },
        include: { user: { select: { fullName: true } } }
      });

      // Lấy danh sách đơn hàng đã hoàn thành để tính toán stats
      const completedBookings = await prisma.booking.findMany({
        where: {
          workerId: userId,
          status: 'COMPLETED'
        },
        include: { service: { select: { commissionRate: true } } }
      });

      const calcEarnings = (b: { totalPrice: number; service: { commissionRate: number } }) =>
        b.totalPrice * (1 - (b.service.commissionRate || 10) / 100);

      const totalRevenue = completedBookings.reduce((sum, b) => sum + b.totalPrice, 0);
      const todayRevenue = completedBookings
        .filter(b => b.createdAt >= startOfDay)
        .reduce((sum, b) => sum + b.totalPrice, 0);
      const monthRevenue = completedBookings
        .filter(b => b.createdAt >= startOfMonth)
        .reduce((sum, b) => sum + b.totalPrice, 0);

      // Lợi nhuận thợ = tổng (doanh thu × (1 - phần trăm hoa hồng của từng dịch vụ)).
      const totalProfit = completedBookings.reduce((sum, b) => sum + calcEarnings(b), 0);

      const transactions = await prisma.paymentTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20
      });

      const pendingWithdrawTx = await prisma.paymentTransaction.aggregate({
        _sum: { amount: true },
        where: { userId, type: 'WITHDRAWAL', status: 'PENDING' }
      });
      const pendingWithdraw = Math.abs(pendingWithdrawTx._sum.amount || 0);

      res.json({ 
        success: true, 
        data: {
          balance: profile?.balance || 0,
          pendingWithdraw,
          hasBankAccount: !!profile?.bankAccountNumber,
          workerName: profile?.user?.fullName || 'Thợ kỹ thuật',
          workerCode: `W-${(profile?.id || '0000').slice(-4).toUpperCase()}`,
          isOnline: profile?.isOnline ?? true,
          avgRating: profile?.avgRating || 5.0,
          stats: {
            todayRevenue,
            monthRevenue,
            totalProfit,
            totalJobs: completedBookings.length,
            performance: profile?.avgRating ? (profile.avgRating * 20) : 95 // Quy đổi 5 sao -> 100%
          },
          transactions
        } 
      });
    } catch (error: any) {
      console.error('Error in getWallet:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy thông tin ví' });
    }
  }

  // Nạp tiền vào ví (Gửi yêu cầu)
  static async deposit(req: any, res: Response) {
    try {
      const { amount } = req.body;
      const userId = req.user.id;

      // Tạo bản ghi giao dịch ở trạng thái PENDING để Admin duyệt
      const transaction = await prisma.paymentTransaction.create({
        data: {
          userId,
          amount,
          type: 'DEPOSIT',
          status: 'PENDING',
          notes: 'Nạp tiền vào ví hệ thống (Đang chờ duyệt)'
        }
      });

      // Thông báo cho Admin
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
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi gửi yêu cầu nạp tiền' });
    }
  }

  // Cập nhật trạng thái Online/Offline
  static async updateStatus(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const { isOnline } = req.body;

      const updatedProfile = await prisma.workerProfile.update({
        where: { id: userId },
        data: { isOnline }
      });

      res.json({ success: true, data: { isOnline: updatedProfile.isOnline } });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi cập nhật trạng thái' });
    }
  }

  // Lấy lịch trình công việc
  static async getSchedule(req: any, res: Response) {
    try {
      const workerId = req.user.id;
      const { tab } = req.query; // TODAY, UPCOMING, COMPLETED

      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

      let statusFilter: any = { workerId };

      if (tab === 'ACCEPTED') {
        statusFilter = {
          ...statusFilter,
          status: { in: ['ACCEPTED', 'ARRIVING', 'IN_PROGRESS', 'QUOTED'] }
        };
      } else if (tab === 'COMPLETED') {
        statusFilter = {
          ...statusFilter,
          status: 'COMPLETED'
        };
      } else {
        statusFilter = { ...statusFilter, status: { notIn: ['CANCELLED'] } };
      }

      const jobs = await prisma.booking.findMany({
        where: statusFilter,
        include: {
          service: true,
          review: true,
          customer: {
            select: {
              fullName: true,
              phone: true
            }
          }
        },
        orderBy: {
          scheduledAt: 'asc'
        }
      });

      res.json({ success: true, data: jobs });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy lịch trình' });
    }
  }

  // Lấy danh sách hội thoại (conversations) của thợ với khách dựa trên ChatMessage thật.
  static async getMessages(req: any, res: Response) {
    try {
      const workerId = req.user.id;

      const bookings = await prisma.booking.findMany({
        where: {
          workerId,
          messages: { some: {} },
        },
        include: {
          customer: { select: { fullName: true, avatarUrl: true } },
          service: { select: { name: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const conversations = await Promise.all(
        bookings.map(async (b) => {
          const unreadCount = await prisma.chatMessage.count({
            where: {
              bookingId: b.id,
              senderId: { not: workerId },
              isRead: false,
            },
          });
          const lastMsg = b.messages[0];
          return {
            id: b.id,
            bookingId: b.id,
            senderName: b.customer?.fullName || 'Khách hàng',
            senderRole: b.service?.name || '',
            avatarUrl: b.customer?.avatarUrl || null,
            lastMessage: lastMsg?.content || '',
            time: lastMsg?.createdAt || b.createdAt,
            unreadCount,
          };
        })
      );

      conversations.sort(
        (a, b) => new Date(b.time as any).getTime() - new Date(a.time as any).getTime()
      );

      res.json({ success: true, data: conversations });
    } catch (error: any) {
      console.error('Error in getMessages:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy tin nhắn' });
    }
  }

  // Lấy dữ liệu biểu đồ thu nhập (7 ngày gần nhất)
  static async getIncomeChart(req: any, res: Response) {
    try {
      const workerId = req.user.id;
      const days = 7;
      const chartData = [];
      
      const now = new Date();
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        d.setHours(0, 0, 0, 0);

        const nextDay = new Date(d);
        nextDay.setDate(nextDay.getDate() + 1);

        const dayBookings = await prisma.booking.findMany({
          where: {
            workerId,
            status: 'COMPLETED',
            createdAt: { gte: d, lt: nextDay }
          },
          include: { service: { select: { commissionRate: true } } }
        });

        // Thu nhập = doanh thu * (1 - commissionRate của từng dịch vụ).
        const income = dayBookings.reduce(
          (sum, b) => sum + b.totalPrice * (1 - (b.service.commissionRate || 10) / 100),
          0
        );

        chartData.push({
          date: d.toLocaleDateString('vi-VN', { weekday: 'short' }),
          income: Math.round(income)
        });
      }

      res.json({ success: true, data: chartData });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy dữ liệu biểu đồ' });
    }
  }

  // Yêu cầu rút tiền
  static async withdraw(req: any, res: Response) {
    try {
      const { amount } = req.body;
      const userId = req.user.id;

      const profile = await prisma.workerProfile.findUnique({
        where: { id: userId }
      });

      if (!profile) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ thợ' });
      }

      if (!profile.bankAccountNumber) {
        return res.status(400).json({ success: false, message: 'Vui lòng cập nhật thông tin ngân hàng trong mục Cá nhân trước khi rút tiền' });
      }

      if (profile.balance < amount) {
        return res.status(400).json({ success: false, message: 'Số dư không đủ để thực hiện yêu cầu này' });
      }

      // Thực hiện trong transaction để đảm bảo tính nhất quán
      const result = await prisma.$transaction(async (tx) => {
        // 1. Trừ tiền ví ngay lập tức (Khóa số dư)
        // Điều kiện balance >= amount nằm trong cùng câu lệnh để hai yêu cầu
        // gửi cùng lúc không thể rút vượt số dư.
        const locked = await tx.workerProfile.updateMany({
          where: { id: userId, balance: { gte: amount } },
          data: { balance: { decrement: amount } }
        });
        if (locked.count !== 1) {
          throw Object.assign(new Error('Số dư không đủ để thực hiện yêu cầu này'), { __status: 400 });
        }

        // 2. Tạo lịch sử giao dịch chờ duyệt
        return await tx.paymentTransaction.create({
          data: {
            userId,
            amount: -amount,
            type: 'WITHDRAWAL',
            status: 'PENDING',
            notes: `Rút tiền về ${profile.bankName} - ${profile.bankAccountNumber}`
          }
        });
      });

      // 3. Thông báo cho Admin
      await NotificationController.create({
        title: 'Yêu cầu rút tiền mới',
        content: `Thợ ${profile.bankAccountName || 'ẩn danh'} vừa gửi yêu cầu rút ${amount.toLocaleString('vi-VN')}đ`,
        type: 'FINANCE'
      });
      
      res.json({ success: true, message: 'Yêu cầu rút tiền đã được gửi. Số dư của bạn đã được tạm khóa để chờ Admin xử lý.', data: result });
    } catch (error: any) {
      if (error?.__status) {
        return res.status(error.__status).json({ success: false, message: error.message });
      }
      console.error('Lỗi rút tiền:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi yêu cầu rút tiền' });
    }
  }

  // Lấy thông tin cá nhân cơ bản
  static async getProfile(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const profile = await prisma.workerProfile.findUnique({
        where: { id: userId },
        include: { user: { select: { fullName: true, phone: true } } }
      });

      if (!profile) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ thợ' });
      }

      // Thống kê hiệu suất + thu nhập cho Dashboard (bug audit: trước đây FE đọc
      // completionRate / totalJobs / totalEarnings nhưng BE không trả các field
      // này → mặc định 0%).
      const [totalJobs, completedJobs, completedAgg] = await Promise.all([
        prisma.booking.count({ where: { workerId: userId } }),
        prisma.booking.count({ where: { workerId: userId, status: 'COMPLETED' } }),
        prisma.booking.aggregate({
          _sum: { totalPrice: true },
          where: { workerId: userId, status: 'COMPLETED' },
        }),
      ]);
      const completionRate = totalJobs > 0 ? Math.round((completedJobs / totalJobs) * 100) : 0;
      const totalEarnings = completedAgg._sum.totalPrice ?? 0;

      res.json({
        success: true,
        data: {
          name: profile.user.fullName,
          phone: profile.user.phone,
          code: `W-${profile.id.slice(-4).toUpperCase()}`,
          rating: profile.avgRating,
          isOnline: profile.isOnline,
          balance: profile.balance,
          bankName: profile.bankName,
          bankAccountNumber: profile.bankAccountNumber,
          bankAccountName: profile.bankAccountName,
          kycStatus: profile.kycStatus,
          identityNumber: profile.identityNumber,
          idImageFront: profile.idImageFront,
          idImageBack: profile.idImageBack,
          portraitImage: profile.portraitImage,
          // Stats cho Dashboard
          totalJobs,
          completedJobs,
          completionRate,
          totalEarnings,
          avatar: profile.user.fullName.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase()
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy thông tin cá nhân' });
    }
  }

  // Thợ re-upload KYC sau khi bị Admin REJECTED.
  // Chỉ cho phép gọi khi workerProfile.kycStatus = REJECTED.
  static async resubmitKyc(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const { cccd_front, cccd_back, portrait, identityNumber } = req.body;

      const profile = await prisma.workerProfile.findUnique({ where: { id: userId } });
      if (!profile) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ thợ' });
      }
      if (profile.kycStatus !== 'REJECTED') {
        return res.status(400).json({
          success: false,
          message: 'Chỉ có thể nộp lại KYC khi hồ sơ ở trạng thái bị từ chối.',
        });
      }

      const updated = await prisma.workerProfile.update({
        where: { id: userId },
        data: {
          idImageFront: cccd_front,
          idImageBack: cccd_back,
          portraitImage: portrait,
          identityNumber: identityNumber ?? profile.identityNumber,
          kycStatus: 'PENDING',
        },
      });

      // Thông báo Admin có hồ sơ KYC nộp lại
      await NotificationController.create({
        title: 'Hồ sơ KYC nộp lại',
        content: `Thợ vừa nộp lại hồ sơ KYC. Vui lòng kiểm tra.`,
        type: 'KYC',
        metadata: JSON.stringify({ workerId: userId }),
      });

      res.json({
        success: true,
        message: 'Đã gửi lại hồ sơ KYC. Vui lòng chờ Admin phê duyệt.',
        data: { kycStatus: updated.kycStatus },
      });
    } catch (error: any) {
      console.error('resubmitKyc Error:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi gửi lại KYC' });
    }
  }

  // Thợ xem danh sách đánh giá đã nhận, có phân trang.
  static async getReviews(req: any, res: Response) {
    try {
      const workerId = req.user.id;
      const page = Math.max(1, parseInt((req.query.page as string) || '1', 10));
      const limit = Math.min(50, Math.max(1, parseInt((req.query.limit as string) || '10', 10)));
      const skip = (page - 1) * limit;

      const [items, total] = await Promise.all([
        prisma.review.findMany({
          where: { workerId },
          include: {
            customer: { select: { fullName: true, avatarUrl: true } },
            booking: { select: { id: true, service: { select: { name: true } } } },
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
        }),
        prisma.review.count({ where: { workerId } }),
      ]);

      res.json({
        success: true,
        data: items,
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      });
    } catch (error: any) {
      console.error('getReviews Error:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi lấy đánh giá' });
    }
  }

  // Cập nhật thông tin cá nhân/ngân hàng
  static async updateProfile(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const { bankName, bankAccountNumber, bankAccountName } = req.body;

      const profile = await prisma.workerProfile.update({
        where: { id: userId },
        data: {
          bankName,
          bankAccountNumber,
          bankAccountName
        }
      });

      res.json({ success: true, message: 'Cập nhật thông tin thành công', data: profile });
    } catch (error) {
      console.error('Lỗi cập nhật profile:', error);
      res.status(500).json({ success: false, message: 'Lỗi hệ thống khi cập nhật thông tin' });
    }
  }
}
