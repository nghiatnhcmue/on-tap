/**
 * test/emasi-exams.test.js — Kiểm thử bộ 12 đề thi thử EMASI Nam Long (Khối 10, 11, 12)
 * và luồng thi thử không cần đăng nhập / chấm điểm qua Worker.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auditQuestion } from '../scripts/audit-questions.mjs';
import { answerStore } from '../worker/data/answer_store.js';
import workerMod from '../worker/index.js';

// Mock tối thiểu browser globals cho js/exam.js
const storageMap = new Map();
globalThis.localStorage = {
  getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: k => storageMap.delete(k)
};
const noopEl = () => ({
  innerHTML: '', textContent: '', value: '', disabled: false, dataset: {},
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  style: { setProperty() {}, removeProperty() {} },
  setAttribute() {}, removeAttribute() {}, remove() {}, appendChild() {},
  querySelector: () => noopEl(), querySelectorAll: () => [], addEventListener() {}
});
globalThis.document = {
  getElementById: () => null,
  createElement: noopEl,
  querySelector: () => null,
  querySelectorAll: () => [],
  body: noopEl(),
  documentElement: noopEl(),
  addEventListener() {}, removeEventListener() {}
};
globalThis.window = {
  location: { origin: 'https://on-tap.nghiaedu.workers.dev' },
  addEventListener() {}, removeEventListener() {}, dispatchEvent() {}
};

const { Exam } = await import('../js/exam.js');
const { resolveUserGrade } = await import('../js/core/emasi-exams.js');

// 0. Kiểm tra resolveUserGrade nhận diện đúng khối từ grade hoặc className (10E, 10I1, 11E, 12E...)
assert.equal(resolveUserGrade({ grade: '10', className: '10I1' }), '10');
assert.equal(resolveUserGrade({ className: '10E' }), '10');
assert.equal(resolveUserGrade({ className: '11E' }), '11');
assert.equal(resolveUserGrade({ className: '12E' }), '12');
assert.equal(resolveUserGrade(null), null);
console.log('  ✔ resolveUserGrade nhận diện chính xác khối từ hồ sơ/tên lớp EMASI');

// 1. Kiểm tra cấu trúc data/emasi_hk1_exams.json
const data = JSON.parse(readFileSync('data/emasi_hk1_exams.json', 'utf8'));
assert.equal(data.unlimited, true);
assert.equal(data.exams.length, 12, 'Phải có đúng 12 đề (4 đề x 3 khối)');

for (const grade of ['10', '11', '12']) {
  const gExams = data.exams.filter(e => e.grade === grade);
  assert.equal(gExams.length, 4, `Khối ${grade} phải có đúng 4 đề`);
  const seenQ = new Set();

  for (const ex of gExams) {
    assert.equal(ex.questions.length, 28, `${ex.id} phải có đủ 28 câu`);
    const mcqs = ex.questions.filter(q => ['1', '2', '3', '4'].includes(q.level));
    const dss = ex.questions.filter(q => q.level === 'DS');
    assert.equal(mcqs.length, 24, `${ex.id} phải có 24 câu MCQ`);
    assert.equal(dss.length, 4, `${ex.id} phải có 4 câu Đúng/Sai`);

    for (const q of ex.questions) {
      const normText = q.question.trim().toLowerCase();
      assert.ok(!seenQ.has(normText), `Không trùng câu hỏi trong Khối ${grade}: ${q.question}`);
      seenQ.add(normText);

      const issues = auditQuestion(q);
      assert.equal(issues.length, 0, `${q.id} có lỗi/cảnh báo: ${JSON.stringify(issues)}`);

      const stored = answerStore[q.id];
      assert.ok(stored, `Thiếu ${q.id} trong worker/data/answer_store.js`);
      assert.equal(stored.answer, q.answer, `Lệch đáp án ${q.id} trong answer_store`);
    }
  }
}
console.log('  ✔ 12 đề (336 câu) hợp lệ 100%, không trùng lặp và khớp kho đáp án Worker');

// 2. Kiểm tra Worker POST /api/exam/submit chấm điểm không cần token cho cả 3 khối
for (const sampleId of ['emasi_10_de1', 'emasi_11_de2', 'emasi_12_de3']) {
  const exam = data.exams.find(e => e.id === sampleId);
  const answers = {};
  for (const q of exam.questions) {
    if (q.level === 'DS') {
      answers[q.id] = { choices: q.answer.split(',') };
    } else {
      const idx = ['A', 'B', 'C', 'D'].indexOf(q.answer);
      answers[q.id] = { chosenLetter: q.answer, chosenText: q.options[idx] };
    }
  }
  const req = new Request('https://on-tap.nghiaedu.workers.dev/api/exam/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      examConfig: { type: 'bgd_2025', title: exam.title, grade: exam.grade },
      examQuestions: exam.questions.map(q => ({ id: q.id, level: q.level, options: q.options })),
      answers
    })
  });
  const res = await workerMod.fetch(req, { ASSETS: null }, null);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.deepEqual(body.unknownIds, [], `${sampleId} không được có unknownIds`);
  assert.equal(body.score, 10, `${sampleId} làm đúng hết phải được 10 điểm`);
  assert.equal(body.part1Score, 6);
  assert.equal(body.part2Score, 4);
}
console.log('  ✔ Worker /api/exam/submit chấm 10/10 không cần đăng nhập cho cả 3 khối');

// 3. Kiểm tra Exam.generateExam giữ thứ tự Phần I (MCQ) trước Phần II (DS) khi đảo câu
// và quy tắc requireAllAnswered: chỉ cho phép nộp khi chọn đủ 28/28 câu (kể cả đủ 4 ý Đ/S)
const k10Ex1 = data.exams.find(e => e.id === 'emasi_10_de1');
Exam.init(noopEl(), k10Ex1.questions, null);
const ok = Exam.generateExam({
  type: 'bgd_2025',
  emasiExamId: k10Ex1.id,
  title: k10Ex1.title,
  grade: '10',
  duration: 50,
  fixedQuestions: k10Ex1.questions,
  preservePartOrder: true,
  requireAllAnswered: true,
  shuffleQuestions: true,
  shuffleOptions: true,
  antiCheat: { enabled: true, maxViolations: 3 }
});
assert.equal(ok, true);
assert.equal(Exam.isProctored, true, 'Thi thử phải bật chống gian lận');
assert.equal(Exam.totalSeconds, 50 * 60, 'Thời gian thi thử phải là 50 phút');
assert.equal(Exam.examQuestions.length, 28);
for (let i = 0; i < 24; i++) {
  assert.ok(['1', '2', '3', '4'].includes(Exam.examQuestions[i].level), `Câu ${i + 1} phải thuộc Phần I MCQ`);
}
for (let i = 24; i < 28; i++) {
  assert.equal(Exam.examQuestions[i].level, 'DS', `Câu ${i + 1} phải thuộc Phần II Đúng/Sai`);
}

// Chưa trả lời câu nào -> chặn nộp thường
await Exam.submitExam(false);
assert.equal(Exam.hasSubmitted, false, 'Chưa làm đủ câu thì không được nộp bài');

// Chọn đủ 24 MCQ, nhưng câu DS đầu mới chọn 2/4 ý -> vẫn tính chưa đủ
for (let i = 0; i < 24; i++) {
  Exam.userAnswers[Exam.examQuestions[i].id] = { chosen: 'A' };
}
Exam.userAnswers[Exam.examQuestions[24].id] = { choices: ['Đ', 'S', '', ''] };
Exam.userAnswers[Exam.examQuestions[25].id] = { choices: ['Đ', 'S', 'Đ', 'S'] };
Exam.userAnswers[Exam.examQuestions[26].id] = { choices: ['Đ', 'S', 'Đ', 'S'] };
Exam.userAnswers[Exam.examQuestions[27].id] = { choices: ['Đ', 'S', 'Đ', 'S'] };
assert.equal(Exam.getCompletedCount(), 27, 'Câu DS mới chọn 2/4 ý không được tính hoàn thành');
assert.equal(Exam.getIncompleteQuestions().length, 1);
await Exam.submitExam(false);
assert.equal(Exam.hasSubmitted, false, 'Thiếu ý trong câu Đúng/Sai cũng không được nộp bài');

// Hoàn thành đủ 28/28 câu -> cho phép nộp
Exam.userAnswers[Exam.examQuestions[24].id] = { choices: ['Đ', 'S', 'Đ', 'S'] };
assert.equal(Exam.getCompletedCount(), 28);
assert.equal(Exam.getIncompleteQuestions().length, 0);
globalThis.fetch = async () => ({ ok: false, status: 503 });
await Exam.submitExam(false);
assert.equal(Exam.hasSubmitted, true, 'Khi chọn đủ 28/28 câu phải cho phép nộp bài');

// Kiểm tra hết giờ (isForced=true) vẫn tự động nộp dù chưa làm đủ câu
Exam.generateExam({
  type: 'bgd_2025',
  emasiExamId: k10Ex1.id,
  title: k10Ex1.title,
  grade: '10',
  duration: 50,
  fixedQuestions: k10Ex1.questions,
  preservePartOrder: true,
  requireAllAnswered: true,
  antiCheat: { enabled: true, maxViolations: 3 }
});
await Exam.submitExam(true, 'Hết giờ làm bài');
assert.equal(Exam.hasSubmitted, true, 'Khi hết giờ bắt buộc phải tự động nộp bài');
Exam.resetState();
console.log('  ✔ Exam.generateExam giữ chuẩn Phần I/II, bật chống gian lận 50p và chỉ nộp khi đủ 28/28 câu');

console.log('\n🎉 emasi-exams.test.js: PASS');
process.exit(0);
