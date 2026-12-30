import { z } from 'zod';

export const registerSchema = z.object({
  body: z.object({
    phone: z.string().regex(/^[0-9]{10}$/, 'Số điện thoại phải bao gồm 10 chữ số'),
    fullName: z.string().min(2, 'Họ tên phải từ 2 ký tự trở lên'),
    password: z.string().min(6, 'Mật khẩu phải từ 6 ký tự trở lên'),
    // KHÔNG cho phép ADMIN: đây là API công khai. Tài khoản admin chỉ tạo trên máy chủ.
    role: z.enum(['CUSTOMER', 'WORKER']).default('CUSTOMER'),
    specialty: z.string().optional(),
    identityNumber: z.string().optional(),
    idImageFront: z.string().optional(),
    idImageBack: z.string().optional(),
    portraitImage: z.string().optional(),
  })
});

export const loginSchema = z.object({
  body: z.object({
    phone: z.string().regex(/^[0-9]{10}$/, 'Số điện thoại phải bao gồm 10 chữ số'),
    password: z.string().min(6, 'Mật khẩu phải từ 6 ký tự trở lên'),
  })
});

// Schema nạp tiền dùng chung cho cả Customer (POST /api/auth/deposit) và Worker.
// Giới hạn 10,000 đ – 100,000,000 đ theo nghiệp vụ.
export const DepositSchema = z.object({
  body: z.object({
    amount: z
      .number({ message: 'Số tiền phải là số' })
      .min(10000, 'Số tiền nạp tối thiểu là 10,000đ')
      .max(100000000, 'Số tiền nạp tối đa là 100,000,000đ'),
  }),
});

// Schema cập nhật hồ sơ chung (Customer + Worker dùng PATCH /api/auth/profile).
export const UpdateProfileSchema = z.object({
  body: z.object({
    fullName: z.string().min(2, 'Họ tên phải từ 2 ký tự trở lên').optional(),
    avatarUrl: z.string().optional(),
    phone: z.string().regex(/^[0-9]{10}$/, 'Số điện thoại phải bao gồm 10 chữ số').optional(),
  }),
});
