// Verify Firebase Phone Auth ID token (server-side) — chỉ cần projectId,
// KHÔNG cần service account (verifyIdToken dùng public cert của Google).
// Env: FIREBASE_PROJECT_ID (= VITE_FIREBASE_PROJECT_ID của frontend).
import admin from 'firebase-admin';

if (!admin.apps.length) {
  admin.initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID });
}

/**
 * Verify ID token → trả về số điện thoại (E.164, vd +84901234567) nếu hợp lệ.
 * Trả null nếu token sai/hết hạn.
 */
export async function verifyFirebasePhone(idToken: string): Promise<string | null> {
  try {
    const decoded = await admin.auth().verifyIdToken(idToken);
    return decoded.phone_number || null;
  } catch (e: any) {
    console.error('[firebaseAdmin] verifyIdToken fail:', e?.message);
    return null;
  }
}
