/**
 * js/core/question-bank.js — Gộp phần tùy biến của ngân hàng câu hỏi giữa máy và Cloud (hàm thuần).
 *
 * Cloud /custom_questions:
 *   custom/<khối>/<id>   câu giáo viên thêm mới
 *   modified/<id>        câu gốc đã sửa          deleted/<id>  câu gốc đã xóa
 *   log/<id>             lần đổi gần nhất (ms). Có log mà không còn ở ba nhánh trên = đã xóa / khôi phục gốc,
 *                        nhờ vậy câu đã xóa không sống lại từ máy khác.
 * Mỗi lần chỉ ghi các câu thật sự thay đổi, nên hai giáo viên sửa hai câu khác nhau không đè nhau.
 * Bản cũ lưu custom/<khối> và deleted dạng mảng: vẫn đọc được, câu nào đổi thì chuyển sang dạng mới.
 */

const BASE_ID = /^q_(10|11|12)_\d+$/;
const GRADES = ['10', '11', '12'];

/** Câu có sẵn trong data/grade_*.json (khác với câu giáo viên thêm). */
export const isBaseQuestionId = (id) => BASE_ID.test(String(id || ''));
export const questionKey = (id) => String(id).replace(/[.#$/[\]]/g, '_');

const entriesOf = (v) => (v && typeof v === 'object' ? Object.entries(v) : []);
const toMs = (v) => { const t = typeof v === 'number' ? v : new Date(v || 0).getTime(); return Number.isFinite(t) ? t : 0; };

/** Bank -> Map(khóa -> { id, kind: 'custom'|'modified'|'deleted'|'none', grade, q, ts, paths }). */
function toEntries(bank) {
  const map = new Map();
  const at = (id) => {
    const key = questionKey(id);
    if (!map.has(key)) map.set(key, { id: String(id), kind: 'none', q: null, ts: 0, paths: [] });
    return map.get(key);
  };
  const put = (id, path, fields) => {
    const e = at(id);
    e.paths.push(path);
    Object.assign(e, fields, { ts: Math.max(e.ts, toMs(fields.q?.updatedAt || fields.q?.createdAt)) });
  };
  const customGrade = (q, fallback) => (GRADES.includes(String(q.grade)) ? String(q.grade) : fallback);

  entriesOf(bank?.modified).forEach(([id, q]) => {
    if (!q || typeof q !== 'object') return;
    // Bản cũ xếp nhầm câu mới (câu đóng góp, câu soạn trong phòng thi) vào nhánh "câu gốc được sửa"
    if (isBaseQuestionId(id)) put(id, `modified/${id}`, { kind: 'modified', q: { ...q, id } });
    else put(q.id || id, `modified/${id}`, { kind: 'custom', grade: customGrade(q, '12'), q: { ...q, id: q.id || id, isCustom: true } });
  });
  entriesOf(bank?.custom).forEach(([grade, questions]) => entriesOf(questions).forEach(([key, q]) => {
    if (q?.id) put(q.id, `custom/${grade}/${key}`, { kind: 'custom', grade: customGrade(q, grade), q });
  }));
  entriesOf(bank?.deleted).forEach(([key, id]) => {
    if (id && typeof id !== 'object') put(id, `deleted/${key}`, { kind: isBaseQuestionId(id) ? 'deleted' : 'none', q: null });
  });
  entriesOf(bank?.log).forEach(([key, ts]) => { const e = at(key); e.ts = Math.max(e.ts, toMs(ts)); });
  return map;
}

/** Map -> dạng lưu trên máy: { custom: {10: [], 11: [], 12: []}, modified: {}, deleted: [], log: {} } */
function toLocalBank(map) {
  const bank = { custom: { 10: [], 11: [], 12: [] }, modified: {}, deleted: [], log: {} };
  // Thứ tự cố định để so sánh hai bản bằng JSON (không báo "có thay đổi" khi chỉ khác thứ tự)
  for (const [key, e] of [...map].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (e.kind === 'custom') bank.custom[e.grade].push(e.q);
    else if (e.kind === 'modified') bank.modified[e.id] = e.q;
    else if (e.kind === 'deleted') bank.deleted.push(e.id);
    if (e.ts) bank.log[key] = e.ts;
  }
  GRADES.forEach(g => bank.custom[g].sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt)));
  return bank;
}

export const normalizeQuestionBank = (bank) => toLocalBank(toEntries(bank));

/**
 * Gộp theo lần đổi gần nhất của từng câu.
 * @returns {{bank, patch}} `bank` lưu lại trên máy; `patch` = các đường dẫn cần ghi lên Cloud (rỗng nếu máy không có gì mới)
 */
export function mergeQuestionBanks(localBank, remoteBank) {
  const local = toEntries(localBank);
  const remote = toEntries(remoteBank);
  const merged = new Map(remote);
  const patch = {};
  for (const [key, l] of local) {
    const r = remote.get(key);
    if (r ? l.ts <= r.ts : l.kind === 'none') continue;
    merged.set(key, l);
    (r?.paths || []).forEach(p => { patch[p] = null; });
    if (l.kind === 'custom') patch[`custom/${l.grade}/${key}`] = l.q;
    else if (l.kind === 'modified') patch[`modified/${key}`] = l.q;
    else if (l.kind === 'deleted') patch[`deleted/${key}`] = l.id;
    patch[`log/${key}`] = l.ts || 1;
  }
  return { bank: toLocalBank(merged), patch };
}
