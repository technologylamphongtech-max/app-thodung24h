import axios from 'axios';
import crypto from 'crypto';

const ESMS_API_KEY    = process.env.ESMS_API_KEY    || '';
const ESMS_SECRET_KEY = process.env.ESMS_SECRET_KEY || '';
const ESMS_BRANDNAME  = process.env.ESMS_BRANDNAME  || 'Baotrixemay';
const APP_DOMAIN      = process.env.APP_DOMAIN      || 'app.thodung24h.com';
// Sandbox: '1' = test (không gửi thật, không trừ tiền), '0' = production
const ESMS_SANDBOX    = process.env.ESMS_SANDBOX    || '1';

interface OTPEntry {
  code: string;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

// Lưu OTP trong memory — nếu scale nhiều instance thì chuyển sang Redis
const OTP_STORE = new Map<string, OTPEntry>();

export class OTPService {
  private static generate(): string {
    return crypto.randomInt(100000, 999999).toString();
  }

  /**
   * Gửi OTP qua eSMS.vn
   * SMS format tuân thủ Web OTP API spec:
   *   dòng cuối = "@<domain> #<code>"
   */
  static async send(phone: string): Promise<void> {
    const existing = OTP_STORE.get(phone);

    // Rate limit: không gửi lại trong 60 giây
    if (existing && Date.now() - existing.sentAt < 60_000) {
      const wait = Math.ceil((60_000 - (Date.now() - existing.sentAt)) / 1000);
      throw new Error(`Vui lòng chờ ${wait} giây trước khi gửi lại`);
    }

    const code = this.generate();
    OTP_STORE.set(phone, {
      code,
      expiresAt: Date.now() + 5 * 60_000, // 5 phút
      attempts: 0,
      sentAt: Date.now(),
    });

    // Nếu không cấu hình eSMS (dev/test), bỏ qua gửi thật
    if (!ESMS_API_KEY || !ESMS_SECRET_KEY) {
      console.log(`[OTP DEV] phone=${phone} code=${code}`);
      return;
    }

    // Nội dung SMS phải kết thúc bằng "@domain #code" để Web OTP API hoạt động
    const content =
      `[Tho Dung 24H] Ma xac thuc: ${code}. Het han 5 phut. Khong chia se.\n\n@${APP_DOMAIN} #${code}`;

    const res = await axios.post(
      'https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/',
      {
        ApiKey:    ESMS_API_KEY,
        SecretKey: ESMS_SECRET_KEY,
        Phone:     phone,
        Content:   content,
        Brandname: ESMS_BRANDNAME,
        SmsType:   '2',        // CSKH / OTP
        IsUnicode: '0',        // ASCII: 160 ký tự/tin
        Sandbox:   ESMS_SANDBOX,
      },
      { headers: { 'Content-Type': 'application/json' }, timeout: 10_000 }
    );

    if (res.data?.CodeResult !== '100') {
      console.error('[OTP] eSMS error:', res.data);
      throw new Error(res.data?.ErrorMessage || 'Gửi OTP thất bại');
    }
  }

  /**
   * Xác thực OTP — dùng 1 lần, sai 5 lần bị xóa
   */
  static verify(phone: string, code: string): { ok: boolean; reason?: string } {
    const entry = OTP_STORE.get(phone);
    if (!entry) return { ok: false, reason: 'OTP không tồn tại. Vui lòng gửi lại.' };

    if (Date.now() > entry.expiresAt) {
      OTP_STORE.delete(phone);
      return { ok: false, reason: 'OTP đã hết hạn. Vui lòng gửi lại.' };
    }

    entry.attempts += 1;
    if (entry.attempts > 5) {
      OTP_STORE.delete(phone);
      return { ok: false, reason: 'Nhập sai quá nhiều lần. Vui lòng gửi lại OTP.' };
    }

    if (entry.code !== code.trim()) {
      return { ok: false, reason: `OTP không đúng (còn ${6 - entry.attempts} lần thử)` };
    }

    OTP_STORE.delete(phone); // dùng 1 lần duy nhất
    return { ok: true };
  }
}
