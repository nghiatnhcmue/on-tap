/**
 * js/core/leaderboard-core.js — Lõi tính Bảng Vinh Danh DÙNG CHUNG cho Cloudflare Worker
 * và client. Thuần, KHÔNG import gì để cả trình duyệt lẫn Worker nạp được như nhau.
 *
 * Quy ước mốc thời gian theo giờ Việt Nam (UTC+7 = +420 phút) để kết quả nhất quán giữa
 * máy chủ Cloudflare (UTC) và trình duyệt học sinh.
 */

export const VIETNAM_TZ_OFFSET_MINUTES = 420; // UTC+7

/**
 * Trả về mốc thời gian bắt đầu (ms từ epoch) cho khung thời gian:
 *   'today' | 'week' (từ Thứ Hai) | 'month' | 'year' (năm học từ 01/08) | 'all'
 */
export function getTimeframeStartMs(timeframe = 'today', now = new Date(), tzOffsetMinutes = VIETNAM_TZ_OFFSET_MINUTES) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now) || Date.now();
  const offsetMs = tzOffsetMinutes * 60 * 1000;
  // Chuyển sang "UTC ảo" trùng với ngày/giờ địa phương tại tzOffsetMinutes
  const local = new Date(nowMs + offsetMs);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();

  let startLocalUtcMs;
  if (timeframe === 'today') {
    startLocalUtcMs = Date.UTC(y, m, d, 0, 0, 0, 0);
  } else if (timeframe === 'week') {
    const dow = local.getUTCDay() === 0 ? 6 : local.getUTCDay() - 1; // 0 = Thứ Hai, 6 = CN
    startLocalUtcMs = Date.UTC(y, m, d - dow, 0, 0, 0, 0);
  } else if (timeframe === 'month') {
    startLocalUtcMs = Date.UTC(y, m, 1, 0, 0, 0, 0);
  } else if (timeframe === 'year') {
    const schoolStartYear = m >= 7 ? y : (y - 1); // Từ 01/08
    startLocalUtcMs = Date.UTC(schoolStartYear, 7, 1, 0, 0, 0, 0);
  } else {
    return 0;
  }

  return startLocalUtcMs - offsetMs;
}

/** Nhãn năm học hiện tại theo giờ Việt Nam (vd: "Năm Học 2026 - 2027"). */
export function getCurrentSchoolYearLabel(now = new Date(), tzOffsetMinutes = VIETNAM_TZ_OFFSET_MINUTES) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now) || Date.now();
  const local = new Date(nowMs + tzOffsetMinutes * 60 * 1000);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const startYear = m >= 7 ? y : (y - 1);
  return `Năm Học ${startYear} - ${startYear + 1}`;
}

function toFiniteNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Tổng hợp bảng vinh danh từ danh sách kết quả thi.
 * @param {Array<object>} historyList
 * @param {{timeframe?: string, grade?: string, now?: Date|number, limit?: number, stripPii?: boolean, tzOffsetMinutes?: number}} opts
 */
export function computeLeaderboard(historyList, {
  timeframe = 'today',
  grade = 'all',
  now = new Date(),
  limit = 100,
  stripPii = false,
  tzOffsetMinutes = VIETNAM_TZ_OFFSET_MINUTES
} = {}) {
  if (!Array.isArray(historyList) || historyList.length === 0) return [];

  const startMs = getTimeframeStartMs(timeframe, now, tzOffsetMinutes);
  const targetGrade = String(grade || 'all');

  const filtered = [];
  for (const item of historyList) {
    if (!item || typeof item !== 'object') continue;
    if (item.isDeleted) continue;
    if (item.isDisqualified) continue;
    if (item.resultDisplayMode === 'hidden') continue;
    if (item.status === 'in_progress') continue;

    const score = toFiniteNumber(item.score, NaN);
    if (!Number.isFinite(score) || score < 0 || score > 10) continue;

    const itemDateMs = new Date(item.date || item.completedAt || item.submittedAt || 0).getTime();
    if (!Number.isFinite(itemDateMs) || itemDateMs < startMs) continue;

    if (targetGrade !== 'all' && String(item.grade || '') !== targetGrade) continue;

    filtered.push({
      item,
      score,
      timeSpentSeconds: Math.max(0, Math.round(toFiniteNumber(item.timeSpentSeconds ?? item.timeSpent, 0))),
      dateMs: itemDateMs
    });
  }

  // Gom theo học sinh: mỗi học sinh lấy thành tích tốt nhất trong kỳ
  const bestByStudent = new Map();
  for (const entry of filtered) {
    const it = entry.item;
    const emailKey = String(it.studentEmail || '').trim().toLowerCase();
    const uidKey = String(it.uid || '').trim();
    const fallbackKey = `${String(it.studentName || '').trim()}_${String(it.studentClass || it.className || '').trim()}_${String(it.studentSchool || it.school || '').trim()}`.toLowerCase();
    const studentKey = emailKey || (uidKey ? `uid:${uidKey}` : fallbackKey);

    const existing = bestByStudent.get(studentKey);
    if (!existing) {
      bestByStudent.set(studentKey, entry);
    } else {
      const betterScore = entry.score > existing.score;
      const sameScoreFaster = entry.score === existing.score && entry.timeSpentSeconds < existing.timeSpentSeconds;
      const sameScoreSameTimeNewer = entry.score === existing.score && entry.timeSpentSeconds === existing.timeSpentSeconds && entry.dateMs > existing.dateMs;
      if (betterScore || sameScoreFaster || sameScoreSameTimeNewer) {
        bestByStudent.set(studentKey, entry);
      }
    }
  }

  const sorted = Array.from(bestByStudent.values()).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.timeSpentSeconds !== b.timeSpentSeconds) return a.timeSpentSeconds - b.timeSpentSeconds;
    return b.dateMs - a.dateMs;
  });

  const maxItems = Math.max(1, Math.min(500, Number(limit) || 100));
  return sorted.slice(0, maxItems).map((entry, idx) => {
    const it = entry.item;
    if (stripPii) {
      // Tuyệt đối không lộ email cá nhân, uid, chi tiết bài làm, biên bản vi phạm ra bảng vinh danh
      return {
        rank: idx + 1,
        studentName: String(it.studentName || 'Thí sinh').trim().slice(0, 150),
        studentClass: String(it.studentClass || it.className || 'Tự do').trim().slice(0, 80),
        studentSchool: String(it.studentSchool || it.school || '').trim().slice(0, 150),
        grade: String(it.grade || '12'),
        title: String(it.title || it.examTitle || 'Đề thi Tin học').trim().slice(0, 300),
        score: entry.score,
        timeSpentSeconds: entry.timeSpentSeconds,
        date: new Date(entry.dateMs).toISOString()
      };
    }
    return {
      ...it,
      score: entry.score,
      timeSpentSeconds: entry.timeSpentSeconds,
      rank: idx + 1
    };
  });
}
