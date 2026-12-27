/**
 * test/video-clip.test.js — Xem lại đoạn video khi làm sai (js/ui/video-clip.js) và phiên học có tổng kết (js/practice.js).
 * Chạy: node test/video-clip.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });

const { clipFor, clipButtonHtml } = await import('../js/ui/video-clip.js');
const { Practice } = await import('../js/practice.js');
const { Storage } = await import('../js/storage.js?v=' + (await import('../js/version.js')).BUILD);

// ---------- 1. Chọn đoạn video ----------
const lessons = [
  { name: 'Bài 1: Hệ điều hành', video: 'TIN11-BAI1.mp4', checkpoints: [76, 152, 228, 294] },
  { name: 'Bài 2', video: 'TIN11-BAI2.mp4', checkpoints: [] },
  { name: 'Bài 3', video: '', checkpoints: [] }
];
const q = (extra = {}) => ({ id: 'q_11_1', grade: '11', lesson: 'Bài 1: Hệ điều hành', level: '1', question: 'Q', options: ['1', '2', '3', '4'], answer: 'A', ...extra });
const span = (question) => { const c = clipFor(question, lessons); return c && [c.video, c.start, c.end]; };
{
  assert.deepEqual(clipFor(q({ video: 'TIN11-BAI1.mp4', video_stop: 228 }), lessons), { video: 'TIN11-BAI1.mp4', lesson: 'Bài 1: Hệ điều hành', start: 152, end: 228 });
  assert.deepEqual(span(q({ video: 'TIN11-BAI1.mp4', video_stop: 76 })), ['TIN11-BAI1.mp4', 0, 76], 'mốc đầu tiên: phát từ đầu video');
  assert.deepEqual(span(q({ video: 'tin11-bai1.MP4', video_stop: '2:32' })), ['TIN11-BAI1.mp4', 76, 152], 'tên khác hoa thường, mốc ghi dạng phút:giây');
  assert.deepEqual(span(q({ video: 'TIN11-BAI1.mp4', video_stop: 200 })), ['TIN11-BAI1.mp4', 152, 200], 'mốc không có trong danh sách của bài');
  for (const stop of [undefined, null, '', 0, 'abc']) assert.deepEqual(span(q({ video: 'TIN11-BAI1.mp4', video_stop: stop })), ['TIN11-BAI1.mp4', 0, null], 'không có mốc thì mở cả bài');
  assert.deepEqual(span(q()), ['TIN11-BAI1.mp4', 0, null], 'câu không ghi video: lấy video của bài');
  assert.deepEqual(span(q({ video: 'rieng.mp4', lesson: 'Bài lạ', video_stop: 60 })), ['rieng.mp4', 0, 60]);
  assert.equal(clipFor(q({ lesson: 'Bài 3' }), lessons), null);
  assert.equal(clipFor(q({ lesson: 'Bài lạ' }), lessons), null);
  assert.equal(clipFor(null, lessons), null);
  assert.equal(clipFor(q({ lesson: '' }), undefined), null);

  // Giáo viên đặt lại các mốc của bài
  Storage.saveCustomVideoQuestions('11', 'TIN11-BAI1.mp4', [{ id: 'q_11_1', video_stop: 100 }, { id: 'q_11_9', video_stop: '0:40' }]);
  assert.deepEqual(span(q({ video: 'TIN11-BAI1.mp4', video_stop: 228 })), ['TIN11-BAI1.mp4', 40, 100], 'theo mốc giáo viên đặt cho đúng câu đó');
  assert.deepEqual(span(q({ id: 'q_11_2', video: 'TIN11-BAI1.mp4', video_stop: 228 })), ['TIN11-BAI1.mp4', 100, 228]);
  assert.deepEqual(span(q({ grade: '10', video: 'TIN11-BAI1.mp4', video_stop: 228 })), ['TIN11-BAI1.mp4', 152, 228], 'mốc riêng chỉ áp dụng cho khối của giáo viên đó');
  console.log('  ✔ chọn đúng đoạn video cho từng câu');
}
assert.match(clipButtonHtml(q()), /data-video-clip="q_11_1"/);
assert.match(clipButtonHtml(q({ id: '"><img src=x>' })), /data-video-clip="&quot;&gt;&lt;img/);
assert.equal(clipButtonHtml({ id: 'tu_soan_1', question: 'Q' }), '', 'câu tự soạn không rõ bài thì không hiện nút');

// ---------- 2. Ghi kết quả ----------
const makeBox = () => {
  const box = { innerHTML: '', listeners: 0, querySelector: () => null, querySelectorAll: () => [], addEventListener() { box.listeners++; } };
  return box;
};
const set = ['a', 'b', 'c'].map((id, i) => q({ id, question: `Câu hỏi ${id}`, level: i === 1 ? 'DS' : '1', answer: i === 1 ? 'Đ,Đ,S,S' : 'A' }));
const box = makeBox();
const calls = [];
const record = Storage.recordPracticeResult;
Storage.recordPracticeResult = (ok, item) => calls.push(['luu', item.id, ok]);

Practice.init(box, set, null);
Practice.setQuestions(set);
assert.equal(Practice.session, null);
Practice.recordAnswer(Practice.filteredQuestions[0], true);
assert.deepEqual(calls, [['luu', 'a', true]]);
calls.length = 0;

// ---------- 3. Phiên học ----------
const finished = [];
Practice.viewMode = 'list';
Practice.shuffleQuestions = true;
const begin = (extra = {}) => Practice.startSession(set, {
  title: 'Bài ôn hôm nay', offset: 6, total: 9,
  onAnswer: (item, ok) => calls.push(['phien', item.id, ok]), onFinish: r => finished.push(r), ...extra
});
const reply = (i, ok) => {
  const item = Practice.filteredQuestions[i];
  Practice.userAnswers[item.id] = { isCorrect: ok };
  Practice.recordAnswer(item, ok);
};
assert.equal(begin(), true);
assert.deepEqual(Practice.filteredQuestions.map(x => x.id), ['a', 'b', 'c'], 'giữ thứ tự câu đã chọn dù đang bật đảo câu');
assert.match(box.innerHTML, /7<\/span> \/ 9/);
assert.ok(!box.innerHTML.includes('btn-view-list'), 'phiên học chỉ có chế độ thẻ');
assert.ok(box.innerHTML.includes('Bài ôn hôm nay'));

reply(0, true);
assert.deepEqual(calls, [['phien', 'a', true], ['luu', 'a', true]], 'phiên ghi trước, lưu và đẩy Cloud sau');
assert.equal(Practice.nextStep().kind, 'next');
Practice.goNext();
Practice._lastNavTime = 0;               // qua khoảng chặn bấm dồn
Practice.goNext();                       // bỏ qua câu b
assert.equal(Practice.currentIndex, 2);
assert.match(box.innerHTML, /9<\/span> \/ 9/);
assert.deepEqual([Practice.nextStep().kind, Practice.nextStep().label], ['skipped', 'Còn 2 câu chưa làm']);
reply(2, false);
assert.equal(Practice.nextStep().label, 'Còn 1 câu chưa làm');
Practice.goNext();
assert.equal(Practice.currentIndex, 1, 'về câu chưa làm đầu tiên');
assert.equal(finished.length, 0);
reply(1, false);
assert.deepEqual([Practice.nextStep().kind, Practice.nextStep().label], ['finish', 'Xem tổng kết']);
Practice.goNext();
Practice.goNext();
assert.equal(finished.length, 1, 'bấm hai lần chỉ tổng kết một lần');
assert.deepEqual([finished[0].total, finished[0].correct, finished[0].wrongQuestions.map(x => x.id)], [3, 1, ['b', 'c']]);
assert.equal(Practice.session, null);
assert.equal(Practice.viewMode, 'list', 'chế độ xem em đã chọn trước đó không đổi');
box.innerHTML = 'BẢNG TỔNG KẾT';
Practice._lastNavTime = 0;
Practice.safeNavigate('next');
Practice.safeNavigate('prev');
assert.equal(box.innerHTML, 'BẢNG TỔNG KẾT', 'phím mũi tên không vẽ đè lên bảng tổng kết');

// Câu cuối là câu duy nhất chưa làm: nút tổng kết chờ em trả lời
Practice.startSession(set.slice(0, 1), {});
assert.deepEqual([Practice.nextStep().kind, Practice.nextStep().label], ['wait', 'Xem tổng kết']);
assert.match(box.innerHTML, /1<\/span> \/ 1/);
Practice.goNext();
assert.ok(Practice.session, 'chưa trả lời thì chưa kết thúc');
assert.equal(Practice.startSession([], {}), false, 'không có câu nào thì không mở phiên');

for (const leave of [() => Practice.setQuestions(set), () => Practice.filter('11'), () => Practice.init(box, set, null), () => Practice.endSession(), () => Practice.setShuffle(false, true)]) {
  begin();
  assert.ok(Practice.session);
  leave();
  assert.equal(Practice.session, null);
}
calls.length = 0;
Practice.setQuestions(set);
Practice.recordAnswer(Practice.filteredQuestions[0], false);
assert.deepEqual(calls.map(c => c[0]), ['luu'], 'hết phiên thì không gọi vào phiên cũ');
begin({ onAnswer() { throw new Error('lỗi của phiên'); } });
calls.length = 0;
reply(0, true);
assert.deepEqual(calls, [['luu', 'a', true]], 'phiên lỗi vẫn phải lưu kết quả');
assert.equal(box.listeners, 1, 'chỉ gắn một trình nghe cho nút video dù vẽ lại nhiều lần');
Storage.recordPracticeResult = record;
console.log('  ✔ phiên học: thứ tự ghi, câu bỏ qua, tổng kết, thoát phiên');

// ---------- 4. Nút video ở kết quả câu sai ----------
Practice.setQuestions(set);
const [a, b] = Practice.filteredQuestions;
const has = (html) => html.includes('data-video-clip');
assert.ok(has(Practice.renderMCQOptions(a, { chosen: 'B', isCorrect: false })));
assert.ok(!has(Practice.renderMCQOptions(a, { chosen: 'A', isCorrect: true })));
assert.ok(!has(Practice.renderMCQOptions(a, null)), 'chưa trả lời thì chưa hiện');
assert.ok(has(Practice.renderTrueFalseOptions(b, { choices: ['Đ', 'Đ', 'S', 'Đ'], correctSubCount: 3, points: 0.5, isCorrect: false })));
assert.ok(!has(Practice.renderTrueFalseOptions(b, { choices: ['Đ', 'Đ', 'S', 'S'], correctSubCount: 4, points: 1, isCorrect: true })));
assert.ok(has(Practice.renderShortAnswerInput(a, { input: 'x', isCorrect: false })));

// Xem lại bài thi
const { Exam } = await import('../js/exam.js');
const details = [{ questionId: 'a', isCorrect: false, userChoice: 'B', question: a }, { questionId: 'c', isCorrect: true, userChoice: 'A', question: set[2] }];
const review = Exam.renderReviewItems(details, 'all');
assert.equal(review.split('data-video-clip').length - 1, 1, 'chỉ câu sai có nút');
assert.ok(has(Exam.renderReviewItems(details, 'wrong')));
assert.ok(!has(Exam.renderReviewItems(details, 'correct')));
console.log('  ✔ nút xem lại video chỉ có ở câu sai');

console.log('\n🎉 video-clip.test.js: PASS');
process.exit(0);
