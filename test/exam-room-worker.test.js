/**
 * test/exam-room-worker.test.js — Nộp bài phòng thi qua Worker thật, RTDB trong bộ nhớ.
 * Mỗi ca dưới đây từng khai thác được trước ngày 26/12/2026 (điểm ảo, lộ đáp án, nộp nhiều lần).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMockRtdb, createTokenFactory } from './helpers/mock-rtdb.js';
import { setMockJwks, clearJwksCache, verifyFirebaseIdToken, AuthError } from '../worker/auth.js';
import { expectedExamShape } from '../worker/exam-room.js';
import { bankCounts } from '../worker/data/bank_counts.js';
import { answerStore } from '../worker/data/answer_store.js';

const workerMod = await import('../worker/index.js');
const worker = workerMod.default;
const { jwk, makeToken } = await createTokenFactory();
setMockJwks([jwk]);
console.warn = () => {}; // các ca lỗi máy chủ in cảnh báo có chủ đích

const env = { FIREBASE_DATABASE_SECRET: 'test-only', FIREBASE_DB_URL: 'https://demo.firebasedatabase.app' };
const MIN = 60_000;
const iso = (offset) => new Date(Date.now() + offset).toISOString();
const Q = Array.from({ length: 10 }, (_, i) => ({ id: `gv${i}`, level: '1', question: `Câu ${i}`, options: ['w', 'x', 'y', 'z'], answer: 'B' }));

let db, tokens;
async function reset(roomPatch = {}, extra = {}) {
  workerMod.clearWorkerCaches();
  db = createMockRtdb({
    roles: { gv: { role: 'teacher' } },
    accounts: {
      an: { fullName: 'An', className: '12A1', school: 'THPT A', grade: '12' },
      binh: { fullName: 'Bình', className: '12A9', school: 'THPT A', grade: '12' }
    },
    exam_rooms: { P1: { id: 'P1', title: 'Kiểm tra', grade: '12', type: 'custom', duration: 15, status: 'active', targetClass: '12A1', targetSchool: 'THPT A', resultDisplayMode: 'both', hasFixedQuestions: true, ...roomPatch } },
    exam_room_secrets: { P1: { fixedQuestions: Q, ...(roomPatch.hasPassword ? { password: 'bi-mat' } : {}) } },
    ...extra
  });
  globalThis.fetch = db.fetch;
  tokens = { an: await makeToken('an'), binh: await makeToken('binh'), gv: await makeToken('gv') };
}
const call = async (path, who, body, method = 'POST') => {
  const res = await worker.fetch(new Request(`https://example.test${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${tokens[who] || who}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  }), env);
  return { status: res.status, data: await res.json() };
};
const right = (ids) => Object.fromEntries(ids.map(id => [id, { chosenLetter: 'B', chosenText: 'x' }]));
const submit = (who, ids, over = {}) => call('/api/exam/submit', who, {
  roomId: 'P1', examConfig: { type: 'custom', title: 'giả', resultDisplayMode: 'both' }, examQuestions: ids.map(id => ({ id, level: '1' })), answers: right(ids), ...over
});
const enter = (who, password = '') => call('/api/exam/enter', who, { roomId: 'P1', password });
const history = () => Object.values(db.data.exam_history || {});
const all = Q.map(q => q.id);

let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log('  ✔', name); }

console.log('🧪 Phòng có đề cố định');
await check('không đăng nhập hoặc token hỏng: 401, không trả đáp án', async () => {
  await reset();
  for (const who of [null, 'token-hong', 'a.b.c']) {
    const r = await submit(who, all);
    assert.equal(r.status, 401);
    assert.ok(!JSON.stringify(r.data).includes('correctAnswer'));
  }
  assert.equal(history().length, 0);
});
await check('nộp đủ và đúng: 10 điểm, lưu theo mã phòng và hồ sơ trên máy chủ', async () => {
  await reset();
  assert.equal((await enter('an')).status, 200);
  const r = await submit('an', all, { studentClass: '12A9', studentName: 'Tên giả' });
  assert.equal(r.data.score, 10);
  assert.equal(r.data.isSyncedByWorker, true);
  const [h] = history();
  assert.deepEqual([h.uid, h.roomId, h.studentClass, h.studentName, h.title], ['an', 'P1', '12A1', 'An', 'Kiểm tra']);
});
await check('chỉ gửi 1 trong 10 câu: 1 điểm, không phải 10', async () => {
  await reset();
  const r = await submit('an', ['gv0']);
  assert.equal(r.data.score, 1);
  assert.equal(r.data.totalQuestions, 10);
});
await check('gửi 1 câu lặp 10 lần: 1 điểm', async () => {
  await reset();
  assert.equal((await submit('an', Array(10).fill('gv0'))).data.score, 1);
});
await check('thêm câu ngoài phòng thi: không được tính', async () => {
  await reset();
  const extra = Object.keys(answerStore).find(id => id.startsWith('q_12_') && answerStore[id].level === '1');
  const r = await submit('an', [extra], { answers: { [extra]: { chosenLetter: answerStore[extra].answer } } });
  assert.equal(r.data.score, 0);
  assert.ok(!r.data.details.some(d => d.questionId === extra));
});

console.log('🧪 Một học sinh một bài');
await check('nộp lại nhận kết quả đã lưu, không tạo bài mới', async () => {
  await reset();
  const first = await submit('an', ['gv0']);
  const second = await submit('an', all);
  assert.equal(second.data.alreadySubmitted, true);
  assert.equal(second.data.score, first.data.score);
  assert.equal(second.data.submissionId, first.data.submissionId);
  assert.equal(history().length, 1);
  const again = await enter('an');
  assert.deepEqual([again.status, again.data.reason], [403, 'ALREADY_SUBMITTED']);
});
await check('bấm nộp nhiều lần cùng lúc chỉ tạo một bài', async () => {
  await reset();
  const rs = await Promise.all([1, 2, 3, 4].map(() => submit('an', all)));
  assert.ok(rs.every(r => r.status === 200 && r.data.score === 10), JSON.stringify(rs.map(r => r.data.reason || r.data.score)));
  assert.equal(history().length, 1);
});
await check('giáo viên xóa bài: em đó vào phòng và nộp lại được', async () => {
  await reset();
  const first = await submit('an', ['gv0']);
  db.data.exam_history[first.data.submissionId] = { id: first.data.submissionId, isDeleted: true };
  assert.equal((await enter('an')).status, 200);
  assert.equal((await submit('an', all)).data.score, 10);
});
await check('bài nộp từ trước khi có khóa lượt cũng chặn làm lại', async () => {
  await reset({}, { exam_history: { cu: { id: 'cu', uid: 'an', roomId: 'p1', score: 4, title: 'x', date: iso(-MIN), totalQuestions: 10 } } });
  assert.equal((await enter('an')).data.reason, 'ALREADY_SUBMITTED');
  assert.equal((await submit('an', all)).data.score, 4);
});
await check('máy chủ không ghi được Sổ điểm: báo lỗi, nộp lại được, không lộ đáp án', async () => {
  await reset();
  db.fail = (m, p) => m === 'PUT' && p.startsWith('exam_history/');
  const r = await submit('an', all);
  assert.deepEqual([r.status, r.data.reason, r.data.details], [503, 'SAVE_FAILED', undefined]);
  db.fail = () => false;
  assert.equal((await submit('an', all)).data.score, 10);
});
await check('ghi xong nhưng phản hồi thất lạc: nộp lại nhận đúng bài đó', async () => {
  await reset();
  const lost = await submit('an', all);
  assert.equal((await submit('an', [])).data.submissionId, lost.data.submissionId);
});

console.log('🧪 Thời gian, đối tượng, mật khẩu');
await check('phòng đóng, sai lớp, chưa đến giờ, quá hạn: từ chối và không lưu', async () => {
  for (const [patch, who, reason] of [
    [{ status: 'closed' }, 'an', 'CLOSED'],
    [{}, 'binh', 'CLASS_MISMATCH'],
    [{ startTime: iso(60 * MIN) }, 'an', 'NOT_STARTED'],
    [{ endTime: iso(-21 * MIN) }, 'an', 'EXPIRED']
  ]) {
    await reset(patch);
    const r = await submit(who, all);
    assert.deepEqual([r.status, r.data.reason], [403, reason]);
    assert.equal(history().length, 0);
  }
});
await check('vào sát giờ đóng vẫn đủ thời gian làm và nộp', async () => {
  await reset({ endTime: iso(MIN) });
  assert.equal((await enter('an')).status, 200);
  db.data.exam_rooms.P1.endTime = iso(-14 * MIN);
  assert.equal((await submit('an', all)).data.score, 10);
});
await check('giáo viên đóng phòng khi em đang làm: vẫn nộp được trong thời lượng của mình', async () => {
  await reset();
  await enter('an');
  db.data.exam_rooms.P1.status = 'closed';
  assert.equal((await submit('an', all)).data.score, 10);
  await reset({ status: 'closed' }, { exam_attempts: { P1: { an: { enteredAt: Date.now() - 21 * MIN } } } });
  assert.equal((await submit('an', all)).data.reason, 'CLOSED');
});
await check('phòng có mật khẩu: chưa vào phòng thì không nộp được', async () => {
  await reset({ hasPassword: true });
  assert.equal((await submit('an', [])).data.reason, 'NOT_ENTERED');
  assert.equal((await enter('an', 'sai')).data.reason, 'WRONG_PASSWORD');
  assert.equal((await submit('an', [])).data.reason, 'NOT_ENTERED');
  assert.equal((await enter('an', 'bi-mat')).status, 200);
  assert.equal((await submit('an', all)).data.score, 10);
});
await check('không đọc được mật khẩu phòng: từ chối, không cho vào tự do', async () => {
  await reset({ hasPassword: true });
  db.fail = (m, p) => p.startsWith('exam_room_secrets');
  assert.equal((await enter('an')).status, 503);
  assert.equal((await submit('an', all)).status, 503);
});
await check('giáo viên làm thử nhiều lần không bị giới hạn', async () => {
  await reset({ status: 'closed' });
  assert.equal((await submit('gv', all)).data.score, 10);
  assert.equal((await submit('gv', ['gv0'])).data.score, 1);
});

console.log('🧪 Phòng đề ngẫu nhiên');
const mcq = Object.keys(answerStore).filter(id => id.startsWith('q_12_') && answerStore[id].level === '1');
const answersOf = (ids) => Object.fromEntries(ids.map(id => [id, { chosenLetter: answerStore[id].answer }]));
const random = { hasFixedQuestions: false, questionCount: 20 };
await check('đủ 20 câu đúng: 10 điểm; chỉ gửi 2 câu: 1 điểm', async () => {
  for (const [n, score] of [[20, 10], [2, 1]]) {
    await reset(random, { exam_room_secrets: null });
    const ids = mcq.slice(0, n);
    assert.equal((await submit('an', ids, { answers: answersOf(ids) })).data.score, score);
  }
});
await check('câu lạ kèm đáp án tự khai: không có điểm', async () => {
  await reset(random, { exam_room_secrets: null });
  const r = await submit('an', ['bia'], { examQuestions: [{ id: 'bia', level: '1', answer: 'A' }], answers: { bia: { chosenLetter: 'A' } } });
  assert.equal(r.data.score, 0);
});
await check('câu giáo viên vừa thêm chưa có trong bộ nhớ đệm vẫn được chấm', async () => {
  await reset(random, { exam_room_secrets: null });
  const ids = mcq.slice(0, 19);
  await call('/api/exam/submit', 'binh', { examQuestions: [{ id: ids[0] }], answers: {} }); // nạp bộ nhớ đệm khi chưa có câu mới
  db.data.custom_questions = { custom: { 12: [{ id: 'custom_12_moi', level: '1', options: ['w', 'x', 'y', 'z'], answer: 'B' }] } };
  const r = await submit('an', [...ids, 'custom_12_moi'], { answers: { ...answersOf(ids), ...right(['custom_12_moi']) } });
  assert.equal(r.data.score, 10);
});
await check('số câu phải có: đề Bộ GD, theo chủ đề, theo bài, trừ câu đã xóa', () => {
  const [topic, t] = Object.entries(bankCounts['12'].topics)[0];
  const [lesson, n] = Object.entries(t.lessons)[0];
  assert.deepEqual(expectedExamShape({ grade: '12' }), { count: 28, maxPoints: 10 });
  assert.equal(expectedExamShape({ grade: '12', type: 'by_topic', topic, questionCount: 5000 }).count, t.total);
  assert.equal(expectedExamShape({ grade: '12', type: 'by_lesson', topic, lesson, questionCount: 5000 }).count, n);
  assert.equal(expectedExamShape({ grade: '12', type: 'by_lesson', lesson, questionCount: 5000 }, { deletedCount: 3 }).count, n - 3);
  assert.equal(expectedExamShape({ grade: '12', type: 'custom', questionCount: 15 }).count, 15);
});
await check('bảng đếm ngân hàng khớp với dữ liệu hiện tại', () => {
  for (const g of ['10', '11', '12']) {
    const list = JSON.parse(readFileSync(new URL(`../data/grade_${g}.json`, import.meta.url), 'utf8')).filter(q => !q.video_only);
    assert.equal(bankCounts[g].total, list.length, 'chạy lại python scripts/build-answer-store.py');
  }
});

console.log('🧪 Xem đáp án và mã lỗi');
await check('chưa nộp: chỉ xem được sau hạn nộp chung, không phải ngay lúc đóng đề', async () => {
  await reset({ endTime: iso(-MIN) });
  assert.equal((await call('/api/exam/P1/answers', 'an', null, 'GET')).status, 403);
  await reset({ endTime: iso(-21 * MIN) });
  assert.equal((await call('/api/exam/P1/answers', 'an', null, 'GET')).status, 200);
});
await check('mã phòng sai định dạng: 400', async () => {
  assert.equal((await call('/api/exam/%E0%A4/answers', 'an', null, 'GET')).status, 400);
});
await check('lỗi khóa phía máy chủ không bị báo nhầm là hết phiên đăng nhập', async () => {
  await reset();
  clearJwksCache();
  globalThis.fetch = async () => new Response('', { status: 500 });
  assert.equal((await call('/api/auth/verify', 'an')).status, 500);
  setMockJwks([jwk]);
});
await check('Google đổi khóa: tải lại một lần rồi nhận token mới', async () => {
  const next = await createTokenFactory('kid-moi');
  clearJwksCache();
  setMockJwks([jwk]);
  let loads = 0;
  const customFetch = async () => { loads++; return new Response(JSON.stringify({ keys: [jwk, next.jwk] }), { status: 200 }); };
  const ok = await verifyFirebaseIdToken(await next.makeToken('an'), 'on-tap-nghiaedu-tin-hoc', { customFetch });
  assert.equal(ok.uid, 'an');
  const strange = await (await createTokenFactory('kid-la')).makeToken('an');
  await assert.rejects(verifyFirebaseIdToken(strange, 'on-tap-nghiaedu-tin-hoc', { customFetch }), AuthError);
  assert.equal(loads, 1, 'token lạ không được làm máy chủ tải khóa liên tục');
  setMockJwks([jwk]);
});

console.log(`\n🎉 exam-room-worker.test.js: ${passed} ca PASS`);
