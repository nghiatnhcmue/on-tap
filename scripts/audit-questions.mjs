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
  TEXT_GLUED: 'error',
  TEXT_GAP: 'error',
  AUTOLINK_ARTIFACT: 'error',
  CONTEXT_DEPENDENT_QUESTION: 'error',
  // --- warn: nên xem lại ---
  DUPLICATE_QUESTION: 'warn',
  PLACEHOLDER_TEXT: 'warn',
  UNBALANCED_MATH: 'warn',
  OPTION_REVEALS_ANSWER: 'warn',
  ALL_OF_ABOVE_NOT_LAST: 'warn',
  DS_ALL_SAME: 'warn'
};

// Câu "đếm phát biểu" (cần liệt kê các phát biểu trong lời dẫn). Câu hỏi kiến thức kiểu
// "có bao nhiêu loại lỗi / bao nhiêu bước cơ bản?" KHÔNG thuộc nhóm này.
const COUNT_RE = /((bao nhiêu|mấy) (phát biểu|ý|nhận định|mệnh đề|khẳng định|câu|mục|thao tác|bước|việc|lệnh)[^?]*(sau đây|dưới đây|sau:|ở trên|nêu trên|trên đây|đúng|sai)|số (phát biểu|nhận định|mệnh đề|ý|khẳng định) (đúng|sai))/i;
const ENUM_RE = /(\n|\(\s*[1-9ivx]+\s*\)|\b[1-9ivx]+\s*[).]\s|\b[a-d]\s*\)\s|[;:]\s*\S.+[;,]\s*\S.+[;,])/i;
// Lỗi mã hóa / thực thể HTML còn sót. (Chữ "undefined", "null" trong thông báo lỗi JS là nội dung hợp lệ.)
const MOJIBAKE_RE = /(Ã.|Æ°|á»|áº|Ä‘|�|â€|&amp;|&lt;|&gt;|&quot;|&#\d+;)/;
// Cả trường chỉ là giá trị rác do lỗi chương trình nhập liệu
const JUNK_VALUE_RE = /^\s*(undefined|null|NaN|\[object Object\])\s*$/;
const PREFIX_RE = /^\s*(?:[A-Da-d]\s*[.):]|[1-4]\s*[.)])\s+\S/;
// Công cụ nhập đề từng cắt mất chuỗi "x. " giữa câu: "liên tục. Bạn" -> "liên tụBạn", "LOP_HOC. Khóa" -> "LOP_HOKhóa"
const VI_LOWER = 'a-zàáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ';
const VI_UPPER = 'A-ZĐÀÁẢÃẠĂẮẰẲẴẶÂẤẦẨẪẬÈÉẺẼẸÊẾỀỂỄỆÌÍỈĨỊÒÓỎÕỌÔỐỒỔỖỘƠỚỜỞỠỢÙÚỦŨỤƯỨỪỬỮỰỲÝỶỸỴ';
const GLUED_RE = new RegExp(`(?:[${VI_LOWER}][${VI_UPPER}][${VI_LOWER}]*[^\\x00-\\x7f]|[^\\x00-\\x7f][${VI_LOWER}]*[${VI_UPPER}][${VI_LOWER}]|[A-Z_]{2,}[${VI_UPPER}](?=[${VI_LOWER}]*[^\\x00-\\x7f])[${VI_LOWER}]+)`);
const isGlued = t => String(t || '').split(/\s+/).some(w => GLUED_RE.test(w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')));
const PLACEHOLDER_RE = /^(phương án|đáp án|lựa chọn|option)\s*[A-D1-4]?\s*$|^\.{2,}$|^(tbd|todo|xxx)$|lỗi ai|bỏ trống|^(sử dụng |dùng )?thẻ\s*\.?$/i;
// Thẻ HTML bị bộ lọc xóa khi nhập đề để lại 2 dấu cách liền nhau ("sau khi sử dụng lệnh  để hiển thị")
const GAP_RE = /\S {2,}\S/;
// Trình soạn thảo tự đổi tên miền thành link tìm kiếm / chuyển hướng của Google
const AUTOLINK_RE = /google\.com\/(search\?q=|url\?sa=)/i;
const MCQ_STEM_RE = /(chọn (đáp án|phương án|câu trả lời)|phương án nào|đáp án nào|nào sau đây (là )?(đúng|sai)\s*\??$)/i;
// Phương án "tất cả/cả A, B, C" tham chiếu phương án khác (đảo vị trí sẽ sai). "Tất cả các thẻ <h1>..." thì không.
const ALL_ABOVE_RE = /^(tất cả (các |những )?(đáp án|phương án|ý|câu trả lời|lựa chọn|phát biểu|điều)( (trên|đã nêu|nêu trên|kể trên))?( đều (đúng|sai))?\s*\.?$|tất cả (các ý |các phương án |các đáp án )?(trên )?đều (đúng|sai)|cả [a-d], [a-d] và [a-d]|cả [a-d] và [a-d]|cả (hai )?(phương án|đáp án|ý) [a-d1-4](, [a-d1-4])* và [a-d1-4]|cả (hai|ba|bốn)( ý| phương án| đáp án)?( (trên|đều (đúng|sai)))?\s*\.?$)/i;
// Câu hỏi độc lập nhưng lại phụ thuộc ngữ cảnh bài học SGK / video chưa xem ("đầu bài", "nhiệm vụ 1", "video so sánh...")
const CONTEXT_DEPENDENT_RE = /(đầu bài|phần đầu bài học|mục tiêu[^?]*bài học|trong bài học|bài học[^?]*gợi ý|nhiệm vụ\s*[1-4]\b|trạm\s*(?:thứ\s*)?[1-4]\b|chìa khóa thành công|vẻ đẹp tiềm ẩn|của video|trong video này|video (?:so sánh|ví von|ví như|đặt ra|đánh giá|gợi ý)|trong demo|theo sơ đồ phân loại|bài thực hành \d+)/i;
// Đã kiểm tay: cảnh báo không phải lỗi (id -> mã cảnh báo được bỏ qua)
const REVIEWED = {
  q_10_1134: ['DS_ALL_SAME'], // X=[7,8,9]: cả 4 lệnh đều cho kết quả như phát biểu
  q_10_1339: ['DS_ALL_SAME'], // cong(x)=x+x: 10, "AA", [1, 1], cong() lỗi -> cả 4 Đúng
  q_12_1920: ['UNBALANCED_MATH'] // "Share$": kí tự $ của thư mục chia sẻ ẩn, không phải công thức
};

export function auditQuestion(q, ctx = {}) {
  const issues = [];
  const add = (code, detail = '') => issues.push({ code, severity: RULES[code], detail });
  const level = String(q.level ?? '');
  const question = norm(q.question);
  const options = Array.isArray(q.options) ? q.options : [];
  const answer = norm(q.answer);

  if (!MCQ_LEVELS.has(level) && level !== 'DS' && level !== 'TLN') add('UNKNOWN_LEVEL', level);
  if (question.length < 8) add('EMPTY_QUESTION', question);
  if (MOJIBAKE_RE.test(question) || JUNK_VALUE_RE.test(question)) add('MOJIBAKE', 'question');
  if (isGlued(q.question)) add('TEXT_GLUED', 'question');
  if (GAP_RE.test(String(q.question ?? '').trim())) add('TEXT_GAP', 'question');
  if (!q.video_only && CONTEXT_DEPENDENT_RE.test(question)) add('CONTEXT_DEPENDENT_QUESTION', question.slice(0, 120));
  [q.question, ...options].forEach((t, i) => { if (AUTOLINK_RE.test(String(t ?? ''))) add('AUTOLINK_ARTIFACT', i ? `option ${LETTERS[i - 1]}` : 'question'); });

  if (level === 'TLN') {
    if (!answer) add('MCQ_BAD_ANSWER', 'TLN không có đáp án');
  } else {
    if (options.length !== 4) add('OPTIONS_NOT_4', `${options.length} phương án`);
    const texts = options.map(norm);
    texts.forEach((t, i) => {
      if (!t) add('EMPTY_OPTION', LETTERS[i]);
      else {
        if (PLACEHOLDER_RE.test(t)) add('PLACEHOLDER_TEXT', `${LETTERS[i]}: ${t}`);
        if (MOJIBAKE_RE.test(t) || JUNK_VALUE_RE.test(t)) add('MOJIBAKE', `option ${LETTERS[i]}`);
        if (PREFIX_RE.test(t)) add('OPTION_HAS_LETTER_PREFIX', `${LETTERS[i]}: ${t.slice(0, 40)}`);
      }
    });
    texts.forEach((t, i) => {
      // Excel tự đổi "1, 2, 3" -> "1, 2, 2003" hoặc ngày tháng khi nhập câu hỏi
      if (/\b(19|20)\d\d\b/.test(t) && !/\b(19|20)\d\d\b/.test(question) && /^[\d\s,.;:/()\-\[\]]+$/.test(t)) add('EXCEL_DATE_CORRUPTION', `${LETTERS[i]}: ${t}`);
      // Bỏ qua dấu nháy đứng riêng trong ngoặc khi câu hỏi nói về chính kí tự đó: 'Dấu ngoặc kép (")'
      const tq = t.replace(/\(\s*["']\s*\)/g, '');
      const sq = (tq.match(/'/g) || []).length;
      const dq = (tq.match(/"/g) || []).length;
      if ((sq % 2 === 1 && !/\w'\w/.test(tq)) || dq % 2 === 1) add('UNBALANCED_QUOTES', `${LETTERS[i]}: ${t}`);
    });
    const keys = texts.map(key).filter(Boolean);
    if (new Set(keys).size !== keys.length) add('DUPLICATE_OPTIONS', texts.join(' | ').slice(0, 160));
  }

  if (MCQ_LEVELS.has(level)) {
    if (!/^[A-D]$/.test(answer)) add('MCQ_BAD_ANSWER', answer);
    if (COUNT_RE.test(question) && !ENUM_RE.test(String(q.question))) add('COUNT_QUESTION_NO_ITEMS', question.slice(0, 120));
    const texts = options.map(norm);
    texts.forEach((t, i) => {
      // js/exam.js đảo cả 4 phương án -> "Tất cả các đáp án trên"/"Cả A và B" sai ở MỌI vị trí
      if (ALL_ABOVE_RE.test(t)) add('ALL_OF_ABOVE_NOT_LAST', `${LETTERS[i]}: ${t}`);
    });
    if (/^[A-D]$/.test(answer)) {
      const correct = texts[LETTERS.indexOf(answer)] || '';
      // Chỉ lộ đáp án khi phương án đúng mang nhãn mà các phương án khác không có
      // ("1 (Đúng)" cạnh "0 (Sai)" là giá trị lôgic, không phải gợi ý)
      const othersLabelled = texts.some((t, i) => i !== LETTERS.indexOf(answer) && /\([^)]+\)\s*\.?$/.test(t));
      if (/\(đúng\)|đáp án đúng/i.test(correct) && !othersLabelled) add('OPTION_REVEALS_ANSWER', correct.slice(0, 60));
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

  // "$" đứng riêng (vd. '$ is not defined' của jQuery) không phải dấu mở công thức
  const dollars = (String(q.question) + ' ' + options.join(' ')).replace(/\\\$/g, '').replace(/(^|[\s'"(])\$(?=[\s'")]|$)/g, '$1').split('$').length - 1;
  if (dollars % 2 === 1) add('UNBALANCED_MATH', '');

  if (q.video_stop !== null && q.video_stop !== undefined && q.video_stop !== '') {
    const stop = Number(q.video_stop);
    const dur = ctx.durations?.[q.video];
    if (!Number.isFinite(stop) || stop < 0) add('VIDEO_STOP_INVALID', `video_stop=${q.video_stop}`);
    else if (dur && stop > dur - 1) add('VIDEO_STOP_INVALID', `video_stop=${stop}s > thời lượng ${Math.round(dur)}s (${q.video})`);
  }
  const skip = REVIEWED[q.id] || [];
  return skip.length ? issues.filter(i => !skip.includes(i.code)) : issues;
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

if (import.meta.url === `file:///${String(process.argv[1] || '').replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('audit-questions.mjs')) {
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
