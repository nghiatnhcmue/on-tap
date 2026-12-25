/**
 * test/exam-session.test.js — Học sinh không mất bài: đồng hồ theo mốc giờ thật, hết giờ lúc mất mạng thì
 * khóa bài và nộp lại, điểm phòng thi chỉ do máy chủ chấm, bài bị giáo viên xóa thì được làm lại.
 * Chạy: node test/exam-session.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, hidden: false, body: { classList: { add() {}, remove() {} } } };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
const fbUser = { uid: 'hs1', email: 'hs1@gmail.com', getIdToken: async () => 't' };
globalThis.firebase = { auth: () => ({ currentUser: fbUser }) };

let respond = () => { throw new Error('offline'); };
const submits = [];
globalThis.fetch = async (url, init = {}) => {
  if (String(url).startsWith('/api/exam/submit')) submits.push(JSON.parse(init.body));
  const { status = 200, body = {} } = respond(String(url), init) || {};
  return { ok: status < 300, status, headers: { get: () => null }, json: async () => structuredClone(body) };
};

// Đồng hồ giả: setInterval không tự chạy, test tự gọi từng nhịp với giờ tùy ý
let now = Date.UTC(2026, 11, 20, 8, 0, 0);
Date.now = () => now;
let ticks = [];
globalThis.setInterval = (fn) => { ticks.push(fn); return ticks.length; };
globalThis.clearInterval = (id) => { if (id) ticks[id - 1] = null; };
const tick = (ms) => { now += ms; ticks.filter(Boolean).forEach(fn => fn()); };
const settle = () => new Promise(r => setTimeout(r, 20));

const { Storage } = await import('../js/storage.js');
const { CloudSync } = await import('../js/cloud-sync.js');
const { Auth } = await import('../js/auth.js');
const { Exam } = await import('../js/exam.js');
Storage.cloudSync = CloudSync;
const loginAs = (email, role = 'student') => {
  const u = { uid: email.split('@')[0], email, role, fullName: 'Nguyễn Văn A', className: '12A1', grade: '12' };
  store.set('tinhoc_user', JSON.stringify(u));
  Auth.currentUser = u;
};
const box = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [], classList: { add() {}, remove() {} } };
const questions = [1, 2].map(i => ({ id: `c${i}`, level: '1', question: `Q${i}`, options: ['1', '2', '3', '4'] }));
const start = (extra = {}) => {
  ticks = [];
  store.delete('tinhoc_active_exam_session');
  Exam.init(box, [], {});
  Exam.generateExam({ type: 'custom', title: 'Kiểm tra', grade: '12', fixedQuestions: structuredClone(questions), duration: 10, ...extra });
  Exam.userAnswers.c1 = 'B';
};
const room = { roomId: 'ROOM1' };

// ---------- 1. Đồng hồ ----------
loginAs('hs1@gmail.com');
start(room);
tick(1000);
assert.equal(Exam.remainingSeconds, 599);
tick(120_000);   // tab chạy nền: trình duyệt chỉ gọi một nhịp sau 2 phút
assert.equal(Exam.remainingSeconds, 479, 'giờ vẫn chạy đúng khi tab bị làm chậm');
console.log('  ✔ đồng hồ tính theo giờ thật, không đếm nhịp');

now += 60_000;   // đóng tab 1 phút
assert.equal(Storage.getActiveExamSession().remainingSeconds, 419, 'phòng thi: đóng tab giờ vẫn chạy');
start();
tick(100_000);
await new Promise(r => setTimeout(r, 300));   // việc lưu được hoãn 250 ms
now += 60_000;
assert.equal(Storage.getActiveExamSession().remainingSeconds, 500, 'đề tự luyện: đóng tab thì tạm dừng');
console.log('  ✔ phòng thi chạy tiếp khi đóng tab, đề tự luyện tạm dừng');

// ---------- 2. Hết giờ lúc mất mạng ----------
start(room);
tick(601_000);
await settle();
assert.equal(submits.length, 1, 'hết giờ thì tự nộp');
assert.equal(Exam.hasSubmitted, false);
let s = Storage.getActiveExamSession();
assert.ok(s, 'phiên không được mất');
assert.equal(s.isLocked, true);
assert.equal(s.userAnswers.c1, 'B');
now += 2 * 86400_000;
s = Storage.getActiveExamSession();
assert.ok(s?.isLocked, 'hai ngày sau vẫn còn bài để nộp');

// Mở lại trang, đã có mạng: nộp ngay, không cho thêm giờ
const graded = { success: true, serverGraded: true, score: 5, rawScore: 5, part1Score: 5, part2Score: 0, correctCount: 1, details: [] };
respond = (url) => (url.startsWith('/api/exam/submit') ? { body: graded } : { status: 401 });
ticks = [];
Exam.init(box, [], {});
assert.equal(Exam.resumeSavedSession(s), true);
assert.equal(Exam.remainingSeconds, 0, 'không còn nhánh cho thêm 600 giây');
await settle();
assert.equal(submits.length, 2);
assert.match(JSON.stringify(submits[1].answers ?? submits[1].userAnswers), /B/, 'bài nộp lại có đủ câu đã chọn');
assert.equal(Exam.hasSubmitted, true);
assert.equal(Storage.getActiveExamSession(), null, 'nộp xong mới xóa phiên');
console.log('  ✔ hết giờ lúc mất mạng: giữ bài, có mạng thì nộp lại');

// ---------- 3. Máy chủ từ chối: không tự chấm ở máy, kể cả khi đề còn đáp án ----------
const historyBefore = Storage.getExamHistory().length;
start({ ...room, fixedQuestions: questions.map(q => ({ ...q, answer: 'B' })) });
respond = () => ({ status: 503, body: { reason: 'SAVE_FAILED', message: 'Chưa lưu được' } });
tick(5000);
await Exam.submitExam(true);
assert.equal(Exam.hasSubmitted, false);
assert.equal(Storage.getExamHistory().length, historyBefore, 'không có điểm tự chấm trong lịch sử');
assert.ok(ticks.some(Boolean), 'còn giờ thì đồng hồ chạy tiếp');
tick(5000);
assert.equal(Exam.remainingSeconds, 590, 'và chạy theo đúng mốc cũ');
console.log('  ✔ máy chủ chưa lưu được: không tự chấm điểm phòng thi ở máy học sinh');

// ---------- 4. Đã nộp từ trước ----------
respond = (url) => (url.startsWith('/api/exam/submit')
  ? { body: { ...graded, score: 9, alreadySubmitted: true, submittedAt: '2026-12-19T01:00:00.000Z', timeSpentSeconds: 77, totalQuestions: 2 } } : { status: 401 });
await Exam.submitExam(true);
assert.equal(Exam.hasSubmitted, true);
assert.equal(Exam.examResult.score, 9);
assert.equal(Exam.examResult.timeSpentSeconds, 77);
assert.equal(Exam.examResult.date, '2026-12-19T01:00:00.000Z');
console.log('  ✔ nộp lần hai: hiện kết quả đã lưu');

// ---------- 5. Bị đình chỉ ----------
respond = () => { throw new Error('offline'); };
start(room);
Exam.terminateExamDueToCheating([{ reason: 'x' }]);
await settle();
s = Storage.getActiveExamSession();
assert.equal(s.isDisqualified, true, 'tải lại trang không xóa được đình chỉ');
assert.equal(s.isLocked || s.isDisqualified, true);
console.log('  ✔ đình chỉ được giữ khi tải lại trang');

// ---------- 6. Máy dùng chung ----------
loginAs('hs2@gmail.com');
assert.equal(Storage.getActiveExamSession(), null, 'em khác không mở được bài của bạn');
loginAs('hs1@gmail.com');
assert.ok(Storage.getActiveExamSession());
console.log('  ✔ bài lưu nháp chỉ chủ nhân mở được');

// ---------- 7. Giáo viên xóa bài -> được làm lại ----------
const old = new Date(now - 3600_000).toISOString();
const rec = (id, extra) => ({ id, title: id, score: 5, date: old, uid: 'hs1', studentEmail: 'hs1@gmail.com', cloudSyncedAt: 1, ...extra });
Storage.setExamHistory([
  rec('bi_xoa', { roomId: 'R1' }), rec('con', { roomId: 'R2' }), rec('tu_luyen'),
  rec('vua_nop', { roomId: 'R3', date: new Date(now).toISOString() }), rec('cua_ban', { roomId: 'R1', uid: 'hs2', studentEmail: 'hs2@gmail.com' })
]);
respond = () => ({ body: { con: rec('con', { roomId: 'R2' }) } });
await CloudSync.syncOwnHistory('https://x.firebasedatabase.app');
assert.deepEqual(Storage.getExamHistory().map(h => h.id).sort(), ['con', 'cua_ban', 'tu_luyen', 'vua_nop']);
respond = () => ({ status: 401 });
await CloudSync.syncOwnHistory('https://x.firebasedatabase.app');
assert.equal(Storage.getExamHistory().length, 4, 'máy chủ lỗi thì không xóa gì');
console.log('  ✔ giáo viên xóa bài phòng thi thì em đó được làm lại');

// ---------- 8. Máy học sinh không tự đẩy điểm phòng thi ----------
let puts = 0;
respond = (url, init) => { if (init.method === 'PUT') puts++; return {}; };
await CloudSync.pushExamResultToCloud(rec('gia_mao', { roomId: 'R9', cloudSyncedAt: undefined }));
assert.equal(puts, 0);
await CloudSync.pushExamResultToCloud(rec('luyen', { cloudSyncedAt: undefined }));
assert.equal(puts, 1);
console.log('  ✔ điểm phòng thi chỉ do máy chủ ghi');

console.log('\n🎉 exam-session.test.js: PASS');
process.exit(0);
