/**
 * test/result-sync.test.js — Kết quả tự luyện / video phải lên được /exam_history (giáo viên & vinh danh thấy).
 * Rules: học sinh chỉ ghi được khi bản ghi có uid = auth.uid.
 * Chạy: node test/result-sync.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, dispatchEvent() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], addEventListener() {}, hidden: true };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
globalThis.firebase = { auth: () => ({ currentUser: { uid: 'fb_uid_1', email: 'HocSinh@Gmail.com', getIdToken: async () => 'token' } }) };

const puts = [];
let denyAll = false;
globalThis.fetch = async (url, init = {}) => {
  if (init.method === 'PUT') {
    puts.push({ url: String(url), body: JSON.parse(init.body) });
    return { ok: !denyAll, status: denyAll ? 401 : 200, json: async () => ({}) };
  }
  return { ok: false, status: 401, json: async () => ({ error: 'Permission denied' }) }; // học sinh không đọc được toàn bộ exam_history
};

const { Storage } = await import('../js/storage.js');
const { CloudSync } = await import('../js/cloud-sync.js');
Storage.cloudSync = CloudSync;

// 1. Kết quả của chính học sinh -> gắn uid Firebase, đánh dấu đã đồng bộ
store.set('tinhoc_exam_history', JSON.stringify([
  { id: 'iv_1', title: 'Video bài 1', studentEmail: 'hocsinh@gmail.com', score: 8 },
  { id: 'pr_2', title: 'Tự luyện', studentEmail: 'ban.khac@gmail.com', score: 6 }
]));
assert.equal(await CloudSync.pushExamResultToCloud(Storage.getExamHistory()[0]), true);
assert.equal(puts.at(-1).body.uid, 'fb_uid_1', 'phải gắn uid = auth.uid để qua Security Rules');
assert.ok(puts.at(-1).url.includes('/exam_history/'));
assert.ok(Storage.getExamHistory().find(h => h.id === 'iv_1').cloudSyncedAt, 'đánh dấu đã lên Cloud');
console.log('  ✔ gắn uid Firebase cho kết quả của chính học sinh');

// 2. Bài của người khác trên máy dùng chung -> KHÔNG gán uid của người đang đăng nhập
await CloudSync.pushExamResultToCloud(Storage.getExamHistory()[1]);
assert.equal(puts.at(-1).body.uid, undefined);
console.log('  ✔ không gán nhầm uid cho bài của học sinh khác');

// 3. Máy chủ từ chối -> trả false, không đánh dấu
denyAll = true;
store.set('tinhoc_exam_history', JSON.stringify([{ id: 'iv_3', title: 'Video bài 3', studentEmail: 'hocsinh@gmail.com', score: 9 }]));
assert.equal(await CloudSync.pushExamResultToCloud(Storage.getExamHistory()[0]), false);
assert.equal(Storage.getExamHistory()[0].cloudSyncedAt, undefined);
console.log('  ✔ báo thất bại khi máy chủ từ chối');

// 4. syncHistory khi học sinh không đọc được exam_history -> vẫn đẩy bù bài chưa lên
denyAll = false;
const before = puts.length;
await CloudSync.syncHistory();
assert.equal(puts.length, before + 1, 'đẩy bù bài iv_3');
assert.ok(Storage.getExamHistory()[0].cloudSyncedAt);
console.log('  ✔ đẩy bù kết quả chưa đồng bộ trong syncHistory');

console.log('\n🎉 result-sync.test.js: PASS');
process.exit(0);
