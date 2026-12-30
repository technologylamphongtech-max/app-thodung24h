import { Request, Response, NextFunction } from 'express';
import { isIPv6 } from 'net';

// Giới hạn số lần gọi, đếm trong bộ nhớ (API chạy một tiến trình duy nhất; khởi động lại thì đếm lại từ đầu).
interface Rule {
  max: number;
  windowMs: number;
  key: (req: Request) => string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const MINUTE = 60 * 1000;
const MAX_BUCKETS = 50000;

// Một thuê bao IPv6 có cả dải /64, nên gom theo /64 để không né được bằng cách đổi địa chỉ.
const ipv6Network = (ip: string) => {
  const [head = '', tail = ''] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = ip.includes('::')
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
    : left;
  return groups.slice(0, 4).join(':') + '::/64';
};

// nginx đặt X-Real-IP; chỉ tin header này khi kết nối đến từ chính máy chủ.
export const clientIp = (req: Request): string => {
  const peer = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const real = req.headers['x-real-ip'];
  const viaNginx = peer === '127.0.0.1' || peer === '::1';
  const ip = (viaNginx && typeof real === 'string' && real ? real : peer).replace(/^::ffff:/, '');
  return isIPv6(ip) ? ipv6Network(ip) : ip;
};

const phoneOf = (req: Request) => String(req.body?.phone || '');

const rateLimit = (rules: Rule[], options: { countOnlyStatus?: number } = {}) => {
  const buckets = new Map<string, Bucket>();

  const sweep = () => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
  };
  setInterval(sweep, 5 * MINUTE).unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const checks = rules.map((rule, i) => ({ rule, key: `${i}|${rule.key(req)}` }));

    let waitMs = 0;
    for (const { rule, key } of checks) {
      const bucket = buckets.get(key);
      if (bucket && bucket.resetAt > now && bucket.count >= rule.max) {
        waitMs = Math.max(waitMs, bucket.resetAt - now);
      }
    }
    if (waitMs > 0) {
      res.setHeader('Retry-After', String(Math.ceil(waitMs / 1000)));
      return res.status(429).json({
        success: false,
        message: `Bạn đã thử quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(waitMs / MINUTE)} phút.`,
      });
    }

    if (buckets.size >= MAX_BUCKETS) {
      sweep();
      for (const key of buckets.keys()) {
        if (buckets.size < MAX_BUCKETS) break;
        buckets.delete(key);
      }
    }

    // Đếm ngay khi nhận yêu cầu để nhiều yêu cầu gửi cùng lúc không vượt được giới hạn.
    const counted = checks.map(({ rule, key }) => {
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + rule.windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      return bucket;
    });

    // Chỉ tính lần thất bại: trả lại lượt nếu kết quả khác mã cần đếm.
    if (options.countOnlyStatus) {
      res.on('finish', () => {
        if (res.statusCode !== options.countOnlyStatus) {
          for (const bucket of counted) bucket.count = Math.max(0, bucket.count - 1);
        }
      });
    }

    return next();
  };
};

// Đăng nhập: chỉ đếm lần sai (400). Giới hạn theo IP để rộng vì nhiều thuê bao di động dùng chung một IP.
export const loginLimiter = rateLimit([
  { max: 8, windowMs: 15 * MINUTE, key: (req) => `${phoneOf(req)}|${clientIp(req)}` },
  { max: 30, windowMs: 60 * MINUTE, key: phoneOf },
  { max: 50, windowMs: 15 * MINUTE, key: clientIp },
], { countOnlyStatus: 400 });

export const checkPhoneLimiter = rateLimit([{ max: 30, windowMs: 15 * MINUTE, key: clientIp }]);
export const registerLimiter = rateLimit([{ max: 20, windowMs: 60 * MINUTE, key: clientIp }]);
export const resetPasswordLimiter = rateLimit([{ max: 20, windowMs: 60 * MINUTE, key: clientIp }]);
