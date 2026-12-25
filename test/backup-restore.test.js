/**
 * test/backup-restore.test.js — Xóa điểm thi thật trên Cloud, sao lưu và phục hồi.
 * Chạy: node test/backup-restore.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, dispatchEvent() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, hidden: true };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
globalThis.firebase = { auth: () => ({ currentUser: { uid: 'ad1', email: 'ad1@gmail.com', getIdToken: async () => 't' } }) };
const loginAs = (role) => {
  store.set('tinhoc_user', JSON.stringify({ uid: 'ad1', email: 'ad1@gmail.com', role }));
  window.Auth = { isAdmin: () => role === 'admin', isTeacher: () => role !== 'student' };
};

// ---------- Cloud giả: cây JSON, PATCH nhiều đường dẫn là "được cả hoặc không gì cả" như Firebase ----------
let cloud = {};
let online = true;
let reject = () => false;           // (path, value) => true thì máy chủ từ chối
let writes = 0;
const node = (path) => path.split('/').reduce((n, k) => (n == null ? n : n[k]), cloud);
const put = (path, value) => {
  const keys = path.split('/');
  const last = keys.pop();
  const parent = keys.reduce((n, k) => (n[k] ??= {}), cloud);
  if (value === null) delete parent[last]; else parent[last] = value;
};
globalThis.fetch = async (url, init = {}) => {
  if (!online) throw new TypeError('offline');
  const path = decodeURIComponent(String(url).match(/firebasedatabase\.app\/([^?]*)\.json/)?.[1] ?? '');
  const reply = (ok, body) => ({ ok, status: ok ? 200 : 401, headers: { get: () => null }, json: async () => structuredClone(body ?? null) });
  const method = init.method || 'GET';
  if (method === 'GET') return reply(true, node(path));
  writes++;
  const body = init.body ? JSON.parse(init.body) : null;
  const changes = method === 'PATCH' ? Object.entries(body).map(([k, v]) => [`${path}/${k}`, v]) : [[path, method === 'DELETE' ? null : body]];
  if (changes.some(([p, v]) => reject(p, v))) return reply(false, { error: 'Permission denied' });
  changes.forEach(([p, v]) => put(p, v));
  return reply(true, body);
};

const { Storage } = await import('../js/storage.js');
const { CloudSync } = await import('../js/cloud-sync.js');
Storage.cloudSync = CloudSync;
window.CloudSync = CloudSync;
const settle = () => new Promise(r => setTimeout(r, 40));
const result = (id, over = {}) => ({ id, uid: `hs_${id}`, title: 'Đề', date: '2026-12-01T00:00:00Z', score: 7, grade: '12', studentName: 'Em ' + id, status: 'completed', ...over });
const alive = () => Object.values(cloud.exam_history || {}).filter(r => !r.isDeleted).map(r => r.id).sort();
const local = () => Storage.getExamHistory().map(r => r.id).sort();
const fresh = async (history) => { store.delete('tinhoc_exam_history'); cloud.exam_history = history; await CloudSync.syncHistory(); };
const many = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`e${i}`, result(`e${i}`)]));

loginAs('admin');

// ---------- 1. Đồng bộ báo đúng thành công / thất bại ----------
{
  cloud.exam_history = { a: result('a') };
  assert.equal(await CloudSync.syncHistory(), true);
  online = false;
  assert.equal(await CloudSync.syncHistory(), false, 'mất mạng phải báo thất bại để không xóa khi chưa có bản đầy đủ');
  online = true;
  console.log('  ✔ syncHistory báo đúng là đã đọc đủ Cloud hay chưa');
}

// ---------- 2. Xóa toàn bộ rồi đồng bộ: điểm không quay lại ----------
{
  await fresh(many(450));
  assert.equal(local().length, 450);
  writes = 0;
  const res = await Storage.deleteExamResultsBulk(() => true);
  assert.deepEqual([res.success, res.count, res.failed], [true, 450, 0]);
  assert.ok(writes <= 3, `ghi theo lô (${writes} lượt)`);
  assert.deepEqual(alive(), []);
  await CloudSync.syncHistory();
  assert.deepEqual(local(), [], 'đồng bộ lại vẫn sạch');
  const marker = cloud.exam_history.e1;
  assert.deepEqual([marker.isDeleted, marker.id, marker.studentName], [true, 'e1', undefined], 'dấu xóa không giữ thông tin học sinh');
  assert.ok(marker.deletedAt);
  console.log('  ✔ xóa hàng loạt: xóa thật trên Cloud, đồng bộ lại không sống lại');
}

// ---------- 3. Máy chủ từ chối một phần / tất cả, mất mạng ----------
{
  await fresh(many(30));
  reject = (p) => /\/(e3|e17)$/.test(p);
  let res = await Storage.deleteExamResultsBulk(() => true);
  assert.deepEqual([res.success, res.count, res.failed], [false, 28, 2]);
  assert.match(res.message, /28.*2 bài/s);
  assert.deepEqual(local(), ['e17', 'e3'], 'bài chưa xóa được vẫn còn trên máy');

  await fresh(many(300));
  reject = () => true;
  writes = 0;
  res = await Storage.deleteExamResultsBulk(() => true);
  assert.deepEqual([res.success, res.count, res.failed], [false, 0, 300]);
  assert.equal(local().length, 300);
  assert.ok(writes < 30, `không có quyền thì dừng sớm (${writes} lượt)`);

  reject = () => false;
  online = false;
  res = await Storage.deleteExamResultsBulk(['e1']);
  assert.deepEqual([res.success, res.failed], [false, 1]);
  assert.equal(local().length, 300, 'mất mạng thì không xóa gì');
  online = true;

  loginAs('student');
  res = await Storage.deleteExamResultsBulk(() => true);
  assert.equal(res.success, false);
  assert.equal(alive().length, 300);
  loginAs('admin');
  console.log('  ✔ bị từ chối hoặc mất mạng: báo đúng số bài, không xóa nhầm trên máy');
}

// ---------- 4. Xóa một bài ----------
{
  await fresh({ a: result('a') });
  reject = () => true;
  assert.equal(await CloudSync.deleteExamResultFromCloud(result('a')), false, 'bị từ chối phải báo');
  reject = () => false;
  assert.equal(await CloudSync.deleteExamResultFromCloud(result('a')), true);
  assert.deepEqual(alive(), []);
  console.log('  ✔ xóa một bài: biết máy chủ có nhận hay không');
}

// ---------- 5. Sao lưu -> xóa -> đồng bộ -> phục hồi -> đồng bộ ----------
const custom = (id, text) => ({ id, grade: '12', topic: 'A', lesson: 'B', level: '1', question: text, options: ['1', '2', '3', '4'], answer: 'A' });
{
  store.clear();
  cloud = { exam_history: { a: result('a', { updatedAt: '2026-12-02T00:00:00Z' }), b: result('b'), c: result('c', { updatedAt: '2026-12-02T00:00:00Z' }) } };
  loginAs('admin');
  await CloudSync.syncHistory();
  await CloudSync.syncUserProgress();
  Storage.saveQuestion(custom('custom_12_x', 'Câu tự soạn'));
  Storage.saveQuestion(custom('q_12_1', 'Câu gốc đã sửa'));
  Storage.saveExamRoom({ id: 'P1', title: 'Phòng 1', status: 'open' });
  Storage.toggleBookmark(custom('q_12_9', 'Câu đã lưu'));
  Storage.recordPracticeResult(false, custom('q_12_8', 'Câu sai'));
  Storage.saveQuestionNote('q_12_9', 'ghi chú');
  Storage.saveArena3D({ hero: 'kai', wins: 4 });
  await settle();
  const file = Storage.exportBackup();

  // Sau đó mọi thứ bị xóa, trừ bài c được chấm lại
  await Storage.deleteExamResultsBulk(['a', 'b']);
  cloud.exam_history.c = result('c', { score: 9, updatedAt: '2026-12-20T00:00:00Z' });
  Storage.resetQuestionsToDefault();
  Storage.deleteExamRoom('P1');
  Storage.removeBookmark('q_12_9');
  Storage.clearWrongQuestions();
  Storage.saveQuestion(custom('custom_12_moi', 'Câu soạn sau khi sao lưu'));
  await settle();
  await CloudSync.syncCustomQuestions();
  await CloudSync.syncUserProgress();
  assert.deepEqual(alive(), ['c']);

  online = false;
  const before = JSON.stringify([...store]);
  let res = await Storage.importBackup(file);
  assert.equal(res.success, false, 'mất mạng thì không phục hồi nửa vời');
  assert.equal(JSON.stringify([...store]), before);
  online = true;

  res = await Storage.importBackup(file);
  assert.equal(res.success, true, res.message);
  await settle();
  for (const sync of ['syncHistory', 'syncCustomQuestions', 'syncUserProgress', 'syncRooms']) await CloudSync[sync]();
  assert.deepEqual(local(), ['a', 'b', 'c']);
  assert.deepEqual(alive(), ['a', 'b', 'c']);
  assert.equal(cloud.exam_history.a.uid, 'hs_a', 'bài vẫn thuộc đúng học sinh');
  assert.equal(cloud.exam_history.c.score, 9, 'điểm chấm lại sau khi sao lưu được giữ');
  assert.deepEqual(Storage.getCustomQuestions()['12'].map(q => q.id).sort(), ['custom_12_moi', 'custom_12_x'], 'câu soạn sau khi sao lưu không mất');
  assert.equal(Storage.getModifiedQuestions().q_12_1.question, 'Câu gốc đã sửa');
  assert.ok(Storage.getExamRooms().some(r => r.id === 'P1'));
  assert.equal(cloud.exam_rooms.P1.isDeleted, undefined);
  assert.deepEqual(Storage.getBookmarks().map(b => b.id), ['q_12_9'], 'câu đã lưu còn sau khi đồng bộ');
  assert.deepEqual(Storage.getWrongQuestions().map(b => b.id), ['q_12_8']);
  assert.equal(Storage.getQuestionNote('q_12_9'), 'ghi chú');
  assert.equal(Storage.getArena3D().wins, 4);
  console.log('  ✔ phục hồi: điểm, câu hỏi, phòng thi, tiến trình còn nguyên sau khi đồng bộ');

  // Máy khác (chưa có gì) đồng bộ về cũng thấy
  store.clear();
  loginAs('admin');
  await CloudSync.syncHistory();
  await CloudSync.syncCustomQuestions();
  assert.deepEqual(local(), ['a', 'b', 'c']);
  assert.ok(Storage.getModifiedQuestions().q_12_1);
  console.log('  ✔ máy khác cũng nhận được dữ liệu phục hồi');

  // Một bài hỏng không kéo cả lô xuống
  await Storage.deleteExamResultsBulk(() => true);
  reject = (p) => p.endsWith('/b');
  res = await Storage.importBackup(file);
  reject = () => false;
  assert.match(res.message, /1 bài/);
  assert.deepEqual(alive(), ['a', 'c']);
  console.log('  ✔ bài bị từ chối được báo rõ, các bài khác vẫn vào');
}

// ---------- 6. Tệp hỏng, tệp bản cũ ----------
{
  for (const bad of ['', '{', 'null', '[]', '{"x":1}']) assert.equal((await Storage.importBackup(bad)).success, false, bad);
  const old = JSON.stringify({ version: '1.1', exportedAt: '2026-01-01', bookmarks: [custom('q_12_5', 'x')], stats: { total: 50, correct: 40, wrong: 10 }, history: [] });
  assert.equal((await Storage.importBackup(old)).success, true);
  await settle();
  await CloudSync.syncUserProgress();
  assert.ok(Storage.getBookmarks().some(b => b.id === 'q_12_5'), 'tệp bản cũ vẫn dùng được');
  assert.equal(Storage.getPracticeStats().total, 50);
  console.log('  ✔ tệp hỏng bị từ chối, tệp bản cũ vẫn dùng được');
}

console.log('\n🎉 backup-restore.test.js: PASS');
process.exit(0);
