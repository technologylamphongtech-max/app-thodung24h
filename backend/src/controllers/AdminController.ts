import { Request, Response } from 'express';
import prisma from '../utils/prisma';
import { z } from 'zod';

// Validation Schemas
export const ApproveKYCSchema = z.object({
  body: z.object({
    workerId: z.string().uuid(),
    status: z.enum(['APPROVED', 'REJECTED']),
    notes: z.string().optional(),
  }),
});

// Phí nền tảng: 10-15% theo tài liệu nghiệp vụ (§4.2).
export const UpdateServiceSchema = z.object({
  body: z.object({
    name: z.string().optional(),
    description: z.string().optional(),
    basePrice: z.number().positive().optional(),
    imageUrl: z.string().optional(),
    categoryId: z.string().uuid().optional(),
    commissionRate: z.number().min(10).max(15).optional(),
    isActive: z.boolean().optional(),
  }),
});

export const CreateServiceSchema = z.object({
  body: z.object({
    name: z.string(),
    description: z.string().optional(),
    basePrice: z.number().positive(),
    imageUrl: z.string().optional(),
    categoryId: z.string().uuid(),
    commissionRate: z.number().min(10).max(15).default(10),
    isActive: z.boolean().default(true),
  }),
});

export const RefundSchema = z.object({
  params: z.object({
    id: z.string().uuid(),
  }),
  body: z.object({
    reason: z.string().min(1, 'Vui lòng nhập lý do refund'),
  }),
});

export class AdminController {
  // 1. Dashboard Stats
  static async getDashboardStats(req: Request, res: Response) {
    try {
      const [totalRevenue, activeWorkers, dailyOrders, pendingKYC, totalUsers] = await Promise.all([
        prisma.paymentTransaction.aggregate({
          _sum: { amount: true },
          where: { type: 'COMMISSION', status: 'COMPLETED' }
        }),
        prisma.user.count({ where: { role: 'WORKER', status: 'ACTIVE' } }),
        prisma.booking.count({
          where: {
            createdAt: {
              gte: new Date(new Date().setHours(0, 0, 0, 0))
            }
          }
        }),
        prisma.workerProfile.count({ where: { kycStatus: 'PENDING' } }),
        prisma.user.count({ where: { role: 'CUSTOMER' } })
      ]);

      res.json({
        success: true,
        data: {
          todayRevenue: Math.abs(totalRevenue._sum.amount || 0),
          activeWorkers,
          totalBookings: dailyOrders,
          pendingKYC,
          totalUsers
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to fetch dashboard stats' });
    }
  }

  // 2. KYC Management
  static async getPendingKYC(req: Request, res: Response) {
    try {
      const pendingWorkers = await prisma.workerProfile.findMany({
        where: { kycStatus: 'PENDING' },
        include: {
          // Lấy `createdAt` để hiển thị Ngày đăng ký tài khoản. Lấy `bio` để hiện kinh
          // nghiệm (schema chưa có cột riêng `experience`).
          user: {
            select: {
              fullName: true,
              phone: true,
              email: true,
              avatarUrl: true,
              createdAt: true,
            }
          }
        }
      });

      // Map createdAt từ user → top level cho UI "Ngày đăng ký", giữ nguyên các trường
      // ảnh CCCD (idImageFront/idImageBack/portraitImage) để admin xem trực tiếp.
      const mapped = pendingWorkers.map((w: any) => ({
        ...w,
        createdAt: w.user?.createdAt ?? null,
        experience: w.bio ?? null, // Backend dùng `bio` lưu kinh nghiệm
      }));
      res.json({ success: true, data: mapped });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to fetch pending KYC' });
    }
  }

  static async approveKYC(req: Request, res: Response) {
    const { workerId, status } = req.body;

    try {
      await prisma.workerProfile.update({
        where: { id: workerId },
        data: {
          kycStatus: status,
          // REJECTED: ép offline ngay; APPROVED: vẫn để thợ tự bật online từ ứng dụng.
          isOnline: status === 'REJECTED' ? false : undefined,
        }
      });

      res.json({ success: true, message: `Worker KYC ${status.toLowerCase()} successfully` });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to update KYC status' });
    }
  }

  // 3. Financial & Transaction Monitoring
  static async getFinanceStats(req: Request, res: Response) {
    try {
      const [totalBookings, commission, pending, paid] = await Promise.all([
        prisma.booking.aggregate({ _sum: { totalPrice: true }, where: { status: 'COMPLETED' } }),
        prisma.paymentTransaction.aggregate({ _sum: { amount: true }, where: { type: 'COMMISSION', status: 'COMPLETED' } }),
        prisma.paymentTransaction.aggregate({ _sum: { amount: true }, where: { type: 'WITHDRAWAL', status: 'PENDING' } }),
        prisma.paymentTransaction.aggregate({ _sum: { amount: true }, where: { type: 'WITHDRAWAL', status: 'COMPLETED' } })
      ]);

      res.json({
        success: true,
        data: {
          totalRevenue: totalBookings._sum.totalPrice || 0,
          totalCommission: Math.abs(commission._sum.amount || 0),
          pendingWithdrawal: Math.abs(pending._sum.amount || 0),
          totalPaid: Math.abs(paid._sum.amount || 0)
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi lấy thống kê tài chính' });
    }
  }

  static async getFinanceTransactions(req: Request, res: Response) {
    try {
      const transactions = await prisma.paymentTransaction.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { fullName: true, role: true } }
        }
      });
      res.json({ success: true, data: transactions });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi lấy giao dịch tài chính' });
    }
  }

  static async getTransactions(req: Request, res: Response) {
    try {
      const transactions = await prisma.paymentTransaction.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { fullName: true, role: true } },
          booking: { select: { service: { select: { name: true } } } }
        }
      });

      res.json({ success: true, data: transactions });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to fetch transactions' });
    }
  }

  static async handleTransactionApproval(req: Request, res: Response) {
    const { transactionId, status } = req.body; // status: COMPLETED or FAILED

    try {
      const transaction = await prisma.paymentTransaction.findUnique({
        where: { id: transactionId },
        include: { user: { include: { workerProfile: true } } }
      });

      if (!transaction || transaction.status !== 'PENDING') {
        return res.status(400).json({ success: false, message: 'Giao dịch không hợp lệ hoặc đã được xử lý' });
      }

      if (status === 'COMPLETED') {
        await prisma.$transaction(async (tx) => {
          // 1. Cập nhật trạng thái giao dịch
          await tx.paymentTransaction.update({
            where: { id: transactionId },
            data: { status: 'COMPLETED' }
          });

          // 2. Nếu là Nạp tiền, cộng tiền vào ví
          if (transaction.type === 'DEPOSIT') {
            if (transaction.user.role === 'WORKER') {
              await tx.workerProfile.update({
                where: { id: transaction.userId },
                data: { balance: { increment: transaction.amount } }
              });
            } else {
              await tx.user.update({
                where: { id: transaction.userId },
                data: { balance: { increment: transaction.amount } }
              });
            }
          }
          // Nếu là Rút tiền, tiền đã bị trừ (khóa) lúc thợ gửi yêu cầu, nên không cần làm gì thêm
        });
      } else {
        // TRƯỜNG HỢP TỪ CHỐI (FAILED)
        await prisma.$transaction(async (tx) => {
          // 1. Cập nhật trạng thái giao dịch thành FAILED
          await tx.paymentTransaction.update({
            where: { id: transactionId },
            data: { status: 'FAILED' }
          });

          // 2. Nếu là Rút tiền, hoàn lại số tiền đã khóa cho thợ
          if (transaction.type === 'WITHDRAWAL') {
            await tx.workerProfile.update({
              where: { id: transaction.userId },
              data: { balance: { increment: Math.abs(transaction.amount) } }
            });
          }
        });
      }

      res.json({ success: true, message: `Giao dịch đã được ${status === 'COMPLETED' ? 'duyệt' : 'từ chối'}` });
    } catch (error) {
      console.error('Lỗi duyệt giao dịch:', error);
      res.status(500).json({ success: false, message: 'Lỗi khi xử lý giao dịch' });
    }
  }

  static async getPendingTransactions(req: Request, res: Response) {
    try {
      const transactions = await prisma.paymentTransaction.findMany({
        where: { status: 'PENDING' },
        include: { user: { select: { fullName: true, role: true, phone: true } } },
        orderBy: { createdAt: 'desc' }
      });
      res.json({ success: true, data: transactions });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi khi lấy danh sách giao dịch' });
    }
  }

  // 4. Configuration (Pricing & Services)
  static async getCategories(req: Request, res: Response) {
    try {
      const categories = await prisma.category.findMany({
        orderBy: { name: 'asc' }
      });
      res.json({ success: true, data: categories });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to fetch categories' });
    }
  }

  // POST /api/admin/categories — Bug wave 3 #7: trước đây FE chỉ showToast vì backend
  // chưa có endpoint tạo danh mục. Trả lỗi 400 rõ ràng nếu thiếu name/icon.
  static async createCategory(req: Request, res: Response) {
    try {
      const { name, icon } = req.body as { name?: string; icon?: string };
      if (!name || !name.trim()) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập tên danh mục' });
      }
      const category = await prisma.category.create({
        data: {
          name: name.trim(),
          // Material symbol icon name — mặc định `build` nếu user không chọn.
          icon: (icon || 'build').trim(),
        },
      });
      res.status(201).json({ success: true, data: category, message: 'Đã tạo danh mục' });
    } catch (error: any) {
      console.error('createCategory error:', error);
      res.status(500).json({ success: false, message: 'Lỗi tạo danh mục' });
    }
  }

  // PATCH /api/admin/categories/:id — cho phép đổi tên/icon (UI có thể thêm sau).
  static async updateCategory(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const data: any = {};
      const { name, icon } = req.body as { name?: string; icon?: string };
      if (typeof name === 'string' && name.trim()) data.name = name.trim();
      if (typeof icon === 'string' && icon.trim()) data.icon = icon.trim();
      const category = await prisma.category.update({ where: { id }, data });
      res.json({ success: true, data: category });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi cập nhật danh mục' });
    }
  }

  // GET /api/admin/logs — Bug wave 3 #11: system logs (chưa có DB log table thật).
  // Trả mock array rỗng để FE hiện empty state thân thiện thay vì lỗi 404.
  // Sau này có thể đổ log từ winston/morgan vào DB & query thật.
  static async getSystemLogs(_req: Request, res: Response) {
    try {
      // TODO: khi có hệ thống log thật → query bảng `systemLog` với limit từ query.
      res.json({ success: true, data: [], message: 'System log feature pending — empty list' });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi load logs' });
    }
  }

  // DELETE /api/admin/categories/:id — chặn xoá khi vẫn còn service đang dùng.
  static async deleteCategory(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const usageCount = await prisma.service.count({ where: { categoryId: id } });
      if (usageCount > 0) {
        return res.status(400).json({
          success: false,
          message: `Danh mục đang có ${usageCount} gói dịch vụ. Vui lòng chuyển/xoá hết trước.`,
        });
      }
      await prisma.category.delete({ where: { id } });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Lỗi xoá danh mục' });
    }
  }

  static async createService(req: Request, res: Response) {
    const { name, description, basePrice, imageUrl, categoryId, commissionRate, isActive } = req.body;

    try {
      const newService = await prisma.service.create({
        data: {
          name,
          description,
          basePrice,
          imageUrl,
          categoryId,
          commissionRate,
          isActive
        }
      });

      res.status(201).json({ success: true, data: newService, message: 'Service created successfully' });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to create service' });
    }
  }

  static async updateService(req: Request, res: Response) {
    const id = req.params.id as string;
    const { name, description, basePrice, imageUrl, categoryId, commissionRate, isActive } = req.body;

    try {
      const updatedService = await prisma.service.update({
        where: { id },
        data: {
          name,
          description,
          basePrice,
          imageUrl,
          categoryId,
          commissionRate,
          isActive
        }
      });

      res.json({ success: true, data: updatedService, message: 'Service updated successfully' });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to update service' });
    }
  }

  static async deleteService(req: Request, res: Response) {
    const id = req.params.id as string;

    try {
      await prisma.service.delete({
        where: { id }
      });

      res.json({ success: true, message: 'Service deleted successfully' });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to delete service' });
    }
  }

  static async getServices(req: Request, res: Response) {
    try {
      const services = await prisma.service.findMany({
        include: { category: true }
      });
      res.json({ success: true, data: services });
    } catch (error) {
      console.error('Error in getServices:', error);
      res.status(500).json({ success: false, message: 'Failed to fetch services' });
    }
  }

  static async getAllBookings(req: Request, res: Response) {
    try {
      // Strip `images` field (thường là base64 data URL nặng vài MB) ra khỏi
      // list view — admin chỉ cần thấy danh sách + status + tổng giá. Khi cần
      // xem ảnh thì gọi `GET /bookings/:id` riêng. Bug user #14: 39 đơn x ảnh
      // base64 → JSON ~50MB → frontend hang khi render.
      const bookings = await prisma.booking.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          status: true,
          address: true,
          totalPrice: true,
          paymentMethod: true,
          scheduledAt: true,
          createdAt: true,
          customerId: true,
          workerId: true,
          serviceId: true,
          customer: { select: { fullName: true, phone: true, avatarUrl: true } },
          worker: { select: { fullName: true, phone: true, avatarUrl: true } },
          service: { select: { name: true } },
        },
      });
      // Frontend AdminOrders sử dụng `o.user?.fullName` (đặt tên user thay vì customer
      // theo Prisma relation). Map customer → user để khớp.
      const mapped = bookings.map(b => ({ ...b, user: b.customer }));
      res.json({ success: true, data: mapped });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to fetch bookings' });
    }
  }

  // 5. Admin Profile
  static async getProfile(req: Request, res: Response) {
    try {
      const adminId = (req as any).user.id;
      const profile = await prisma.user.findUnique({
        where: { id: adminId },
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          avatarUrl: true,
          role: true,
          status: true
        }
      });
      res.json({ success: true, data: profile });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to fetch profile' });
    }
  }

  static async updateProfile(req: Request, res: Response) {
    try {
      const adminId = (req as any).user.id;
      const { fullName, email, avatarUrl } = req.body;
      const updated = await prisma.user.update({
        where: { id: adminId },
        data: { fullName, email, avatarUrl }
      });
      res.json({ success: true, data: updated, message: 'Cập nhật thông tin thành công' });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to update profile' });
    }
  }

  // 6. User Management
  static async getUsers(req: Request, res: Response) {
    try {
      const { role, status, search } = req.query;
      
      const where: any = {};
      if (role) where.role = role;
      if (status) where.status = status;
      if (search) {
        where.OR = [
          { fullName: { contains: String(search) } },
          { phone: { contains: String(search) } },
          { email: { contains: String(search) } }
        ];
      }

      const users = await prisma.user.findMany({
        where,
        include: {
          workerProfile: true
        },
        orderBy: { createdAt: 'desc' }
      });

      res.json({ success: true, data: users });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to fetch users' });
    }
  }

  static async updateUserStatus(req: Request, res: Response) {
    const id = req.params.id as string;
    const { status } = req.body;

    try {
      const updatedUser = await prisma.user.update({
        where: { id },
        data: { status }
      });

      res.json({ 
        success: true, 
        data: updatedUser, 
        message: `Trạng thái người dùng đã chuyển thành ${status}` 
      });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to update user status' });
    }
  }

  static async getUserDetails(req: Request, res: Response) {
    const id = req.params.id as string;

    try {
      const user = await prisma.user.findUnique({
        where: { id },
        include: {
          workerProfile: true,
          bookings: {
            take: 5,
            orderBy: { createdAt: 'desc' },
            include: { service: { select: { name: true } } }
          },
          transactions: {
            take: 5,
            orderBy: { createdAt: 'desc' }
          }
        }
      });

      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }

      res.json({ success: true, data: user });
    } catch (error) {
      res.status(500).json({ success: false, message: 'Failed to fetch user details' });
    }
  }

  // Refund booking: hoàn tiền về ví customer + log transaction REFUND
  static async refundBooking(req: Request, res: Response) {
    const bookingId = req.params.id as string;
    const { reason } = req.body as { reason: string };
    const adminId = (req as any).user?.id;

    try {
      const result = await prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: { customer: true },
        });
        if (!booking) {
          throw new Error('BOOKING_NOT_FOUND');
        }
        // Chỉ refund được khi đã thanh toán (COMPLETED hoặc đang ở trạng thái sau khi paid)
        if (!['COMPLETED', 'IN_PROGRESS', 'CANCELLED'].includes(booking.status)) {
          throw new Error('BOOKING_STATUS_INVALID');
        }
        const refundAmount = booking.totalPrice ?? 0;
        if (refundAmount <= 0) {
          throw new Error('NO_AMOUNT_TO_REFUND');
        }

        // Hoàn tiền vào ví customer
        await tx.user.update({
          where: { id: booking.customerId },
          data: { balance: { increment: refundAmount } },
        });

        // Set booking trạng thái CANCELLED + refundedAt
        await tx.booking.update({
          where: { id: bookingId },
          data: { status: 'CANCELLED' },
        });

        // Log transaction REFUND
        const txnRecord = await tx.paymentTransaction.create({
          data: {
            userId: booking.customerId,
            amount: refundAmount,
            type: 'REFUND',
            status: 'COMPLETED',
            description: `Hoàn tiền đơn ${bookingId}: ${reason}`,
            metadata: JSON.stringify({ bookingId, reason, refundedBy: adminId }),
          },
        });

        // Notify customer
        await tx.notification.create({
          data: {
            userId: booking.customerId,
            title: 'Đã hoàn tiền',
            content: `Đơn của bạn đã được hoàn ${refundAmount.toLocaleString()}đ vào ví. Lý do: ${reason}`,
            type: 'FINANCE',
          },
        });

        return { booking, refundAmount, transactionId: txnRecord.id };
      });

      res.json({ success: true, data: result });
    } catch (error: any) {
      const code = error.message;
      if (code === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Không tìm thấy đơn' });
      }
      if (code === 'BOOKING_STATUS_INVALID') {
        return res.status(400).json({ success: false, message: 'Đơn chưa thanh toán, không cần hoàn tiền' });
      }
      if (code === 'NO_AMOUNT_TO_REFUND') {
        return res.status(400).json({ success: false, message: 'Đơn chưa có giá tiền để hoàn' });
      }
      console.error('refundBooking error:', error);
      res.status(500).json({ success: false, message: 'Hoàn tiền thất bại' });
    }
  }
}
