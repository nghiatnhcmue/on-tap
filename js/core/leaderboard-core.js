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

const EMPTY_CLASS_TOKENS = new Set(['', 'tự do', 'tu do', 'chưa cập nhật', 'chua cap nhat', '-']);
const EMPTY_SCHOOL_TOKENS = new Set(['', '-', 'tự do', 'tu do', 'chưa cập nhật', 'chua cap nhat']);
const EMPTY_NAME_TOKENS = new Set(['', 'thí sinh', 'thi sinh', 'thí sinh tự do', 'thi sinh tu do', 'unnamed', 'học sinh']);

function pickNonEmptyValue(val, emptyTokens) {
  const s = String(val ?? '').trim();
  return emptyTokens.has(s.toLowerCase()) ? '' : s;
}

const DEFAULT_SIGNUP_CLASS = '12a1';
const DEFAULT_SIGNUP_SCHOOL = 'tt gdnn gdtx chu văn an';

function isDefaultTemplateProfile(cls, sch) {
  return String(cls || '').trim().toLowerCase() === DEFAULT_SIGNUP_CLASS &&
    String(sch || '').trim().toLowerCase() === DEFAULT_SIGNUP_SCHOOL;
}

function pickBetterAccount(existing, candidate) {
  if (!existing) return candidate;
  const scoreAcc = (a) => {
    const cls = pickNonEmptyValue(a.className || a.studentClass, EMPTY_CLASS_TOKENS);
    const sch = pickNonEmptyValue(a.school || a.studentSchool, EMPTY_SCHOOL_TOKENS);
    let s = 0;
    if (cls && sch) s += 4;
    else if (cls || sch) s += 2;
    if ((cls || sch) && !isDefaultTemplateProfile(cls, sch)) s += 3;
    if (a.profileCompleted || a.isProfileComplete) s += 2;
    if (a.profileUpdatedAt) s += 1;
    return s;
  };
  const sOld = scoreAcc(existing);
  const sNew = scoreAcc(candidate);
  if (sNew !== sOld) return sNew > sOld ? candidate : existing;
  const pOld = new Date(existing.profileUpdatedAt || existing.updatedAt || 0).getTime() || 0;
  const pNew = new Date(candidate.profileUpdatedAt || candidate.updatedAt || 0).getTime() || 0;
  if (pNew !== pOld) return pNew > pOld ? candidate : existing;
  const lOld = new Date(existing.lastActive || 0).getTime() || 0;
  const lNew = new Date(candidate.lastActive || 0).getTime() || 0;
  return lNew >= lOld ? candidate : existing;
}

/**
 * Bổ sung / đồng bộ Họ tên, Lớp, Trường từ danh sách hoặc map `/accounts` vào lịch sử bài thi.
 * Hợp nhất các bản sao tài khoản cùng người dùng (`<uid>`, `google_<uid>`, `email`) rồi ưu tiên
 * hồ sơ đầy đủ / không phải mẫu mặc định mới nhất (trừ khi giáo viên sửa tay từng bài thi).
 *
 * @param {Array<object>} historyList
 * @param {Array<object>|Record<string, object>|null} accountsData
 * @param {object|null} currentUser
 * @returns {Array<object>}
 */
export function enrichHistoryWithAccounts(historyList, accountsData = null, currentUser = null) {
  if (!Array.isArray(historyList) || historyList.length === 0) return [];

  const byUid = new Map();
  const byEmail = new Map();
  const nameBuckets = new Map();

  const collectAliases = (acc, fallbackKey = '') => {
    const rawUids = [acc.firebaseUid, acc.uid, fallbackKey]
      .map(v => String(v ?? '').trim().toLowerCase())
      .filter(Boolean);
    const uidSet = new Set();
    rawUids.forEach(u => {
      uidSet.add(u);
      const bare = u.startsWith('google_') ? u.slice(7) : u;
      if (bare) {
        uidSet.add(bare);
        uidSet.add(`google_${bare}`);
      }
    });
    const emailKey = String(acc.email ?? '').trim().toLowerCase();
    return { uids: Array.from(uidSet), emailKey };
  };

  const registerAcc = (acc, fallbackKey = '', preferCandidate = false) => {
    if (!acc || typeof acc !== 'object' || acc.isDeleted) return;
    const { uids, emailKey } = collectAliases(acc, fallbackKey);

    // Tìm bản ghi tốt nhất hiện tại across mọi alias của cùng 1 người
    let best = acc;
    if (!preferCandidate) {
      uids.forEach(k => {
        if (byUid.has(k)) best = pickBetterAccount(byUid.get(k), best);
      });
      if (emailKey && byEmail.has(emailKey)) {
        best = pickBetterAccount(byEmail.get(emailKey), best);
      }
    }

    // Lan truyền bản ghi tốt nhất sang cả các alias của `best` lẫn `acc`
    const bestAliases = collectAliases(best, fallbackKey);
    const allUids = new Set([...uids, ...bestAliases.uids]);
    const allEmails = new Set([emailKey, bestAliases.emailKey].filter(Boolean));
    allUids.forEach(k => byUid.set(k, best));
    allEmails.forEach(e => byEmail.set(e, best));

    const nameKey = pickNonEmptyValue(best.fullName || best.name, EMPTY_NAME_TOKENS).toLowerCase();
    if (nameKey) {
      if (!nameBuckets.has(nameKey)) nameBuckets.set(nameKey, []);
      nameBuckets.get(nameKey).push(best);
    }
  };

  if (Array.isArray(accountsData)) {
    accountsData.forEach(acc => registerAcc(acc));
  } else if (accountsData && typeof accountsData === 'object') {
    Object.entries(accountsData).forEach(([k, acc]) => registerAcc(acc, k));
  }
  if (currentUser && typeof currentUser === 'object') {
    registerAcc(currentUser, '', true);
  }

  if (byUid.size === 0 && byEmail.size === 0 && nameBuckets.size === 0) return historyList;

  // Chỉ dùng fallback theo Họ tên khi toàn hệ thống chỉ có 1 tài khoản duy nhất mang tên đó
  const byUniqueName = new Map();
  for (const [nameKey, accs] of nameBuckets.entries()) {
    const distinctPeople = new Set(accs.map(a => String(a.email || a.firebaseUid || a.uid || nameKey).trim().toLowerCase()));
    if (distinctPeople.size === 1) {
      byUniqueName.set(nameKey, accs.reduce((best, cur) => pickBetterAccount(best, cur), null));
    }
  }

  return historyList.map(item => {
    if (!item || typeof item !== 'object') return item;

    const rawUid = String(item.uid || item.studentUid || item.firebaseUid || '').trim().toLowerCase();
    const uidKey = rawUid === 'guest' ? '' : rawUid;
    const emailKey = String(item.studentEmail || '').trim().toLowerCase();
    const rawNameKey = pickNonEmptyValue(item.studentName, EMPTY_NAME_TOKENS).toLowerCase();
    const acc =
      (uidKey && byUid.get(uidKey)) ||
      (emailKey && byEmail.get(emailKey)) ||
      (rawNameKey && byUniqueName.get(rawNameKey)) ||
      null;

    let nextName = String(item.studentName || '').trim();
    let nextClass = pickNonEmptyValue(item.studentClass, EMPTY_CLASS_TOKENS) || pickNonEmptyValue(item.className, EMPTY_CLASS_TOKENS);
    let nextSchool = pickNonEmptyValue(item.studentSchool, EMPTY_SCHOOL_TOKENS) || pickNonEmptyValue(item.school, EMPTY_SCHOOL_TOKENS);

    if (acc && !item.manuallyEditedByTeacher) {
      const accName = pickNonEmptyValue(acc.fullName || acc.name, EMPTY_NAME_TOKENS);
      const accClass = pickNonEmptyValue(acc.className || acc.studentClass, EMPTY_CLASS_TOKENS);
      const accSchool = pickNonEmptyValue(acc.school || acc.studentSchool, EMPTY_SCHOOL_TOKENS);

      if (accName) nextName = accName;
      if (accClass) nextClass = accClass;
      if (accSchool) nextSchool = accSchool;
    }

    const curName = String(item.studentName || '').trim();
    const curStudentClass = String(item.studentClass || '').trim();
    const curClassName = String(item.className || '').trim();
    const curStudentSchool = String(item.studentSchool || '').trim();
    const curSchool = String(item.school || '').trim();

    if (
      nextName === curName &&
      nextClass === curStudentClass &&
      nextClass === curClassName &&
      nextSchool === curStudentSchool &&
      nextSchool === curSchool
    ) {
      return item;
    }

    return {
      ...item,
      ...(nextName ? { studentName: nextName } : {}),
      studentClass: nextClass,
      className: nextClass,
      studentSchool: nextSchool,
      school: nextSchool
    };
  });
}

/**
 * Hàm cho khóa định danh của học sinh trong một danh sách bài. Bài phòng thi có cả uid lẫn email, bài Đấu trường
 * hoặc Live Video có khi chỉ có uid, bài cũ chỉ có email: nối uid với email để một em không tách thành hai dòng.
 */
export function studentKeyFor(historyList) {
  const uidOf = (item) => {
    const uid = String(item?.uid || item?.studentUid || item?.firebaseUid || '').trim().toLowerCase().replace(/^google_/, '');
    return uid === 'guest' ? '' : uid;
  };
  const emailOf = (item) => String(item?.studentEmail || '').trim().toLowerCase();
  const emailOfUid = new Map();
  for (const item of historyList || []) {
    const [uid, email] = [uidOf(item), emailOf(item)];
    if (uid && email && !emailOfUid.has(uid)) emailOfUid.set(uid, email);
  }
  return (item) => {
    const uid = uidOf(item);
    return emailOfUid.get(uid) || emailOf(item) || (uid ? `uid:${uid}` : '');
  };
}

/**
 * Tổng hợp bảng vinh danh từ danh sách kết quả thi.
 * @param {Array<object>} historyList
 * @param {{timeframe?: string, grade?: string, now?: Date|number, limit?: number, stripPii?: boolean, tzOffsetMinutes?: number, accounts?: Array<object>|Record<string, object>|null, currentUser?: object|null}} opts
 */
export function computeLeaderboard(historyList, {
  timeframe = 'today',
  grade = 'all',
  now = new Date(),
  limit = 100,
  stripPii = false,
  tzOffsetMinutes = VIETNAM_TZ_OFFSET_MINUTES,
  accounts = null,
  currentUser = null
} = {}) {
  if (!Array.isArray(historyList) || historyList.length === 0) return [];

  const sourceList = (accounts || currentUser)
    ? enrichHistoryWithAccounts(historyList, accounts, currentUser)
    : historyList;

  const startMs = getTimeframeStartMs(timeframe, now, tzOffsetMinutes);
  const targetGrade = String(grade || 'all');

  const filtered = [];
  for (const item of sourceList) {
    if (!item || typeof item !== 'object') continue;
    if (item.isDeleted) continue;
    if (item.isDisqualified) continue;
    if (item.resultDisplayMode === 'hidden') continue;
    if (item.status === 'in_progress') continue;

    // Không ghi nhận thành tích lên Bảng Vinh Danh đối với thí sinh tự do / khách chưa đăng nhập
    const rawUid = String(item.uid || item.studentUid || item.firebaseUid || '').trim().toLowerCase();
    if (rawUid === 'guest') continue;
    const normName = String(item.studentName || '').trim().toLowerCase();
    if (EMPTY_NAME_TOKENS.has(normName)) continue;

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
  const keyOf = studentKeyFor(sourceList);
  for (const entry of filtered) {
    const it = entry.item;
    const fallbackKey = `${String(it.studentName || '').trim()}_${String(it.studentClass || it.className || '').trim()}_${String(it.studentSchool || it.school || '').trim()}`.toLowerCase();
    const studentKey = keyOf(it) || fallbackKey;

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
