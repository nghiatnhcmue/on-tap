/**
 * js/core/firebase-config.js — Hằng cấu hình Firebase công khai (duy nhất trong dự án).
 *
 * Lưu ý: Firebase Web API key KHÔNG phải bí mật (định danh project); bảo mật nằm ở
 * Security Rules + Firebase Auth. Mọi bí mật thật (S3, service-account) chỉ ở Worker secret.
 */

export const FIREBASE_PROJECT_ID = 'on-tap-nghiaedu-tin-hoc';
export const FIREBASE_AUTH_DOMAIN = `${FIREBASE_PROJECT_ID}.firebaseapp.com`;
export const FIREBASE_DB_URL = `https://${FIREBASE_PROJECT_ID}-default-rtdb.asia-southeast1.firebasedatabase.app`;
export const FIREBASE_API_KEY = 'AIzaSyBOn_vHOZXDhRPpeOhjuZOiECpCRfhXPA0';

/** Làm sạch chuỗi API key người dùng dán vào (bỏ nháy, dấu phẩy, khoảng trắng; trích "AIza..."). */
export function cleanFirebaseApiKey(key) {
  if (!key || typeof key !== 'string') return '';
  const clean = key.trim().replace(/['";,\s]/g, '');
  const m = clean.match(/AIza[A-Za-z0-9_-]{30,}/);
  return m ? m[0] : clean;
}

export function isFirebaseApiKey(key) {
  const clean = cleanFirebaseApiKey(key);
  return clean.startsWith('AIza') && clean.length >= 25;
}

/** Trả về key hợp lệ đã làm sạch, hoặc key mặc định của dự án. */
export function resolveFirebaseApiKey(key) {
  const clean = cleanFirebaseApiKey(key);
  return isFirebaseApiKey(clean) ? clean : FIREBASE_API_KEY;
}

/** Suy ra projectId từ URL Realtime Database (vd https://abc-default-rtdb...). */
export function projectIdFromDbUrl(dbUrl) {
  const m = String(dbUrl || '').match(/https?:\/\/([a-zA-Z0-9-]+)(?:-default-rtdb|\.firebaseio)/);
  return m ? m[1] : '';
}
