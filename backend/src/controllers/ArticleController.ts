import { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../utils/prisma';

// ─── Schemas ─────────────────────────────────────────────────────────
// Bug wave 3 #8: FE gửi `excerpt: null` & `thumbnailUrl: null` khi user để trống
// → schema cũ KHÔNG cho null nên báo "Validation failed". Thêm `.nullable()` cho cả
// CREATE và UPDATE, và bỏ ràng buộc `.url()` cho thumbnailUrl vì admin có thể paste
// đường dẫn tương đối (`/uploads/...`) hoặc dán URL nội bộ chưa chuẩn HTTPS.
export const CreateArticleSchema = z.object({
  body: z.object({
    title:        z.string().min(3).max(200),
    slug:         z.string().min(3).max(120).regex(/^[a-z0-9-]+$/, 'slug chỉ chữ thường, số, dấu gạch nối'),
    excerpt:      z.string().max(500).optional().nullable(),
    content:      z.string().min(1),
    thumbnailUrl: z.string().max(2000).optional().nullable(),
    isPublished:  z.boolean().optional(),
  }),
});

export const UpdateArticleSchema = z.object({
  body: z.object({
    title:        z.string().min(3).max(200).optional(),
    slug:         z.string().min(3).max(120).regex(/^[a-z0-9-]+$/).optional(),
    excerpt:      z.string().max(500).optional().nullable(),
    content:      z.string().min(1).optional(),
    thumbnailUrl: z.string().max(2000).optional().nullable(),
    isPublished:  z.boolean().optional(),
  }),
});

export class ArticleController {
  // ─── Public ────────────────────────────────────────────────────────
  // GET /api/articles — list các bài đã publish, mới nhất trước
  static async list(_req: Request, res: Response) {
    try {
      const articles = await prisma.article.findMany({
        where: { isPublished: true },
        orderBy: { publishedAt: 'desc' },
        select: {
          id: true, title: true, slug: true, excerpt: true,
          thumbnailUrl: true, publishedAt: true,
        },
      });
      res.json({ success: true, data: articles });
    } catch (e: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch articles', error: e.message });
    }
  }

  // GET /api/articles/:slug — detail (chỉ trả nếu đã publish)
  static async getBySlug(req: Request, res: Response) {
    try {
      const article = await prisma.article.findUnique({ where: { slug: req.params.slug as string } });
      if (!article || !article.isPublished) {
        return res.status(404).json({ success: false, message: 'Bài viết không tồn tại' });
      }
      res.json({ success: true, data: article });
    } catch (e: any) {
      res.status(500).json({ success: false, message: 'Failed to fetch article', error: e.message });
    }
  }

  // ─── Admin ─────────────────────────────────────────────────────────
  // GET /api/admin/articles — list tất cả (kể cả draft)
  static async adminList(_req: Request, res: Response) {
    try {
      const articles = await prisma.article.findMany({ orderBy: { createdAt: 'desc' } });
      res.json({ success: true, data: articles });
    } catch (e: any) {
      res.status(500).json({ success: false, message: 'Failed', error: e.message });
    }
  }

  static async adminGet(req: Request, res: Response) {
    try {
      const article = await prisma.article.findUnique({ where: { id: (req.params.id as string) } });
      if (!article) return res.status(404).json({ success: false, message: 'Không tìm thấy' });
      res.json({ success: true, data: article });
    } catch (e: any) {
      res.status(500).json({ success: false, message: 'Failed', error: e.message });
    }
  }

  // POST /api/admin/articles
  static async create(req: Request, res: Response) {
    try {
      const { title, slug, excerpt, content, thumbnailUrl, isPublished } = req.body;
      const article = await prisma.article.create({
        data: {
          title, slug,
          excerpt: excerpt || null,
          content,
          thumbnailUrl: thumbnailUrl || null,
          isPublished: isPublished ?? true,
        },
      });
      res.json({ success: true, data: article });
    } catch (e: any) {
      if (e?.code === 'P2002') {
        return res.status(400).json({ success: false, message: 'slug đã tồn tại, đổi slug khác' });
      }
      res.status(400).json({ success: false, message: 'Failed to create', error: e.message });
    }
  }

  // PUT /api/admin/articles/:id
  static async update(req: Request, res: Response) {
    try {
      const data: any = { ...req.body };
      if (data.excerpt === '') data.excerpt = null;
      if (data.thumbnailUrl === '') data.thumbnailUrl = null;
      const article = await prisma.article.update({ where: { id: (req.params.id as string) }, data });
      res.json({ success: true, data: article });
    } catch (e: any) {
      if (e?.code === 'P2002') {
        return res.status(400).json({ success: false, message: 'slug đã tồn tại' });
      }
      res.status(400).json({ success: false, message: 'Failed to update', error: e.message });
    }
  }

  // DELETE /api/admin/articles/:id
  static async remove(req: Request, res: Response) {
    try {
      await prisma.article.delete({ where: { id: (req.params.id as string) } });
      res.json({ success: true });
    } catch (e: any) {
      res.status(400).json({ success: false, message: 'Failed to delete', error: e.message });
    }
  }
}
