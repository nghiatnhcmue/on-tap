/**
 * js/core/grade-data.js — Nạp ngân hàng câu hỏi theo khối & manifest (một đường duy nhất).
 *
 * Thứ tự: bộ nhớ -> IndexedDB (theo CURRENT_BUILD) -> mạng (data/*.json?v=BUILD).
 * loadGrade() luôn áp Storage.applyCustomizations() (câu hỏi GV sửa/thêm) — trước đây
 * các đường fetch dự phòng ở arena/live-video/... bỏ qua bước này nên dữ liệu lệch nhau.
 */

import { Storage, CURRENT_BUILD, getCachedJson, setCachedJson } from '../storage.js?v=20261203_333';

const rawGrades = new Map();
const inflight = new Map();
let manifestCache = null;
let manifestPromise = null;

export function cleanGradeKey(grade) {
  return String(grade ?? '').replace(/^grade_/, '').replace(/\.json$/, '');
}

export function hasRawGrade(grade) {
  return rawGrades.has(cleanGradeKey(grade));
}

/**
 * Dữ liệu GỐC của một khối (chưa áp tùy biến). Ném lỗi nếu mạng/HTTP lỗi.
 * @param {string} grade
 * @param {{onNetwork?: (loading: boolean) => void}} [opts] gọi khi phải tải qua mạng (để hiện spinner)
 */
export async function fetchRawGrade(grade, { onNetwork } = {}) {
  const key = cleanGradeKey(grade);
  if (rawGrades.has(key)) return rawGrades.get(key);
  if (inflight.has(key)) return inflight.get(key);

  const job = (async () => {
    const cacheKey = `grade_${key}`;
    try {
      const cached = await getCachedJson(cacheKey, CURRENT_BUILD);
      if (Array.isArray(cached) && cached.length > 0) return cached;
    } catch (e) {
      console.warn(`[Cache] Không thể đọc cache IndexedDB cho ${cacheKey}:`, e);
    }
    if (onNetwork) onNetwork(true);
    try {
      const res = await fetch(`data/grade_${key}.json?v=${CURRENT_BUILD}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setCachedJson(cacheKey, CURRENT_BUILD, data).catch(() => {});
      return data;
    } finally {
      if (onNetwork) onNetwork(false);
    }
  })();

  inflight.set(key, job);
  try {
    const data = await job;
    rawGrades.set(key, data);
    return data;
  } finally {
    inflight.delete(key);
  }
}

/** Dữ liệu khối đã áp tùy biến của GV/Admin. Lỗi -> []. */
export async function loadGrade(grade) {
  const app = (typeof window !== 'undefined') ? (window.AppInstance || window.App) : null;
  if (app && typeof app.loadGradeData === 'function') {
    return (await app.loadGradeData(grade)) || [];
  }
  try {
    const data = await fetchRawGrade(grade);
    return Storage.applyCustomizations ? Storage.applyCustomizations(cleanGradeKey(grade), data) : data;
  } catch (e) {
    console.warn(`Không thể nạp dữ liệu Khối ${grade}:`, e);
    return [];
  }
}

/** manifest.json (danh sách khối/bài/video). Lỗi -> null. */
export async function loadManifest() {
  if (manifestCache) return manifestCache;
  if (manifestPromise) return manifestPromise;
  manifestPromise = (async () => {
    try {
      const cached = await getCachedJson('manifest', CURRENT_BUILD);
      if (cached && typeof cached === 'object' && cached.grades) return cached;
    } catch (e) { /* bỏ qua, tải mạng */ }
    try {
      const res = await fetch(`data/manifest.json?v=${CURRENT_BUILD}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setCachedJson('manifest', CURRENT_BUILD, data).catch(() => {});
      return data;
    } catch (e) {
      console.error('Không thể nạp file manifest.json', e);
      return null;
    }
  })();
  try {
    manifestCache = await manifestPromise;
    return manifestCache;
  } finally {
    manifestPromise = null;
  }
}
