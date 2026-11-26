#!/usr/bin/env node
/**
 * scripts/audit-questions.mjs — Rà soát chất lượng ngân hàng câu hỏi data/grade_{10,11,12}.json.
 *
 *   node scripts/audit-questions.mjs               # in tóm tắt theo loại lỗi
 *   node scripts/audit-questions.mjs --json out.json   # xuất chi tiết từng câu lỗi
 *   node scripts/audit-questions.mjs --strict      # exit 1 nếu còn lỗi mức "error"
 *
 * Mức "error": câu không dùng được / chấm sai. Mức "warn": nên xem lại nội dung.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GRADES = ['10', '11', '12'];
const MCQ_LEVELS = new Set(['1', '2', '3', '4']);
const LETTERS = ['A', 'B', 'C', 'D'];

const norm = s => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
// So khớp trùng: chỉ bỏ khác biệt hoa/thường, khoảng trắng và dấu chấm cuối — GIỮ dấu nháy/ngoặc vì có ý nghĩa trong code
const key = s => norm(s).replace(/\.$/, '');

const RULES = {
  // --- error: câu không dùng được hoặc chấm sai ---
  EMPTY_QUESTION: 'error',
  OPTIONS_NOT_4: 'error',
  EMPTY_OPTION: 'error',
  DUPLICATE_OPTIONS: 'error',
  MCQ_BAD_ANSWER: 'error',
  DS_BAD_ANSWER: 'error',
  UNKNOWN_LEVEL: 'error',
  COUNT_QUESTION_NO_ITEMS: 'error',
  MOJIBAKE: 'error',
  OPTION_HAS_LETTER_PREFIX: 'error',
  DS_STATEMENT_TOO_SHORT: 'error',
  DS_MCQ_STYLE_STEM: 'error',
  VIDEO_STOP_INVALID: 'error',
  EXCEL_DATE_CORRUPTION: 'error',
  UNBALANCED_QUOTES: 'error',
  // --- warn: nên xem lại ---
  DUPLICATE_QUESTION: 'warn',
  PLACEHOLDER_TEXT: 'warn',
  UNBALANCED_MATH: 'warn',
  OPTION_REVEALS_ANSWER: 'warn',
  ALL_OF_ABOVE_NOT_LAST: 'warn',
  DS_ALL_SAME: 'warn'
};

const COUNT_RE = /(có (bao nhiêu|mấy)|bao nhiêu (phát biểu|ý|nhận định|mệnh đề|câu|mục|thao tác|bước)|số (phát biểu|nhận định|mệnh đề|ý) (đúng|sai))/i;
const ENUM_RE = /(\n|\(\s*[1-9ivx]+\s*\)|\b[1-9ivx]+\s*[).]\s|\b[a-d]\s*\)\s|[;:]\s*\S.+[;,]\s*\S.+[;,])/i;
const MOJIBAKE_RE = /(Ã.|Æ°|á»|áº|Ä‘|�|â€|&amp;|&lt;|&gt;|&quot;|&#\d+;|\bundefined\b|\bNaN\b)/;
const PREFIX_RE = /^\s*(?:[A-Da-d]|[1-4])\s*[.)/:-]\s+\S/;
const PLACEHOLDER_RE = /^(phương án|đáp án|lựa chọn|option)\s*[A-D1-4]?\s*$|^\.{2,}$|^(tbd|todo|xxx)$/i;
const MCQ_STEM_RE = /(chọn (đáp án|phương án|câu trả lời)|phương án nào|đáp án nào|nào sau đây (là )?(đúng|sai)\s*\??$)/i;
const ALL_ABOVE_RE = /^(tất cả|cả [abc], [abc] và [abcd]|cả ba|cả bốn|tất cả các (đáp án|phương án|ý))/i;

export function auditQuestion(q, ctx = {}) {
  const issues = [];
  const add = (code, detail = '') => issues.push({ code, severity: RULES[code], detail });
  const level = String(q.level ?? '');
  const question = norm(q.question);
  const options = Array.isArray(q.options) ? q.options : [];
  const answer = norm(q.answer);

  if (!MCQ_LEVELS.has(level) && level !== 'DS' && level !== 'TLN') add('UNKNOWN_LEVEL', level);
  if (question.length < 8) add('EMPTY_QUESTION', question);
  if (MOJIBAKE_RE.test(question)) add('MOJIBAKE', 'question');

  if (level === 'TLN') {
    if (!answer) add('MCQ_BAD_ANSWER', 'TLN không có đáp án');
  } else {
    if (options.length !== 4) add('OPTIONS_NOT_4', `${options.length} phương án`);
    const texts = options.map(norm);
    texts.forEach((t, i) => {
      if (!t) add('EMPTY_OPTION', LETTERS[i]);
      else {
        if (PLACEHOLDER_RE.test(t)) add('PLACEHOLDER_TEXT', `${LETTERS[i]}: ${t}`);
        if (MOJIBAKE_RE.test(t)) add('MOJIBAKE', `option ${LETTERS[i]}`);
        if (PREFIX_RE.test(t)) add('OPTION_HAS_LETTER_PREFIX', `${LETTERS[i]}: ${t.slice(0, 40)}`);
      }
    });
    texts.forEach((t, i) => {
      // Excel tự đổi "1, 2, 3" -> "1, 2, 2003" hoặc ngày tháng khi nhập câu hỏi
      if (/\b(19|20)\d\d\b/.test(t) && !/\b(19|20)\d\d\b/.test(question) && /^[\d\s,.;:/()\-\[\]]+$/.test(t)) add('EXCEL_DATE_CORRUPTION', `${LETTERS[i]}: ${t}`);
      const sq = (t.match(/'/g) || []).length;
      const dq = (t.match(/"/g) || []).length;
      if ((sq % 2 === 1 && !/\w'\w/.test(t)) || dq % 2 === 1) add('UNBALANCED_QUOTES', `${LETTERS[i]}: ${t}`);
    });
    const keys = texts.map(key).filter(Boolean);
    if (new Set(keys).size !== keys.length) add('DUPLICATE_OPTIONS', texts.join(' | ').slice(0, 160));
  }

  if (MCQ_LEVELS.has(level)) {
    if (!/^[A-D]$/.test(answer)) add('MCQ_BAD_ANSWER', answer);
    if (COUNT_RE.test(question) && !ENUM_RE.test(String(q.question))) add('COUNT_QUESTION_NO_ITEMS', question.slice(0, 120));
    const texts = options.map(norm);
    texts.forEach((t, i) => {
      if (ALL_ABOVE_RE.test(t) && i !== 3) add('ALL_OF_ABOVE_NOT_LAST', `${LETTERS[i]}: ${t}`);
    });
    if (/^[A-D]$/.test(answer)) {
      const correct = texts[LETTERS.indexOf(answer)] || '';
      if (/\(đúng\)|đáp án đúng/i.test(correct)) add('OPTION_REVEALS_ANSWER', correct.slice(0, 60));
    }
  }

  if (level === 'DS') {
    const parts = answer.split(',').map(s => s.trim());
    if (parts.length !== 4 || parts.some(p => p !== 'Đ' && p !== 'S')) add('DS_BAD_ANSWER', answer);
    else if (new Set(parts).size === 1) add('DS_ALL_SAME', answer);
    options.map(norm).forEach((t, i) => {
      if (t && t.split(' ').length < 4) add('DS_STATEMENT_TOO_SHORT', `${LETTERS[i]}: ${t}`);
    });
    if (MCQ_STEM_RE.test(question)) add('DS_MCQ_STYLE_STEM', question.slice(0, 120));
  }

  const dollars = (String(q.question) + options.join(' ')).replace(/\\\$/g, '').split('$').length - 1;
  if (dollars % 2 === 1) add('UNBALANCED_MATH', '');

  if (q.video_stop !== null && q.video_stop !== undefined && q.video_stop !== '') {
    const stop = Number(q.video_stop);
    const dur = ctx.durations?.[q.video];
    if (!Number.isFinite(stop) || stop < 0) add('VIDEO_STOP_INVALID', `video_stop=${q.video_stop}`);
    else if (dur && stop > dur - 1) add('VIDEO_STOP_INVALID', `video_stop=${stop}s > thời lượng ${Math.round(dur)}s (${q.video})`);
  }
  return issues;
}

export function auditAll({ durations = {} } = {}) {
  const results = [];
  for (const g of GRADES) {
    const data = JSON.parse(readFileSync(join(ROOT, 'data', `grade_${g}.json`), 'utf8'));
    const seen = new Map();
    data.forEach((q, idx) => {
      const issues = auditQuestion(q, { durations });
      const k = `${q.lesson}::${key(q.question)}::${(q.options || []).map(key).sort().join('|')}`;
      if (seen.has(k)) issues.push({ code: 'DUPLICATE_QUESTION', severity: RULES.DUPLICATE_QUESTION, detail: `trùng ${seen.get(k)}` });
      else seen.set(k, q.id);
      if (issues.length) results.push({ grade: g, index: idx, id: q.id, level: q.level, lesson: q.lesson, question: q.question, options: q.options, answer: q.answer, issues });
    });
  }
  return results;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('audit-questions.mjs')) {
  const args = process.argv.slice(2);
  let durations = {};
  const dIdx = args.indexOf('--durations');
  if (dIdx !== -1) durations = JSON.parse(readFileSync(args[dIdx + 1], 'utf8'));
  const results = auditAll({ durations });
  const byCode = {};
  for (const r of results) for (const i of r.issues) {
    byCode[i.code] = byCode[i.code] || { severity: i.severity, count: 0, grades: {} };
    byCode[i.code].count++;
    byCode[i.code].grades[r.grade] = (byCode[i.code].grades[r.grade] || 0) + 1;
  }
  const rows = Object.entries(byCode).sort((a, b) => (a[1].severity === b[1].severity ? b[1].count - a[1].count : a[1].severity === 'error' ? -1 : 1));
  console.log(`Câu có vấn đề: ${results.length}`);
  for (const [code, v] of rows) console.log(`  [${v.severity}] ${code.padEnd(26)} ${String(v.count).padStart(5)}   ${JSON.stringify(v.grades)}`);
  const jIdx = args.indexOf('--json');
  if (jIdx !== -1) writeFileSync(args[jIdx + 1], JSON.stringify(results, null, 1));
  if (args.includes('--strict') && results.some(r => r.issues.some(i => i.severity === 'error'))) process.exit(1);
}
