/**
 * test/study-streak.test.js — Chuỗi ngày học tính theo ngày trên máy học sinh, không theo giờ UTC.
 * Chạy: node test/study-streak.test.js
 */
import assert from 'node:assert/strict';

process.env.TZ = 'Asia/Ho_Chi_Minh';
const RealDate = Date;
let now = 0;
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [now])); }
  static now() { return now; }
};
const at = (text) => { now = RealDate.parse(`${text}+07:00`); };
at('2026-12-26T06:30:00');
assert.equal(new RealDate(now).getHours(), 6, 'máy chạy test phải nhận múi giờ Việt Nam');

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { addEventListener() {}, dispatchEvent() {}, location: { origin: 'https://example.test' } };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {} };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };

const { localDay } = await import('../js/utils.js');
const { Storage } = await import('../js/storage.js');

assert.deepEqual([localDay(), localDay(-1)], ['2026-12-26', '2026-12-25']);
at('2027-01-01T00:10:00');
assert.deepEqual([localDay(), localDay(-1)], ['2027-01-01', '2026-12-31'], 'qua năm mới');

at('2026-12-24T20:00:00');
Storage.recordDailyActivity();
at('2026-12-25T06:30:00');   // UTC vẫn là ngày 24
assert.deepEqual(Storage.recordDailyActivity(), { streak: 2, lastDate: '2026-12-25', todayCount: 1 }, 'học sớm trước 7 giờ là ngày mới');
at('2026-12-25T21:00:00');
assert.equal(Storage.recordDailyActivity().todayCount, 2, 'sáng và tối cùng một ngày');
at('2026-12-26T06:00:00');
assert.deepEqual(Storage.getStudyStreak(), { streak: 2, lastDate: '2026-12-25', todayCount: 0 }, 'sáng hôm sau chưa học: còn chuỗi, số câu hôm nay về 0');
at('2026-12-27T08:00:00');
assert.equal(Storage.getStudyStreak().streak, 0, 'bỏ một ngày thì hết chuỗi');

console.log('🎉 study-streak.test.js: PASS');
process.exit(0);
