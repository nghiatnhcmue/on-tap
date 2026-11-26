/**
 * js/core/video-url.js — Xác định đường dẫn phát video bài giảng (một nguồn duy nhất).
 *
 * Kho mặc định: Cloudflare R2 phát qua Worker cùng origin tại `/media/<tên-file>`
 * (hỗ trợ Range để tua; không cần CORS, không cần bật Public Access cho bucket).
 * Nếu sau này gắn tên miền riêng cho bucket (vd https://media.ten-mien.vn/), chỉ cần đổi
 * "Base URL" trong trang Admin — giá trị được đồng bộ qua /config/video.
 *
 * Cấu hình cũ trỏ tới archive.org (kho trước đây) tự động được chuyển về kho mặc định.
 */

export const DEFAULT_VIDEO_BASE_URL = '/media/';

export function isLegacyArchiveUrl(url) {
  return /(^|[/.])archive\.org(\/|$)/i.test(String(url || ''));
}

/** URL trỏ vào item Archive.org cũ của dự án (tinhoc-hub-thpt) — đã ngừng dùng. */
export function isRetiredArchiveItemUrl(url) {
  return /archive\.org\/(cors|download|details)\/tinhoc-hub-thpt\//i.test(String(url || ''));
}

/** Chuẩn hóa base URL: rỗng / archive.org / không hợp lệ -> '/media/'; luôn kết thúc bằng '/'. */
export function normalizeVideoBaseUrl(url) {
  let u = String(url || '').trim();
  if (!u || isLegacyArchiveUrl(u)) return DEFAULT_VIDEO_BASE_URL;
  if (!/^https:\/\//i.test(u) && !u.startsWith('/')) return DEFAULT_VIDEO_BASE_URL;
  if (!u.endsWith('/')) u += '/';
  return u;
}

/** Chuyển link chia sẻ (Google Drive, Dropbox) sang link phát trực tiếp. */
export function normalizeStreamingUrl(url) {
  if (!url) return '';
  const u = String(url).trim();
  if (u.includes('drive.google.com')) {
    const m = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m && m[1]) return `https://lh3.googleusercontent.com/d/${m[1]}`;
  }
  if (u.includes('dropbox.com')) {
    return u.replace('?dl=0', '?raw=1').replace('&dl=0', '&raw=1');
  }
  return u;
}

/**
 * Đường dẫn phát một video theo thứ tự ưu tiên:
 *   1. Tên đã là URL tuyệt đối / blob: / data:
 *   2. Tệp cục bộ học sinh/GV chọn từ máy (localVideoMap)
 *   3. URL riêng GV gán cho bài (customUrl)
 *   4. Kho video: baseUrl + tên file (mã hóa URL)
 * @param {string} fileName
 * @param {{localVideoMap?: object, customUrl?: string, baseUrl?: string}} [opts]
 */
export function resolveVideoUrl(fileName, { localVideoMap = null, customUrl = '', baseUrl = DEFAULT_VIDEO_BASE_URL } = {}) {
  const name = String(fileName || '').trim();
  if (!name) return '';
  if (/^(https?:|blob:|data:)/i.test(name)) return normalizeStreamingUrl(name);

  if (localVideoMap) {
    const entry = localVideoMap[name] || localVideoMap[name.toLowerCase()];
    if (entry) return typeof entry === 'string' ? entry : (entry.url || '');
  }
  if (customUrl && !isRetiredArchiveItemUrl(customUrl)) return normalizeStreamingUrl(customUrl);

  return `${normalizeVideoBaseUrl(baseUrl)}${encodeURIComponent(name)}`;
}
