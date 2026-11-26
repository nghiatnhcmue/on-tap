/**
 * tinhoc-hub: Utilities
 * Hàm tiện ích xử lý chuỗi, an toàn HTML cho môn Tin học (HTML, code, toán tử so sánh)
 */

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** Trộn Fisher–Yates, trả về MẢNG MỚI (không đụng mảng gốc). Không thiên lệch như sort(() => Math.random()-0.5). */
export function shuffle(arr) {
  return shuffleInPlace(Array.from(arr || []));
}

/** Trộn Fisher–Yates ngay trên mảng truyền vào và trả về chính mảng đó. */
export function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Sinh ID dạng `<prefix>_<timestamp>_<chuỗi ngẫu nhiên base36>`. */
export function genId(prefix = 'id', randLen = 5) {
  let rand = '';
  while (rand.length < randLen) rand += Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${rand.slice(0, randLen)}`;
}

/** Giây -> "mm:ss" (âm / NaN -> "00:00"). Phút có thể > 99. */
export function formatMMSS(totalSeconds) {
  const sec = Math.floor(Number(totalSeconds));
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** JSON.parse an toàn: chuỗi hỏng -> fallback; giá trị không phải chuỗi được trả nguyên (hoặc fallback nếu null/undefined). */
export function safeJsonParse(val, fallback = null) {
  if (typeof val !== 'string') return val ?? fallback;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

if (typeof window !== 'undefined') {
  window.escapeHtml = escapeHtml;
}

