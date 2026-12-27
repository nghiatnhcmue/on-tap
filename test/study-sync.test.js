/**
 * test/study-sync.test.js — Phần tự học đi qua Storage và Cloud: hạn ôn, bộ câu trong ngày, lịch ôn thi, bản tóm tắt cho giáo viên.
 * Chạy: node test/study-sync.test.js
 */
import assert from 'node:assert/strict';

process.env.TZ = 'Asia/Ho_Chi_Minh';
const RealDate = Date;
let now = RealDate.parse('2026-12-26T19:00:00+07:00');
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [now])); }
  static now() { return now; }
};
const nextDay = (n = 1) => { now += n * 86400000; };

// Hai máy của cùng một em: mỗi máy một localStorage
const machines = { may1: new Map(), may2: new Map() };
let store = machines.may1;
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
const cloud = {};
let online = true;
let puts = 0;
/** Realtime Database bỏ mảng/đối tượng rỗng và null khi lưu. */
const prune = (v) => {
  if (!v || typeof v !== 'object') return v ?? undefined;
  const out = Object.entries(v).map(([k, x]) => [k, prune(x)]).filter(([, x]) => x !== undefined);
  if (!out.length) return undefined;
  return Array.isArray(v) ? out.map(([, x]) => x) : Object.fromEntries(out);
};
globalThis.fetch = async (url, init = {}) => {
  if (!online) throw new Error('offline');
  const uid = String(url).match(/user_progress\/([^.?]+)/)?.[1];
  if (!uid) return { ok: false, status: 401, json: async () => ({}) };
  if (init.method === 'PUT') { puts++; cloud[uid] = prune(JSON.parse(init.body)); return { ok: true, status: 200, json: async () => ({}) }; }
  return { ok: true, status: 200, json: async () => structuredClone(cloud[uid] ?? null) };
};
const { Storage } = await import('../js/storage.js');
const { CloudSync } = await import('../js/cloud-sync.js');
Storage.cloudSync = CloudSync;
const settle = () => new Promise(r => setTimeout(r, 30));

const LESSONS = ['Bài 1', 'Bài 2', 'Bài 3'];
const manifest = {
  grades: { 10: {
    topics: { A: { name: 'A', lessons: Object.fromEntries(LESSONS.map(name => [name, { name, total: 40 }])) } },
    interactive_videos: { 'B1.mp4': { video: 'B1.mp4', lesson: 'Bài 1', checkpoints: [100, 200] } }
  } }
};
const questions = LESSONS.flatMap((lesson, l) => Array.from({ length: 40 }, (_, i) => ({
  id: `q_10_${l + 1}${String(i).padStart(2, '0')}`, grade: '10', topic: 'A', lesson, level: String(1 + (i % 3)), question: 'Q', options: ['1', '2', '3', '4'], answer: 'A'
})));
const answer = (q, ok) => { Storage.markDailyAnswer('10', q.id, ok); Storage.recordPracticeResult(ok, q); };

login('an');
await CloudSync.syncUserProgress();

// ---------- 1. Hạn ôn được ghi ở mọi đường ghi kết quả ----------
Storage.recordPracticeResult(true, questions[0]);
Storage.recordPracticeResult(false, questions[1]);
Storage.recordPracticeResult(true, questions[1]);
Storage.recordMasteredAndWrongBatch([questions[2]], [questions[3]]);
Storage.recordMasteredAndWrongBatch([questions[3]], []);
const due = (q) => Storage.getAllMasteredQuestions()[q.id]?.due;
assert.deepEqual([0, 1, 2, 3].map(i => due(questions[i])), ['2026-12-29', '2026-12-27', '2026-12-29', '2026-12-27'], 'câu từng sai được hỏi lại ngay hôm sau');
assert.deepEqual(Storage.getWrongQuestions(), []);
Storage.recordPracticeResult(true, questions[0]);
assert.equal(due(questions[0]), '2026-12-29', 'làm lại ngay trong buổi không đẩy hạn ra xa');
console.log('  ✔ ôn tập và nộp bài thi đều ghi hạn ôn lại');

// ---------- 2. Bộ câu trong ngày ----------
assert.equal(Storage.getDailySet('10', manifest, questions), null, 'chưa biết lớp học tới đâu thì phải hỏi trước');
Storage.setCurrentLesson('10', 'Bài 2');
let set = Storage.getDailySet('10', manifest, questions);
assert.equal(set.questions.length, 15);
assert.ok(set.questions.every(q => q.lesson !== 'Bài 3'));
assert.deepEqual(Storage.getDailySet('10', manifest, questions).ids, set.ids, 'mở lại trong ngày vẫn là bộ đó');
await settle();
puts = 0;
answer(set.questions[0], true);
answer(set.questions[1], false);
await settle();
assert.equal(puts, 2, 'mỗi câu chỉ đẩy lên Cloud một lần');
Storage.markDailyAnswer('10', set.ids[1], true);
Storage.markDailyAnswer('10', 'khong_co', true);
assert.deepEqual(Storage.getDailySet('10', manifest, questions).done, { [set.ids[0]]: 1, [set.ids[1]]: 0 }, 'làm lại câu sai không sửa kết quả lần đầu');

// Đổi bài đang học giữa chừng: câu đã làm giữ nguyên
Storage.setCurrentLesson('10', 'Bài 1');
const changed = Storage.getDailySet('10', manifest, questions);
assert.deepEqual(changed.ids.slice(0, 2).sort(), set.ids.slice(0, 2).sort());
assert.ok(changed.questions.slice(2).every(q => q.lesson === 'Bài 1'));
console.log('  ✔ bộ câu giữ nguyên trong ngày, đổi bài không mất câu đã làm');

// ---------- 3. Hai máy, có lúc mất mạng ----------
await settle();
store = machines.may2;
login('an');
await CloudSync.syncUserProgress();
assert.deepEqual(Storage.getDailySet('10', manifest, questions).ids, changed.ids, 'máy thứ hai học tiếp đúng bộ câu');
online = false;
answer(changed.questions[2], true);
await settle();
online = true;
store = machines.may1;
answer(changed.questions[3], true);
await settle();
store = machines.may2;
await CloudSync.syncUserProgress();
assert.equal(Object.keys(Storage.getDailySet('10', manifest, questions).done).length, 4, 'câu làm ở hai máy đều được tính');
assert.equal(Object.keys(cloud.an.studyPlan.days[10].done).length, 4);
console.log('  ✔ hai máy, mất mạng giữa chừng: không mất câu nào');

// ---------- 4. Bản tóm tắt cho giáo viên ----------
const row = cloud.an.lessons[10]['Bài 1'];
assert.ok(Object.values(row.due).reduce((a, b) => a + b, 0) >= 4);
assert.ok(!JSON.stringify(cloud.an.lessons).includes('q_10_'), 'bản tóm tắt không chứa từng câu');
const progress = Storage.getLessonProgress('10', manifest, questions);
assert.deepEqual(progress.map(l => l.name), LESSONS);
assert.equal(progress[2].state, 'new');
assert.deepEqual([progress[0].video, progress[0].checkpoints], ['B1.mp4', [100, 200]]);

// ---------- 5. Lịch ôn thi ----------
Storage.saveExamPlan({ name: 'Cuối kỳ', date: '2027-01-10', grade: '10', lessons: ['Bài 2', 'Bài 3'] }, manifest, questions);
let exam = Storage.getExamPlan('10', manifest, questions);
assert.equal(exam.status.phase, 'study');
assert.equal(exam.status.behind, 0);
assert.equal(Storage.getExamPlan('11', manifest), null, 'lịch chỉ hiện ở đúng khối');
nextDay();
set = Storage.getDailySet('10', manifest, questions);
assert.equal(set.date, '2026-12-27');
assert.deepEqual(set.done, {}, 'sang ngày mới là bộ mới');
assert.ok(set.review >= 1, 'câu sai hôm qua được hỏi lại');
assert.ok(set.questions.length <= 40);
assert.ok(set.questions.some(q => ['Bài 2', 'Bài 3'].includes(q.lesson)));

// Sao lưu và phục hồi
const backup = JSON.parse(Storage.exportBackup());
assert.equal(backup.progress.studyPlan.exam.name, 'Cuối kỳ');
Storage.deleteExamPlan();
assert.equal(Storage.getExamPlan('10', manifest, questions), null);
await settle();
assert.equal(cloud.an.studyPlan.exam, undefined);
store = machines.may1;
await CloudSync.syncUserProgress();
assert.equal(Storage.getExamPlan('10', manifest, questions), null, 'xóa lịch ở máy này thì máy kia cũng mất');
console.log('  ✔ lịch ôn thi: tạo, sang ngày, sao lưu, xóa trên hai máy');

// ---------- 6. Máy dùng chung ----------
login('binh');
await CloudSync.syncUserProgress();
assert.equal(Storage.getCurrentLesson('10'), '');
assert.deepEqual(Storage.getLessonSummary(), {});
assert.equal(cloud.binh?.studyPlan, undefined);
console.log('  ✔ máy dùng chung không lẫn lịch học của hai em');

console.log('\n🎉 study-sync.test.js: PASS');
process.exit(0);
