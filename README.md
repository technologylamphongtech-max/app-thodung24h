# Thợ Đụng 24H

| Thư mục | Nội dung |
|---|---|
| `backend/` | API Node.js + TypeScript + Prisma (SQLite) |
| `web-build/` | Bản **đã build** của app.thodung24h.com (admin, `kh/`, `tho/`). Không phải mã gốc React |
| `mobile/` | Vỏ ứng dụng Capacitor: `customer-app`, `worker-app` |

Cấu hình: chép `backend/.env.example` thành `backend/.env` rồi điền giá trị.

**Cảnh báo:** `backend/src/seed.ts` xóa toàn bộ dữ liệu trước khi tạo dữ liệu mẫu. Không chạy trên máy thật.

## Cập nhật 30/12/2026

- `backend/src` là mã đang chạy trên máy chủ. Khác biệt duy nhất: `seed.ts` ở đây đọc mật khẩu mẫu từ biến môi trường.
- `web-build/tho/assets/WorkerWallet-*.js` được sửa thẳng trên bản đã build: thẻ ví không bị ép dẹt, hộp nạp ký quỹ hiện tài khoản nhận tiền. Khi build lại từ mã gốc React phải sửa theo.
- Hộp nạp đọc `/tho/nap-tien.json` với ba trường `bank`, `number`, `holder`. File này chỉ tạo trên máy chủ, không đưa vào kho.
- **Chưa có trong kho:** mã gốc React của giao diện admin, thợ và khách.
