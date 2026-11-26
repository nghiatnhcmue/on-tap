/**
 * js/core/question.js — Logic câu hỏi dùng chung (không phụ thuộc DOM trừ renderMath).
 *
 * Dạng câu hỏi theo `q.level`:
 *   '1'..'4' : trắc nghiệm 4 lựa chọn (đáp án 'A'..'D' hoặc chỉ số 0..3)
 *   'DS'     : Đúng/Sai 4 ý (đáp án dạng 'Đ,S,Đ,Đ')
 *   'TLN'    : trả lời ngắn
 */

// ---------------------------------------------------------------------------
// KaTeX: chỉ render khi nội dung có dấu phân cách toán ($, \(, \[)
// ---------------------------------------------------------------------------
export function hasMathDelimiters(target) {
  if (!target) return false;
  const str = typeof target === 'string' ? target : (target.textContent || target.innerText || '');
  return str.includes('$') || str.includes('\\(') || str.includes('\\[');
}

const KATEX_DELIMITERS = [
  { left: '$$', right: '$$', display: true },
  { left: '$', right: '$', display: false },
  { left: '\\(', right: '\\)', display: false },
  { left: '\\[', right: '\\]', display: true }
];

export function renderMath(element) {
  if (!element || !hasMathDelimiters(element)) return;
  const renderer = (typeof window !== 'undefined') && (window.renderMathInElement || window.katex?.renderMathInElement);
  if (typeof renderer !== 'function') return;
  try {
    renderer(element, { delimiters: KATEX_DELIMITERS, throwOnError: false });
  } catch (e) {
    console.warn('[KaTeX] render error:', e);
  }
}

// ---------------------------------------------------------------------------
// Nhãn mức độ (GDPT 2018)
// ---------------------------------------------------------------------------
export const LEVEL_LABELS = {
  '1': 'Nhận biết',
  '2': 'Thông hiểu',
  '3': 'Vận dụng',
  '4': 'Vận dụng cao',
  'DS': 'Đúng / Sai',
  'TLN': 'Trả lời ngắn'
};

/** 'Mức 1: Nhận biết' | 'Đúng / Sai' | 'Trả lời ngắn' | 'Mức X'. */
export function getLevelLabel(level) {
  const key = String(level ?? '');
  if (['1', '2', '3', '4'].includes(key)) return `Mức ${key}: ${LEVEL_LABELS[key]}`;
  return LEVEL_LABELS[key] || `Mức ${key}`;
}

// ---------------------------------------------------------------------------
// Chuẩn hóa & chấm đáp án
// ---------------------------------------------------------------------------
const LETTERS = ['A', 'B', 'C', 'D'];

/** '1'..'4' / '0' / 'a' -> 'A'..'D'; giá trị khác được viết hoa và trả nguyên. */
export function normalizeAnswerLetter(ans) {
  const raw = String(ans ?? '').trim().toUpperCase();
  const mapIdx = { '1': 'A', '2': 'B', '3': 'C', '4': 'D', '0': 'A' };
  return mapIdx[raw] || raw;
}

/** Đáp án trắc nghiệm ('A'..'D' hoặc số) -> chỉ số 0..3 (không hợp lệ -> 0). */
export function answerToIndex(answer) {
  if (typeof answer === 'number') return answer;
  if (typeof answer === 'string') {
    const idx = LETTERS.indexOf(answer.trim().toUpperCase()[0]);
    return idx === -1 ? 0 : idx;
  }
  return 0;
}

/** Thang điểm Bộ GD cho câu Đúng/Sai: đúng 1 ý = 0.1, 2 ý = 0.25, 3 ý = 0.5, 4 ý = 1.0 */
export const DS_POINT_MAP = [0, 0.1, 0.25, 0.5, 1.0];

/**
 * Chấm câu Đúng/Sai 4 ý.
 * @param {string[]} choices  lựa chọn của học sinh, vd ['Đ','S','','Đ']
 * @param {string} answer     đáp án dạng 'Đ,S,Đ,Đ'
 * @returns {{correctSub:number, points:number, isCorrect:boolean, correctParts:string[]}}
 */
export function scoreTrueFalse(choices, answer) {
  const correctParts = String(answer || 'Đ,Đ,Đ,Đ').split(',');
  const picked = Array.isArray(choices) ? choices : [];
  let correctSub = 0;
  for (let i = 0; i < 4; i++) {
    if (picked[i] && picked[i] === correctParts[i]) correctSub++;
  }
  return { correctSub, points: DS_POINT_MAP[correctSub], isCorrect: correctSub === 4, correctParts };
}

/** Chuẩn hóa câu trả lời ngắn: bỏ mọi khoảng trắng, không phân biệt hoa thường. */
export function normalizeShortAnswer(val) {
  return String(val ?? '').toLowerCase().replace(/\s+/g, '');
}

/** Đúng khi câu trả lời (khác rỗng) trùng đáp án sau chuẩn hóa. */
export function checkShortAnswer(input, answer) {
  const user = normalizeShortAnswer(input);
  return Boolean(user) && user === normalizeShortAnswer(answer);
}
