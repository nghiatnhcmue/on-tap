/**
 * test/progress-merge.test.js — Tiến trình học: học lúc mất mạng không bị mất, máy dùng chung không trộn dữ liệu.
 * Chạy: node test/progress-merge.test.js
 */
import assert from 'node:assert/strict';
import { mergeProgress } from '../js/core/progress-merge.js';

// ---------- 1. Hàm gộp ----------
{
  const local = {
    practiceStats: { total: 30, correct: 20, wrong: 10 },
    bookmarks: [{ id: 'b1', savedAt: '2026-12-02' }],
    wrongQuestions: [{ id: 'w1', wrongCount: 1, lastWrongAt: '2026-12-01' }, { id: 'w3', wrongCount: 1, lastWrongAt: '2026-12-09' }],
    masteredQuestions: { m1: { masteredAt: '2026-12-01' } },
    studyStreak: { streak: 5, lastDate: '2026-12-10', todayCount: 2 },
    userNotes: { n1: 'của máy' },
    videoProgress: { 'a.mp4': { attempts: 2, highestScore: 7, completed: false, lastAttemptDate: '2026-12-01' } }
  };
  const remote = {
    practiceStats: { total: 12, correct: 6, wrong: 6 },
    bookmarks: [{ id: 'b2', savedAt: '2026-12-03' }],
    wrongQuestions: [{ id: 'w1', wrongCount: 4, lastWrongAt: '2026-11-01' }, { id: 'm1', wrongCount: 1, lastWrongAt: '2026-11-01' }],
    masteredQuestions: { m2: { masteredAt: '2026-12-01' }, w3: { masteredAt: '2026-12-01' } },
    studyStreak: { streak: 9, lastDate: '2026-12-01', todayCount: 9 },
    userNotes: { n2: 'của Cloud' },
    videoProgress: { 'a.mp4': { attempts: 1, highestScore: 9, completed: true, lastAttemptDate: '2026-11-01' }, 'b.mp4': { attempts: 1 } }
  };
  const m = mergeProgress(local, remote);
  assert.equal(m.practiceStats.total, 30);
  assert.deepEqual(m.bookmarks.map(b => b.id), ['b2', 'b1']);
  assert.deepEqual(m.wrongQuestions.map(w => w.id), ['w3', 'w1'], 'm1 đã thành thạo sau lần sai nên rời danh sách sai');
  assert.equal(m.wrongQuestions[1].wrongCount, 4);
  assert.deepEqual(Object.keys(m.masteredQuestions).sort(), ['m1', 'm2'], 'w3 sai lại sau khi thành thạo');
  assert.equal(m.studyStreak.streak, 5, 'chuỗi ngày theo bản có ngày học gần nhất');
  assert.deepEqual(m.userNotes, { n1: 'của máy', n2: 'của Cloud' });
  assert.equal(m.videoProgress['a.mp4'].highestScore, 9);
  assert.equal(m.videoProgress['a.mp4'].completed, true);
  assert.ok(m.videoProgress['b.mp4']);
  assert.deepEqual(mergeProgress(null, null).bookmarks, []);
  console.log('  ✔ gộp hai bản, giữ phần mới của cả hai');
}

// ---------- 2. Đồng bộ thật qua CloudSync ----------
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, dispatchEvent() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, hidden: true };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
let fbUser = null;
globalThis.firebase = { auth: () => ({ currentUser: fbUser }) };
const login = (uid) => {
  fbUser = { uid, email: `${uid}@gmail.com`, getIdToken: async () => 't' };
  store.set('tinhoc_user', JSON.stringify({ uid, email: `${uid}@gmail.com`, role: 'student' }));
};

const cloud = {};        // uid -> snapshot
let online = true;
globalThis.fetch = async (url, init = {}) => {
  if (!online) throw new Error('offline');
  const uid = String(url).match(/user_progress\/([^.?]+)/)?.[1];
  if (!uid) return { ok: false, status: 401, json: async () => ({}) };
  if (init.method === 'PUT') { cloud[uid] = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({}) }; }
  return { ok: true, status: 200, json: async () => structuredClone(cloud[uid] ?? null) };
};
const { Storage } = await import('../js/storage.js');
const { CloudSync } = await import('../js/cloud-sync.js');
Storage.cloudSync = CloudSync;
const settle = () => new Promise(r => setTimeout(r, 30));
const q = (id) => ({ id, grade: '12', topic: 'A', lesson: 'B', level: '1', question: 'Q', options: ['1', '2', '3', '4'], answer: 'A' });

login('an');
cloud.an = { practiceStats: { total: 5, correct: 5, wrong: 0 }, bookmarks: [q('cu')] };
await CloudSync.syncUserProgress();
assert.equal(Storage.getBookmarks().length, 1);

online = false;
Storage.toggleBookmark(q('moi'));
Storage.recordMasteredQuestion?.('da_thuoc', '12', 'A', 'B');
await settle();
online = true;
await CloudSync.syncUserProgress();
assert.deepEqual(Storage.getBookmarks().map(b => b.id).sort(), ['cu', 'moi'], 'câu lưu lúc mất mạng phải còn');
assert.deepEqual(cloud.an.bookmarks.map(b => b.id).sort(), ['cu', 'moi'], 'và phải lên Cloud');
if (Storage.recordMasteredQuestion) assert.ok(cloud.an.masteredQuestions?.da_thuoc, 'câu đã thành thạo được đồng bộ');
assert.equal(Storage.getProgressSyncState().dirtyAt, 0);
console.log('  ✔ học lúc mất mạng: có mạng lại thì gộp và đẩy lên');

// Máy khác bỏ lưu một câu: máy này không có thay đổi chờ đẩy nên nhận đúng bản Cloud, không dựng lại
cloud.an.bookmarks = cloud.an.bookmarks.filter(b => b.id !== 'cu');
await CloudSync.syncUserProgress();
assert.deepEqual(Storage.getBookmarks().map(b => b.id), ['moi']);
console.log('  ✔ mục đã xóa ở máy khác không sống lại');

// Máy phòng lab: em khác đăng nhập thì không thấy và không nhận tiến trình của em trước
login('binh');
await CloudSync.syncUserProgress();
assert.deepEqual(Storage.getBookmarks(), []);
assert.equal(cloud.binh?.bookmarks?.length || 0, 0, 'không đẩy dữ liệu của An lên tài khoản Bình');
Storage.toggleBookmark(q('cua_binh'));
await settle();
assert.deepEqual(cloud.binh.bookmarks.map(b => b.id), ['cua_binh']);
assert.deepEqual(cloud.an.bookmarks.map(b => b.id), ['moi']);
console.log('  ✔ máy dùng chung không trộn tiến trình của hai em');

console.log('\n🎉 progress-merge.test.js: PASS');
process.exit(0);
