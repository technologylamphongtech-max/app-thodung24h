import { Request, Response } from 'express';
import prisma from '../utils/prisma';

export class ServiceController {
  static async getFeaturedServices(req: Request, res: Response) {
    try {
      const services = await prisma.service.findMany({
        where: { isActive: true },
        take: 4,
        orderBy: { rating: 'desc' },
        include: { category: true },
      });
      res.json({ success: true, data: services });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch services', error: error.message });
    }
  }

  // Public: tất cả services active — dùng cho trang Bảng Giá (customer).
  static async getAllServices(_req: Request, res: Response) {
    try {
      const services = await prisma.service.findMany({
        where: { isActive: true },
        include: { category: true },
        orderBy: [{ category: { createdAt: 'asc' } }, { basePrice: 'asc' }],
      });
      res.json({ success: true, data: services });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch services', error: error.message });
    }
  }

  static async getServicesByCategory(req: Request, res: Response) {
    try {
      const categoryId = req.params.categoryId as string;
      const services = await prisma.service.findMany({
        where: { categoryId, isActive: true },
        include: { category: true },
      });
      res.json({ success: true, data: services });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch services', error: error.message });
    }
  }

  static async getServiceById(req: Request, res: Response) {
    try {
      const id = req.params.id as string;
      const service = await prisma.service.findUnique({
        where: { id },
        include: { category: true },
      });
      if (!service) {
        return res.status(404).json({ success: false, message: 'Service not found' });
      }
      res.json({ success: true, data: service });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch service', error: error.message });
    }
  }

  static async getCategories(req: Request, res: Response) {
    try {
      const categories = await prisma.category.findMany();
      res.json({ success: true, data: categories });
    } catch (error: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch categories', error: error.message });
    }
  }
}
