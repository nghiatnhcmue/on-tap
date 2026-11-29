/**
 * test/sync-fixes.test.js — Đồng bộ Cloud (sửa 29/11/2026):
 *  - SSE live video phải kèm ?auth=<idToken>
 *  - /user_progress và /role_requests dùng uid Firebase (Rules: $uid === auth.uid)
 *  - phòng thi / kết quả đã xóa không "sống lại"; sửa điểm lan sang máy khác
 * Chạy: node test/sync-fixes.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, dispatchEvent() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, hidden: true, body: { appendChild() {} }, createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {}, appendChild() {}, remove() {} }) };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };

let fbUser = { uid: 'FB_UID_9', email: 'gv.a@gmail.com', getIdToken: async () => 'tok123' };
globalThis.firebase = { auth: () => ({ currentUser: fbUser }) };

const requests = [];
let remote = {}; // path -> data trả về cho GET
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const method = init.method || 'GET';
  requests.push({ method, url: u, body: init.body ? JSON.parse(init.body) : undefined });
  if (method !== 'GET') return { ok: true, status: 200, json: async () => ({}) };
  const path = decodeURIComponent(new URL(u).pathname).replace(/^\//, '').replace(/\.json$/, '');
  if (!(path in remote)) return { ok: false, status: 401, json: async () => ({ error: 'Permission denied' }) };
  return { ok: true, status: 200, json: async () => remote[path] };
};

const { dbStreamUrl } = await import('../js/core/db.js');
const { Storage } = await import('../js/storage.js');
const { CloudSync } = await import('../js/cloud-sync.js');
Storage.cloudSync = CloudSync;

// 1. SSE kèm token
{
  const url = await dbStreamUrl('live_video_rooms/R1');
  assert.ok(url.endsWith('/live_video_rooms/R1.json?auth=tok123'), url);
  const saved = fbUser;
  fbUser = null;
  assert.ok(!(await dbStreamUrl('live_video_rooms/R1')).includes('auth='));
  fbUser = saved;
  console.log('  ✔ SSE live video gửi kèm ?auth=<idToken>');
}

// 2. user_progress dùng uid Firebase, không dùng email
{
  store.set('tinhoc_user', JSON.stringify({ uid: 'google_123', email: 'gv.a@gmail.com' }));
  assert.equal(CloudSync.getUserProgressKey(), 'FB_UID_9');
  assert.equal(CloudSync.getUserProgressKey({ email: 'ban.khac@gmail.com' }), null, 'máy dùng chung: không ghi tiến trình người khác');
  const saved = fbUser;
  fbUser = null;
  assert.equal(CloudSync.getUserProgressKey(), null, 'không có phiên Firebase -> bỏ qua');
  fbUser = saved;
  console.log('  ✔ /user_progress/<uid Firebase>');
}

// 3. Yêu cầu cấp quyền ghi vào role_requests/<uid Firebase>
{
  const { Auth } = await import('../js/auth.js');
  Auth.currentUser = { uid: 'google_123', email: 'gv.a@gmail.com', fullName: 'GV A' };
  const before = requests.length;
  const res = await Auth.requestRoleUpgrade({ requestedRole: 'teacher', school: 'THPT X', reason: 'dạy Tin' });
  assert.equal(res.success, true);
  const put = requests.slice(before).find(r => r.method === 'PUT');
  assert.ok(put.url.includes('/role_requests/FB_UID_9.json'), put.url);
  assert.equal(put.body.firebaseUid, 'FB_UID_9');
  console.log('  ✔ role_requests/<uid Firebase> (trước đây google_<sub> -> Admin duyệt không có tác dụng)');
}

// 4. Phòng thi: phòng đã xóa ở máy khác không sống lại; phòng offline của mình được đẩy lên
{
  store.set('tinhoc_exam_rooms', JSON.stringify([
    { id: 'OLD1', title: 'Phòng GV khác (đã lên Cloud)', createdBy: 'gv.b@gmail.com', cloudSyncedAt: 1 },
    { id: 'OLD2', title: 'Phòng GV khác (chưa thấy trên Cloud)', createdBy: 'gv.b@gmail.com' },
    { id: 'MINE1', title: 'Phòng của tôi tạo lúc offline', createdBy: 'gv.a@gmail.com' },
    { id: 'MINE2', title: 'Phòng của tôi đã bị Admin xóa', createdBy: 'gv.a@gmail.com', cloudSyncedAt: 1 }
  ]));
  remote = { exam_rooms: { NEW1: { id: 'NEW1', title: 'Phòng mới trên Cloud', updatedAt: '2026-11-29T00:00:00Z' }, DEL1: { id: 'DEL1', isDeleted: true } } };
  const before = requests.length;
  await CloudSync.syncRooms();
  await new Promise(r => setTimeout(r, 10));
  const ids = Storage.getExamRooms().map(r => r.id).sort();
  assert.deepEqual(ids, ['MINE1', 'NEW1']);
  const pushed = requests.slice(before).filter(r => r.method === 'PUT').map(r => r.url);
  assert.equal(pushed.length, 1);
  assert.ok(pushed[0].includes('/exam_rooms/MINE1.json'));
  assert.ok(Storage.getExamRooms().find(r => r.id === 'MINE1').cloudSyncedAt, 'đánh dấu đã lên Cloud');
  console.log('  ✔ phòng thi đã xóa không sống lại, phòng offline của mình được đẩy lên');
}

// 5. Không còn phòng mẫu TIN12-HK1 mật khẩu "123"
{
  store.delete('tinhoc_exam_rooms');
  assert.deepEqual(Storage.getExamRooms(), []);
  console.log('  ✔ máy mới không tự tạo phòng mẫu mật khẩu "123"');
}

// 6. Kết quả thi: bản đã từng đồng bộ không bị đẩy lại; sửa điểm trên máy khác được cập nhật
{
  store.set('tinhoc_exam_history', JSON.stringify([
    { id: 'h1', score: 5, updatedAt: '2026-11-28T00:00:00Z', cloudSyncedAt: 1 },
    { id: 'h2', score: 7, cloudSyncedAt: 1 },
    { id: 'h3', score: 9, studentEmail: 'x@gmail.com' }
  ]));
  remote = { exam_history: { h1: { id: 'h1', score: 8, updatedAt: '2026-11-29T00:00:00Z' } } };
  const before = requests.length;
  await CloudSync.syncHistory();
  await new Promise(r => setTimeout(r, 10));
  const hist = Storage.getExamHistory();
  assert.equal(hist.find(h => h.id === 'h1').score, 8, 'điểm sửa ở máy khác được cập nhật');
  const pushed = requests.slice(before).filter(r => r.method === 'PUT').map(r => r.url);
  assert.ok(!pushed.some(u => u.includes('/exam_history/h2')), 'bài đã xóa trên Cloud không bị đẩy lại');
  assert.ok(pushed.some(u => u.includes('/exam_history/h3')), 'bài chưa từng đồng bộ được đẩy lên');
  console.log('  ✔ kết quả đã xóa không sống lại; sửa điểm lan sang máy khác');
}

console.log('\n🎉 sync-fixes.test.js: PASS');
process.exit(0);
