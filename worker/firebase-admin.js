/**
 * worker/firebase-admin.js
 * Xác thực quyền quản trị Firebase Realtime Database cho Cloudflare Worker.
 *
 * Hỗ trợ 2 cơ chế (tự động ưu tiên theo thứ tự):
 * 1. FIREBASE_SERVICE_ACCOUNT (JSON của Service Account từ Firebase Console -> Service Accounts):
 *    Ký JWT RS256 bằng Web Crypto API -> đổi lấy OAuth2 access_token -> cache trong RAM (~55 phút).
 * 2. FIREBASE_DATABASE_SECRET hoặc FIREBASE_ADMIN_AUTH (Database Secret cũ):
 *    Đính trực tiếp `?auth=<secret>`.
 *
 * Bí mật CHỈ nằm trong Cloudflare Worker Secrets (`wrangler secret put`), không commit vào git.
 */

const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const RTDB_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/firebase.database'
].join(' ');

let oauthCache = {
  clientEmail: '',
  accessToken: '',
  expiresAt: 0
};

export function clearAdminTokenCache() {
  oauthCache = { clientEmail: '', accessToken: '', expiresAt: 0 };
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = (typeof btoa === 'function')
    ? btoa(binary)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function strToBase64Url(str) {
  return bytesToBase64Url(new TextEncoder().encode(str));
}

function pemToArrayBuffer(pem) {
  const normalized = String(pem || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, '')
    .replace(/-----END [A-Z0-9 ]+-----/g, '')
    .replace(/\s+/g, '');
  if (!normalized) throw new Error('Private key PEM rỗng');
  if (typeof atob === 'function') {
    const bin = atob(normalized);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  const buf = Buffer.from(normalized, 'base64');
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/** Đọc và kiểm tra JSON FIREBASE_SERVICE_ACCOUNT từ env (hỗ trợ cả chuỗi JSON hoặc object). */
export function parseServiceAccount(env) {
  if (!env || !env.FIREBASE_SERVICE_ACCOUNT) return null;
  try {
    const raw = env.FIREBASE_SERVICE_ACCOUNT;
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (obj && typeof obj.client_email === 'string' && typeof obj.private_key === 'string' &&
        obj.client_email.trim() && obj.private_key.trim()) {
      return obj;
    }
  } catch (e) {
    console.warn('[Worker] FIREBASE_SERVICE_ACCOUNT không phải JSON hợp lệ:', e.message);
  }
  return null;
}

/** Kiểm tra xem Worker đã có ít nhất một thông tin xác thực quản trị RTDB chưa. */
export function hasAdminRtdbAuth(env) {
  if (!env) return false;
  if (parseServiceAccount(env)) return true;
  const legacy = String(env.FIREBASE_DATABASE_SECRET || env.FIREBASE_ADMIN_AUTH || '').trim();
  return legacy.length > 0;
}

/**
 * Tạo OAuth2 access_token từ Firebase Service Account bằng Web Crypto API (RS256).
 */
export async function getServiceAccountAccessToken(sa, options = {}) {
  const now = Date.now();
  if (
    oauthCache.accessToken &&
    oauthCache.clientEmail === sa.client_email &&
    oauthCache.expiresAt > now + 120_000
  ) {
    return oauthCache.accessToken;
  }

  const subtle = options.subtleCrypto || globalThis.crypto?.subtle;
  const customFetch = options.customFetch || fetch;
  if (!subtle) throw new Error('Thiếu Web Crypto API (crypto.subtle)');

  const tokenUri = sa.token_uri || GOOGLE_OAUTH_TOKEN_URL;
  const nowSec = Math.floor(now / 1000);
  const headerB64 = strToBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payloadB64 = strToBase64Url(JSON.stringify({
    iss: sa.client_email,
    sub: sa.client_email,
    aud: tokenUri,
    scope: RTDB_SCOPES,
    iat: nowSec,
    exp: nowSec + 3600
  }));

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const pkcs8 = pemToArrayBuffer(sa.private_key);
  const cryptoKey = await subtle.importKey(
    'pkcs8',
    pkcs8,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, signingInput);
  const jwt = `${headerB64}.${payloadB64}.${bytesToBase64Url(new Uint8Array(signature))}`;

  const body = `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(jwt)}`;
  const res = await customFetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });

  if (!res.ok) {
    throw new Error(`Không đổi được OAuth2 token cho Firebase Admin (HTTP ${res.status})`);
  }
  const data = await res.json();
  if (!data || !data.access_token) {
    throw new Error('Phản hồi OAuth2 không chứa access_token');
  }

  const expiresInSec = Number(data.expires_in) || 3600;
  oauthCache = {
    clientEmail: sa.client_email,
    accessToken: data.access_token,
    expiresAt: now + expiresInSec * 1000
  };
  return oauthCache.accessToken;
}

/**
 * Trả về tham số truy vấn xác thực quản trị RTDB: "access_token=..." hoặc "auth=..." hoặc null.
 */
export async function getAdminRtdbQueryParam(env, options = {}) {
  const sa = parseServiceAccount(env);
  if (sa) {
    const accessToken = await getServiceAccountAccessToken(sa, options);
    return `access_token=${encodeURIComponent(accessToken)}`;
  }
  const legacy = String(env?.FIREBASE_DATABASE_SECRET || env?.FIREBASE_ADMIN_AUTH || '').trim();
  if (legacy) {
    return `auth=${encodeURIComponent(legacy)}`;
  }
  return null;
}

/**
 * Ghép URL REST RTDB kèm tham số xác thực (hỗ trợ path đã có hoặc chưa có query string).
 */
export function buildRtdbUrl(dbUrl, pathWithQuery, authQueryParam = '') {
  const base = String(dbUrl || '').replace(/\/+$/, '');
  const raw = String(pathWithQuery || '').replace(/^\/+/, '');
  const qIdx = raw.indexOf('?');
  const pathPart = (qIdx >= 0 ? raw.slice(0, qIdx) : raw).replace(/\.json$/, '');
  const existingQuery = qIdx >= 0 ? raw.slice(qIdx + 1) : '';
  const urlBase = pathPart ? `${base}/${pathPart}.json` : `${base}/.json`;
  const parts = [];
  if (existingQuery) parts.push(existingQuery);
  if (authQueryParam) parts.push(authQueryParam);
  return parts.length ? `${urlBase}?${parts.join('&')}` : urlBase;
}

/**
 * Gọi RTDB REST API bằng quyền quản trị Worker (bypass Security Rules).
 * Trả null nếu Worker chưa cấu hình khóa quản trị.
 */
export async function adminRtdbFetch(env, dbUrl, pathWithQuery, init = {}, options = {}) {
  const authParam = await getAdminRtdbQueryParam(env, options);
  if (!authParam) return null;

  const customFetch = options.customFetch || fetch;
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 5000;
  const url = buildRtdbUrl(dbUrl, pathWithQuery, authParam);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await customFetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Đọc JSON từ RTDB bằng quyền quản trị Worker. Trả null nếu chưa cấu hình hoặc lỗi HTTP. */
export async function adminRtdbGetJson(env, dbUrl, pathWithQuery, options = {}) {
  try {
    const res = await adminRtdbFetch(env, dbUrl, pathWithQuery, { method: 'GET' }, options);
    if (!res || !res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn(`[Worker] Admin RTDB GET lỗi (${pathWithQuery}):`, e.message);
    return null;
  }
}

/**
 * So sánh chuỗi theo thời gian cố định (tránh timing side-channel cho mật khẩu & mã kích hoạt).
 */
export async function timingSafeEqualStr(a, b, subtleCrypto = null) {
  const sA = String(a ?? '');
  const sB = String(b ?? '');
  const subtle = subtleCrypto || globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    const enc = new TextEncoder();
    const [hA, hB] = await Promise.all([
      subtle.digest('SHA-256', enc.encode(sA)),
      subtle.digest('SHA-256', enc.encode(sB))
    ]);
    const uA = new Uint8Array(hA);
    const uB = new Uint8Array(hB);
    let diff = 0;
    for (let i = 0; i < uA.length; i++) diff |= uA[i] ^ uB[i];
    return diff === 0 && sA.length === sB.length;
  }
  const len = Math.max(sA.length, sB.length);
  let diff = sA.length ^ sB.length;
  for (let i = 0; i < len; i++) {
    diff |= (sA.charCodeAt(i) || 0) ^ (sB.charCodeAt(i) || 0);
  }
  return diff === 0;
}
