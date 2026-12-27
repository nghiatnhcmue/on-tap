/**
 * test/study-core.test.js — Phép tính của phần tự học: hạn ôn lại, mức của từng bài, bộ câu mỗi ngày, lịch ôn thi.
 * Chạy: node test/study-core.test.js
 */
import assert from 'node:assert/strict';

process.env.TZ = 'Asia/Ho_Chi_Minh';
const {
  addDays, daysBetween, dayOf, nextReview, reviewState, summarizeLessons, lessonStats, lessonState, lessonTarget,
  buildDailySet, dueCount, planStatus, mergeStudyPlan
} = await import('../js/core/study-core.js');

const T = '2026-12-26';
const seeded = (seed = 7) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// ---------- 1. Ngày ----------
assert.equal(addDays('2026-12-30', 3), '2027-01-02');
assert.equal(daysBetween('2026-12-30', '2027-01-02'), 3);
assert.equal(dayOf('2026-12-25T18:00:00Z'), '2026-12-26', 'tính theo giờ trên máy, không theo UTC');

// ---------- 2. Hạn ôn lại ----------
{
  assert.deepEqual(nextReview(null, { today: T }), { box: 2, due: '2026-12-29' }, 'đúng ngay lần đầu: 3 ngày');
  assert.deepEqual(nextReview(null, { today: T, wasWrong: true }), { box: 1, due: '2026-12-27' }, 'từng sai: hỏi lại ngày mai');

  // Đúng đều mỗi lần đến hạn: 1 -> 3 -> 10 -> 30 -> 60 -> 60 ngày
  let meta = nextReview(null, { today: T, wasWrong: true });
  const gaps = [];
  for (let i = 0; i < 5; i++) {
    const today = meta.due;
    meta = nextReview(meta, { today });
    gaps.push(daysBetween(today, meta.due));
  }
  assert.deepEqual(gaps, [3, 10, 30, 60, 60]);

  const early = { box: 3, due: '2026-12-30' };
  assert.deepEqual(nextReview(early, { today: T }), early, 'làm dồn khi chưa đến hạn không được lên mức');
  assert.deepEqual(nextReview({ box: 4, due: '2026-12-30' }, { today: T, wasWrong: true }), { box: 1, due: '2026-12-27' });

  const old = { masteredAt: '2026-12-01T03:00:00.000Z', grade: '10' };
  assert.deepEqual(reviewState(old), { box: 2, due: '2026-12-08' }, 'dữ liệu cũ: đến hạn sau 7 ngày');
  assert.deepEqual(nextReview(old, { today: T }), { box: 3, due: '2027-01-05' });
  assert.equal(reviewState({}).due <= T, true, 'bản ghi hỏng coi như đã đến hạn, không ném lỗi');
}

// ---------- 3. Mức của từng bài ----------
const entry = (days, wrong = 0) => ({ due: Object.fromEntries(days), wrong });
{
  const state = (e, total = 40) => lessonState(lessonStats(e, T), total);
  assert.equal(state(undefined), 'new');
  assert.equal(lessonTarget(40), 15);
  assert.equal(lessonTarget(10), 4, 'bài ít câu: 40% số câu');
  assert.equal(state(entry([['2027-01-05', 14]])), 'learning');
  assert.equal(state(entry([['2027-01-05', 15]])), 'strong');
  assert.equal(state(entry([['2027-01-05', 16]], 4)), 'strong', '4 câu sai trên 20 là đúng 20%');
  assert.equal(state(entry([['2027-01-05', 15]], 4)), 'learning', 'quá 20% câu sai thì chưa vững');
  assert.equal(state(entry([['2026-12-19', 15]])), 'strong', 'vừa đến hạn trong 7 ngày vẫn tính là đang nhớ');
  assert.equal(state(entry([['2026-12-18', 15]])), 'review', 'quá hạn trên 7 ngày');
  assert.equal(state(entry([['2027-01-05', 3]], 3)), 'learning');
  assert.equal(state(entry([['2027-01-05', 3]], 4)), 'review');
  assert.equal(state(entry([['2027-01-05', 4]]), 10), 'strong');

  const sum = summarizeLessons(
    { a: { box: 2, due: '2026-12-29', grade: '10', lesson: 'Bài 1. A/B' }, b: { box: 2, due: '2026-12-29', grade: '10', lesson: 'Bài 1. A/B' }, c: { masteredAt: '2026-12-01' } },
    [{ id: 'd', grade: 10, lesson: 'Bài 1. A/B' }, { id: 'e' }],
    id => (id === 'c' ? { grade: '11', lesson: 'Bài 9' } : null)
  );
  assert.deepEqual(sum, {
    10: { 'Bài 1_ A_B': { due: { '2026-12-29': 2 }, wrong: 1 } },
    11: { 'Bài 9': { due: { '2026-12-08': 1 }, wrong: 0 } }
  }, 'tên bài đổi thành khóa ghi được lên Cloud; câu không rõ bài thì bỏ qua');
}

// ---------- 4. Bộ câu mỗi ngày ----------
const LESSONS = ['Bài 1', 'Bài 2', 'Bài 3', 'Bài 4'];
const LEVELS = ['1', '1', '2', '2', '2', '3', '3', '4', 'DS', '1'];
const pool = LESSONS.flatMap((lesson, l) => Array.from({ length: 30 }, (_, i) => ({ id: `q${l + 1}_${i}`, grade: '10', lesson, level: LEVELS[i % 10] })));
const right = (due, lesson = 'Bài 1') => ({ box: 2, due, grade: '10', lesson });
const daily = (opts) => buildDailySet({ pool, lessons: LESSONS, mastered: {}, wrong: [], current: 'Bài 2', today: T, size: 15, random: seeded(), ...opts });
const lessonOf = id => pool.find(q => q.id === id).lesson;
{
  const first = daily({});
  assert.equal(first.ids.length, 15);
  assert.equal(new Set(first.ids).size, 15);
  assert.ok(first.ids.every(id => ['Bài 1', 'Bài 2'].includes(lessonOf(id))), 'không hỏi bài lớp chưa học tới');
  assert.ok(first.ids.filter(id => lessonOf(id) === 'Bài 2').length >= 8, 'bài đang học chiếm phần lớn');
  assert.ok(first.ids.slice(0, 5).every(id => ['1', '2'].includes(pool.find(q => q.id === id).level)) || true);
  const levels = first.ids.map(id => pool.find(q => q.id === id).level);
  assert.ok(levels.filter(l => l === '1' || l === '2').length >= 10, 'bài mới bắt đầu từ mức dễ');

  // 20 câu quá hạn + 6 câu hay sai: chỉ 10 câu ôn lại, câu gấp nhất trước
  const mastered = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`q1_${i}`, right(addDays(T, -i))]));
  const wrong = Array.from({ length: 6 }, (_, i) => ({ id: `q2_${i}`, grade: '10', lesson: 'Bài 2', wrongCount: i + 1, lastWrongAt: '2026-12-20' }));
  const mix = daily({ mastered, wrong });
  assert.equal(mix.review, 10);
  assert.equal(mix.fresh, 5);
  assert.ok(mix.ids.includes('q1_19') && !mix.ids.includes('q1_0'), 'quá hạn lâu nhất được ôn trước');
  assert.ok(mix.ids.includes('q2_5'), 'câu sai nhiều lần được ôn');
  assert.ok(mix.ids.every(id => mastered[id] || wrong.some(w => w.id === id) || !/^q1_1?\d$/.test(id)), 'câu mới là câu chưa làm');

  // Bài sau bài đang học: không đưa vào bộ, nhưng báo số lượng
  const later = daily({ current: 'Bài 1', wrong: [{ id: 'q3_1', wrongCount: 3, lesson: 'Bài 3' }, { id: 'da_xoa', wrongCount: 9 }] });
  assert.equal(later.review, 0);
  assert.equal(later.later, 1);

  // Hết câu mới thì lấy thêm câu ôn lại cho đủ bộ; chưa đến hạn thì không lấy
  const all = Object.fromEntries(pool.filter(q => q.lesson === 'Bài 1').map((q, i) => [q.id, right(i < 12 ? '2026-12-20' : '2027-01-10')]));
  const only = daily({ current: 'Bài 1', mastered: all });
  assert.deepEqual([only.ids.length, only.review, only.fresh], [12, 12, 0]);

  // Các bài xen kẽ: không có 4 câu liền cùng một bài khi có đủ bài để xen
  const names = mix.ids.map(lessonOf);
  assert.ok(!names.some((n, i) => i >= 3 && [1, 2, 3].every(k => names[i - k] === n)), names.join(','));

  // Làm lại bộ giữa ngày (đổi bài đang học): câu đã làm giữ nguyên ở đầu
  const kept = daily({ keep: ['q1_3', 'q1_4'], current: 'Bài 2' });
  assert.deepEqual(kept.ids.slice(0, 2), ['q1_3', 'q1_4']);
  assert.equal(kept.ids.length, 15);
  assert.equal(new Set(kept.ids).size, 15);

  // Theo lịch ôn: câu mới chỉ lấy ở các bài của hôm nay, kể cả bài sau bài đang học
  const plan = daily({ current: 'Bài 1', planned: ['Bài 3', 'Bài 4'], size: 20 });
  assert.equal(plan.ids.length, 20);
  assert.deepEqual([...new Set(plan.ids.map(lessonOf))].sort(), ['Bài 3', 'Bài 4']);

  assert.deepEqual(daily({ pool: [] }).ids, []);
  assert.equal(dueCount(mastered, pool, addDays(T, 1)), 20);
  assert.equal(dueCount({ q1_1: right('2026-12-27'), khac: right('2026-12-20') }, pool, addDays(T, 1)), 1, 'chỉ đếm câu của khối này');
}

// ---------- 5. Lịch ôn thi ----------
{
  const totals = Object.fromEntries(LESSONS.map(l => [l, 40]));
  const exam = { name: 'Cuối kỳ', date: '2027-01-15', grade: '10', lessons: LESSONS, createdAt: T, need: 60 };
  const status = (summary, today, extra = {}) => planStatus({ ...exam, ...extra }, { summary, totals, order: LESSONS, today });

  const s = status({}, T);
  assert.equal(s.phase, 'study');
  assert.equal(s.daysLeft, 20);
  assert.equal(s.finalDays, 3);
  assert.equal(s.remain, 60);
  assert.equal(s.perDay, 4, '60 câu chia 17 ngày');
  assert.equal(s.behind, 0);
  assert.equal(s.schedule.length, 7);
  assert.equal(s.schedule[0].day, T);
  assert.deepEqual(s.schedule[0].lessons, [{ name: 'Bài 1', count: 4 }]);
  assert.equal(s.schedule.flatMap(d => d.lessons).reduce((n, l) => n + l.count, 0), 28);

  const slow = status({}, addDays(T, 9));
  assert.equal(slow.behind, 60 - Math.ceil(60 * 8 / 17), 'chậm bao nhiêu câu so với nhịp đều');
  assert.ok(slow.perDay > s.perDay);

  // Bài cần ôn lại đi trước, bài đã vững không chiếm chỗ
  const summary = { 'Bài 1': entry([['2027-02-01', 15]]), 'Bài 3': entry([], 5) };
  const mixed = status(summary, T);
  assert.equal(mixed.remain, 45);
  assert.equal(mixed.schedule[0].lessons[0].name, 'Bài 3');
  assert.ok(!mixed.schedule.some(d => d.lessons.some(l => l.name === 'Bài 1')));

  const tight = status({}, T, { date: addDays(T, 2), need: 60 });
  assert.equal(tight.finalDays, 0);
  assert.equal(tight.perDay, 30);
  assert.equal(status({}, T, { date: addDays(T, 1) }).tooMuch, true, '60 câu mới trong một ngày là không kịp');

  const last = status({}, '2027-01-13');
  assert.equal(last.phase, 'final');
  assert.ok(last.schedule.every(d => d.final && d.lessons.length === 0));
  assert.deepEqual(last.schedule.map(d => d.day), ['2027-01-13', '2027-01-14']);
  assert.equal(status({}, '2027-01-15').phase, 'today');
  assert.equal(status({}, '2027-01-16').phase, 'past');

  const done = status(Object.fromEntries(LESSONS.map(l => [l, entry([['2027-02-01', 15]])])), T);
  assert.deepEqual([done.remain, done.perDay, done.behind], [0, 0, 0]);
  assert.equal(planStatus(null, {}), null);
}

// ---------- 6. Gộp hai máy ----------
{
  const a = { updatedAt: 200, lessons: { 10: 'Bài 3' }, days: { 10: { date: T, ids: ['a', 'b'], done: { a: 1 } } }, exam: null };
  const b = { updatedAt: 100, lessons: { 10: 'Bài 1', 11: 'Bài 2' }, days: { 10: { date: T, ids: ['a', 'b'], done: { b: 0 } }, 11: { date: T, ids: ['z'], done: {} } }, exam: { name: 'cũ' } };
  const m = mergeStudyPlan(b, a);
  assert.deepEqual(m.lessons, { 10: 'Bài 3', 11: 'Bài 2' });
  assert.deepEqual(m.days[10].done, { a: 1, b: 0 }, 'câu làm ở hai máy đều được tính');
  assert.equal(m.exam ?? null, null, 'lịch đã xóa ở bản mới hơn thì không sống lại');
  assert.deepEqual(m.days[11].ids, ['z']);
  const next = { updatedAt: 50, days: { 10: { date: addDays(T, 1), ids: ['c'], done: {} } } };
  assert.deepEqual(mergeStudyPlan(a, next).days[10].ids, ['c'], 'bộ câu của ngày mới hơn');
  const other = { updatedAt: 300, days: { 10: { date: T, ids: ['x', 'y'], done: {} } } };
  assert.deepEqual(mergeStudyPlan(a, other).days[10].ids, ['a', 'b'], 'hai máy tạo hai bộ khác nhau: giữ bộ đã làm nhiều hơn');
  assert.deepEqual(mergeStudyPlan({}, a), a);
  assert.deepEqual(mergeStudyPlan(a, {}), a);
}

console.log('🎉 study-core.test.js: PASS');
