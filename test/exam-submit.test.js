/**
 * test/exam-submit.test.js
 * Kiểm thử toàn diện quy trình nộp bài thi (Exam Submission Flow):
 * - Worker API: POST /api/exam/submit chấm điểm độc lập (cả có token và không token/khách)
 * - Server grading: MCQ, Đúng/Sai, Trả lời ngắn, chống gian lận xáo trộn đáp án
 * - Client Exam: submitExam thành công, fallback mượt mà khi mất mạng/lỗi server
 */

import assert from 'node:assert/strict';

// 1. Mock browser environment
const storageMap = new Map();
globalThis.localStorage = {
  getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: k => storageMap.delete(k),
  clear: () => storageMap.clear()
};

const domElements = new Map();
function mockEl(id) {
  const el = {
    id,
    disabled: false,
    innerHTML: '',
    textContent: '',
    classList: {
      _classes: new Set(),
      add(...c) { c.forEach(x => this._classes.add(x)); },
      remove(...c) { c.forEach(x => this._classes.delete(x)); },
      contains(x) { return this._classes.has(x); }
    },
    setAttribute(k, v) { this[k] = v; },
    removeAttribute(k) { delete this[k]; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  domElements.set(id, el);
  return el;
}

['btn-submit-exam', 'btn-confirm-submit-exam', 'btn-cancel-submit-exam'].forEach(mockEl);

globalThis.document = {
  getElementById: id => domElements.get(id) || null,
  querySelector: () => null,
  querySelectorAll: () => [],
  body: {
    classList: {
      add() {},
      remove() {}
    }
  }
};

globalThis.window = {
  location: { origin: 'https://on-tap.nghiaedu.workers.dev' },
  dispatchEvent() {},
  addEventListener() {},
  removeEventListener() {}
};

// -----------------------------------------------------------------------------
// TEST 1: Kiểm thử Server Grading độc lập (worker/grading.js)
// -----------------------------------------------------------------------------
console.log('🧪 TEST 1: Server-Authoritative Grading (worker/grading.js)');
const { gradeSubmission } = await import('../worker/grading.js');

const mockAnswerStore = {
  q_mcq_1: {
    id: 'q_mcq_1',
    level: '1',
    answer: 'B',
    options: ['Phương án A', 'Phương án B đúng', 'Phương án C', 'Phương án D']
  },
  q_ds_1: {
    id: 'q_ds_1',
    level: 'DS',
    answer: 'Đ,S,Đ,S',
    options: ['Ý a đúng', 'Ý b sai', 'Ý c đúng', 'Ý d sai']
  },
  q_tln_1: {
    id: 'q_tln_1',
    level: 'TLN',
    answer: 'CPU'
  }
};

// 1a. Thí sinh chọn đúng MCQ theo text (khi đảo phương án)
const subMcq = {
  examConfig: { type: 'bgd_2025' },
  examQuestions: [{ id: 'q_mcq_1', level: '1' }],
  answers: {
    q_mcq_1: { chosenLetter: 'C', chosenText: 'Phương án B đúng' } // Trình duyệt hiển thị C nhưng text là phương án B
  }
};
const resMcq = gradeSubmission(subMcq, { answerStore: mockAnswerStore });
assert.equal(resMcq.details[0].points, 0.25, 'MCQ đảo phương án so khớp đúng theo text phải được 0.25đ');
assert.equal(resMcq.score, 10, 'đề 1 câu làm đúng hết -> quy về thang 10');
assert.equal(resMcq.correctCount, 1);
assert.equal(resMcq.details[0].isCorrect, true);
console.log('  ✔ Chấm MCQ chính xác khi đảo phương án qua chosenText');

// 1b. Thí sinh làm Đúng/Sai: đúng 3 ý -> được 0.5đ theo barem Bộ GD
const subDs = {
  examConfig: { type: 'bgd_2025' },
  examQuestions: [{ id: 'q_ds_1', level: 'DS' }],
  answers: {
    q_ds_1: { choices: ['Đ', 'S', 'Đ', 'Đ'] } // Đúng ý 1, 2, 3; sai ý 4
  }
};
const resDs = gradeSubmission(subDs, { answerStore: mockAnswerStore });
assert.equal(resDs.details[0].points, 0.5, 'Đúng 3 ý DS phải được 0.5 điểm theo thang [0, 0.1, 0.25, 0.5, 1.0]');
assert.equal(resDs.score, 5, '0.5 / tối đa 1.0 -> 5 điểm thang 10');
assert.equal(resDs.details[0].correctSub, 3);
console.log('  ✔ Chấm Đúng/Sai theo barem chuẩn 4 ý [0, 0.1, 0.25, 0.5, 1.0]');

// 1c. Thí sinh làm TLN: chuẩn hóa khoảng trắng và hoa/thường
const subTln = {
  examConfig: { type: 'bgd_2025' },
  examQuestions: [{ id: 'q_tln_1', level: 'TLN' }],
  answers: {
    q_tln_1: { userInput: '  cpu  ' }
  }
};
const resTln = gradeSubmission(subTln, { answerStore: mockAnswerStore });
assert.equal(resTln.details[0].points, 0.25);
assert.equal(resTln.score, 10);
assert.equal(resTln.details[0].isCorrect, true);
console.log('  ✔ Chấm Trả lời ngắn chuẩn hóa khoảng trắng và hoa/thường');

// -----------------------------------------------------------------------------
// TEST 2: Kiểm thử Worker /api/exam/submit Endpoint (worker/index.js)
// -----------------------------------------------------------------------------
console.log('\n🧪 TEST 2: Worker POST /api/exam/submit (Không bắt buộc token khi tự luyện)');
const workerModule = (await import('../worker/index.js')).default;

// 2a. Nộp bài không có token (khách tự do / tự luyện tập): Không được trả 401 nữa!
const unauthReq = new Request('https://on-tap.nghiaedu.workers.dev/api/exam/submit', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    examConfig: { type: 'bgd_2025', title: 'Thi thử' },
    examQuestions: [{ id: 'q_mcq_1', level: '1' }],
    answers: { q_mcq_1: { chosen: 'B' } }
  })
});

const unauthRes = await workerModule.fetch(unauthReq, { ASSETS: null }, null);
assert.equal(unauthRes.status, 200, 'Nộp bài không token phải trả 200 để chấm điểm tự luyện');
const unauthData = await unauthRes.json();
assert.equal(unauthData.success, true);
assert.equal(unauthData.isSyncedByWorker, false, 'Không token thì isSyncedByWorker phải là false');
assert.ok(unauthData.submissionId);
console.log('  ✔ Worker chấp nhận nộp bài tự luyện tập không kèm Bearer token (HTTP 200)');

// 2b. Gửi method GET -> 405 Method Not Allowed
const getReq = new Request('https://on-tap.nghiaedu.workers.dev/api/exam/submit', { method: 'GET' });
const getRes = await workerModule.fetch(getReq, { ASSETS: null }, null);
assert.equal(getRes.status, 405);
console.log('  ✔ Chặn method GET với mã 405 Method Not Allowed');

// 2c. Gửi body không hợp lệ -> 400 Bad Request
const badReq = new Request('https://on-tap.nghiaedu.workers.dev/api/exam/submit', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: 'not a json'
});
const badRes = await workerModule.fetch(badReq, { ASSETS: null }, null);
assert.equal(badRes.status, 400);
console.log('  ✔ Bắt lỗi JSON hỏng trả về mã 400 Bad Request');

// -----------------------------------------------------------------------------
// TEST 3: Kiểm thử Exam.submitExam Client Fallback & Review Rendering
// -----------------------------------------------------------------------------
console.log('\n🧪 TEST 3: Client Exam.submitExam & Review Rendering');
const { Exam } = await import('../js/exam.js');
const { Storage } = await import('../js/storage.js');

const containerMock = {
  innerHTML: '',
  querySelector() { return null; },
  querySelectorAll() { return []; },
  classList: { add() {}, remove() {}, contains() { return false; } }
};

Exam.init(containerMock, [
  { id: 'q1', level: '1', question: 'Câu 1?', options: ['A', 'B', 'C', 'D'], answer: 'A', displayOptions: ['A', 'B', 'C', 'D'], displayAnswer: 'A' },
  { id: 'q2', level: 'DS', question: 'Câu 2?', options: ['a', 'b', 'c', 'd'], answer: 'Đ,S,Đ,S' }
], {});

Exam.examQuestions = [
  { id: 'q1', level: '1', question: 'Câu 1?', options: ['A', 'B', 'C', 'D'], answer: 'A', displayOptions: ['A', 'B', 'C', 'D'], displayAnswer: 'A' },
  { id: 'q2', level: 'DS', question: 'Câu 2?', options: ['a', 'b', 'c', 'd'], answer: 'Đ,S,Đ,S' }
];
Exam.userAnswers = {
  q1: { chosen: 'A' },
  q2: { choices: ['Đ', 'S', 'Đ', 'S'] }
};
Exam.examConfig = { type: 'bgd_2025', title: 'Kiểm tra 15p' };
Exam.examState = 'taking';

// Mock fetch trong api.js giả lập mất kết nối mạng
globalThis.fetch = async () => {
  throw new Error('Network error: Offline mode');
};

// Gọi submitExam khi mất mạng -> Phải tự động fallback chấm điểm cục bộ, KHÔNG ĐƯỢC CHẶN!
await Exam.submitExam(false);

assert.equal(Exam.hasSubmitted, true, 'hasSubmitted phải là true');
assert.equal(Exam.examState, 'submitted');
assert.ok(Exam.examResult, 'examResult phải được tạo thành công');
assert.equal(Exam.examResult.score, 10, 'Câu 1 (0.25) + câu 2 (1.0) = 1.25 / tối đa 1.25 -> 10 điểm');
assert.ok(storageMap.has('tinhoc_exam_history'), 'Lịch sử bài thi phải được lưu an toàn vào Storage');

console.log('  ✔ Exam.submitExam tự động chấm cục bộ và lưu an toàn khi mất mạng');

// Kiểm tra renderReviewItems không bị văng lỗi khi q.question hoặc details từ worker
const reviewHtml = Exam.renderReviewItems(Exam.examResult.details, 'all');
assert.ok(reviewHtml.includes('Câu 1?'));
assert.ok(reviewHtml.includes('Câu 2?'));
console.log('  ✔ renderReviewItems hiển thị câu hỏi và đáp án đầy đủ');
{
  const item = (no, isCorrect) => ({ questionId: `x${no}`, level: '1', isCorrect, question: { id: `x${no}`, level: '1', examIndex: no, question: `Hỏi ${no}`, options: ['a', 'b', 'c', 'd'], answer: 'A' } });
  const order = (filter) => [...Exam.renderReviewItems([item(1, true), item(3, false), item(4, true), item(2, false)], filter).matchAll(/Câu (\d+): (?:Đúng|Sai)/g)].map(m => +m[1]);
  assert.deepEqual(order('all'), [1, 2, 3, 4], 'xem lại theo thứ tự câu học sinh đã làm');
  assert.deepEqual(order('wrong'), [2, 3]);
  console.log('  ✔ phần xem lại xếp theo thứ tự câu trong đề của em');
}

// Hết giờ: nộp tự động (isForced) KHÔNG được ghi là đình chỉ / 0 điểm
Exam.resetState();
Exam.examQuestions = [
  { id: 'q1', level: '1', question: 'Câu 1?', options: ['A', 'B', 'C', 'D'], answer: 'A', displayOptions: ['A', 'B', 'C', 'D'], displayAnswer: 'A' }
];
Exam.userAnswers = { q1: { chosen: 'A' } };
Exam.examConfig = { type: 'custom', title: 'Hết giờ' };
Exam.examState = 'taking';
Exam.totalSeconds = 60;
Exam.remainingSeconds = 0;
await Exam.submitExam(true, 'Hết giờ làm bài');
assert.equal(Exam.examResult.isDisqualified, false, 'hết giờ không phải gian lận');
assert.equal(Exam.examResult.score, 10);
console.log('  ✔ Hết giờ nộp tự động vẫn giữ nguyên điểm');

// "Không giới hạn thời gian" không được rò sang bài sau
Exam.isUnlimitedTime = true;
Exam.elapsedSeconds = 1200;
Exam.resetState();
assert.equal(Exam.isUnlimitedTime, false);
assert.equal(Exam.elapsedSeconds, 0);
console.log('  ✔ resetState xóa chế độ không giới hạn thời gian');

console.log('\n🎉 TOÀN BỘ CÁC BÀI TEST NỘP BÀI THI ĐÃ PASS 100%!');
