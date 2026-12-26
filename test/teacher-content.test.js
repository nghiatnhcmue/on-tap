/**
 * test/teacher-content.test.js — Ngân hàng câu hỏi dùng chung, gói đóng góp, video giáo viên và Sổ điểm.
 * Mô phỏng Cloud theo đúng Rules: /teacher_contributions và /teacher_videos chỉ ghi được TỪNG mục.
 * Chạy: node test/teacher-content.test.js
 */
import assert from 'node:assert/strict';
import { mergeQuestionBanks, normalizeQuestionBank } from '../js/core/question-bank.js';
import { csvLine } from '../js/utils.js';

// ---------- 1. CSV ----------
assert.equal(csvLine([1, 'An "B"', '=HYPERLINK("x")', '+84', '-1', '@a', null, 7.5]),
  `1,"An ""B""","'=HYPERLINK(""x"")","'+84","'-1","'@a","",7.5`);
console.log('  ✔ CSV: ô bắt đầu bằng = + - @ không thành công thức');

// ---------- 2. Gộp ngân hàng (hàm thuần) ----------
{
  const old = { custom: { 12: [{ id: 'custom_12_a', updatedAt: 10, question: 'cũ' }, null] }, modified: { q_12_1: { updatedAt: 10 }, q_ex_1: { grade: '10', question: 'đóng góp', updatedAt: 5 } }, deleted: ['q_11_5'] };
  const bank = normalizeQuestionBank(old);
  assert.deepEqual(bank.custom[10].map(q => q.id), ['q_ex_1'], 'câu đóng góp xếp nhầm vào "câu gốc được sửa" được đưa về đúng chỗ');
  assert.deepEqual(Object.keys(bank.modified), ['q_12_1']);
  assert.deepEqual(mergeQuestionBanks(bank, old).patch, {}, 'không có gì mới thì không ghi');
  assert.equal(JSON.stringify(mergeQuestionBanks(bank, old).bank), JSON.stringify(bank), 'kết quả ổn định');

  const local = normalizeQuestionBank(old);
  local.custom[12][0] = { ...local.custom[12][0], question: 'mới', updatedAt: 99 };
  const { patch } = mergeQuestionBanks(local, old);
  assert.deepEqual(Object.keys(patch).sort(), ['custom/12/0', 'custom/12/custom_12_a', 'log/custom_12_a'], 'chỉ ghi câu đã đổi');
  assert.equal(patch['custom/12/0'], null, 'ô cũ trong mảng được dọn');
  console.log('  ✔ gộp từng câu theo lần sửa gần nhất, đọc được dữ liệu dạng cũ');
}

// ---------- 3. Hai giáo viên, một học sinh trên Cloud giả lập ----------
const cloud = {};
const machines = {};
let store = null;
let user = null;
let online = true;
let denied = false;
const use = (name, role) => {
  store = (machines[name] ||= new Map());
  user = { uid: name, email: `${name}@gmail.com`, getIdToken: async () => 't' };
  store.set('tinhoc_user', JSON.stringify({ uid: name, email: `${name}@gmail.com`, fullName: name, role }));
};
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, dispatchEvent() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, hidden: true };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
globalThis.firebase = { auth: () => ({ currentUser: user }) };
const walk = (path) => path.split('/').filter(Boolean).reduce((o, k) => (o == null ? o : o[k]), cloud);
const setAt = (path, val) => {
  const segs = path.split('/').filter(Boolean);
  let cur = cloud;
  segs.slice(0, -1).forEach(s => { cur = (cur[s] ||= {}); });
  if (val === null) delete cur[segs.at(-1)]; else cur[segs.at(-1)] = structuredClone(val);
};
const writes = [];
globalThis.fetch = async (url, init = {}) => {
  if (!online) throw new Error('offline');
  const path = decodeURIComponent(new URL(String(url)).pathname).replace(/^\/|\.json$/g, '');
  const method = init.method || 'GET';
  const reply = (status, body = {}) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => structuredClone(body) });
  if (method === 'GET') return reply(200, walk(path) ?? null);
  const role = JSON.parse(store.get('tinhoc_user')).role;
  const itemOnly = ['teacher_contributions', 'teacher_videos'];
  if (denied || role === 'student' || (method === 'PUT' && itemOnly.includes(path))) return reply(401);
  const body = JSON.parse(init.body ?? 'null');
  writes.push({ path, keys: Object.keys(body || {}) });
  if (method === 'PUT') setAt(path, body);
  else Object.entries(body).forEach(([k, v]) => setAt(`${path}/${k}`, v));
  return reply(200, body);
};
const { Storage } = await import('../js/storage.js');
const { CloudSync } = await import('../js/cloud-sync.js');
Storage.cloudSync = CloudSync;
const settle = () => new Promise(r => setTimeout(r, 25));
const mcq = (question, extra = {}) => ({ grade: '12', level: '1', topic: 'A', lesson: 'B', question, options: ['1', '2', '3', '4'], answer: 'A', ...extra });
const ids = (grade = '12') => Storage.getCustomQuestions(grade).map(q => q.id).sort();

use('gv1', 'teacher');
const a = Storage.saveQuestion(mcq('Câu của gv1'));
await settle();
use('gv2', 'teacher');
const b = Storage.saveQuestion(mcq('Câu của gv2'));   // máy này chưa từng tải câu của gv1
await settle();
assert.ok(cloud.custom_questions.custom[12][a.id] && cloud.custom_questions.custom[12][b.id], 'không đè câu của nhau');
assert.deepEqual(ids(), [a.id, b.id].sort());
console.log('  ✔ hai giáo viên thêm câu cùng lúc: còn đủ cả hai');

Storage.saveQuestion(mcq('Câu gốc đã sửa', { id: 'q_12_7' }));
Storage.saveQuestion(mcq('Câu từ phòng thi', { id: 'manual_1' }));
assert.deepEqual(Object.keys(Storage.getModifiedQuestions()), ['q_12_7']);
assert.ok(ids().includes('manual_1'), 'câu soạn trong phòng thi vào được ngân hàng');
Storage.saveQuestion(mcq('Đổi khối', { id: 'manual_1', grade: '11' }));
assert.ok(ids('11').includes('manual_1') && !ids('12').includes('manual_1'), 'đổi khối không tạo hai bản');
await settle();

use('gv1', 'teacher');
await CloudSync.syncCustomQuestions();
assert.ok(Storage.getModifiedQuestions().q_12_7);
Storage.deleteQuestion(b.id, '12');
Storage.deleteQuestion('q_12_9', '12');
await settle();
use('gv2', 'teacher');
await CloudSync.syncCustomQuestions();
assert.deepEqual(ids(), [a.id], 'câu đã xóa không sống lại từ máy khác');
assert.deepEqual(Storage.getDeletedQuestionIds(), ['q_12_9']);
await CloudSync.syncCustomQuestions();
assert.ok(!cloud.custom_questions.custom[12][b.id]);
console.log('  ✔ xóa câu lan sang máy khác, không sống lại');

use('hs', 'student');
await CloudSync.syncCustomQuestions();
assert.deepEqual(ids(), [a.id]);
const before = writes.length;
Storage.saveQuestion(mcq('Học sinh tự thêm'));
await settle();
await CloudSync.syncCustomQuestions();
assert.equal(writes.length, before, 'học sinh không ghi lên Cloud');
assert.deepEqual(ids(), [a.id], 'và luôn theo đúng bản chung');

use('gv2', 'teacher');
assert.deepEqual(Storage.countCustomizations('12'), { custom: 1, changed: 2 });
Storage.resetQuestionsToDefault('12');
await settle();
use('gv1', 'teacher');
await CloudSync.syncCustomQuestions();
assert.deepEqual(Storage.countCustomizations('12'), { custom: 0, changed: 0 });
assert.equal(ids('11').length, 1, 'khối khác giữ nguyên');
console.log('  ✔ khôi phục mặc định bỏ cả câu thêm, câu sửa, câu xóa của đúng khối đó');

online = false;
const offlineQ = Storage.saveQuestion(mcq('Soạn lúc mất mạng'));
await settle();
online = true;
await CloudSync.syncCustomQuestions();
assert.ok(cloud.custom_questions.custom[12][offlineQ.id]);
console.log('  ✔ soạn lúc mất mạng: có mạng lại thì lên Cloud');

// ---------- 4. Gói đóng góp ----------
const pkg = Storage.saveTeacherContribution({
  teacherEmail: 'gv1@gmail.com', teacherName: 'gv1', packageTitle: 'Gói 1',
  questions: [mcq('Đóng góp 1', { id: 'q_ex_0_1' }), mcq('Đóng góp 2', { id: 'q_12_7' }), mcq('Đóng góp 3'), { question: '' }]
});
await settle();
assert.ok(cloud.teacher_contributions?.[pkg.id], 'gói lên được Cloud (ghi từng mục)');
assert.equal(cloud.teacher_contributions[pkg.id].cloudSyncedAt, undefined);
assert.equal(Storage.submitContributionForApproval(pkg.id).success, true);
await settle();
assert.equal(cloud.teacher_contributions[pkg.id].status, 'pending');

use('admin', 'admin');
await CloudSync.syncTeacherContributions();
const res = Storage.approveContribution(pkg.id, 'Quản trị');
assert.equal(res.success, true);
assert.match(res.message, /3 câu/);
await settle();
const bank = Object.values(cloud.custom_questions.custom[12]).filter(q => q.contributionId === pkg.id);
assert.equal(bank.length, 3, 'mọi câu của gói vào ngân hàng');
assert.equal(cloud.custom_questions.modified?.q_12_7, undefined, 'câu đóng góp không được đè câu gốc trùng mã');
assert.equal(cloud.teacher_contributions[pkg.id].status, 'approved');
Storage.approveContribution(pkg.id, 'Quản trị');
await settle();
assert.equal(Object.values(cloud.custom_questions.custom[12]).filter(q => q.contributionId === pkg.id).length, 3, 'duyệt lại không tạo câu trùng');
assert.equal(Storage.approveContribution('khong_co').success, false);
assert.ok(Storage.approveContribution('khong_co').message);
assert.equal(Storage.rejectContribution(pkg.id, 'Thiếu lời giải').success, true);
await settle();
use('gv1', 'teacher');
await CloudSync.syncTeacherContributions();
assert.equal(Storage.getAllTeacherContributions()[0].rejectReason, 'Thiếu lời giải');
console.log('  ✔ gửi, duyệt, từ chối gói đóng góp');

// ---------- 5. Xóa ----------
online = false;
assert.equal((await Storage.deleteTeacherContribution(pkg.id)).success, false, 'mất mạng thì báo chưa xóa được');
assert.equal(Storage.getAllTeacherContributions().length, 1);
online = true;
assert.equal((await Storage.deleteTeacherContribution(pkg.id)).success, true);
assert.equal(cloud.teacher_contributions[pkg.id], undefined);
use('admin', 'admin');
await CloudSync.syncTeacherContributions();
assert.equal(Storage.getAllTeacherContributions().length, 0, 'gói đã xóa không được máy admin đẩy lên lại');
assert.equal(cloud.teacher_contributions[pkg.id], undefined);
console.log('  ✔ xóa gói: xóa thật trên Cloud, không sống lại');

// ---------- 6. Video và khi bị từ chối ----------
use('gv1', 'teacher');
const vid = Storage.saveTeacherVideo({ title: 'V1', teacherEmail: 'gv1@gmail.com', status: 'pending' });
await settle();
use('admin', 'admin');
await CloudSync.syncTeacherVideos();
assert.equal(Storage.approveVideo(vid.id).success, true);
await settle();
use('hs', 'student');
await CloudSync.syncTeacherVideos();
assert.deepEqual(Storage.getApprovedTeacherVideos().map(v => v.title), ['V1']);
use('gv1', 'teacher');
denied = true;
Storage.saveTeacherVideo({ title: 'V2', teacherEmail: 'gv1@gmail.com' });
await settle();
assert.ok(Storage.getAllTeacherVideos().some(v => v.title === 'V2'), 'bị từ chối thì bản trên máy vẫn còn');
denied = false;
await CloudSync.syncTeacherVideos();
assert.ok(Object.values(cloud.teacher_videos).some(v => v.title === 'V2'), 'và được đẩy lại sau');
console.log('  ✔ video giáo viên: duyệt, học sinh xem được, bị từ chối không mất');

// ---------- 7. Sổ điểm ----------
Storage.setExamHistory([{ id: 'b1', title: 'KT', score: 5, date: new Date().toISOString() }]);
assert.equal(Storage.updateExamResult('b1', { score: 6, teacherNote: ' Cộng 1đ câu 3 ' }).success, true);
assert.equal(Storage.getExamHistory()[0].teacherNote, 'Cộng 1đ câu 3');
console.log('  ✔ ghi chú phúc khảo được lưu');
{
  // Một em có bài đủ email (phòng thi), bài chỉ có uid (Đấu trường) và bài cũ chỉ có email
  const day = (n) => new Date(Date.now() - n * 60000).toISOString();
  const list = [
    { id: 'r1', uid: 'fb1', studentName: 'An', studentClass: '12A1', score: 4, date: day(3) },
    { id: 'r2', uid: 'fb1', studentEmail: 'An@gmail.com', studentName: 'An', studentClass: '12A1', score: 9, date: day(2) },
    { id: 'r3', studentEmail: 'an@gmail.com', studentName: 'An', studentClass: '12A1', score: 6, date: day(1) },
    { id: 'r4', uid: 'google_fb1', studentName: 'An', studentClass: '12A1', score: 5, date: day(4) },
    { id: 'r5', uid: 'fb2', studentName: 'An', studentClass: '12A1', score: 7, date: day(1) }
  ];
  const { Gradebook } = await import('../js/gradebook.js');
  const { computeLeaderboard } = await import('../js/core/leaderboard-core.js');
  assert.deepEqual(Gradebook.getStudentsProgress(list).map(s => s.exams.length).sort(), [1, 4], 'Sổ điểm: một em một dòng, em trùng tên ở tài khoản khác vẫn tách riêng');
  assert.deepEqual(computeLeaderboard(list, { timeframe: 'all' }).map(r => r.score), [9, 7], 'Vinh danh: một em một hạng');
  console.log('  ✔ một học sinh chỉ có một dòng dù bài lưu từ phòng thi hay Đấu trường');
}

// ---------- 8. Màn hình Ngân hàng câu hỏi: hai tab ----------
{
  use('gv1', 'teacher');
  const { QuestionsManager } = await import('../js/questions-manager.js');
  const { BUILD } = await import('../js/version.js');
  const { Auth } = await import(`../js/auth.js?v=${BUILD}`);   // đúng bản mà màn hình này đang dùng
  Auth.currentUser = JSON.parse(store.get('tinhoc_user'));
  Storage.saveTeacherContribution({ teacherEmail: 'gv1@gmail.com', teacherName: 'gv1', packageTitle: 'Gói <img src=x>', questions: [mcq('Nháp')] });
  const page = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  QuestionsManager.container = page;
  QuestionsManager.loadGradeDataCallback = async () => [mcq('Câu trong ngân hàng chung', { id: 'q_12_1' })];
  const show = async (tab) => { QuestionsManager.activeManagerTab = tab; await QuestionsManager.render(); return page.innerHTML; };

  const mine = await show('my-contributions');
  assert.ok(mine.includes('Gói &lt;img src=x&gt;') && !mine.includes('<img src=x>'), 'giáo viên thấy gói của mình, tên gói được thoát ký tự');
  assert.match(mine, /data-qm-submit-pkg=/, 'có nút Gửi duyệt');
  assert.ok(!mine.includes('Câu trong ngân hàng chung'), 'không lẫn ngân hàng chung');
  const bank = await show('all');
  assert.ok(bank.includes('Câu trong ngân hàng chung') && !bank.includes('data-qm-submit-pkg='));

  Auth.currentUser = { uid: 'hs', email: 'hs@gmail.com', role: 'student' };
  const student = await show('my-contributions');
  assert.ok(student.includes('Khu Vực Dành Cho Giáo Viên') && !student.includes('data-qm-submit-pkg='), 'học sinh chỉ thấy thông báo');
  console.log('  ✔ tab đóng góp hiện đúng gói của giáo viên, học sinh không vào được');
}

console.log('\n🎉 teacher-content.test.js: PASS');
process.exit(0);
