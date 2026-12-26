/**
 * js/core/study-core.js — Phép tính của phần tự học (hàm thuần, không DOM, không lưu trữ).
 *
 * Mỗi câu đã làm đúng có `box` (đã nhớ được mấy lần) và `due` (ngày cần hỏi lại, 'YYYY-MM-DD' theo giờ trên máy).
 * Hai trường này nằm ngay trong masteredQuestions[id]. Câu làm sai nằm ở wrongQuestions.
 */
import { questionKey } from './question-bank.js?v=20261226_349';

/** Nhớ được lần thứ mấy -> bao nhiêu ngày sau hỏi lại. */
const INTERVALS = { 1: 1, 2: 3, 3: 10, 4: 30, 5: 60 };
const MAX_BOX = 5;
const OLD_DATA_DAYS = 7;      // câu làm đúng từ trước khi có hạn ôn
const GRACE_DAYS = 7;         // quá hạn chưa tới 7 ngày vẫn coi là đang nhớ
const STRONG_COUNT = 15;
export const DAILY_SIZE = 15;
export const DAILY_MAX = 40;
const DAILY_REVIEW = 10;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

// --- NGÀY ---
export function dayOf(value) {
  const d = new Date(value ?? NaN);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const utc = (day) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day, n) => new Date(utc(day) + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86400000);

// --- HẠN ÔN LẠI ---
export function reviewState(meta) {
  if (isDay(meta?.due)) return { box: Math.min(MAX_BOX, Math.max(1, Number(meta.box) || 1)), due: meta.due };
  const day = dayOf(meta?.masteredAt);
  return { box: 2, due: day ? addDays(day, OLD_DATA_DAYS) : '2000-01-01' };
}

/** Hạn ôn mới sau một lần làm đúng. Làm lại khi chưa đến hạn thì giữ nguyên hạn cũ. */
export function nextReview(prev, { today, wasWrong = false }) {
  if (wasWrong) return { box: 1, due: addDays(today, INTERVALS[1]) };
  if (!prev) return { box: 2, due: addDays(today, INTERVALS[2]) };
  const now = reviewState(prev);
  if (today < now.due) return now;
  const box = Math.min(MAX_BOX, now.box + 1);
  return { box, due: addDays(today, INTERVALS[box]) };
}

// --- MỨC CỦA TỪNG BÀI ---
export const lessonKey = (lesson) => questionKey(lesson);

/**
 * Tóm tắt theo khối và bài: { '10': { <khóa bài>: { due: { <ngày>: số câu }, wrong: số câu } } }.
 * Đây cũng là phần gửi lên Cloud cho giáo viên xem, nên không chứa từng câu trả lời.
 * `lookup(id)` tìm khối/bài cho bản ghi cũ thiếu hai thông tin này.
 */
export function summarizeLessons(mastered, wrong, lookup = () => null) {
  const out = {};
  const at = (item, id) => {
    const src = item?.grade && item?.lesson ? item : lookup(id);
    if (!src?.grade || !src?.lesson) return null;
    const grade = (out[String(src.grade)] ||= {});
    return (grade[lessonKey(src.lesson)] ||= { due: {}, wrong: 0 });
  };
  Object.entries(obj(mastered)).forEach(([id, meta]) => {
    const row = at(meta, id);
    if (!row) return;
    const { due } = reviewState(meta);
    row.due[due] = (row.due[due] || 0) + 1;
  });
  list(wrong).forEach(item => { const row = at(item, item.id); if (row) row.wrong += 1; });
  return out;
}

export function lessonStats(row, today) {
  const stats = { seen: 0, remembered: 0, due: 0, late: 0, wrong: Number(row?.wrong) || 0 };
  const limit = addDays(today, -GRACE_DAYS);
  Object.entries(obj(row?.due)).forEach(([day, count]) => {
    const n = Number(count) || 0;
    if (day <= today) stats.due += n;
    if (day < limit) stats.late += n;
    else stats.remembered += n;
  });
  stats.seen = stats.remembered + stats.late + stats.wrong;
  return stats;
}

/** Cần nhớ được bao nhiêu câu thì coi là vững bài. */
export const lessonTarget = (total) => (total > 0 ? Math.min(STRONG_COUNT, Math.ceil(total * 0.4)) : STRONG_COUNT);

/** 'new' chưa học | 'learning' đang học | 'strong' vững | 'review' cần ôn lại */
export function lessonState(stats, total) {
  if (!stats?.seen) return 'new';
  const trouble = stats.wrong + stats.late;
  if (trouble > stats.remembered) return 'review';
  if (stats.remembered >= lessonTarget(total) && trouble <= stats.seen * 0.2) return 'strong';
  return 'learning';
}

// --- BỘ CÂU MỖI NGÀY ---
// Mới vào bài thì hỏi mức dễ, làm nhiều rồi thì nâng dần
const LEVEL_ORDER = [
  ['1', '2', '3', 'TLN', 'DS', '4'],
  ['2', '3', 'DS', 'TLN', '1', '4'],
  ['3', 'DS', '4', 'TLN', '2', '1']
];
const stageOf = (seen) => (seen < 6 ? 0 : (seen < 14 ? 1 : 2));

function shuffled(items, random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Xếp xen kẽ các bài: mỗi lượt lấy từ bài còn nhiều câu nhất, trừ bài vừa hỏi. */
function interleave(questions, random) {
  const piles = new Map();
  shuffled(questions, random).forEach(q => piles.set(q.lesson, [...(piles.get(q.lesson) || []), q]));
  const out = [];
  let last = null;
  while (out.length < questions.length) {
    const open = [...piles.entries()].filter(([, pile]) => pile.length);
    const others = open.filter(([lesson]) => lesson !== last);
    const [lesson, pile] = (others.length ? others : open).sort((a, b) => b[1].length - a[1].length)[0];
    out.push(pile.pop());
    last = lesson;
  }
  return out;
}

export const dueCount = (mastered, pool, day) => pool.filter(q => obj(mastered)[q.id] && reviewState(mastered[q.id]).due <= day).length;

/**
 * Chọn câu cho hôm nay.
 *   lessons  thứ tự các bài của khối     current  bài lớp đang học tới (câu của bài sau đó không được hỏi)
 *   planned  các bài hôm nay theo lịch ôn thi: câu mới chỉ lấy từ đây
 *   scope    các bài trong kỳ thi: được ôn lại dù nằm sau bài đang học
 *   keep     câu đã làm hôm nay, giữ nguyên ở đầu khi phải chọn lại bộ
 * Trả { ids, review, fresh, later } — later: số câu cần ôn nằm ở bài sau bài đang học.
 */
export function buildDailySet({ pool, lessons, mastered, wrong, current = '', planned = [], scope = [], keep = [], today, size = DAILY_SIZE, random = Math.random }) {
  const m = obj(mastered);
  const byId = new Map(pool.map(q => [q.id, q]));
  const kept = keep.filter(id => byId.has(id));
  const skip = new Set(kept);
  const room = Math.max(0, size - kept.length);

  const reach = lessons.indexOf(current);
  const taught = new Set([...(reach < 0 ? lessons : lessons.slice(0, reach + 1)), ...planned, ...scope]);

  const need = [];
  list(wrong).forEach(w => { if (byId.has(w.id)) need.push({ q: byId.get(w.id), urgency: 5 + 2 * Math.min(5, Number(w.wrongCount) || 1) }); });
  const wrongIds = new Set(need.map(n => n.q.id));
  pool.forEach(q => {
    if (!m[q.id] || wrongIds.has(q.id)) return;
    const { due } = reviewState(m[q.id]);
    if (due <= today) need.push({ q, urgency: daysBetween(due, today) });
  });
  const waiting = need.filter(n => !skip.has(n.q.id));
  const ready = waiting.filter(n => taught.has(n.q.lesson)).sort((a, b) => b.urgency - a.urgency).map(n => n.q);

  // Câu mới: nửa ở bài đang học, nửa ở các bài trước đó (bài yếu trước, bài chưa làm sau cùng)
  const seen = new Map();
  pool.forEach(q => { if (m[q.id] || wrongIds.has(q.id)) seen.set(q.lesson, (seen.get(q.lesson) || 0) + 1); });
  const unseen = new Map();
  shuffled(pool, random).forEach(q => {
    if (!m[q.id] && !wrongIds.has(q.id) && !skip.has(q.id)) unseen.set(q.lesson, [...(unseen.get(q.lesson) || []), q]);
  });
  const summary = summarizeLessons(m, [...wrongIds].map(id => byId.get(id)), id => byId.get(id));
  const grade = String(pool[0]?.grade ?? '');
  const RANK = { review: 0, learning: 1, new: 2, strong: 3 };
  const rank = (lesson) => {
    const total = pool.filter(q => q.lesson === lesson).length;
    return RANK[lessonState(lessonStats(summary[grade]?.[lessonKey(lesson)], today), total)];
  };
  let turns;
  if (planned.length) turns = [...planned];
  else {
    const before = lessons.slice(0, Math.max(0, reach)).map((name, i) => ({ name, i, r: rank(name) }))
      .sort((a, b) => a.r - b.r || b.i - a.i).map(x => x.name);
    turns = reach < 0 ? [...lessons] : before.flatMap(name => [current, name]);
    if (!turns.length) turns = [current];
  }
  const takeNew = (count) => {
    const out = [];
    for (let i = 0, idle = 0; out.length < count && idle < turns.length; i++) {
      const lesson = turns[i % turns.length];
      const pile = unseen.get(lesson) || [];
      if (!pile.length) { idle++; continue; }
      idle = 0;
      const order = LEVEL_ORDER[stageOf(seen.get(lesson) || 0)];
      const at = (q) => { const k = order.indexOf(String(q.level)); return k < 0 ? order.length : k; };
      const pick = pile.reduce((best, q) => (at(q) < at(best) ? q : best));
      pile.splice(pile.indexOf(pick), 1);
      seen.set(lesson, (seen.get(lesson) || 0) + 1);
      out.push(pick);
    }
    return out;
  };

  const review = ready.slice(0, Math.min(room, DAILY_REVIEW));
  const fresh = takeNew(room - review.length);
  if (review.length + fresh.length < room) review.push(...ready.slice(review.length, room - fresh.length));
  return {
    ids: [...kept, ...interleave([...review, ...fresh], random).map(q => q.id)],
    review: review.length,
    fresh: fresh.length,
    later: waiting.length - ready.length
  };
}

// --- LỊCH ÔN TRƯỚC KỲ THI ---
/** Số câu còn phải nhớ thêm ở mỗi bài: [{ name, need, state }] theo thứ tự nên ôn. */
export function lessonNeeds(names, { summary, totals, order, today }) {
  const RANK = { review: 0, new: 1, learning: 2, strong: 3 };
  return list(names).map(name => {
    const stats = lessonStats(obj(summary)[lessonKey(name)], today);
    return { name, need: Math.max(0, lessonTarget(totals[name]) - stats.remembered), state: lessonState(stats, totals[name]) };
  }).sort((a, b) => RANK[a.state] - RANK[b.state] || order.indexOf(a.name) - order.indexOf(b.name));
}

/**
 * Tình hình của lịch ôn hôm nay, tính lại từ kết quả thật.
 * phase: 'study' đang ôn từng bài | 'final' những ngày cuối, tổng ôn | 'today' ngày thi | 'past' đã thi xong
 */
export function planStatus(exam, ctx) {
  if (!exam || !isDay(exam.date)) return null;
  const { today } = ctx;
  const start = isDay(exam.createdAt) ? exam.createdAt : today;
  const span = Math.max(0, daysBetween(start, exam.date));
  const finalDays = span <= 3 ? 0 : Math.min(3, Math.max(1, Math.round(span * 0.15)));
  const daysLeft = daysBetween(today, exam.date);
  const studyDays = Math.max(0, daysLeft - finalDays);
  const needs = lessonNeeds(exam.lessons, ctx);
  const remain = needs.reduce((n, l) => n + l.need, 0);
  const phase = daysLeft < 0 ? 'past' : (daysLeft === 0 ? 'today' : (studyDays > 0 ? 'study' : 'final'));
  const perDay = studyDays > 0 ? Math.ceil(remain / studyDays) : 0;
  const expected = Math.ceil((Number(exam.need) || 0) * (span > finalDays ? studyDays / (span - finalDays) : 0));

  const schedule = [];
  const queue = needs.filter(l => l.need > 0).map(l => ({ ...l }));
  for (let i = 0; i < Math.min(7, Math.max(0, daysLeft)); i++) {
    const lessons = [];
    for (let left = i < studyDays ? perDay : 0; left > 0 && queue.length;) {
      const count = Math.min(left, queue[0].need);
      lessons.push({ name: queue[0].name, count });
      left -= count;
      queue[0].need -= count;
      if (!queue[0].need) queue.shift();
    }
    schedule.push({ day: addDays(today, i), lessons, final: i >= studyDays });
  }
  return {
    phase, daysLeft, finalDays, studyDays, needs, remain, perDay, schedule,
    behind: Math.max(0, remain - expected),
    tooMuch: perDay > DAILY_MAX
  };
}

// --- GỘP HAI MÁY ---
/** Bản mới hơn quyết định lựa chọn và lịch thi; câu đã làm trong ngày ở cả hai máy đều được giữ. */
export function mergeStudyPlan(one, two) {
  const [a, b] = [obj(one), obj(two)];
  if (!Object.keys(a).length) return b;
  if (!Object.keys(b).length) return a;
  const [newer, older] = (Number(a.updatedAt) || 0) >= (Number(b.updatedAt) || 0) ? [a, b] : [b, a];
  const days = { ...obj(older.days) };
  const doneOf = (d) => Object.keys(obj(d?.done)).length;
  Object.entries(obj(newer.days)).forEach(([grade, day]) => {
    const other = days[grade];
    if (!other || String(day?.date) > String(other.date)) days[grade] = day;
    else if (day?.date === other.date) {
      const base = doneOf(other) > doneOf(day) ? other : day;
      const ids = new Set(list(base.ids));
      const done = Object.fromEntries(Object.entries({ ...obj(other.done), ...obj(day.done) }).filter(([id]) => ids.has(id)));
      days[grade] = { ...base, done };
    }
  });
  return { ...newer, lessons: { ...obj(older.lessons), ...obj(newer.lessons) }, days };
}
