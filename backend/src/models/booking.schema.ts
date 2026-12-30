import { z } from 'zod';

export const createBookingSchema = z.object({
  body: z.object({
    serviceId: z.string().min(1, 'Thiếu mã dịch vụ'),
    address: z.string().min(1, 'Địa chỉ không được để trống'),
    lat: z.number(),
    lng: z.number(),
    scheduledAt: z.string().optional(),
    notes: z.string().optional(),
    images: z.array(z.string()).optional(),
    // App cũ vẫn gửi totalPrice; máy chủ bỏ qua và luôn dùng giá trong bảng dịch vụ.
    totalPrice: z.number().min(0).optional(),
    paymentMethod: z.enum(['CASH', 'WALLET']).default('CASH'),
  }),
});

export const cancelBookingSchema = z.object({
  body: z.object({
    reason: z.string().optional(),
  }),
});

