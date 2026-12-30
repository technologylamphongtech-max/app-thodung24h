import { Request, Response } from 'express';
import prisma from '../utils/prisma';

export class VoucherController {
  // GET /api/vouchers/available — voucher còn hạn user CHƯA claim
  static async listAvailable(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const now = new Date();
      const claimedIds = await prisma.voucherClaim.findMany({
        where: { userId },
        select: { voucherId: true },
      });
      const claimedSet = new Set(claimedIds.map((c) => c.voucherId));

      const all = await prisma.voucher.findMany({
        where: { isActive: true, expiresAt: { gte: now } },
        orderBy: { expiresAt: 'asc' },
      });
      const available = all.filter((v) => !claimedSet.has(v.id));
      res.json({ success: true, data: available });
    } catch (error) {
      console.error('Voucher listAvailable error:', error);
      res.status(500).json({ success: false, message: 'Lỗi load voucher' });
    }
  }

  // GET /api/vouchers/my — voucher user đã claim (kèm trạng thái dùng/chưa, expired)
  static async listMy(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const now = new Date();
      const claims = await prisma.voucherClaim.findMany({
        where: { userId },
        include: { voucher: true },
        orderBy: { createdAt: 'desc' },
      });
      const data = claims.map((c) => ({
        ...c.voucher,
        claimId: c.id,
        used: !!c.usedAt,
        usedAt: c.usedAt,
        bookingId: c.bookingId,
        expired: c.voucher.expiresAt < now,
      }));
      res.json({ success: true, data });
    } catch (error) {
      console.error('Voucher listMy error:', error);
      res.status(500).json({ success: false, message: 'Lỗi load voucher của tôi' });
    }
  }

  // POST /api/vouchers/apply — verify code + compute discount để FE preview trước
  // khi user submit booking. Không mark used; chỉ kiểm tra hợp lệ + return số tiền giảm.
  // Bug wave 3 #2: trước đây FE không có cách validate voucher trước khi đặt đơn.
  static async apply(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const { code, totalPrice } = req.body as { code?: string; totalPrice?: number };
      const trimmedCode = (code || '').trim().toUpperCase();
      const total = Number(totalPrice) || 0;
      if (!trimmedCode) return res.status(400).json({ success: false, message: 'Thiếu mã voucher' });

      const voucher = await prisma.voucher.findUnique({ where: { code: trimmedCode } });
      if (!voucher) return res.status(404).json({ success: false, message: 'Mã không tồn tại' });
      if (!voucher.isActive) return res.status(400).json({ success: false, message: 'Mã đã bị tắt' });
      if (voucher.expiresAt < new Date()) return res.status(400).json({ success: false, message: 'Mã đã hết hạn' });
      if (voucher.minOrder && total < voucher.minOrder) {
        return res.status(400).json({
          success: false,
          message: `Đơn tối thiểu ${voucher.minOrder.toLocaleString('vi-VN')}đ để dùng mã này`,
        });
      }

      // User phải đã claim voucher rồi (theo logic listMy/claim hiện tại). Nếu chưa
      // claim mà nhập đúng code → auto-claim luôn để UX mượt hơn.
      let claim = await prisma.voucherClaim.findUnique({
        where: { voucherId_userId: { voucherId: voucher.id, userId } },
      });
      if (!claim) {
        claim = await prisma.voucherClaim.create({ data: { voucherId: voucher.id, userId } });
      } else if (claim.usedAt) {
        return res.status(400).json({ success: false, message: 'Bạn đã dùng mã này rồi' });
      }

      // Tính discount: PERCENT → % của total, cap tại maxDiscount nếu set.
      // FIXED → trừ thẳng discountValue, nhưng không vượt quá total.
      let discount = 0;
      if (voucher.discountType === 'PERCENT') {
        discount = (total * voucher.discountValue) / 100;
        if (voucher.maxDiscount && discount > voucher.maxDiscount) discount = voucher.maxDiscount;
      } else {
        discount = Math.min(voucher.discountValue, total);
      }
      discount = Math.floor(discount);

      res.json({
        success: true,
        data: {
          code: voucher.code,
          title: voucher.title,
          discount,
          finalTotal: Math.max(0, total - discount),
        },
      });
    } catch (error) {
      console.error('Voucher apply error:', error);
      res.status(500).json({ success: false, message: 'Lỗi áp dụng voucher' });
    }
  }

  // POST /api/vouchers/claim — claim 1 voucher bằng code
  static async claim(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const { code } = req.body as { code: string };
      if (!code) return res.status(400).json({ success: false, message: 'Thiếu mã' });

      const voucher = await prisma.voucher.findUnique({ where: { code: code.trim().toUpperCase() } });
      if (!voucher) return res.status(404).json({ success: false, message: 'Mã không tồn tại' });
      if (!voucher.isActive) return res.status(400).json({ success: false, message: 'Mã đã bị tắt' });
      if (voucher.expiresAt < new Date()) {
        return res.status(400).json({ success: false, message: 'Mã đã hết hạn' });
      }

      const existing = await prisma.voucherClaim.findUnique({
        where: { voucherId_userId: { voucherId: voucher.id, userId } },
      });
      if (existing) return res.status(400).json({ success: false, message: 'Bạn đã claim mã này' });

      const claim = await prisma.voucherClaim.create({
        data: { voucherId: voucher.id, userId },
      });
      res.json({ success: true, data: { ...voucher, claimId: claim.id } });
    } catch (error) {
      console.error('Voucher claim error:', error);
      res.status(500).json({ success: false, message: 'Lỗi claim voucher' });
    }
  }

  // ────── ADMIN endpoints ──────

  // GET /api/admin/vouchers
  static async adminList(req: Request, res: Response) {
    try {
      const vouchers = await prisma.voucher.findMany({
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { claims: true } } },
      });
      res.json({ success: true, data: vouchers });
    } catch (error) {
      console.error('Voucher adminList error:', error);
      res.status(500).json({ success: false, message: 'Lỗi load voucher' });
    }
  }

  // POST /api/admin/vouchers — admin tạo voucher mới
  static async adminCreate(req: Request, res: Response) {
    try {
      const { code, title, description, discountType, discountValue, minOrder, maxDiscount, expiresAt } = req.body as any;
      if (!code || !title || !discountType || discountValue === undefined || !expiresAt) {
        return res.status(400).json({ success: false, message: 'Thiếu trường bắt buộc' });
      }
      const created = await prisma.voucher.create({
        data: {
          code: String(code).trim().toUpperCase(),
          title,
          description: description ?? null,
          discountType: discountType === 'PERCENT' ? 'PERCENT' : 'FIXED',
          discountValue: Number(discountValue),
          minOrder: minOrder ? Number(minOrder) : null,
          maxDiscount: maxDiscount ? Number(maxDiscount) : null,
          expiresAt: new Date(expiresAt),
          isActive: true,
        },
      });
      res.json({ success: true, data: created });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        return res.status(409).json({ success: false, message: 'Mã đã tồn tại' });
      }
      console.error('Voucher adminCreate error:', error);
      res.status(500).json({ success: false, message: 'Lỗi tạo voucher' });
    }
  }

  // PATCH /api/admin/vouchers/:id — đổi isActive hoặc các trường khác
  static async adminUpdate(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const data: any = {};
      const { isActive, title, description, expiresAt, discountValue, minOrder, maxDiscount } = req.body as any;
      if (typeof isActive === 'boolean') data.isActive = isActive;
      if (typeof title === 'string') data.title = title;
      if (typeof description === 'string') data.description = description;
      if (expiresAt) data.expiresAt = new Date(expiresAt);
      if (discountValue !== undefined) data.discountValue = Number(discountValue);
      if (minOrder !== undefined) data.minOrder = minOrder ? Number(minOrder) : null;
      if (maxDiscount !== undefined) data.maxDiscount = maxDiscount ? Number(maxDiscount) : null;

      const updated = await prisma.voucher.update({ where: { id }, data });
      res.json({ success: true, data: updated });
    } catch (error) {
      console.error('Voucher adminUpdate error:', error);
      res.status(500).json({ success: false, message: 'Lỗi cập nhật voucher' });
    }
  }

  // DELETE /api/admin/vouchers/:id
  static async adminDelete(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      await prisma.voucher.delete({ where: { id } });
      res.json({ success: true });
    } catch (error) {
      console.error('Voucher adminDelete error:', error);
      res.status(500).json({ success: false, message: 'Lỗi xóa voucher' });
    }
  }
}
