/**
 * test/media-worker.test.js — Kiểm thử phát video từ R2 qua Worker (worker/media.js + route /media/).
 * Chạy: node test/media-worker.test.js
 */
import assert from 'node:assert/strict';
import { createMockBucket } from './helpers/mock-r2.js';
import { serveMedia, listMedia, uploadMedia, candidateKeys, isValidVideoName } from '../worker/media.js';
import worker from '../worker/index.js';

const DATA = new Uint8Array(1000).map((_, i) => i % 256);
const bucket = createMockBucket({ files: { 'TIN10-BAI1.mp4': DATA, 'Bai01.mp4': DATA.slice(0, 500) } });
const env = { VIDEO_BUCKET: bucket, VIDEO_BUCKET_NAME: 'video-on-tap' };
const req = (path, headers = {}, method = 'GET') => new Request(`https://on-tap.example${path}`, { method, headers });
const bytes = async (res) => new Uint8Array(await res.arrayBuffer());

// 1. Toàn bộ tệp
let res = await serveMedia(req('/media/TIN10-BAI1.mp4'), env, 'TIN10-BAI1.mp4');
assert.equal(res.status, 200);
assert.equal(res.headers.get('Content-Length'), '1000');
assert.equal(res.headers.get('Accept-Ranges'), 'bytes');
assert.equal(res.headers.get('Content-Type'), 'video/mp4');
assert.ok(res.headers.get('ETag'));
assert.deepEqual(await bytes(res), DATA);
console.log('  ✔ GET toàn bộ tệp: 200 + Content-Length + ETag');

// 2. Range (tua video)
res = await serveMedia(req('/media/x', { Range: 'bytes=100-199' }), env, 'TIN10-BAI1.mp4');
assert.equal(res.status, 206);
assert.equal(res.headers.get('Content-Range'), 'bytes 100-199/1000');
assert.equal(res.headers.get('Content-Length'), '100');
assert.deepEqual(await bytes(res), DATA.slice(100, 200));
res = await serveMedia(req('/media/x', { Range: 'bytes=900-' }), env, 'TIN10-BAI1.mp4');
assert.equal(res.status, 206);
assert.equal(res.headers.get('Content-Range'), 'bytes 900-999/1000');
res = await serveMedia(req('/media/x', { Range: 'bytes=-50' }), env, 'TIN10-BAI1.mp4');
assert.equal(res.headers.get('Content-Range'), 'bytes 950-999/1000');
assert.deepEqual(await bytes(res), DATA.slice(950));
res = await serveMedia(req('/media/x', { Range: 'bytes=5000-' }), env, 'TIN10-BAI1.mp4');
assert.equal(res.status, 416);
assert.equal(res.headers.get('Content-Range'), 'bytes */1000');
console.log('  ✔ Range: 206 đúng Content-Range (đoạn, mở, suffix), 416 khi vượt kích thước');

// 2b. R2 lỗi tạm thời với Range hợp lệ -> 503 (thử lại được), KHÔNG phải 416
{
  const flaky = { ...bucket, head: bucket.head.bind(bucket), get: async () => { throw new Error('R2 internal error'); } };
  const r = await serveMedia(req('/media/x', { Range: 'bytes=100-199' }), { ...env, VIDEO_BUCKET: flaky }, 'TIN10-BAI1.mp4');
  assert.equal(r.status, 503);
  assert.equal(r.headers.get('Retry-After'), '2');
  console.log('  ✔ lỗi tạm thời của R2 trả 503 + Retry-After (không còn 416 làm dừng video)');
}

// 3. Cache có điều kiện
const etag = (await serveMedia(req('/media/x'), env, 'TIN10-BAI1.mp4')).headers.get('ETag');
res = await serveMedia(req('/media/x', { 'If-None-Match': etag }), env, 'TIN10-BAI1.mp4');
assert.equal(res.status, 304);
console.log('  ✔ If-None-Match -> 304');

// 4. HEAD
res = await serveMedia(req('/media/x', {}, 'HEAD'), env, 'TIN10-BAI1.mp4');
assert.equal(res.status, 200);
assert.equal(res.headers.get('Content-Length'), '1000');
assert.equal(res.body, null);
console.log('  ✔ HEAD');

// 5. Tên cũ Khối 12: K12Bai01.mp4 -> Bai01.mp4 trong kho
assert.deepEqual(candidateKeys('K12Bai01.mp4'), ['K12Bai01.mp4', 'Bai01.mp4']);
res = await serveMedia(req('/media/K12Bai01.mp4'), env, 'K12Bai01.mp4');
assert.equal(res.status, 200);
assert.equal(res.headers.get('Content-Length'), '500');
console.log('  ✔ K12BaiNN.mp4 phát từ khóa BaiNN.mp4');

// 6. Không tồn tại / tên độc hại / phương thức sai / chưa gắn bucket
assert.equal((await serveMedia(req('/media/x'), env, 'KhongCo.mp4')).status, 404);
for (const bad of ['..%2Fsecret.mp4', 'a/b.mp4', '.hidden.mp4', 'video.exe', '%E0%A4%A']) {
  assert.equal((await serveMedia(req('/media/x'), env, bad)).status, 400, bad);
}
assert.equal(isValidVideoName('K12Bai01.mp4'), true);
assert.equal((await serveMedia(req('/media/x', {}, 'DELETE'), env, 'TIN10-BAI1.mp4')).status, 405);
assert.equal((await serveMedia(req('/media/x'), {}, 'TIN10-BAI1.mp4')).status, 503);
console.log('  ✔ 404 / 400 (đường dẫn độc hại) / 405 / 503');

// 6b. Dự phòng tạm thời sang kho cũ khi R2 chưa có video
const envFb = { ...env, LEGACY_VIDEO_FALLBACK_URL: 'https://archive.org/cors/tinhoc-hub-thpt/' };
res = await serveMedia(req('/media/x'), envFb, 'TIN11-BAI9.mp4');
assert.equal(res.status, 302);
assert.equal(res.headers.get('Location'), 'https://archive.org/cors/tinhoc-hub-thpt/TIN11-BAI9.mp4');
assert.equal(res.headers.get('Cache-Control'), 'no-store', 'không cache để tự chuyển về R2 khi đã tải lên');
assert.equal((await serveMedia(req('/media/x'), envFb, 'TIN10-BAI1.mp4')).status, 200, 'có trên R2 thì vẫn phát từ R2');
assert.equal((await serveMedia(req('/media/x'), envFb, '..%2Fx.mp4')).status, 400, 'tên độc hại không được chuyển hướng');
assert.equal((await serveMedia(req('/media/x'), { ...env, LEGACY_VIDEO_FALLBACK_URL: 'http://insecure/' }, 'KhongCo.mp4')).status, 404);
console.log('  ✔ Dự phòng 302 sang kho cũ (chỉ khi bật biến, chỉ https, không cache)');

// 7. Liệt kê kèm tên cũ để Admin đối chiếu
const list = await listMedia(env);
assert.ok(list.files.includes('Bai01.mp4') && list.files.includes('K12Bai01.mp4') && list.files.includes('TIN10-BAI1.mp4'));
assert.equal(list.totalBytes, 1500);
console.log('  ✔ listMedia gồm cả tên cũ K12BaiNN');

// 8. Tải lên
const up = await uploadMedia(env, 'TIN11-BAI2.mp4', new Blob([DATA]).stream(), { contentType: 'video/mp4', contentLength: 1000 });
assert.equal(up.url, '/media/TIN11-BAI2.mp4');
assert.equal((await serveMedia(req('/media/x'), env, 'TIN11-BAI2.mp4')).status, 200);
await assert.rejects(uploadMedia(env, '../x.mp4', null), /không hợp lệ/);
await assert.rejects(uploadMedia(env, 'big.mp4', null, { contentLength: 200 * 1024 * 1024 }), /100 MB/);
console.log('  ✔ uploadMedia + chặn tên sai / tệp > 100 MB');

// 9. Định tuyến thật của Worker
res = await worker.fetch(req('/media/TIN10-BAI1.mp4', { Range: 'bytes=0-9' }), env, {});
assert.equal(res.status, 206);
res = await worker.fetch(req('/api/media/files'), env, {});
assert.equal(res.status, 401, 'API kho video yêu cầu đăng nhập');
res = await worker.fetch(new Request('https://on-tap.example/api/media/upload/a.mp4', { method: 'PUT', body: 'x' }), env, {});
assert.equal(res.status, 401, 'tải lên yêu cầu đăng nhập');
res = await worker.fetch(req('/api/archive/status'), env, {});
assert.equal(res.status, 404, 'endpoint Archive.org cũ đã gỡ');
console.log('  ✔ Worker: /media/ công khai, /api/media/* cần token, /api/archive/* đã gỡ');

console.log('\n🎉 media-worker.test.js: tất cả test PASS');
