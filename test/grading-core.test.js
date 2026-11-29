/**
 * test/grading-core.test.js — Lõi chấm điểm dùng chung (Worker + client) và các lỗi đã sửa 29/11/2026:
 * hết giờ không phải gian lận, thang điểm luôn quy về 10, câu Đúng/Sai giáo viên soạn, TLN số thập phân,
 * vào phòng thi đúng số câu.
 * Chạy: node test/grading-core.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

const Core = await import('../js/core/grading-core.js');
const { gradeSubmission: workerGrade } = await import('../worker/grading.js');

const mcq = (id, answer = 'A') => ({ id, level: '2', answer, options: [`${id}-a`, `${id}-b`, `${id}-c`, `${id}-d`] });
const ds = (id, answer = 'Đ,S,Đ,S') => ({ id, level: 'DS', answer, options: ['ý a', 'ý b', 'ý c', 'ý d'] });
const pick = (q, letter) => ({ chosenLetter: letter, chosenText: q.options['ABCD'.indexOf(letter)] });

function build(questions) {
  const map = {};
  questions.forEach(q => { map[q.id] = q; });
  return map;
}
function submission(type, questions, answerFn) {
  const answers = {};
  questions.forEach(q => { const a = answerFn(q); if (a) answers[q.id] = a; });
  return { examConfig: { type }, examQuestions: questions.map(q => ({ id: q.id, level: q.level, options: q.options })), answers };
}

// 1. Đề chuẩn Bộ GD 24 MCQ + 4 DS: điểm giữ nguyên barem 0.25/câu
{
  const qs = [...Array.from({ length: 24 }, (_, i) => mcq(`m${i}`)), ...Array.from({ length: 4 }, (_, i) => ds(`d${i}`))];
  const bank = build(qs);
  const allRight = Core.gradeSubmission(submission('bgd_2025', qs, q => (q.level === 'DS' ? { choices: ['Đ', 'S', 'Đ', 'S'] } : pick(q, 'A'))), { answerStore: bank });
  assert.equal(allRight.score, 10);
  assert.equal(allRight.maxPoints, 10);
  const mcqOnly = Core.gradeSubmission(submission('bgd_2025', qs, q => (q.level === 'DS' ? null : (q.id < 'm20' || q.id.length === 2 ? pick(q, 'A') : pick(q, 'B')))), { answerStore: bank });
  const right = qs.filter(q => q.level !== 'DS' && (q.id < 'm20' || q.id.length === 2)).length;
  assert.equal(mcqOnly.score, Math.round(right * 0.25 * 100) / 100, 'đề chuẩn: mỗi câu đúng 0.25 như cũ');
  console.log('  ✔ đề chuẩn 28 câu giữ nguyên barem 0.25 điểm/câu, tối đa 10');
}

// 2. Phòng bgd_2025 chỉ 20 câu MCQ: trước đây trần 5 điểm
{
  const qs = Array.from({ length: 20 }, (_, i) => mcq(`r${i}`));
  const res = Core.gradeSubmission(submission('bgd_2025', qs, q => pick(q, 'A')), { answerStore: build(qs) });
  assert.equal(res.score, 10, 'làm đúng hết phải được 10');
  console.log('  ✔ phòng bgd_2025 20 câu làm đúng hết = 10 (trước đây 5)');
}

// 3. Đề hỗn hợp 26 MCQ + 4 DS (không phải bgd): trước đây vượt 10 rồi bị kẹp
{
  const qs = [...Array.from({ length: 26 }, (_, i) => mcq(`x${i}`)), ...Array.from({ length: 4 }, (_, i) => ds(`y${i}`))];
  const res = Core.gradeSubmission(submission('by_lesson', qs, q => {
    if (q.level === 'DS') return { choices: ['Đ', 'S', 'Đ', 'S'] };
    return Number(q.id.slice(1)) < 18 ? pick(q, 'A') : pick(q, 'C'); // 18/26 MCQ đúng
  }), { answerStore: build(qs) });
  assert.equal(res.score, Math.round((18 + 4) / 30 * 10 * 100) / 100, 'mỗi câu cùng trọng số');
  assert.ok(res.score < 10);
  console.log('  ✔ đề hỗn hợp: sai 8 câu MCQ không còn được 10 điểm');
}

// 4. Hết giờ KHÔNG phải gian lận (kể cả khi client cũ gửi cờ đình chỉ kèm lý do hết giờ)
{
  const qs = [mcq('t1'), mcq('t2')];
  const sub = submission('custom', qs, q => pick(q, 'A'));
  const timeUp = Core.gradeSubmission({ ...sub, proctor: { isDisqualified: true, disqualifiedReason: Core.TIME_UP_REASON } }, { answerStore: build(qs) });
  assert.equal(timeUp.isDisqualified, false);
  assert.equal(timeUp.score, 10);
  const cheat = Core.gradeSubmission({ ...sub, proctor: { isDisqualified: true, disqualifiedReason: 'Rời màn hình 3 lần' } }, { answerStore: build(qs) });
  assert.equal(cheat.isDisqualified, true);
  assert.equal(cheat.score, 0);
  assert.equal(cheat.rawScore, 10);
  console.log('  ✔ hết giờ giữ điểm; vi phạm quy chế thật vẫn bị đình chỉ');
}

// 5. Câu Đúng/Sai giáo viên soạn: dạng subItems và dạng 'a:Đ, b:S, ...'
{
  const manual = {
    id: 'manual_q_1', level: 'DS', options: [], answer: 'a:Đ, b:S, c:Đ, d:Đ',
    subItems: [
      { letter: 'a', content: 'Ý một', isCorrect: true }, { letter: 'b', content: 'Ý hai', isCorrect: false },
      { letter: 'c', content: 'Ý ba', isCorrect: true }, { letter: 'd', content: 'Ý bốn', isCorrect: true }
    ]
  };
  const n = Core.normalizeQuestionForGrading(manual);
  assert.deepEqual(n.options, ['Ý một', 'Ý hai', 'Ý ba', 'Ý bốn'], 'có phương án để hiển thị nút Đúng/Sai');
  assert.equal(n.answer, 'Đ,S,Đ,Đ');
  const wordImport = { id: 'w_1', level: 'DS', options: [], answer: 'A', subItems: manual.subItems };
  assert.equal(Core.normalizeQuestionForGrading(wordImport).answer, 'Đ,S,Đ,Đ', 'đáp án "A" của Word -> lấy từ isCorrect');
  const res = Core.gradeSubmission({ examConfig: { type: 'custom' }, examQuestions: [{ id: 'manual_q_1', level: 'DS' }], answers: { manual_q_1: { choices: ['Đ', 'S', 'Đ', 'Đ'] } } },
    { customAnswersMap: { manual_q_1: manual } });
  assert.equal(res.details[0].correctSub, 4);
  assert.equal(res.score, 10);
  assert.deepEqual(Core.parseTrueFalseAnswer('Đúng, Sai, đ, s'), ['Đ', 'S', 'Đ', 'S']);
  assert.equal(Core.parseTrueFalseAnswer('A'), null);
  console.log('  ✔ câu Đúng/Sai nhập tay / Word chấm đúng');
}

// 6. Trả lời ngắn
{
  assert.equal(Core.checkShortAnswer('15', '1.5'), false, 'không được xóa dấu thập phân');
  assert.equal(Core.checkShortAnswer('1,5', '1.5'), true);
  assert.equal(Core.checkShortAnswer('1.50', '1,5'), true);
  assert.equal(Core.checkShortAnswer(' C P U ', 'cpu'), true);
  assert.equal(Core.checkShortAnswer('', ''), false);
  assert.equal(Core.checkShortAnswer('0x10', '16'), false);
  console.log('  ✔ TLN: 1,5 = 1.5 nhưng 15 ≠ 1.5');
}

// 7. Câu không có đáp án phía máy chủ -> báo unknownIds
{
  const res = Core.gradeSubmission({ examConfig: { type: 'custom' }, examQuestions: [{ id: 'custom_12_x', level: '2', options: ['a', 'b', 'c', 'd'] }], answers: { custom_12_x: { chosenLetter: 'C', chosenText: 'c' } } }, { answerStore: {} });
  assert.deepEqual(res.unknownIds, ['custom_12_x']);
  console.log('  ✔ báo câu thiếu đáp án phía máy chủ (unknownIds)');
}

// 8. Worker và client cho cùng kết quả trên cùng bài nộp
{
  const qs = [mcq('p1', 'B'), mcq('p2', 'C'), ds('p3')];
  const sub = submission('bgd_2025', qs, q => (q.level === 'DS' ? { choices: ['Đ', 'S', 'S', 'S'] } : pick(q, 'B')));
  const viaWorker = workerGrade(sub, { answerStore: build(qs) });
  const viaClient = Core.gradeSubmission(sub, { answerStore: {}, customAnswersMap: build(qs) });
  assert.equal(viaWorker.score, viaClient.score);
  assert.deepEqual(viaWorker.details.map(d => d.isCorrect), viaClient.details.map(d => d.isCorrect));
  console.log('  ✔ Worker và chấm dự phòng ở client cho cùng điểm');
}

// 9. Khôi phục điểm bài cũ bị chấm 0 vì hết giờ
{
  const { repairTimeUpResult } = await import('../js/storage/results.js');
  const fixed = repairTimeUpResult({ id: 'e1', score: 0, rawScore: 7.25, isDisqualified: true, disqualifiedReason: 'Hết giờ làm bài' });
  assert.equal(fixed.score, 7.25);
  assert.equal(fixed.isDisqualified, false);
  const cheat = { id: 'e2', score: 0, rawScore: 9, isDisqualified: true, disqualifiedReason: 'Đình chỉ thi do vi phạm quy chế' };
  assert.equal(repairTimeUpResult(cheat), cheat, 'bài vi phạm thật giữ nguyên');
  store.set('tinhoc_exam_history', JSON.stringify([{ id: 'e1', score: 0, rawScore: 6, isDisqualified: true, disqualifiedReason: 'Hết giờ làm bài' }]));
  const { Storage } = await import('../js/storage.js');
  assert.equal(Storage.getExamHistory()[0].score, 6, 'sổ điểm / vinh danh đọc qua getExamHistory thấy điểm thật');
  console.log('  ✔ bài cũ bị chấm 0 vì hết giờ được trả lại điểm gốc');
}

// 10. Vào phòng thi: cấu hình có `count` (trước đây truyền nhầm questionCount)
{
  const { buildRoomExamConfig } = await import('../js/exam-rooms.js');
  const cfg = buildRoomExamConfig({ id: 'P1', title: 'KT 15p', grade: '10', type: 'by_lesson', questionCount: 12, randomExamCode: false, examCode: '204' });
  assert.equal(cfg.count, 12);
  assert.equal(cfg.examCode, '204');
  assert.equal(cfg.roomId, 'P1');
  const fixedCfg = buildRoomExamConfig({ id: 'P2', fixedQuestions: [{ id: 'm', level: 'DS', options: [], subItems: [{ content: 'x', isCorrect: true }, { content: 'y', isCorrect: false }, { content: 'z', isCorrect: true }, { content: 't', isCorrect: false }] }] });
  assert.equal(fixedCfg.count, 1);
  assert.equal(fixedCfg.fixedQuestions[0].answer, 'Đ,S,Đ,S');
  assert.equal(fixedCfg.examCode, undefined, 'mã đề riêng -> generateExam tự cấp');
  console.log('  ✔ vào phòng thi dùng đúng số câu của phòng');
}

console.log('\n🎉 grading-core.test.js: PASS');
process.exit(0);
