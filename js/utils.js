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

/**
 * Số an toàn để chèn vào HTML: dữ liệu từ Cloud (điểm, số câu, số vi phạm...) có thể bị ghi
 * thành chuỗi chứa HTML -> luôn ép về số hữu hạn trước khi nội suy vào innerHTML.
 */
export function toNum(val, fallback = 0) {
  const n = typeof val === 'number' ? val : parseFloat(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * URL an toàn cho src/href: chỉ https:, http: (localhost), data:image/ (không phải SVG chứa script
 * vẫn được trình duyệt cô lập trong <img>), blob: hoặc đường dẫn tương đối. Còn lại -> ''.
 * Chặn javascript:, vbscript:, data:text/html...
 */
export function safeUrl(val) {
  const u = String(val ?? '').trim();
  if (!u) return '';
  if (/^(https?:|blob:)/i.test(u)) return u;
  if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml)[;,]/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return ''; // giao thức lạ (javascript:, data:text/html...)
  return u; // đường dẫn tương đối / cùng origin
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

/**
 * Một dòng CSV. Ô chữ được bọc ngoặc kép; ô bắt đầu bằng = + - @ (hoặc tab/xuống dòng) được thêm dấu nháy
 * để Excel không chạy nó như công thức — tên và lớp là do học sinh tự nhập.
 */
export function csvLine(cells) {
  return cells.map(value => {
    if (typeof value === 'number') return String(value);
    const text = String(value ?? '');
    return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
  }).join(',');
}

/** Ngày theo giờ của máy, dạng "2026-12-26". `toISOString()` cho ngày UTC: ở Việt Nam trước 7 giờ sáng vẫn là hôm qua. */
export function localDay(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

