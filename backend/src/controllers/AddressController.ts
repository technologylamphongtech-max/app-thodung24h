import { Request, Response } from 'express';
import prisma from '../utils/prisma';

// Customer's address book CRUD.
export class AddressController {
  // GET /api/addresses — list của user
  static async list(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const addresses = await prisma.address.findMany({
        where: { userId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      });
      res.json({ success: true, data: addresses });
    } catch (error) {
      console.error('Address list error:', error);
      res.status(500).json({ success: false, message: 'Lỗi load danh sách địa chỉ' });
    }
  }

  // POST /api/addresses
  static async create(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const { label, address, lat, lng, isDefault } = req.body as {
        label: string; address: string; lat?: number; lng?: number; isDefault?: boolean;
      };

      if (!label || !address) {
        return res.status(400).json({ success: false, message: 'Thiếu label hoặc địa chỉ' });
      }

      // Nếu set default, clear default cũ
      if (isDefault) {
        await prisma.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      }

      const created = await prisma.address.create({
        data: {
          userId,
          label: label.trim(),
          address: address.trim(),
          lat: lat ?? null,
          lng: lng ?? null,
          isDefault: !!isDefault,
        },
      });
      res.json({ success: true, data: created });
    } catch (error) {
      console.error('Address create error:', error);
      res.status(500).json({ success: false, message: 'Lỗi tạo địa chỉ' });
    }
  }

  // PATCH /api/addresses/:id
  static async update(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const id = req.params.id as string;
      const { label, address, lat, lng, isDefault } = req.body as any;

      const existing = await prisma.address.findUnique({ where: { id } });
      if (!existing || existing.userId !== userId) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy địa chỉ' });
      }

      if (isDefault === true) {
        await prisma.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
      }

      const data: any = {};
      if (typeof label === 'string') data.label = label.trim();
      if (typeof address === 'string') data.address = address.trim();
      if (lat !== undefined) data.lat = lat;
      if (lng !== undefined) data.lng = lng;
      if (typeof isDefault === 'boolean') data.isDefault = isDefault;

      const updated = await prisma.address.update({ where: { id }, data });
      res.json({ success: true, data: updated });
    } catch (error) {
      console.error('Address update error:', error);
      res.status(500).json({ success: false, message: 'Lỗi cập nhật địa chỉ' });
    }
  }

  // DELETE /api/addresses/:id
  static async remove(req: any, res: Response) {
    try {
      const userId = req.user.id;
      const id = req.params.id as string;

      const existing = await prisma.address.findUnique({ where: { id } });
      if (!existing || existing.userId !== userId) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy địa chỉ' });
      }

      await prisma.address.delete({ where: { id } });
      res.json({ success: true });
    } catch (error) {
      console.error('Address delete error:', error);
      res.status(500).json({ success: false, message: 'Lỗi xóa địa chỉ' });
    }
  }
}
