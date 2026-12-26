/**
 * js/api.js - Tầng mạng bảo mật cho TinHocHub (Firebase Auth Token Helper)
 * Tự động đính kèm Firebase ID Token vào mọi request gửi tới Firebase Realtime Database
 * Tuân thủ chuẩn ES Modules thuần.
 */

import { BUILD } from './version.js?v=20261226_350';
import { VersionGuard } from './core/version-guard.js?v=20261226_350';

/** Người dùng Firebase đang đăng nhập ({uid, email}) hoặc null (tài khoản cục bộ / chưa đăng nhập). */
export function getFirebaseUser() {
  try {
    if (typeof firebase !== 'undefined' && typeof firebase.auth === 'function') {
      const u = firebase.auth().currentUser;
      if (u && u.uid) return { uid: u.uid, email: String(u.email || '').toLowerCase() };
    }
  } catch (e) { /* SDK chưa sẵn sàng */ }
  return null;
}

/**
 * Chờ Firebase nạp xong trạng thái đăng nhập rồi trả người dùng (null = chưa đăng nhập).
 * Dùng khi thao tác chạy ngay lúc mở trang, ví dụ vào phòng bằng link/QR.
 */
export async function waitForFirebaseUser(timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let known = false;
  let stop = null;
  while (!getFirebaseUser() && !known && Date.now() < deadline) {
    if (!stop) {
      try { stop = firebase.auth().onAuthStateChanged(() => { known = true; }); } catch (e) { /* SDK chưa sẵn sàng, thử lại */ }
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (typeof stop === 'function') stop();
  return getFirebaseUser();
}

export async function getIdToken(forceRefresh = false) {
  try {
    if (typeof firebase !== 'undefined' && typeof firebase.auth === 'function') {
      const user = firebase.auth().currentUser;
      if (user && typeof user.getIdToken === 'function') {
        return await user.getIdToken(forceRefresh);
      }
    }
  } catch (err) {
    console.warn('Không thể lấy Firebase ID Token:', err);
  }
  return null;
}

function parseUrl(url) {
  try {
    const base = (typeof location !== 'undefined' && location.origin && location.origin !== 'null')
      ? location.origin : 'http://localhost';
    return new URL(url, base);
  } catch (e) {
    return null;
  }
}

/** Chỉ host *.firebasedatabase.app qua HTTPS mới được đính ID token. */
export function isRtdbUrl(url) {
  const u = parseUrl(url);
  return Boolean(u && u.protocol === 'https:' && u.hostname.endsWith('.firebasedatabase.app'));
}

/** Chỉ Worker API cùng origin (/api/...) mới được đính Bearer token — không rò token ra bên thứ ba. */
export function isWorkerApiUrl(url) {
  const u = parseUrl(url);
  if (!u || !u.pathname.startsWith('/api/')) return false;
  if (typeof location === 'undefined' || !location.origin || location.origin === 'null') {
    return String(url).startsWith('/api/');
  }
  return u.origin === location.origin;
}

export async function authedFetch(url, options = {}) {
  let finalUrl = String(url);
  const token = await getIdToken();

  // 1. Tự động đính kèm token xác thực vào Firebase Realtime Database (?auth=<token>)
  if (isRtdbUrl(finalUrl)) {
    if (token) {
      const separator = finalUrl.includes('?') ? '&' : '?';
      finalUrl = `${finalUrl}${separator}auth=${encodeURIComponent(token)}`;
    }
  }

  // 2. Tự động đính kèm Bearer ID Token & phiên bản client vào các request gửi tới Cloudflare Worker API (/api/...)
  const finalOptions = { ...options };
  if (isWorkerApiUrl(finalUrl)) {
    if (typeof Headers !== 'undefined' && finalOptions.headers instanceof Headers) {
      if (token && !finalOptions.headers.has('Authorization')) {
        finalOptions.headers.set('Authorization', `Bearer ${token}`);
      }
      if (!finalOptions.headers.has('X-Client-Build')) {
        finalOptions.headers.set('X-Client-Build', BUILD);
      }
    } else {
      const headers = { ...(finalOptions.headers || {}) };
      if (token && !headers['Authorization'] && !headers['authorization']) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      if (!headers['X-Client-Build'] && !headers['x-client-build']) {
        headers['X-Client-Build'] = BUILD;
      }
      finalOptions.headers = headers;
    }
  }

  const res = await fetch(finalUrl, finalOptions);
  if (isWorkerApiUrl(finalUrl) && typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')) {
    const serverBuild = res?.headers?.get?.('X-App-Build');
    if (serverBuild) {
      VersionGuard.notifyServerBuild(serverBuild);
    }
  }
  return res;
}

/**
 * Gọi Worker API (/api/...) trả JSON, có timeout.
 * Không ném lỗi với mã HTTP lỗi — trả { ok, status, data }; chỉ ném khi mất mạng / quá hạn.
 * @param {string} path  vd '/api/exam/submit'
 * @param {{method?: string, body?: any, timeoutMs?: number}} [opts]
 */
export async function apiJson(path, { method = 'GET', body, timeoutMs = 0 } = {}) {
  const init = { method };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  let timer = null;
  if (timeoutMs > 0 && typeof AbortController !== 'undefined') {
    const ctrl = new AbortController();
    timer = setTimeout(() => ctrl.abort(), timeoutMs);
    init.signal = ctrl.signal;
  }
  try {
    const res = await authedFetch(path, init);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, statusText: res.statusText, data: data || {} };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Gán vào global window để hỗ trợ debug và tương thích đa ngữ cảnh
if (typeof window !== 'undefined') {
  window.authedFetch = authedFetch;
  window.getFirebaseIdToken = getIdToken;
}
