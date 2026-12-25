/**
 * js/core/grading-core.js — Lõi chấm điểm DÙNG CHUNG cho Worker (server-authoritative) và
 * client (chấm dự phòng khi mất mạng). Thuần, KHÔNG import gì để cả trình duyệt lẫn Worker
 * (wrangler/esbuild) nạp được như nhau — hai nơi luôn cho cùng một điểm.
 *
 * Dạng câu hỏi theo `level`:
 *   '1'..'4' : trắc nghiệm 4 lựa chọn — đáp án 'A'..'D'
 *   'DS'     : Đúng/Sai 4 ý — đáp án 'Đ,S,Đ,Đ' (barem Bộ GD [0, 0.1, 0.25, 0.5, 1.0])
 *   'TLN'    : trả lời ngắn
 *
 * Thang điểm: mỗi câu MCQ/TLN = 0.25 (đề bgd_2025) hoặc 1 (đề khác), mỗi câu DS tối đa 1.
 * Điểm cuối = tổng điểm * 10 / tổng điểm tối đa của đề — đề chuẩn 28 câu (tối đa đúng 10)
 * giữ nguyên barem 0.25/câu; đề số câu tùy chọn vẫn quy về thang 10.
 */

export const DS_POINT_MAP = [0, 0.1, 0.25, 0.5, 1.0];
export const TIME_UP_REASON = 'Hết giờ làm bài';

const MCQ_LEVELS = ['1', '2', '3', '4'];
const LETTERS = ['A', 'B', 'C', 'D'];
const NUMBER_RE = /^[-+]?(\d+\.?\d*|\.\d+)$/;

// ---------------------------------------------------------------------------
// Trả lời ngắn
// ---------------------------------------------------------------------------
/** Bỏ khoảng trắng, không phân biệt hoa thường, dấu phẩy thập phân = dấu chấm, bỏ dấu chấm cuối. */
export function normalizeShortAnswer(val) {
  return String(val ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/,/g, '.').replace(/\.+$/, '');
}

/** Đúng khi trùng sau chuẩn hóa, hoặc cả hai là số có cùng giá trị ("1.50" = "1,5"). */
export function checkShortAnswer(input, answer) {
  const user = normalizeShortAnswer(input);
  const expected = normalizeShortAnswer(answer);
  if (!user || !expected) return false;
  if (user === expected) return true;
  return NUMBER_RE.test(user) && NUMBER_RE.test(expected) && Number(user) === Number(expected);
}

// ---------------------------------------------------------------------------
// Đúng / Sai
// ---------------------------------------------------------------------------
const TRUE_TOKENS = new Set(['Đ', 'D', 'ĐÚNG', 'DUNG', 'TRUE', 'T', '1']);
const FALSE_TOKENS = new Set(['S', 'SAI', 'FALSE', 'F', '0']);

/**
 * Đọc đáp án Đúng/Sai ở mọi dạng đã gặp trong dữ liệu:
 *   'Đ,S,Đ,S' | 'a:Đ, b:S, c:Đ, d:Đ' | ['Đ','S',...] | [true,false,...]
 * @returns {string[]|null} mảng 'Đ'/'S' hoặc null nếu không đọc được.
 */
export function parseTrueFalseAnswer(raw) {
  let tokens;
  if (Array.isArray(raw)) tokens = raw;
  else if (typeof raw === 'string' && raw.trim()) tokens = raw.split(/[,;|]/);
  else return null;
  const parts = [];
  for (const t of tokens) {
    if (typeof t === 'boolean') { parts.push(t ? 'Đ' : 'S'); continue; }
    const tok = String(t ?? '').trim().replace(/^[a-dA-D]\s*[:.)\-]\s*/, '').trim().toUpperCase();
    if (TRUE_TOKENS.has(tok)) parts.push('Đ');
    else if (FALSE_TOKENS.has(tok)) parts.push('S');
    else return null;
  }
  return parts.length ? parts : null;
}

/** Chấm câu Đúng/Sai 4 ý. choices: ['Đ','S','','Đ']; answer: 'Đ,S,Đ,Đ' (hoặc dạng parseTrueFalseAnswer). */
export function scoreTrueFalse(choices, answer) {
  const correctParts = parseTrueFalseAnswer(answer) || ['Đ', 'Đ', 'Đ', 'Đ'];
  const picked = Array.isArray(choices) ? choices.map(c => (c ? String(c).trim().toUpperCase() : '')) : [];
  let correctSub = 0;
  const subDetails = [];
  for (let i = 0; i < 4; i++) {
    const expected = correctParts[i] || 'Đ';
    const actual = picked[i] || '';
    const ok = actual === expected;
    if (ok) correctSub++;
    subDetails.push({ index: i, userChoice: actual, correctPart: expected, isCorrect: ok });
  }
  return { correctSub, points: DS_POINT_MAP[correctSub], isCorrect: correctSub === 4, correctParts, userChoices: picked, subDetails };
}

// ---------------------------------------------------------------------------
// Chuẩn hóa câu hỏi do giáo viên soạn (nhập tay / Word / Excel) về dạng chấm được
// ---------------------------------------------------------------------------
/**
 * - DS có `subItems` [{content,isCorrect}] -> options = nội dung 4 ý, answer = 'Đ,S,…'.
 * - DS có answer dạng 'a:Đ, b:S, …' -> 'Đ,S,…'.
 * - TLN chỉ có `correctShortAnswer` -> answer.
 * Trả về đối tượng MỚI khi có thay đổi, giữ nguyên đối tượng cũ khi không cần.
 */
export function normalizeQuestionForGrading(q) {
  if (!q || typeof q !== 'object') return q;
  const level = String(q.level ?? '').trim().toUpperCase();
  const subItems = Array.isArray(q.subItems) ? q.subItems.filter(Boolean) : [];

  if (level === 'DS' || (subItems.length && !MCQ_LEVELS.includes(level))) {
    const out = { ...q, level: 'DS' };
    const opts = Array.isArray(q.options) ? q.options.filter(o => String(o ?? '').trim()) : [];
    if (subItems.length && opts.length < subItems.length) {
      out.options = subItems.map(s => String(s.content ?? s.text ?? '').trim());
    }
    const parts = parseTrueFalseAnswer(q.answer) || (subItems.length ? subItems.map(s => (s.isCorrect ? 'Đ' : 'S')) : null);
    if (parts) out.answer = parts.join(',');
    const changed = out.level !== q.level || out.options !== q.options || out.answer !== q.answer;
    return changed ? out : q;
  }

  if (level === 'TLN' && !String(q.answer ?? '').trim() && q.correctShortAnswer) {
    return { ...q, answer: String(q.correctShortAnswer) };
  }
  return q;
}

// ---------------------------------------------------------------------------
// Chấm cả bài
// ---------------------------------------------------------------------------
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

/**
 * @param {object} submissionData {answers, examConfig, examQuestions:[{id,level,options}], proctor}
 * @param {{answerStore?: object, customAnswersMap?: object, expected?: {count: number, maxPoints: number}}} sources
 *        nguồn đáp án phía người chấm. customAnswersMap ưu tiên hơn answerStore (câu tự tạo / câu đã sửa /
 *        câu của phòng thi). `expected`: quy mô đề do máy chủ biết — nộp thiếu câu vẫn chia cho điểm tối đa này.
 * @returns kết quả; `unknownIds` = câu không có đáp án trong mọi nguồn (chấm theo dữ liệu client gửi).
 */
export function gradeSubmission(submissionData = {}, sources = {}) {
  const store = sources.answerStore || {};
  const customMap = sources.customAnswersMap || {};

  const answers = submissionData.answers || {};
  const examConfig = submissionData.examConfig || {};
  const unit = examConfig.type === 'bgd_2025' ? 0.25 : 1;

  const examQuestionsMap = {};
  let questionIds = [];
  if (Array.isArray(submissionData.examQuestions) && submissionData.examQuestions.length > 0) {
    submissionData.examQuestions.forEach(q => {
      if (q && typeof q === 'object' && q.id) examQuestionsMap[q.id] = q;
    });
    questionIds = submissionData.examQuestions.map(q => (typeof q === 'string' ? q : q && q.id)).filter(Boolean);
  } else {
    questionIds = Object.keys(answers);
  }

  questionIds = [...new Set(questionIds)];   // một câu gửi lặp nhiều lần chỉ tính một lần

  const items = [];
  const unknownIds = [];
  let maxPoints = 0;

  for (const qid of questionIds) {
    const serverQ = customMap[qid] || store[qid] || null;
    if (!serverQ) unknownIds.push(qid);
    const qMeta = normalizeQuestionForGrading({ ...(examQuestionsMap[qid] || {}), ...(serverQ || {}) });
    const level = String(qMeta.level ?? '1').trim().toUpperCase();
    const userAns = answers[qid] || null;

    if (MCQ_LEVELS.includes(level)) {
      const correctAnsLetter = String(qMeta.answer || 'A').trim().toUpperCase();
      let correctAnsText = null;
      if (Array.isArray(qMeta.options) && qMeta.options.length === 4) {
        const idx = LETTERS.indexOf(correctAnsLetter);
        if (idx !== -1) correctAnsText = String(qMeta.options[idx] ?? '').trim();
      }
      let isCorrect = false;
      if (userAns) {
        if (userAns.chosenText && correctAnsText) {
          isCorrect = String(userAns.chosenText).trim() === correctAnsText; // chống lệch do đảo phương án
        } else if (userAns.chosenLetter) {
          isCorrect = String(userAns.chosenLetter).trim().toUpperCase() === correctAnsLetter;
        } else if (userAns.chosen) {
          const v = String(userAns.chosen).trim();
          isCorrect = v.toUpperCase() === correctAnsLetter || (correctAnsText !== null && v === correctAnsText);
        }
      }
      maxPoints += unit;
      items.push({
        part: 1, points: isCorrect ? unit : 0, credit: isCorrect ? 1 : 0,
        detail: {
          questionId: qid, level, isCorrect,
          userChoice: userAns?.chosenLetter || userAns?.chosenText || userAns?.chosen || null,
          correctAnswer: correctAnsLetter,
          ...(correctAnsText !== null ? { correctAnswerText: correctAnsText } : {})
        }
      });
    } else if (level === 'DS') {
      const ds = scoreTrueFalse(userAns && Array.isArray(userAns.choices) ? userAns.choices : [], qMeta.answer);
      maxPoints += 1;
      items.push({
        part: 2, points: ds.points, credit: ds.correctSub >= 2 ? ds.correctSub / 4 : 0,
        detail: {
          questionId: qid, level: 'DS', isCorrect: ds.isCorrect, correctSub: ds.correctSub,
          userChoices: ds.userChoices, correctParts: ds.correctParts, subDetails: ds.subDetails
        }
      });
    } else if (level === 'TLN') {
      const userInput = userAns && (userAns.userInput || userAns.input) ? String(userAns.userInput || userAns.input) : '';
      const expected = String(qMeta.answer ?? '');
      const isCorrect = checkShortAnswer(userInput, expected);
      maxPoints += unit;
      items.push({
        part: 3, points: isCorrect ? unit : 0, credit: isCorrect ? 1 : 0,
        detail: { questionId: qid, level: 'TLN', isCorrect, userInput, correctAnswer: expected }
      });
    }
    // Mức độ không nhận dạng được: bỏ qua, không tính vào điểm tối đa.
  }

  maxPoints = Math.max(maxPoints, Number(sources.expected?.maxPoints) || 0);
  const scale = maxPoints > 0 ? 10 / maxPoints : 0;
  const partSum = [0, 0, 0, 0];
  let totalPoints = 0;
  let correctCount = 0;
  const details = items.map(it => {
    totalPoints += it.points;
    partSum[it.part] += it.points;
    correctCount += it.credit;
    return { ...it.detail, points: it.points, score: round(it.points * scale, 3) };
  });

  const rawScore = Math.min(10, Math.max(0, round(totalPoints * scale)));
  const proctor = submissionData.proctor || {};
  const disqualifiedReason = proctor.disqualifiedReason || submissionData.disqualifiedReason || '';
  // Hết giờ là nộp bài tự động, KHÔNG phải gian lận (bản client cũ từng gửi cờ này khi hết giờ).
  const isDisqualified = Boolean(proctor.isDisqualified || submissionData.isDisqualified) && disqualifiedReason !== TIME_UP_REASON;

  return {
    score: isDisqualified ? 0 : rawScore,
    rawScore,
    part1Score: round(partSum[1] * scale),
    part2Score: round(partSum[2] * scale),
    part3Score: round(partSum[3] * scale),
    maxPoints: round(maxPoints, 3),
    totalQuestions: Math.max(questionIds.length, Number(sources.expected?.count) || 0) || 1,
    correctCount: Math.round(correctCount),
    isDisqualified,
    disqualifiedReason: isDisqualified ? disqualifiedReason : '',
    violationCount: proctor.violationCount || submissionData.violationCount || 0,
    violationLogs: proctor.violationLogs || submissionData.violationLogs || [],
    unknownIds,
    details
  };
}
