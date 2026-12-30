# Thợ Đụng 24H

| Thư mục | Nội dung |
|---|---|
| `backend/` | API Node.js + TypeScript + Prisma (SQLite) |
| `web-build/` | Bản **đã build** của app.thodung24h.com (admin, `kh/`, `tho/`). Không phải mã gốc React |
| `mobile/` | Vỏ ứng dụng Capacitor: `customer-app`, `worker-app` |

Cấu hình: chép `backend/.env.example` thành `backend/.env` rồi điền giá trị.

**Cảnh báo:** `backend/src/seed.ts` xóa toàn bộ dữ liệu trước khi tạo dữ liệu mẫu. Không chạy trên máy thật.
