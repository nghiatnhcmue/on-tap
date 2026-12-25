/**
 * js/core/arena3d-progress.js — Gộp tiến trình Đấu trường 3D của hai máy (hàm thuần).
 * Hình dạng dữ liệu: ArenaProgress trong arena3d/src/game/progress.ts.
 *
 * Kỷ lục, tầng tháp, sao đã có thì không bao giờ mất; lựa chọn (nhân vật, chế độ...) lấy theo bản `primary`.
 */

const obj = (v) => (v && typeof v === 'object' ? v : {});
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

const SETTINGS = ['hero', 'level', 'mode', 'rounds', 'off', 'rival', 'review'];
const COUNTERS = ['draw', 'wins', 'losses', 'bestCombo'];
const HIGHEST = ['cleared', 'survivalBest', 'blitzBest', 'tfBest', 'bossWins'];
const FASTEST = ['buildTime', 'pairsTime'];

/** Gộp từng khóa của hai bảng số; giá trị 0 hoặc hỏng coi như không có. */
function mergeNumbers(a, b, pick) {
  const out = {};
  [obj(b), obj(a)].forEach(table => Object.entries(table).forEach(([key, value]) => {
    const n = num(value);
    if (n > 0) out[key] = out[key] ? pick(out[key], n) : n;
  }));
  return out;
}

const mergeStars = (a, b) => {
  const out = {};
  new Set([...Object.keys(obj(a)), ...Object.keys(obj(b))]).forEach(grade => {
    const [one, two] = [Object.values(obj(obj(a)[grade])), Object.values(obj(obj(b)[grade]))];
    const row = Array.from({ length: Math.max(one.length, two.length) }, (_, i) => Math.max(num(one[i]), num(two[i])));
    if (row.length) out[grade] = row;
  });
  return out;
};

export function mergeArena3D(primary, secondary) {
  const p = obj(primary);
  const s = obj(secondary);
  if (!Object.keys(p).length) return s;
  if (!Object.keys(s).length) return p;
  const out = {};
  SETTINGS.forEach(key => {
    const value = p[key] ?? s[key];
    if (value !== undefined) out[key] = value;
  });
  COUNTERS.forEach(key => { out[key] = Math.max(num(p[key]), num(s[key])); });
  HIGHEST.forEach(key => { out[key] = mergeNumbers(p[key], s[key], Math.max); });
  FASTEST.forEach(key => { out[key] = mergeNumbers(p[key], s[key], Math.min); });
  out.journey = mergeStars(p.journey, s.journey);
  return out;
}
