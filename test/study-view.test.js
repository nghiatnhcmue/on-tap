/**
 * test/study-view.test.js — Giao diện Bản đồ kiến thức và Lịch ôn thi: trạng thái, câu chữ, biểu mẫu, chống XSS.
 * Chạy: node test/study-view.test.js
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { addEventListener() {}, dispatchEvent() {}, location: { origin: 'https://example.test' } };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };

const { studyMapHtml, lessonCardHtml } = await import('../js/app/study-map.js');
const { checkPlanForm, estimateText, planFormHtml, noPlanHtml, examPlanHtml } = await import('../js/app/study-plan.js');
const { planStatus, addDays, lessonKey, lessonStats, lessonState } = await import('../js/core/study-core.js');
const { lessonsOfGrade } = await import('../js/storage/study.js');

const T = '2026-12-26';
const EVIL = '<img src=x onerror=alert(1)>"\'';
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const count = (html, needle) => html.split(needle).length - 1;
const lesson = (name, row, extra = {}) => {
  const stats = lessonStats(row, T);
  return { topic: 'Chủ đề A', name, total: 40, video: 'a.mp4', checkpoints: [], stats, state: lessonState(stats, 40), ...extra };
};
const known = (n) => ({ due: { '2027-01-20': n }, wrong: 0 });

// ---------- 1. Bản đồ kiến thức ----------
{
  const lessons = [
    lesson('Bài 1', known(15)),
    lesson('Bài 2', { due: { '2027-01-20': 2, [T]: 1 }, wrong: 5 }),
    lesson('Bài 3', known(6), { topic: 'Chủ đề B', video: '' }),
    lesson('Bài 4', null, { topic: 'Chủ đề C' })
  ];
  assert.deepEqual(lessons.map(l => l.state), ['strong', 'review', 'learning', 'new']);
  const html = studyMapHtml(lessons);
  const seen = text(html);
  ['Bản đồ kiến thức', 'Thầy/Cô dạy lớp em xem được mức của từng bài', 'Cần ôn lại', 'Đang học', 'Vững', 'Chưa học'].forEach(s => assert.ok(seen.includes(s), s));
  assert.equal(count(html, 'data-map-practice='), 4);
  assert.equal(count(html, 'data-map-video='), 3, 'bài không có video thì không có nút xem video');
  assert.ok(seen.includes('Đang nhớ 3 câu, 6 câu cần ôn'), 'câu sai và câu đến hạn hôm nay');
  assert.ok(html.includes('width: 40%'), '6 trên 15 câu');
  assert.match(html, /data-map-topic="Chủ đề A" open/);
  assert.match(html, /data-map-topic="Chủ đề B" open/);
  assert.doesNotMatch(html, /data-map-topic="Chủ đề C" open/, 'chủ đề chưa học được gập lại');
  assert.match(studyMapHtml(lessons, new Set(['Chủ đề C'])), /data-map-topic="Chủ đề C" open/, 'giữ chủ đề em đang mở');
  assert.match(studyMapHtml([lesson('Bài 1', null), lesson('Bài 2', null, { topic: 'B' })]), /data-map-topic="Chủ đề A" open/, 'chưa học gì thì mở chủ đề đầu');
  assert.ok(text(studyMapHtml([])).includes('chưa có bài học nào'));

  const evil = studyMapHtml([lesson(EVIL, null, { topic: EVIL })]);
  assert.ok(!evil.includes('<img'), 'tên bài và chủ đề đi qua escapeHtml');
  assert.ok(!lessonCardHtml(lesson(EVIL, known(1)), 0).includes('<img'));
  console.log('  ✔ bản đồ: bốn mức, gập mở theo chủ đề, không chạy mã trong tên bài');
}

// ---------- 2. Biểu mẫu lập lịch ----------
const LESSONS = ['Bài 1', 'Bài 2', 'Bài 3', 'Bài 4'];
const ctx = (summary = {}, today = T) => ({ summary, totals: Object.fromEntries(LESSONS.map(l => [l, 40])), order: LESSONS, today });
{
  assert.deepEqual(checkPlanForm({ name: '  ', date: '2027-01-10', lessons: ['Bài 1'] }, T), { values: { name: 'Kỳ thi', date: '2027-01-10', lessons: ['Bài 1'] }, errors: {} });
  assert.deepEqual(Object.keys(checkPlanForm({ name: 'A', date: '', lessons: [] }, T).errors), ['date', 'lessons']);
  assert.match(checkPlanForm({ date: T, lessons: ['Bài 1'] }, T).errors.date, /từ ngày mai/);
  assert.match(checkPlanForm({ date: '2020-01-01', lessons: ['Bài 1'] }, T).errors.date, /từ ngày mai/);
  assert.equal(checkPlanForm({ name: 'x'.repeat(200), date: '2027-01-10', lessons: ['Bài 1'] }, T).values.name.length, 60);

  assert.match(estimateText({ date: '', lessons: ['Bài 1'] }, ctx()), /^Chọn ngày thi/);
  assert.equal(estimateText({ date: '2027-01-15', lessons: LESSONS }, ctx()), 'Khoảng 4 câu mới mỗi ngày, trong 17 ngày, rồi 3 ngày cuối để tổng ôn.');
  assert.match(estimateText({ date: addDays(T, 1), lessons: LESSONS }, ctx()), /quá nhiều/);
  assert.match(estimateText({ date: '2027-01-15', lessons: ['Bài 1'] }, ctx({ [lessonKey('Bài 1')]: known(15) })), /đã vững/);

  const lessons = LESSONS.map((name, i) => ({ name, topic: i < 2 ? 'A' : 'B', total: 40 }));
  const form = planFormHtml({ values: { name: EVIL, date: '2027-01-10', lessons: ['Bài 1', 'Bài 3', 'Bài 4'] }, lessons, today: T, tomorrow: addDays(T, 1), editing: true, estimate: 'ước tính' });
  assert.ok(!form.includes('<img'));
  assert.match(form, /min="2026-12-27"/);
  assert.equal(count(form, ' checked '), 3);
  assert.ok(text(form).includes('Đã chọn 3/4 bài') && text(form).includes('Đã chọn 1/2 bài') && text(form).includes('Đã chọn 2/2 bài'));
  assert.deepEqual([count(form, '>Chọn cả chủ đề<'), count(form, '>Bỏ chọn chủ đề<')], [1, 1]);
  assert.match(form, /Lưu lịch/);
  assert.match(planFormHtml({ values: { lessons: [] }, lessons, today: T, tomorrow: T }), /Lập lịch</);
  assert.ok(!planFormHtml({ values: { lessons: [EVIL] }, lessons: [{ name: EVIL, topic: EVIL, total: 40 }], today: T, tomorrow: T }).includes('<img'));
  console.log('  ✔ biểu mẫu: kiểm tra ô nhập, ước tính số câu mỗi ngày');
}

// ---------- 3. Thẻ lịch ôn theo từng giai đoạn ----------
{
  const exam = { name: 'Cuối kỳ', date: '2027-01-15', grade: '10', lessons: LESSONS, createdAt: T, need: 60 };
  const card = (today, { summary = {}, ...extra } = {}) => {
    const e = { ...exam, ...extra };
    return examPlanHtml({ ...e, status: planStatus(e, ctx(summary, today)) }, today);
  };
  const first = text(card(T));
  assert.ok(first.includes('Lịch ôn: Cuối kỳ'));
  assert.ok(first.includes('Ngày thi 15/01/2027'));
  assert.ok(first.includes('Còn 20 ngày , mỗi ngày khoảng 4 câu mới'));
  assert.ok(first.includes('Đang kịp lịch'));
  assert.ok(first.includes('7 ngày tới') && first.includes('Hôm nay Bài 1 (4 câu)') && first.includes('27/12'));

  assert.ok(text(card(addDays(T, 1))).includes('Đang kịp lịch'), 'lệch một ngày chưa báo chậm');
  assert.match(text(card(addDays(T, 9))), /Chậm \d+ câu so với lịch/);

  const tight = text(card(T, { date: addDays(T, 1) }));
  assert.ok(tight.includes('Không đủ thời gian cho tất cả các bài') && tight.includes('tối đa 40 câu'));
  assert.ok(!/\(\d+ câu\)/.test(tight), 'không in số câu làm không nổi');
  assert.ok(text(card(T, { date: addDays(T, 1), need: 45, summary: { [lessonKey('Bài 2')]: known(15) } })).includes('đã vững không tính vào số câu này: Bài 2.'));

  const all = Object.fromEntries(LESSONS.map(l => [lessonKey(l), known(15)]));
  const done = text(card(T, { summary: all, need: 0 }));
  assert.ok(done.includes('Em đã vững tất cả các bài') && done.includes('Ôn lại các câu đến hạn') && !done.includes('câu mới'));

  const last = text(card('2027-01-13'));
  assert.ok(last.includes('Còn 2 ngày') && last.includes('Tổng ôn và thi thử') && last.includes('Từ nay đến ngày thi') && !last.includes('Chậm'));
  assert.ok(text(card('2027-01-15')).includes('Hôm nay em thi'));
  const past = text(card('2027-01-16'));
  assert.ok(past.includes('đã qua') && past.includes('Lập lịch mới') && past.includes('Xóa lịch') && !past.includes('Sửa lịch'));

  assert.ok(!card(T, { name: EVIL }).includes('<img'), 'tên kỳ thi do học sinh nhập');
  assert.ok(!examPlanHtml({ ...exam, lessons: [EVIL], status: planStatus({ ...exam, lessons: [EVIL] }, ctx()) }, T).includes('<img'));
  assert.ok(text(noPlanHtml()).includes('Lập lịch ôn thi'));
  const other = noPlanHtml({ ...exam, name: EVIL, grade: '12' });
  assert.ok(text(other).includes('Em đang có lịch ôn khối 12') && !other.includes('data-plan-open') && !other.includes('<img'));
  console.log('  ✔ lịch ôn: đang kịp, chậm, quá sức, đã vững, ngày cuối, ngày thi, đã qua, khối khác');
}

// ---------- 4. Dữ liệu thật của cả ba khối ----------
{
  const manifest = JSON.parse(readFileSync(new URL('../data/manifest.json', import.meta.url), 'utf8'));
  for (const grade of ['10', '11', '12']) {
    const lessons = lessonsOfGrade(manifest, grade).map(l => ({ ...l, stats: lessonStats(null, T), state: 'new' }));
    assert.deepEqual(lessons.map(l => Number(l.name.match(/\d+/)[0])), lessons.map((_, i) => i + 1), `khối ${grade}: bài theo đúng thứ tự trong sách`);
    assert.equal(count(studyMapHtml(lessons), 'data-map-practice='), lessons.length);
    assert.equal(count(planFormHtml({ values: { lessons: [] }, lessons, today: T, tomorrow: T }), 'data-plan-lesson='), lessons.length);
  }
}

console.log('\n🎉 study-view.test.js: PASS');
process.exit(0);
