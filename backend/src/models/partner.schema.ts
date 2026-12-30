import { z } from 'zod';

export const acceptJobSchema = z.object({
  body: z.object({
    bookingId: z.string().uuid({ message: "ID đơn hàng không hợp lệ" }),
  })
});

export const createQuoteSchema = z.object({
  body: z.object({
    bookingId: z.string().uuid({ message: "ID đơn hàng không hợp lệ" }),
    items: z.array(z.object({
      name: z.string().min(1, { message: "Tên vật tư không được để trống" }),
      price: z.number().min(0, { message: "Giá phải lớn hơn hoặc bằng 0" }),
      quantity: z.number().int().min(1, { message: "Số lượng phải lớn hơn hoặc bằng 1" }),
    })).min(1, { message: "Phải có ít nhất một vật tư" }),
  })
});

export const walletDepositSchema = z.object({
  body: z.object({
    amount: z.number().min(10000, { message: "Số tiền tối thiểu là 10,000đ" }),
  })
});

// Số tiền rút phải là số nguyên dương: số âm sẽ làm TĂNG số dư ví.
export const withdrawSchema = z.object({
  body: z.object({
    amount: z.number().int().positive({ message: "Số tiền rút phải lớn hơn 0" }),
  })
});

export const completeJobSchema = z.object({
  body: z.object({
    bookingId: z.string().uuid({ message: "ID đơn hàng không hợp lệ" }),
  })
});

// Worker re-upload KYC sau khi REJECTED.
export const kycResubmitSchema = z.object({
  body: z.object({
    cccd_front: z.string().min(1, { message: 'Ảnh CCCD mặt trước là bắt buộc' }),
    cccd_back: z.string().min(1, { message: 'Ảnh CCCD mặt sau là bắt buộc' }),
    portrait: z.string().min(1, { message: 'Ảnh chân dung là bắt buộc' }),
    identityNumber: z.string().optional(),
  }),
});
