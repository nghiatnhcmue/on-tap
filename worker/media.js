/**
 * worker/media.js
 * Kho video bài giảng trên Cloudflare R2 (binding env.VIDEO_BUCKET -> bucket "video-on-tap").
 *
 * - serveMedia: phát video GET/HEAD /media/<tên-file> hỗ trợ Range (tua), ETag/304, cache trình duyệt.
 *   Cùng origin với web nên không cần CORS và không phải bật Public Access cho bucket.
 * - listMedia / uploadMedia: dùng cho trang Admin (đã kiểm tra quyền ở worker/index.js).
 *
 * Không có khóa bí mật nào: Worker truy cập R2 qua binding.
 */

const VIDEO_NAME_RE = /^[A-Za-z0-9][\w.\- ]{0,200}\.(mp4|m4v|webm)$/i;

// Tên file cũ trong ứng dụng -> tên thực tế trong kho (video Khối 12 được tải lên dưới tên BaiNN.mp4,
// trong khi manifest/ngân hàng câu hỏi dùng K12BaiNN.mp4). Luôn thử tên chính xác trước.
const LEGACY_ALIASES = [
  [/^K12(Bai\d+\.mp4)$/i, '$1']
];
// Chiều ngược lại để trang Admin nhận ra video đã có trong kho dưới tên cũ.
const REVERSE_ALIASES = [
  [/^(Bai\d+\.mp4)$/i, 'K12$1']
];

const CACHE_CONTROL = 'public, max-age=86400, stale-while-revalidate=604800';
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // Giới hạn thân request của Cloudflare Workers (gói Free/Pro)

export function isMediaConfigured(env) {
  return Boolean(env && env.VIDEO_BUCKET && typeof env.VIDEO_BUCKET.get === 'function');
}

export function getBucketName(env) {
  return (env && env.VIDEO_BUCKET_NAME) || 'video-on-tap';
}

export function isValidVideoName(name) {
  return typeof name === 'string' && VIDEO_NAME_RE.test(name) && !name.includes('..');
}

/** Các khóa R2 cần thử cho một tên file (tên chính xác trước, rồi tới tên cũ). */
export function candidateKeys(name) {
  const keys = [name];
  for (const [re, repl] of LEGACY_ALIASES) {
    if (re.test(name)) keys.push(name.replace(re, repl));
  }
  return [...new Set(keys)];
}

/** Các tên mà ứng dụng dùng cho một khóa R2 (gồm cả tên cũ tương ứng). */
export function appNamesForKey(key) {
  const names = [key];
  for (const [re, repl] of REVERSE_ALIASES) {
    if (re.test(key)) names.push(key.replace(re, repl));
  }
  return names;
}

function baseHeaders(object) {
  const headers = new Headers();
  if (typeof object.writeHttpMetadata === 'function') object.writeHttpMetadata(headers);
  if (!headers.get('Content-Type')) headers.set('Content-Type', 'video/mp4');
  headers.set('ETag', object.httpEtag || `"${object.etag}"`);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', CACHE_CONTROL);
  // Cho phép phát từ origin khác (vd. tên miền riêng) — nội dung video là công khai cho học sinh
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, ETag');
  return headers;
}

function textResponse(status, message, extraHeaders = {}) {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...extraHeaders } });
}

/**
 * Phát một video từ R2.
 * @param {Request} request
 * @param {object} env
 * @param {string} rawName phần đường dẫn sau /media/ (còn mã hóa URL)
 */
export async function serveMedia(request, env, rawName) {
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return textResponse(405, 'Method Not Allowed');
  }
  if (!isMediaConfigured(env)) {
    return textResponse(503, 'Kho video R2 chưa được gắn vào Worker (thiếu binding VIDEO_BUCKET).');
  }
  let name;
  try {
    name = decodeURIComponent(rawName || '');
  } catch (e) {
    return textResponse(400, 'Tên tệp không hợp lệ.');
  }
  if (!isValidVideoName(name)) {
    return textResponse(400, 'Tên tệp không hợp lệ.');
  }

  for (const key of candidateKeys(name)) {
    if (method === 'HEAD') {
      const head = await env.VIDEO_BUCKET.head(key);
      if (!head) continue;
      const headers = baseHeaders(head);
      headers.set('Content-Length', String(head.size));
      return new Response(null, { status: 200, headers });
    }

    let object;
    try {
      object = await env.VIDEO_BUCKET.get(key, { range: request.headers, onlyIf: request.headers });
    } catch (e) {
      // Chỉ trả 416 khi Range thật sự vượt kích thước tệp; lỗi tạm thời của R2 -> 503 để trình
      // duyệt thử lại (trước đây mọi lỗi đều thành 416 và video dừng hẳn).
      let head = null;
      try { head = await env.VIDEO_BUCKET.head(key); } catch (headErr) { head = null; }
      if (!head) {
        return textResponse(503, 'Kho video tạm thời không phản hồi. Vui lòng thử lại.', { 'Retry-After': '2' });
      }
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(request.headers.get('Range') || '').trim());
      const start = m && m[1] !== '' ? Number(m[1]) : null;
      if (m && start !== null && start >= head.size) {
        const headers = baseHeaders(head);
        headers.set('Content-Range', `bytes */${head.size}`);
        return new Response(null, { status: 416, headers });
      }
      console.warn('[media] Lỗi đọc R2:', key, e && e.message);
      return textResponse(503, 'Kho video tạm thời không phản hồi. Vui lòng thử lại.', { 'Retry-After': '2' });
    }
    if (!object) continue;

    const headers = baseHeaders(object);
    // onlyIf không thỏa (vd If-None-Match trùng ETag) -> R2 trả object không có body
    if (!('body' in object) || object.body == null) {
      return new Response(null, { status: request.headers.get('If-None-Match') ? 304 : 412, headers });
    }

    const size = object.size;
    const range = object.range;
    if (range && request.headers.get('Range')) {
      let offset;
      let length;
      if (typeof range.suffix === 'number') {
        length = Math.min(range.suffix, size);
        offset = size - length;
      } else {
        offset = range.offset || 0;
        length = typeof range.length === 'number' ? range.length : size - offset;
      }
      headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${size}`);
      headers.set('Content-Length', String(length));
      return new Response(object.body, { status: 206, headers });
    }

    headers.set('Content-Length', String(size));
    return new Response(object.body, { status: 200, headers });
  }

  // Dự phòng TẠM THỜI trong lúc chuyển kho: video chưa có trên R2 -> chuyển hướng sang kho cũ.
  // Bật bằng biến LEGACY_VIDEO_FALLBACK_URL (wrangler.jsonc); xóa biến khi R2 đã đủ video.
  const fallback = legacyFallbackUrl(env, name);
  if (fallback) {
    return new Response(null, {
      status: 302,
      headers: { Location: fallback, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }
    });
  }

  return textResponse(404, 'Không tìm thấy video trong kho.');
}

/** URL kho cũ cho một video (null nếu không bật dự phòng). */
export function legacyFallbackUrl(env, name) {
  const base = String((env && env.LEGACY_VIDEO_FALLBACK_URL) || '').trim();
  if (!/^https:\/\//i.test(base) || !isValidVideoName(name)) return null;
  return `${base.replace(/\/+$/, '')}/${encodeURIComponent(name)}`;
}

/** Liệt kê toàn bộ video trong bucket (kèm tên cũ tương ứng để Admin đối chiếu). */
export async function listMedia(env) {
  const files = [];
  let totalBytes = 0;
  let cursor;
  do {
    const page = await env.VIDEO_BUCKET.list({ cursor, limit: 1000 });
    for (const obj of page.objects) {
      files.push(...appNamesForKey(obj.key));
      totalBytes += obj.size || 0;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return { success: true, bucket: getBucketName(env), files, totalBytes };
}

/**
 * Ghi một video vào R2.
 * @param {object} env
 * @param {string} name tên file đích (đã giải mã URL)
 * @param {ReadableStream} body
 * @param {{contentType?: string, contentLength?: number}} [meta]
 */
export async function uploadMedia(env, name, body, { contentType = 'video/mp4', contentLength = 0 } = {}) {
  if (!isValidVideoName(name)) {
    const err = new Error('Tên tệp video không hợp lệ (chỉ chữ, số, dấu gạch, đuôi .mp4/.m4v/.webm).');
    err.status = 400;
    throw err;
  }
  if (contentLength > MAX_UPLOAD_BYTES) {
    const err = new Error('Tệp lớn hơn 100 MB — vui lòng tải trực tiếp lên R2 qua Cloudflare Dashboard hoặc rclone.');
    err.status = 413;
    throw err;
  }
  const obj = await env.VIDEO_BUCKET.put(name, body, {
    httpMetadata: { contentType: /^video\//.test(contentType) ? contentType : 'video/mp4', cacheControl: CACHE_CONTROL }
  });
  return { success: true, filename: name, bucket: getBucketName(env), size: obj?.size ?? null, url: `/media/${encodeURIComponent(name)}` };
}
