/**
 * test/arena3d-host.test.js — Phần nối Đấu trường 3D với app: lưu, đồng bộ, đóng/mở.
 * Chạy: node test/arena3d-host.test.js
 */
import assert from 'node:assert/strict';
import { mergeArena3D } from '../js/core/arena3d-progress.js';

// ---------- 1. Gộp kỷ lục hai máy ----------
{
  const here = { hero: 'kai', level: 11, rounds: 20, off: [], wins: 3, losses: 9, bestCombo: 4, cleared: { 11: 2 }, pairsTime: { '11:20': 150 }, journey: { 11: [2, 3] }, bossWins: { 12: 1 } };
  const cloud = { hero: 'agnes', level: 10, wins: 5, bestCombo: 2, cleared: { 10: 1, 11: 1 }, pairsTime: { '11:20': 141, '10:10': 90 }, journey: { 10: [1], 11: { 0: 3, 2: 1 } }, bossWins: { 12: 4 } };
  const m = mergeArena3D(here, cloud);
  assert.deepEqual([m.hero, m.level, m.rounds], ['kai', 11, 20], 'lựa chọn theo máy đang dùng');
  assert.deepEqual(m.off, []);
  assert.deepEqual([m.wins, m.losses, m.bestCombo], [5, 9, 4]);
  assert.deepEqual(m.cleared, { 10: 1, 11: 2 });
  assert.deepEqual(m.pairsTime, { '11:20': 141, '10:10': 90 }, 'thời gian: giữ lần nhanh hơn');
  assert.deepEqual(m.journey[10], [1]);
  assert.deepEqual(m.bossWins, { 12: 4 });
  assert.deepEqual(m.journey[11].slice(0, 2), [3, 3]);
  assert.deepEqual(mergeArena3D({}, cloud), cloud);
  assert.deepEqual(mergeArena3D(here, null), here);
  assert.deepEqual(mergeArena3D(null, undefined), {});
  console.log('  ✔ gộp kỷ lục hai máy, không mất sao và tầng tháp');
}

// ---------- 2. Cầu nối ----------
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const listeners = {};
let backs = 0;
const el = () => ({ style: {}, setAttribute() {}, remove() { this.removed = true; }, getContext: () => ({ getExtension: () => null }), focus() {}, appendChild() {} });
globalThis.window = {
  location: { origin: 'https://example.test', pathname: '/' }, dispatchEvent() {},
  addEventListener(type, fn) { (listeners[type] ||= []).push(fn); }, removeEventListener() {}
};
globalThis.history = { pushState() {}, back() { backs++; } };
globalThis.document = {
  getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, removeEventListener() {}, hidden: false,
  createElement: el, body: el(), documentElement: { style: {} }, head: el()
};
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
let fbUser = null;
globalThis.firebase = { auth: () => ({ currentUser: fbUser }) };
const login = (uid) => {
  fbUser = { uid, email: `${uid}@gmail.com`, getIdToken: async () => 't' };
  store.set('tinhoc_user', JSON.stringify({ uid, email: `${uid}@gmail.com`, role: 'student', grade: '11' }));
};
const cloud = {};
const puts = [];
globalThis.fetch = async (url, init = {}) => {
  const path = String(url).match(/firebasedatabase\.app\/([^?]+)\.json/)?.[1] || String(url);
  if (init.method && init.method !== 'GET') puts.push(path);
  const uid = path.match(/^user_progress\/(.+)/)?.[1];
  if (!uid) return { ok: false, status: 401, json: async () => ({}) };
  if (init.method === 'PUT') cloud[uid] = JSON.parse(init.body);
  return { ok: true, status: 200, json: async () => structuredClone(cloud[uid] ?? null) };
};
const { Storage } = await import('../js/storage.js');
const { CloudSync } = await import('../js/cloud-sync.js');
const { createArena3DHost, onceOnly } = await import('../js/arena/arena3d.js');
window.CloudSync = CloudSync;   // như trong app: mọi module dùng chung một CloudSync
const wait = (ms = 30) => new Promise(r => setTimeout(r, ms));
const q = (n) => ({ id: `q_11_${n}`, grade: '11', topic: 'A', lesson: 'Bài 1', level: '2', question: 'Q', options: ['1', '2', '3', '4'], answer: 'A' });

login('an');
await CloudSync.syncUserProgress();
puts.length = 0;
{
  const { host, flush } = createArena3DHost({ pushDelay: 120, loadGradeFn: async g => [g] });
  assert.equal(host.grade, 11, 'mở đúng khối của học sinh');
  assert.deepEqual(await host.loadGrade(11), ['11']);
  assert.ok(host.assets.endsWith('/assets/arena3d/'));
  for (let n = 1; n <= 10; n++) host.record(n % 3 !== 0, q(n));
  host.record(true, null);
  host.saveProgress({ hero: 'kai', wins: 1, journey: { 11: [2] } });
  await wait();
  assert.equal(puts.length, 0, 'đang chơi thì chưa đẩy');
  assert.equal(Storage.getPracticeStats().total, 11, 'nhưng trên máy đã lưu ngay');
  assert.ok(Storage.getProgressSyncState().dirtyAt > 0, 'và đã đánh dấu chờ đẩy');
  assert.deepEqual(host.wrongIds().sort(), ['q_11_3', 'q_11_6', 'q_11_9']);
  await wait(200);
  assert.deepEqual(puts, ['user_progress/an'], '11 câu trả lời chỉ đẩy một lần, không ghi nơi khác (Sổ điểm, bảng vinh danh)');
  assert.deepEqual(cloud.an.arena3d.journey, { 11: [2] });
  assert.equal(Object.keys(cloud.an.masteredQuestions).length, 7);

  host.record(true, q(3));
  flush();
  await wait();
  assert.equal(puts.length, 2, 'thoát thì đẩy ngay phần còn lại');
  flush();
  await wait();
  assert.equal(puts.length, 2, 'không còn gì thì không đẩy');
  assert.equal(Storage.getExamHistory().length, 0, 'không ghi lịch sử thi');
  console.log('  ✔ trả lời nhanh: lưu ngay trên máy, gộp thành một lần đẩy');
}

// Phần Ôn tập: một câu trả lời cũng chỉ đẩy một lần
puts.length = 0;
Storage.recordPracticeResult(true, q(20));
Storage.recordPracticeResult(false, q(20));
await wait();
assert.equal(puts.length, 2);
console.log('  ✔ Ôn tập: mỗi câu đẩy một lần');

// Máy dùng chung
login('binh');
await CloudSync.syncUserProgress();
assert.deepEqual(Storage.getArena3D(), {}, 'em sau không thấy kỷ lục của em trước');
Storage.saveArena3D({ hero: 'agnes', wins: 2 });
await CloudSync.syncUserProgress();
assert.equal(cloud.binh.arena3d.wins, 2);
assert.equal(cloud.an.arena3d.hero, 'kai');
console.log('  ✔ máy dùng chung không trộn tiến trình');

// Chơi ở máy khác rồi quay lại
cloud.binh.arena3d = { hero: 'agnes', wins: 6, journey: { 10: [3] } };
Storage.saveArena3D({ hero: 'agnes', wins: 3, journey: { 10: [1, 2] } });
await CloudSync.syncUserProgress();
assert.deepEqual(Storage.getArena3D().journey, { 10: [3, 2] });
assert.equal(cloud.binh.arena3d.wins, 6);
console.log('  ✔ chơi ở hai máy: gộp sao và số trận');

// ---------- 3. Thoát ----------
{
  const exit = onceOnly(() => history.back());
  exit(); exit(); exit();
  assert.equal(backs, 1, 'bấm thoát nhiều lần chỉ lùi một bước, không rời trang web');
  console.log('  ✔ bấm thoát nhiều lần không rời trang web');
}

// ---------- 4. Có bản mới khi đang chơi ----------
{
  const { VersionGuard } = await import('../js/core/version-guard.js');
  const reloads = [];
  VersionGuard.performReload = b => reloads.push(b);
  VersionGuard.showUpdateOverlay = () => {};
  const plain = document.getElementById;
  document.getElementById = id => (id === 'arena3d' ? {} : null);
  assert.equal(await VersionGuard.handleOutdatedBuild('20991231_999'), false);
  assert.equal(reloads.length, 0, 'không tải lại giữa trận');
  document.getElementById = plain;
  assert.equal(await VersionGuard.handleOutdatedBuild('20991231_999'), true);
  assert.deepEqual(reloads, ['20991231_999'], 'đóng đấu trường rồi thì tải lại');
  console.log('  ✔ có bản mới: chờ chơi xong mới tải lại');
}

console.log('\n🎉 arena3d-host.test.js: PASS');
process.exit(0);
