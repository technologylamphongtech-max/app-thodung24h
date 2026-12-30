// Nạp biến môi trường TRƯỚC khi import bất kỳ module nào đọc process.env ở top-level.
import 'dotenv/config';
import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import bookingRoutes from './routes/booking.routes';
import serviceRoutes from './routes/service.routes';
import adminRoutes from './routes/admin.routes';
import partnerRoutes from './routes/partner.routes';
import authRoutes from './routes/auth.routes';
import chatRoutes from './routes/chat.routes';
import notificationRoutes from './routes/notification.routes';
import reviewRoutes from './routes/review.routes';
import addressRoutes from './routes/address.routes';
import voucherRoutes from './routes/voucher.routes';
import articleRoutes from './routes/article.routes';
import { errorHandler } from './middleware/errorHandler';

const app = express();
const port = process.env.PORT || 3000;

// CORS: allow comma-separated origins from env. Default cover:
// - Vite dev (5173/5174) cho local development
// - Production app domain để admin web (browser-enforced CORS) hoạt động ngay cả khi env biến mất.
// WebView mobile (Flutter shell) bypass CORS native — không cần allowlist riêng.
const corsOrigin = (process.env.CORS_ORIGIN ||
  'https://app.thodung24h.com,http://localhost:5173,http://localhost:5174')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

// Middleware
app.use(helmet({
  // Cho phép load ảnh từ Firebase Storage / external src (avatar, mascot, etc.)
  // mà không bị COEP/CORP chặn.
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(cors({
  origin: corsOrigin,
  credentials: true,
}));
app.use(morgan('dev'));
// 20MB đủ cho ảnh CCCD/booking dạng base64, hạn chế DOS vector.
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ limit: '20mb', extended: true }));

// Routes
app.get('/health', (req: Request, res: Response) => {
  res.json({ status: 'OK', message: 'Thợ đụng 24h API is running' });
});

app.use('/api/bookings', bookingRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/partner', partnerRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/addresses', addressRoutes);
app.use('/api/vouchers', voucherRoutes);
app.use('/api/articles', articleRoutes);

// 404 Handler for API
app.use((req: Request, res: Response) => {
  res.status(404).json({ success: false, message: 'Endpoint not found' });
});

// Error Handling
app.use(errorHandler);

// Start Server
app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
});
