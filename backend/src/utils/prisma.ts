import { PrismaClient } from '@prisma/client';

// Mặc định KHÔNG trả chuỗi băm mật khẩu trong mọi truy vấn User.
// Chỗ nào thật sự cần (đăng nhập) phải tự ghi `omit: { password: false }`.
const prisma = new PrismaClient({ omit: { user: { password: true } } });

export default prisma;
