/**
 * js/core/db.js — Tầng truy cập Firebase Realtime Database dùng chung.
 *
 * Mọi request đều đi qua authedFetch() (tự đính ?auth=<idToken>) — AGENTS.md C4.
 * Không module nào được tự ghép URL `*.firebasedatabase.app` nữa; dùng dbRestUrl()/db*().
 *
 * Quy ước trả về:
 *   dbGet()    -> dữ liệu JSON (có thể null nếu node rỗng) | undefined nếu HTTP lỗi.
 *                 Ném lỗi khi mất mạng (giống fetch).
 *   dbPut/Patch/Post/Delete -> Response (giữ nguyên để caller kiểm tra res.ok khi cần).
 */

import { authedFetch } from '../api.js?v=20261126_312';
import { FIREBASE_DB_URL } from './firebase-config.js?v=20261126_312';

export const CLOUD_CONFIG_KEY = 'tinhoc_cloud_config';

const LEGACY_DB_PATTERNS = [/firebaseio\.com/i, /on-tap-tinhoc-default-rtdb/i];

export function normalizeDbBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

/** Chỉ chấp nhận https://<...>.firebasedatabase.app, loại các DB cũ đã ngừng dùng. */
export function isValidDbBaseUrl(url) {
  const u = normalizeDbBaseUrl(url);
  if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.firebasedatabase\.app$/i.test(u)) return false;
  return !LEGACY_DB_PATTERNS.some(re => re.test(u));
}

/**
 * Resolver URL gốc DUY NHẤT. Đọc databaseUrl do CloudSync.saveConfig() lưu;
 * nếu không hợp lệ thì dùng DB chính thức của dự án.
 */
export function getDbBaseUrl() {
  try {
    if (typeof localStorage !== 'undefined') {
      const cfg = JSON.parse(localStorage.getItem(CLOUD_CONFIG_KEY) || 'null');
      const u = normalizeDbBaseUrl(cfg && cfg.databaseUrl);
      if (isValidDbBaseUrl(u)) return u;
    }
  } catch (e) { /* cấu hình hỏng -> dùng mặc định */ }
  return FIREBASE_DB_URL;
}

/** Làm sạch một segment khóa Firebase (không cho phép . # $ / [ ]). */
export function firebaseKey(key) {
  if (key === null || key === undefined || key === '') return 'unknown';
  return String(key).replace(/[.#$/[\]]/g, '_');
}

/**
 * Ghép URL REST cho một path. `path` có thể có hoặc không có '/' đầu và '.json' cuối.
 * @param {string} path  vd 'arena_rooms/123456/players/u1'
 * @param {{base?: string}} [opts] base tùy chọn (dùng khi kiểm tra kết nối tới DB khác)
 */
export function dbRestUrl(path = '', opts = {}) {
  const base = opts.base ? normalizeDbBaseUrl(opts.base) : getDbBaseUrl();
  const clean = String(path).replace(/^\/+/, '').replace(/\.json$/, '');
  return clean ? `${base}/${clean}.json` : `${base}/.json`;
}

function jsonInit(method, data) {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  };
}

export async function dbGet(path, opts = {}) {
  const init = opts.noCache === false ? {} : { cache: 'no-cache' };
  const res = await authedFetch(dbRestUrl(path, opts), init);
  if (!res.ok) return undefined;
  return res.json();
}

export function dbPut(path, data, opts = {}) {
  return authedFetch(dbRestUrl(path, opts), jsonInit('PUT', data));
}

export function dbPatch(path, data, opts = {}) {
  return authedFetch(dbRestUrl(path, opts), jsonInit('PATCH', data));
}

export function dbPost(path, data, opts = {}) {
  return authedFetch(dbRestUrl(path, opts), jsonInit('POST', data));
}

export function dbDelete(path, opts = {}) {
  return authedFetch(dbRestUrl(path, opts), { method: 'DELETE' });
}

/**
 * Xóa mềm: ghi marker {isDeleted:true,...} ngay để các client khác thấy,
 * rồi xóa hẳn node sau `delayMs`.
 */
export async function dbSoftDelete(path, marker = {}, { delayMs = 5000, ...opts } = {}) {
  const res = await dbPut(path, { isDeleted: true, deletedAt: Date.now(), ...marker }, opts);
  setTimeout(() => { dbDelete(path, opts).catch(() => {}); }, delayMs);
  return res;
}

