/**
 * worker/index.js
 * Cloudflare Worker API cho TinHocHub (Giai đoạn 2+)
 * Định tuyến thống nhất:
 * - /api/health: Kiểm tra tình trạng máy chủ (Healthcheck)
 * - /api/auth/verify: Xác minh Firebase ID Token phía server
 * - /api/exam/enter: Xác thực mật khẩu/thời gian/đối tượng phòng thi & trả đề ĐÃ GỠ ĐÁP ÁN
 * - /api/exam/submit: Chấm điểm server-authoritative độc lập (đọc đáp án từ /exam_room_secrets)
 * - /api/exam/:roomId/answers: Trả đáp án sau khi nộp bài (tôn trọng resultDisplayMode)
 * - /api/arena/answer, /api/arena/action: Chấm Đấu trường phía máy chủ (đáp án ở /arena_room_secrets)
 * - /api/leaderboard: Bảng vinh danh toàn hệ thống đã lọc PII cho học sinh/giáo viên
 * - /api/role/activate: Kích hoạt vai trò qua mã bí mật máy chủ & ghi /roles/$uid
 * - /api/media/status, /api/media/files, /api/media/upload/:filename: Kho video R2 (GV/Admin)
 * - /media/:filename: Phát video từ R2 (công khai, hỗ trợ Range/tua)
 * - Các request còn lại: Chuyển giao phục vụ Static Assets (HTML, CSS, JS, JSON)
 */

import { verifyFirebaseIdToken, AuthError } from './auth.js';
import { gradeSubmission, normalizeQuestionForGrading } from './grading.js';
import { answerStore } from './data/answer_store.js';
import { computeLeaderboard, enrichHistoryWithAccounts, getCurrentSchoolYearLabel } from '../js/core/leaderboard-core.js';
import { BUILD } from '../js/version.js';
import {
  hasAdminRtdbAuth,
  adminRtdbFetch,
  adminRtdbGetJson,
  timingSafeEqualStr,
  buildRtdbUrl
} from './firebase-admin.js';
import {
  isMediaConfigured,
  getBucketName,
  serveMedia,
  listMedia,
  uploadMedia
} from './media.js';
import { createAdminRtdb, handleArenaAnswer, handleArenaAction, ArenaError } from './arena.js';
import {
  ExamRoomError,
  assertCanSubmit,
  claimSubmission,
  expectedExamShape,
  findLegacySubmission,
  recordEntry,
  ALREADY_SUBMITTED_MESSAGE,
  submitDeadlineMs
} from './exam-room.js';

// Tiêu đề CORS chuẩn cho các phản hồi API
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, X-Filename, X-Lesson-Title, X-Client-Build',
  'Access-Control-Expose-Headers': 'X-App-Build',
  'Access-Control-Max-Age': '86400'
};

// Cache tạm thời trong RAM Worker
const customBankCache = new Map();
const leaderboardHistoryCache = new Map();
const leaderboardAccountsCache = new Map();
const ANSWER_CACHE_MS = 60_000;
const LEADERBOARD_CACHE_MS = 30_000;
const LEADERBOARD_ACCOUNTS_CACHE_MS = 5_000;

/** Xóa toàn bộ cache trong RAM Worker (dùng khi cần làm mới hoặc trong unit test). */
export function clearWorkerCaches() {
  customBankCache.clear();
  leaderboardHistoryCache.clear();
  leaderboardAccountsCache.clear();
}

const listOf = (v) => (Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []));
const sanitizeKey = (k) => String(k || '').replace(/[.#$/[\]]/g, '_');

function clampStr(v, maxLen = 300) {
  return String(v ?? '').trim().slice(0, maxLen);
}

function normalizeGrade(v) {
  const s = String(v ?? '12').trim();
  return ['10', '11', '12', 'all'].includes(s) ? s : '12';
}

function normalizeDisplayMode(v) {
  const s = String(v ?? 'both').trim();
  return ['both', 'score_only', 'hidden'].includes(s) ? s : 'both';
}

/**
 * Loại bỏ tuyệt đối mọi trường chứa đáp án / lời giải trước khi gửi câu hỏi phòng thi cho học sinh.
 */
export function stripQuestionAnswers(q) {
  if (!q || typeof q !== 'object') return q;
  const norm = normalizeQuestionForGrading(q);
  const {
    answer,
    displayAnswer,
    correctAnswer,
    correctAnswerText,
    correctShortAnswer,
    explanation,
    ...rest
  } = norm;
  if (Array.isArray(rest.subItems)) {
    rest.subItems = rest.subItems.map(s => {
      if (!s || typeof s !== 'object') return s;
      const { isCorrect, answer: _subAns, ...sRest } = s;
      return sRest;
    });
  }
  return rest;
}

/**
 * Trả bản sao công khai của phòng thi (KHÔNG bao gồm password, fixedQuestions, answerKey).
 */
export function sanitizePublicRoom(room, secret = null) {
  if (!room || typeof room !== 'object') return null;
  const { password, fixedQuestions, answerKey, ...rest } = room;
  const rawPwd = String(secret?.password ?? password ?? '').trim();
  const rawFixed = listOf(secret?.fixedQuestions).length > 0
    ? listOf(secret?.fixedQuestions)
    : listOf(fixedQuestions);
  return {
    ...rest,
    hasPassword: Boolean(rawPwd || room.hasPassword),
    hasFixedQuestions: Boolean(rawFixed.length > 0 || room.hasFixedQuestions),
    fixedQuestionCount: rawFixed.length || Number(room.fixedQuestionCount) || 0
  };
}

/** GET JSON từ RTDB kèm token người dùng, timeout ngắn. Trả null nếu lỗi / bị Rules từ chối. */
async function fetchRtdbJson(dbUrl, path, token, timeoutMs = 2500) {
  if (!token) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const url = buildRtdbUrl(dbUrl, path, `auth=${encodeURIComponent(token)}`);
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn(`[Worker] Không đọc được ${path}:`, e.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Đọc RTDB ưu tiên quyền Admin Worker; nếu chưa cấu hình thì dự phòng bằng user token. */
async function readRtdbPrivilegedOrUser(env, dbUrl, path, userToken, timeoutMs = 3000) {
  if (hasAdminRtdbAuth(env)) {
    return await adminRtdbGetJson(env, dbUrl, path, { timeoutMs });
  }
  return await fetchRtdbJson(dbUrl, path, userToken, timeoutMs);
}

/**
 * Tìm phòng thi theo roomId / PIN (chấp nhận có hoặc không dấu gạch ngang) và tải phần bí mật
 * (/exam_room_secrets/$roomKey) bằng quyền Admin Worker.
 */
async function loadRoomBundle(env, dbUrl, rawRoomId, userToken, isTeacherOrAdmin = false) {
  const raw = String(rawRoomId || '').trim().toUpperCase();
  if (!raw) return { room: null, roomKey: '', secret: null, secretUnavailable: false };

  const key = sanitizeKey(raw);
  const compactKey = raw.replace(/[-_\s#]/g, '');
  const candidates = [key];
  const dashed = key.replace(/[\s_]+/g, '-');
  if (!candidates.includes(dashed)) candidates.push(dashed);
  if (compactKey && !candidates.includes(compactKey)) candidates.push(compactKey);
  if (!key.startsWith('ROOM-') && /^\d+$/.test(compactKey)) candidates.push(`ROOM-${compactKey}`);
  if (key.startsWith('ROOM-')) candidates.push(key.replace(/^ROOM-/, ''));

  let room = null;
  let roomKey = '';

  // 1. Thử tra trực tiếp theo các biến thể khóa phổ biến
  for (const cand of candidates) {
    const r = await readRtdbPrivilegedOrUser(env, dbUrl, `exam_rooms/${encodeURIComponent(cand)}`, userToken);
    if (r && typeof r === 'object' && r.id) {
      room = r;
      roomKey = cand;
      break;
    }
  }

  // 2. Fallback: quét toàn bộ danh sách exam_rooms nếu nhập PIN khác khóa
  if (!room) {
    const allRooms = await readRtdbPrivilegedOrUser(env, dbUrl, 'exam_rooms', userToken);
    if (allRooms && typeof allRooms === 'object') {
      for (const [k, r] of Object.entries(allRooms)) {
        if (!r || typeof r !== 'object') continue;
        const rId = String(r.id || k).trim().toUpperCase();
        const rPin = String(r.pin || '').trim().toUpperCase();
        const rIdNorm = rId.replace(/[-_\s#]/g, '');
        const rPinNorm = rPin.replace(/[-_\s#]/g, '');
        if (rId === raw || rPin === raw || rIdNorm === compactKey || (compactKey && rPinNorm === compactKey)) {
          room = r;
          roomKey = k;
          break;
        }
      }
    }
  }

  if (!room) {
    return { room: null, roomKey: '', secret: null, secretUnavailable: false };
  }

  const secretKey = sanitizeKey(room.id || roomKey);
  let secret = null;
  if (hasAdminRtdbAuth(env)) {
    secret = await adminRtdbGetJson(env, dbUrl, `exam_room_secrets/${encodeURIComponent(secretKey)}`, { timeoutMs: 3000 });
    if (!secret && secretKey !== roomKey) {
      secret = await adminRtdbGetJson(env, dbUrl, `exam_room_secrets/${encodeURIComponent(roomKey)}`, { timeoutMs: 3000 });
    }
  } else if (isTeacherOrAdmin && userToken) {
    secret = await fetchRtdbJson(dbUrl, `exam_room_secrets/${encodeURIComponent(secretKey)}`, userToken, 3000);
  }

  const hasLegacySecrets = Boolean(String(room.password || '').trim() || listOf(room.fixedQuestions).length > 0);
  const needsSecretNode = Boolean(room.hasPassword || room.hasFixedQuestions);
  // Không đọc được phần bí mật (chưa có khóa quản trị, hoặc đọc lỗi/quá giờ) -> phải từ chối, KHÔNG được
  // coi như phòng không có mật khẩu.
  const secretUnavailable = Boolean(needsSecretNode && !secret && !hasLegacySecrets && !isTeacherOrAdmin);
  return { room, roomKey: secretKey, secret, secretUnavailable };
}

/** Câu hỏi của phòng thi (ưu tiên /exam_room_secrets, dự phòng bản cũ chưa di trú). */
function roomQuestions(bundle) {
  const fromSecret = listOf(bundle?.secret?.fixedQuestions);
  return (fromSecret.length > 0 ? fromSecret : listOf(bundle?.room?.fixedQuestions)).filter(q => q && q.id);
}

/**
 * Ngân hàng do giáo viên chỉnh: câu tự tạo (custom/{10,11,12}) + câu gốc đã sửa (modified/{id}).
 */
async function loadCustomBank(env, dbUrl, token, { fresh = false } = {}) {
  const cached = customBankCache.get(dbUrl);
  if (!fresh && cached && cached.expiresAt > Date.now()) return cached.bank;
  // `fresh`: chấm bài phòng thi — đọc lỗi thì ném lỗi, không được lẫn với "không có câu tự tạo nào"
  const data = fresh
    ? await (hasAdminRtdbAuth(env) ? createAdminRtdb(env, dbUrl) : createUserRtdb(dbUrl, token)).get('custom_questions')
    : await readRtdbPrivilegedOrUser(env, dbUrl, 'custom_questions', token, 2500);
  if (!data) return { map: {}, deletedIds: [] };
  const map = {};
  Object.values(data.custom || {}).forEach(list => {
    listOf(list).forEach(q => { if (q && q.id) map[q.id] = q; });
  });
  Object.entries(data.modified || {}).forEach(([id, q]) => {
    if (q && typeof q === 'object') map[q.id || id] = { ...(answerStore[q.id || id] || {}), ...q };
  });
  const bank = { map, deletedIds: listOf(data.deleted).map(String) };
  customBankCache.set(dbUrl, { bank, expiresAt: Date.now() + ANSWER_CACHE_MS });
  return bank;
}

/** Tạo phản hồi JSON chuẩn kèm CORS */
function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-App-Build': BUILD,
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

/** Trích xuất Bearer token từ Authorization header */
function extractBearerToken(request) {
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/** Kiểm tra xem người dùng có vai trò Teacher hoặc Admin trên RTDB không */
async function checkTeacherOrAdminRole(uid, token, dbUrl, env = null) {
  if (!uid) return false;
  try {
    const data = await readRtdbPrivilegedOrUser(env, dbUrl, `roles/${encodeURIComponent(uid)}`, token, 2500);
    return Boolean(data && (data.role === 'teacher' || data.role === 'admin'));
  } catch (e) {
    console.warn('[Worker] Lỗi tra cứu role:', e.message);
  }
  return false;
}

/**
 * Xác thực Bearer token + vai trò Giáo viên/Admin.
 * Trả về { authUser, token } nếu hợp lệ, hoặc { response } (401/403) để trả ngay cho client.
 */
async function requireTeacherOrAdmin(request, projectId, dbUrl, actionLabel, env = null) {
  const token = extractBearerToken(request);
  if (!token) {
    return {
      response: jsonResponse({
        error: 'Unauthorized',
        message: 'Yêu cầu không kèm Bearer ID Token trong Authorization header.'
      }, 401)
    };
  }
  const authUser = await verifyFirebaseIdToken(token, projectId);
  const ok = await checkTeacherOrAdminRole(authUser.uid, token, dbUrl, env);
  if (!ok) {
    return {
      response: jsonResponse({
        error: 'Forbidden',
        message: `Chỉ Giáo viên và Quản trị viên mới được phép ${actionLabel}.`
      }, 403)
    };
  }
  return { authUser, token };
}

/** Kiểm tra quyền vào phòng cho học sinh trên máy chủ (thời gian + trường/khối/lớp). */
function checkStudentRoomEligibility(room, profile, { ignoreEndTime = false } = {}) {
  const nowMs = Date.now();
  if (room.startTime) {
    const start = new Date(room.startTime);
    if (!Number.isNaN(start.getTime()) && nowMs < start.getTime()) {
      return {
        valid: false,
        reason: 'NOT_STARTED',
        message: `Phòng thi chưa đến giờ mở đề!\nThời gian mở thi: ${start.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`
      };
    }
  }
  if (room.endTime && !ignoreEndTime) {
    const end = new Date(room.endTime);
    if (!Number.isNaN(end.getTime()) && nowMs > end.getTime()) {
      return {
        valid: false,
        reason: 'EXPIRED',
        message: `Đã hết thời hạn làm bài của phòng thi này!\nThời gian đóng đề: ${end.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`
      };
    }
  }

  const p = profile || {};
  const targetGrade = room.targetGrade || room.grade;
  if (targetGrade && targetGrade !== 'all' && p.grade) {
    if (String(p.grade).trim() !== String(targetGrade).trim()) {
      return {
        valid: false,
        reason: 'GRADE_MISMATCH',
        message: `Bài thi này chỉ dành cho học sinh Khối ${targetGrade}!\n(Hồ sơ hiện tại của bạn là Khối ${p.grade}).`
      };
    }
  }

  if (room.targetSchool && room.targetSchool !== 'all') {
    const studentSchool = String(p.school || '').trim().toLowerCase();
    const targetSchool = String(room.targetSchool).trim().toLowerCase();
    const isMatch = Boolean(studentSchool) && (studentSchool.includes(targetSchool) || targetSchool.includes(studentSchool));
    if (!isMatch) {
      return {
        valid: false,
        reason: 'SCHOOL_MISMATCH',
        message: `Bài thi này được giao riêng cho trường: ${room.targetSchool}!\n(Trường hiện tại của bạn: ${p.school || 'Chưa cập nhật'}).`
      };
    }
  }

  const targetClass = room.targetClass || room.targetClasses;
  if (targetClass && targetClass !== 'all') {
    const studentClass = String(p.className || '').trim().toUpperCase();
    let isAllowed = false;
    if (Array.isArray(targetClass)) {
      isAllowed = targetClass.some(c => String(c || '').trim().toUpperCase() === studentClass);
    } else if (typeof targetClass === 'string') {
      const allowedList = targetClass.split(',').map(c => c.trim().toUpperCase());
      isAllowed = Boolean(studentClass) && allowedList.includes(studentClass);
    }
    if (!isAllowed) {
      const classNames = Array.isArray(targetClass) ? targetClass.join(', ') : targetClass;
      return {
        valid: false,
        reason: 'CLASS_MISMATCH',
        message: `Bài thi này được giao riêng cho lớp: ${classNames}!\n(Lớp hiện tại của bạn: ${p.className || 'Chưa cập nhật'}).`
      };
    }
  }

  return { valid: true };
}

/** Gỡ đáp án khỏi chi tiết chấm điểm cho chế độ 'score_only'. */
function stripAnswersFromDetails(details) {
  if (!Array.isArray(details)) return [];
  return details.map(d => {
    if (!d || typeof d !== 'object') return d;
    const { correctAnswer, correctAnswerText, correctParts, ...rest } = d;
    if (Array.isArray(rest.subDetails)) {
      rest.subDetails = rest.subDetails.map(sd => {
        if (!sd || typeof sd !== 'object') return sd;
        const { correctPart, ...sdRest } = sd;
        return sdRest;
      });
    }
    return rest;
  });
}

/** Hồ sơ trên /accounts/$uid (hoặc bản google_$uid cũ) — nguồn chính cho tên, lớp, trường. */
async function loadAccount(env, dbUrl, uid, token) {
  try {
    const [directAcc, googlePrefixedAcc] = await Promise.all([
      readRtdbPrivilegedOrUser(env, dbUrl, `accounts/${encodeURIComponent(uid)}`, token, 2000).catch(() => null),
      readRtdbPrivilegedOrUser(env, dbUrl, `accounts/${encodeURIComponent('google_' + uid)}`, token, 2000).catch(() => null)
    ]);
    if (directAcc && googlePrefixedAcc) {
      const isDef = (a) => String(a?.className || '').trim().toLowerCase() === '12a1' &&
        String(a?.school || '').trim().toLowerCase() === 'tt gdnn gdtx chu văn an';
      return (!isDef(googlePrefixedAcc) && isDef(directAcc)) ? googlePrefixedAcc : directAcc;
    }
    return directAcc || googlePrefixedAcc;
  } catch {
    return null;
  }
}

/** Tên, lớp, trường ghi vào Sổ điểm: ưu tiên hồ sơ trên máy chủ, bỏ các giá trị giữ chỗ. */
function resolveStudentProfile(body, account, authUser) {
  const pickReal = (val, placeholders) => {
    const s = clampStr(val, 150);
    return placeholders.includes(s.toLowerCase()) ? '' : s;
  };
  const noName = ['', 'thí sinh', 'thi sinh', 'thí sinh tự do', 'thi sinh tu do', 'học sinh', 'unnamed'];
  const noPlace = ['', '-', 'tự do', 'tu do', 'chưa cập nhật'];
  const name = pickReal(account?.fullName || account?.name, noName) || pickReal(body.studentName, noName);
  const className = pickReal(account?.className || account?.studentClass, noPlace) || pickReal(body.studentClass || body.className, noPlace);
  const school = pickReal(account?.school || account?.studentSchool, noPlace) || pickReal(body.studentSchool || body.school, noPlace);
  return {
    studentName: clampStr(name || authUser?.name || authUser?.email || 'Thí sinh tự do', 150),
    studentClass: clampStr(className, 80),
    studentSchool: clampStr(school, 150)
  };
}

/** Bản ghi /exam_history từ kết quả máy chủ chấm. */
function buildHistoryEntry({ submissionId, authUser, account, profile, body, config, displayMode, room, result }) {
  const nowIso = new Date().toISOString();
  const score = (n) => Math.min(10, Math.max(0, Number.isFinite(Number(n)) ? Number(n) : 0));
  const int = (n, max) => Math.min(max, Math.max(0, Math.round(Number(n) || 0)));
  return {
    id: submissionId,
    uid: authUser.uid,
    date: nowIso,
    updatedAt: nowIso,
    title: clampStr(config.title || 'Đề thi Tin học', 300),
    type: clampStr(config.type || 'bgd_2025', 64),
    grade: normalizeGrade(config.grade),
    examCode: clampStr(body.examCode || '101', 32),
    score: score(result.score),
    rawScore: score(result.rawScore),
    part1Score: score(result.part1Score),
    part2Score: score(result.part2Score),
    part3Score: score(result.part3Score),
    totalQuestions: int(result.totalQuestions, 5000),
    correctCount: int(result.correctCount, 5000),
    timeSpentSeconds: int(body.timeSpentSeconds, 86400),
    studentName: profile.studentName,
    studentEmail: clampStr(authUser.email || account?.email || '', 150),
    studentClass: profile.studentClass,
    className: profile.studentClass,
    studentSchool: profile.studentSchool,
    school: profile.studentSchool,
    ...(config.emasiExamId ? { emasiExamId: clampStr(config.emasiExamId, 64) } : {}),
    ...(room ? { roomId: clampStr(room.id, 100), roomTitle: clampStr(room.title || '', 300) } : {}),
    ...(config.topic ? { topic: clampStr(config.topic, 150) } : {}),
    ...(config.lesson ? { lesson: clampStr(config.lesson, 150) } : {}),
    resultDisplayMode: displayMode,
    status: 'completed',
    isProctored: Boolean(body.proctor?.isProctored),
    violationCount: int(result.violationCount, 1000),
    violationLogs: Array.isArray(result.violationLogs) ? result.violationLogs : [],
    isDisqualified: Boolean(result.isDisqualified),
    disqualifiedReason: clampStr(result.disqualifiedReason || '', 300),
    details: result.details
  };
}

/** Ghi /exam_history bằng khóa quản trị (hoặc token người dùng khi chưa cấu hình). Trả true nếu đã ghi. */
async function saveHistoryEntry(env, dbUrl, token, entry) {
  const path = `exam_history/${encodeURIComponent(entry.id)}`;
  const init = { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) };
  try {
    let res;
    if (hasAdminRtdbAuth(env)) {
      res = await adminRtdbFetch(env, dbUrl, path, init, { timeoutMs: 5000 });
    } else {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        res = await fetch(buildRtdbUrl(dbUrl, path, `auth=${encodeURIComponent(token)}`), { ...init, signal: ctrl.signal });
      } finally {
        clearTimeout(timer);
      }
    }
    if (res && res.ok) {
      leaderboardHistoryCache.delete(dbUrl);
      return true;
    }
    console.warn('[Worker] RTDB từ chối ghi exam_history:', res && res.status);
  } catch (e) {
    console.warn('[Worker] Lỗi mạng khi ghi exam_history:', e.message);
  }
  return false;
}

/** Bộ đọc RTDB bằng token người dùng, ném lỗi khi không đọc được (dùng khi Worker chưa có khóa quản trị). */
function createUserRtdb(dbUrl, token) {
  return {
    async get(path) {
      const res = await fetch(buildRtdbUrl(dbUrl, path, `auth=${encodeURIComponent(token)}`));
      if (!res.ok) throw new ArenaError(502, 'RTDB_READ', 'Không đọc được dữ liệu phòng.');
      return res.json();
    }
  };
}

/** Phản hồi kết quả cho học sinh theo chế độ hiển thị của phòng (tránh lộ điểm/đáp án trong Network tab). */
function submitResponse(result, { submissionId, displayMode, saved, profile = null, isTeacherOrAdmin = false, extra = {} }) {
  const common = { success: true, submissionId, isSyncedByWorker: saved, ...extra };
  if (!isTeacherOrAdmin && displayMode === 'hidden' && saved) {
    return jsonResponse({
      ...common,
      resultDisplayMode: 'hidden',
      resultHidden: true,
      totalQuestions: result.totalQuestions,
      isDisqualified: result.isDisqualified,
      disqualifiedReason: result.disqualifiedReason,
      violationCount: result.violationCount,
      violationLogs: result.violationLogs,
      unknownIds: result.unknownIds,
      details: []
    });
  }
  const hideAnswers = !isTeacherOrAdmin && displayMode === 'score_only';
  return jsonResponse({
    ...result,
    ...common,
    resultDisplayMode: displayMode,
    details: hideAnswers ? stripAnswersFromDetails(result.details) : result.details,
    ...(profile ? { resolvedProfile: profile } : {})
  });
}

/** Bản ghi Sổ điểm đã lưu -> cùng dạng với kết quả vừa chấm. */
function resultFromHistory(rec) {
  return {
    score: rec.score, rawScore: rec.rawScore ?? rec.score,
    part1Score: rec.part1Score || 0, part2Score: rec.part2Score || 0, part3Score: rec.part3Score || 0,
    totalQuestions: rec.totalQuestions, correctCount: rec.correctCount || 0,
    timeSpentSeconds: rec.timeSpentSeconds || 0,
    isDisqualified: Boolean(rec.isDisqualified), disqualifiedReason: rec.disqualifiedReason || '',
    violationCount: rec.violationCount || 0, violationLogs: listOf(rec.violationLogs),
    unknownIds: [], details: listOf(rec.details)
  };
}

/**
 * Nộp bài trong phòng thi: bắt buộc đăng nhập, mỗi học sinh một bài, chấm theo đề của máy chủ,
 * và chỉ báo thành công khi điểm đã vào Sổ điểm.
 */
async function handleRoomSubmit({ env, dbUrl, token, authUser, isTeacherOrAdmin, roomId, body }) {
  const now = Date.now();
  const bundle = await loadRoomBundle(env, dbUrl, roomId, token, isTeacherOrAdmin);
  const { room, roomKey, secret } = bundle;
  if (!room) throw new ExamRoomError(404, 'NOT_FOUND', 'Không tìm thấy phòng thi. Bài làm vẫn được giữ trên máy, em báo Thầy/Cô để được hỗ trợ nhé.');
  if (bundle.secretUnavailable) {
    throw new ExamRoomError(503, 'SERVER_CONFIG_MISSING', 'Máy chủ chưa đọc được đề của phòng thi. Bài làm vẫn được giữ trên máy, em bấm "Nộp bài" lại sau ít phút nhé.');
  }

  const account = await loadAccount(env, dbUrl, authUser.uid, token);
  const profile = resolveStudentProfile(body, account, authUser);
  const displayMode = normalizeDisplayMode(room.resultDisplayMode);
  const submissionId = 'exam_' + now + '_' + Math.random().toString(36).substring(2, 7);
  let release = async () => {};

  if (!isTeacherOrAdmin) {
    const check = (attempt) => assertCanSubmit(room, attempt, now, {
      hasPassword: Boolean(String(secret?.password ?? room.password ?? '').trim()),
      eligibility: () => checkStudentRoomEligibility(room, {
        grade: account?.grade || '', school: profile.studentSchool, className: profile.studentClass
      }, { ignoreEndTime: true })
    });
    let previous;
    if (hasAdminRtdbAuth(env)) {
      const claim = await claimSubmission(createAdminRtdb(env, dbUrl), room, roomKey, authUser.uid, submissionId, now, { check });
      previous = claim.submission;
      release = claim.release || release;
    } else {
      previous = await findLegacySubmission(createUserRtdb(dbUrl, token), authUser.uid, room);
      if (!previous) check(null);
    }
    if (previous) {
      return submitResponse(resultFromHistory(previous), {
        submissionId: previous.id, displayMode, saved: true,
        profile: { studentName: previous.studentName, studentClass: previous.studentClass, studentSchool: previous.studentSchool },
        extra: { alreadySubmitted: true, submittedAt: previous.date || null }
      });
    }
  }

  try {
    const fixed = roomQuestions(bundle);
    let bank = await loadCustomBank(env, dbUrl, token);
    let customAnswersMap = bank.map;
    let ids = fixed.map(q => q.id);
    if (fixed.length > 0) {
      customAnswersMap = { ...bank.map, ...Object.fromEntries(fixed.map(q => [q.id, q])) };
    } else {
      const sent = listOf(body.examQuestions).map(q => (typeof q === 'string' ? q : q?.id)).filter(Boolean).map(String);
      const isKnown = (id) => Boolean(customAnswersMap[id] || answerStore[id]);
      if (!sent.every(isKnown)) {   // câu giáo viên vừa thêm có thể chưa vào bộ nhớ đệm
        bank = await loadCustomBank(env, dbUrl, token, { fresh: true });
        customAnswersMap = bank.map;
      }
      ids = sent.filter(isKnown);   // câu không có trong ngân hàng không được tính điểm
    }
    const grade = String(room.grade || '12');
    const config = {
      ...(body.examConfig || {}),
      emasiExamId: null,
      type: room.type || 'bgd_2025',
      title: room.title || 'Đề thi Tin học',
      grade
    };
    const result = gradeSubmission(
      {
        ...body,
        examConfig: config,
        examQuestions: ids.map(id => ({ id })),
        // chỉ giữ câu trả lời của các câu được chấm: danh sách câu rỗng không được rơi về đáp án client tự khai
        answers: Object.fromEntries(ids.filter(id => body.answers?.[id]).map(id => [id, body.answers[id]]))
      },
      {
        customAnswersMap,
        answerStore,
        expected: fixed.length > 0 ? null : expectedExamShape(room, {
          deletedCount: bank.deletedIds.filter(id => id.startsWith(`q_${grade}_`)).length
        })
      }
    );
    const entry = buildHistoryEntry({ submissionId, authUser, account, profile, body, config, displayMode, room, result });
    const saved = await saveHistoryEntry(env, dbUrl, token, entry);
    if (!saved && !isTeacherOrAdmin) {
      throw new ExamRoomError(503, 'SAVE_FAILED', 'Máy chủ chưa lưu được bài của em. Bài làm vẫn được giữ trên máy, em bấm "Nộp bài" lại nhé.');
    }
    return submitResponse(result, { submissionId, displayMode, saved, profile, isTeacherOrAdmin });
  } catch (e) {
    await release();
    throw e;
  }
}

export default {
  /**
   * Main fetch handler của Cloudflare Worker
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1. Xử lý preflight CORS cho mọi route
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS
      });
    }

    // 2. Định tuyến API: Các đường dẫn bắt đầu bằng /api/
    if (url.pathname.startsWith('/api/')) {
      return this.handleApiRequest(request, env || {}, ctx, url);
    }

    // 3. Phát video bài giảng từ kho R2 (cùng origin, hỗ trợ Range để tua)
    if (url.pathname.startsWith('/media/')) {
      return serveMedia(request, env || {}, url.pathname.slice('/media/'.length));
    }

    // 4. Phục vụ tài nguyên tĩnh qua Static Assets binding
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      const assetRes = await env.ASSETS.fetch(request);
      if (url.pathname === '/' || url.pathname === '/index.html') {
        const newHeaders = new Headers(assetRes.headers);
        newHeaders.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        newHeaders.set('Pragma', 'no-cache');
        newHeaders.set('Expires', '0');
        newHeaders.set('X-App-Build', BUILD);
        return new Response(assetRes.body, {
          status: assetRes.status,
          statusText: assetRes.statusText,
          headers: newHeaders
        });
      }
      return assetRes;
    }

    return new Response('TinHocHub Worker: Static Assets binding (env.ASSETS) chưa sẵn sàng.', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  },

  /**
   * Bộ xử lý các endpoint /api/*
   */
  async handleApiRequest(request, env, ctx, url) {
    const path = url.pathname.replace(/\/+$/, '');
    const method = request.method.toUpperCase();
    const projectId = env.FIREBASE_PROJECT_ID || 'on-tap-nghiaedu-tin-hoc';
    const dbUrl = env.FIREBASE_DB_URL || 'https://on-tap-nghiaedu-tin-hoc-default-rtdb.asia-southeast1.firebasedatabase.app';

    try {
      // -----------------------------------------------------------------------
      // ENDPOINT 1: GET /api/health
      // -----------------------------------------------------------------------
      if (path === '/api/health') {
        if (method !== 'GET') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }
        return jsonResponse({
          status: 'ok',
          service: 'tinhoc-hub-worker-api',
          version: '2.4.0',
          build: BUILD,
          environment: env.ENVIRONMENT || 'production',
          adminRtdbConfigured: hasAdminRtdbAuth(env),
          timestamp: new Date().toISOString()
        });
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 1b: GET /api/version (Kiểm tra phiên bản mới nhất phía client)
      // -----------------------------------------------------------------------
      if (path === '/api/version') {
        if (method !== 'GET') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }
        return jsonResponse({
          build: BUILD,
          timestamp: new Date().toISOString()
        });
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 2: GET/POST /api/auth/verify
      // -----------------------------------------------------------------------
      if (path === '/api/auth/verify') {
        if (method !== 'GET' && method !== 'POST') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }

        const token = extractBearerToken(request);
        if (!token) {
          return jsonResponse({
            error: 'Unauthorized',
            message: 'Yêu cầu không kèm Bearer ID Token trong Authorization header.'
          }, 401);
        }

        const authUser = await verifyFirebaseIdToken(token, projectId);
        return jsonResponse({
          valid: true,
          uid: authUser.uid,
          email: authUser.email,
          name: authUser.name,
          verifiedAt: new Date().toISOString()
        });
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 2b: POST /api/exam/enter (Xác thực phòng thi & trả đề đã gỡ đáp án)
      // -----------------------------------------------------------------------
      if (path === '/api/exam/enter') {
        if (method !== 'POST') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }

        const token = extractBearerToken(request);
        if (!token) {
          return jsonResponse({
            valid: false,
            reason: 'UNAUTHORIZED',
            error: 'Unauthorized',
            message: 'Em vui lòng đăng nhập tài khoản trước khi vào phòng thi.'
          }, 401);
        }

        const authUser = await verifyFirebaseIdToken(token, projectId);

        let body;
        try {
          body = await request.json();
        } catch (e) {
          return jsonResponse({ valid: false, reason: 'BAD_REQUEST', message: 'Dữ liệu yêu cầu không hợp lệ.' }, 400);
        }

        // Bắt buộc trình duyệt đang mở bản cũ tải lại trang trước khi vào phòng thi
        const clientBuild = String(body?.clientBuild || request.headers.get('X-Client-Build') || '').trim();
        const hasBrowserOrigin = Boolean(request.headers.get('Origin') || request.headers.get('Referer'));
        if ((hasBrowserOrigin || clientBuild) && clientBuild !== BUILD) {
          return jsonResponse({
            valid: false,
            reason: 'OUTDATED_CLIENT',
            code: 'OUTDATED_CLIENT',
            error: 'Upgrade Required',
            serverBuild: BUILD,
            message: 'Trình duyệt của em đang mở phiên bản cũ. Vui lòng tải lại trang (F5 hoặc kéo xuống để làm mới) rồi vào lại phòng thi nhé!'
          }, 426);
        }

        const rawRoomId = String(body?.roomId || '').trim();
        const enteredPassword = String(body?.password ?? '').trim();
        if (!rawRoomId) {
          return jsonResponse({ valid: false, reason: 'BAD_REQUEST', message: 'Vui lòng nhập Mã phòng thi.' }, 400);
        }

        const isTeacherOrAdmin = await checkTeacherOrAdminRole(authUser.uid, token, dbUrl, env);
        const bundle = await loadRoomBundle(env, dbUrl, rawRoomId, token, isTeacherOrAdmin);

        if (!bundle.room) {
          return jsonResponse({
            valid: false,
            reason: 'NOT_FOUND',
            message: 'Mã phòng thi không tồn tại trong hệ thống! Em vui lòng kiểm tra lại mã phòng hoặc mã PIN do Thầy/Cô cung cấp nhé.'
          }, 404);
        }

        const room = bundle.room;
        if (room.isDeleted || room.status === 'closed' || room.status === 'archived') {
          return jsonResponse({
            valid: false,
            reason: 'CLOSED',
            message: `Phòng thi [${room.title || room.id}] hiện đã đóng hoặc chưa được Thầy/Cô mở!\nEm hãy liên hệ với Thầy/Cô phụ trách để biết thời gian mở phòng thi nhé.`
          }, 403);
        }

        if (bundle.secretUnavailable) {
          return jsonResponse({
            valid: false,
            reason: 'SERVER_CONFIG_MISSING',
            message: 'Máy chủ chưa sẵn sàng xác thực phòng thi có mật khẩu. Em vui lòng báo Thầy/Cô phụ trách để được hỗ trợ.'
          }, 503);
        }

        const expectedPassword = String(bundle.secret?.password ?? room.password ?? '').trim();
        if (!isTeacherOrAdmin) {
          if (expectedPassword) {
            const pwdOk = enteredPassword && await timingSafeEqualStr(enteredPassword, expectedPassword);
            if (!pwdOk) {
              return jsonResponse({
                valid: false,
                reason: 'WRONG_PASSWORD',
                message: 'Mật khẩu vào phòng thi chưa chính xác! Vui lòng hỏi lại Giáo viên phụ trách.'
              }, 403);
            }
          }

          // Ưu tiên hồ sơ trên /accounts/$uid, dự phòng studentProfile client gửi
          const remoteAcc = await readRtdbPrivilegedOrUser(env, dbUrl, `accounts/${encodeURIComponent(authUser.uid)}`, token, 2500);
          const clientProfile = (body && typeof body.studentProfile === 'object' && body.studentProfile) || {};
          const mergedProfile = {
            grade: remoteAcc?.grade || clientProfile.grade || '',
            school: remoteAcc?.school || clientProfile.school || '',
            className: remoteAcc?.className || clientProfile.className || ''
          };
          const elig = checkStudentRoomEligibility(room, mergedProfile);
          if (!elig.valid) {
            return jsonResponse(elig, 403);
          }
        }

        if (!isTeacherOrAdmin) {
          if (hasAdminRtdbAuth(env)) {
            await recordEntry(createAdminRtdb(env, dbUrl), room, bundle.roomKey, authUser.uid, Date.now());
          } else if (await findLegacySubmission(createUserRtdb(dbUrl, token), authUser.uid, room)) {
            throw new ExamRoomError(403, 'ALREADY_SUBMITTED', ALREADY_SUBMITTED_MESSAGE);
          }
        }

        const rawFixed = roomQuestions(bundle);
        const safeFixedQuestions = rawFixed.length > 0
          ? rawFixed.map(q => (isTeacherOrAdmin ? normalizeQuestionForGrading(q) : stripQuestionAnswers(q)))
          : null;

        return jsonResponse({
          valid: true,
          reason: 'OK',
          message: 'Hợp lệ',
          room: sanitizePublicRoom(room, bundle.secret),
          fixedQuestions: safeFixedQuestions
        }, 200);
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 2c: POST /api/arena/answer | /api/arena/action (Đấu trường chấm phía máy chủ)
      // -----------------------------------------------------------------------
      if (path === '/api/arena/answer' || path === '/api/arena/action') {
        if (method !== 'POST') return jsonResponse({ error: 'Method Not Allowed' }, 405);
        const token = extractBearerToken(request);
        let authUser = null;
        if (token) {
          try { authUser = await verifyFirebaseIdToken(token, projectId); } catch { authUser = null; }
        }
        if (!authUser || !authUser.uid) {
          return jsonResponse({ error: 'UNAUTHORIZED', message: 'Vui lòng đăng nhập để tham gia Đấu trường.' }, 401);
        }
        let body;
        try { body = await request.json(); } catch { return jsonResponse({ error: 'BAD_REQUEST', message: 'Payload JSON không hợp lệ' }, 400); }
        try {
          const rtdb = env.__arenaRtdb || createAdminRtdb(env, dbUrl);
          const fn = path === '/api/arena/answer' ? handleArenaAnswer : handleArenaAction;
          return jsonResponse(await fn({ rtdb, uid: authUser.uid, body, now: Date.now() }));
        } catch (e) {
          if (e instanceof ArenaError) return jsonResponse({ error: e.code, message: e.message }, e.status);
          throw e;
        }
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 3: POST /api/exam/submit (Chấm điểm Server-Authoritative)
      // -----------------------------------------------------------------------
      if (path === '/api/exam/submit') {
        if (method !== 'POST') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }

        let body;
        try {
          body = await request.json();
        } catch (e) {
          return jsonResponse({ error: 'Bad Request', message: 'Payload JSON không hợp lệ' }, 400);
        }
        if (!body || typeof body !== 'object') {
          return jsonResponse({ error: 'Bad Request', message: 'Thiếu dữ liệu nộp bài' }, 400);
        }

        const roomId = body.roomId ? clampStr(body.roomId, 100) : null;
        const token = extractBearerToken(request);
        if (roomId && !token) {
          throw new ExamRoomError(401, 'UNAUTHORIZED', 'Em cần đăng nhập để nộp bài phòng thi. Bài làm vẫn được giữ trên máy, em đăng nhập rồi bấm "Nộp bài" lại nhé.');
        }
        let authUser = null;
        if (token) {
          try {
            authUser = await verifyFirebaseIdToken(token, projectId);
          } catch (tokenErr) {
            if (roomId) throw tokenErr;
            console.warn('[Worker] Không thể xác thực ID token:', tokenErr.message);
          }
        }
        const isTeacherOrAdmin = authUser ? await checkTeacherOrAdminRole(authUser.uid, token, dbUrl, env) : false;
        if (roomId) {
          return await handleRoomSubmit({ env, dbUrl, token, authUser, isTeacherOrAdmin, roomId, body });
        }

        // Bài ngoài phòng thi (tự luyện, thi thử): khách cũng được chấm, nhưng chỉ người đã đăng nhập mới được lưu.
        // examConfig do client gửi nên không bao giờ dùng để mở quyền ghi bằng khóa quản trị.
        const { roomTitle, ...clientConfig } = (body.examConfig && typeof body.examConfig === 'object') ? body.examConfig : {};
        const displayMode = normalizeDisplayMode(clientConfig.resultDisplayMode);
        const { map: customAnswersMap } = await loadCustomBank(env, dbUrl, token);
        const result = gradeSubmission({ ...body, examConfig: clientConfig }, { customAnswersMap, answerStore });
        const submissionId = 'exam_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);

        let saved = false;
        let profile = null;
        if (authUser?.uid && result.unknownIds.length === 0) {
          const account = await loadAccount(env, dbUrl, authUser.uid, token);
          profile = resolveStudentProfile(body, account, authUser);
          saved = await saveHistoryEntry(env, dbUrl, token, buildHistoryEntry({
            submissionId, authUser, account, profile, body, config: clientConfig, displayMode, room: null, result
          }));
        }
        return submitResponse(result, { submissionId, displayMode, saved, profile, isTeacherOrAdmin });
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 4: GET /api/exam/:roomId/answers (Xem lại đáp án sau khi nộp)
      // -----------------------------------------------------------------------
      const answersMatch = path.match(/^\/api\/exam\/([^/]+)\/answers$/);
      if (answersMatch || path === '/api/exam/answers') {
        if (method !== 'GET') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }

        let targetRoomId;
        try {
          targetRoomId = answersMatch ? decodeURIComponent(answersMatch[1]) : url.searchParams.get('roomId');
        } catch {
          return jsonResponse({ error: 'Bad Request', message: 'Mã phòng thi không hợp lệ.' }, 400);
        }
        if (!targetRoomId) {
          return jsonResponse({ error: 'Bad Request', message: 'Thiếu roomId' }, 400);
        }

        const token = extractBearerToken(request);
        if (!token) {
          return jsonResponse({
            error: 'Unauthorized',
            message: 'Yêu cầu không kèm Bearer ID Token trong Authorization header.'
          }, 401);
        }

        const authUser = await verifyFirebaseIdToken(token, projectId);
        const isTeacherOrAdmin = await checkTeacherOrAdminRole(authUser.uid, token, dbUrl, env);
        const bundle = await loadRoomBundle(env, dbUrl, targetRoomId, token, isTeacherOrAdmin);
        const roomData = bundle.room;

        if (!isTeacherOrAdmin && roomData && roomData.resultDisplayMode && roomData.resultDisplayMode !== 'both') {
          return jsonResponse({
            error: 'Forbidden',
            message: 'Phòng thi này đang khóa xem đáp án theo cài đặt bảo mật của Giáo viên.'
          }, 403);
        }

        let canViewAnswers = isTeacherOrAdmin;
        if (!canViewAnswers) {
          // Chỉ mở cho người chưa nộp khi không còn ai có thể đang làm bài (đã qua hạn nộp chung của phòng)
          const deadline = submitDeadlineMs(roomData);
          canViewAnswers = deadline !== null && Date.now() > deadline;

          if (!canViewAnswers) {
            const histQuery = `exam_history?orderBy=%22uid%22&equalTo=%22${encodeURIComponent(authUser.uid)}%22`;
            const histList = await readRtdbPrivilegedOrUser(env, dbUrl, histQuery, token, 3000);
            if (histList && typeof histList === 'object') {
              const names = [targetRoomId, roomData?.id, roomData?.pin].filter(Boolean).map(v => String(v).trim().toUpperCase());
              const hasSubmitted = Object.values(histList).some(
                h => h && !h.isDeleted && names.includes(String(h.roomId || '').trim().toUpperCase())
              );
              if (hasSubmitted) canViewAnswers = true;
            }
          }
        }

        if (!canViewAnswers) {
          return jsonResponse({
            error: 'Forbidden',
            message: 'Thí sinh chưa nộp bài hoặc phòng thi chưa kết thúc. Không được phép xem trước đáp án.'
          }, 403);
        }

        const roomAnswers = {};
        roomQuestions(bundle).forEach(q => {
          const norm = normalizeQuestionForGrading(q);
          const fromStore = answerStore[q.id];
          roomAnswers[q.id] = {
            answer: norm.answer || fromStore?.answer || '',
            level: norm.level || fromStore?.level || '1',
            options: norm.options || fromStore?.options || []
          };
        });

        return jsonResponse({
          success: true,
          roomId: targetRoomId,
          answers: roomAnswers,
          unlockedAt: new Date().toISOString()
        }, 200);
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 4b: GET /api/leaderboard (Bảng vinh danh toàn hệ thống không lộ PII)
      // -----------------------------------------------------------------------
      if (path === '/api/leaderboard') {
        if (method !== 'GET') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }

        const token = extractBearerToken(request);
        if (!token) {
          return jsonResponse({
            error: 'Unauthorized',
            message: 'Vui lòng đăng nhập để xem Bảng Vinh Danh.'
          }, 401);
        }

        const authUser = await verifyFirebaseIdToken(token, projectId);
        const timeframeRaw = String(url.searchParams.get('timeframe') || 'today').trim().toLowerCase();
        const timeframe = ['today', 'week', 'month', 'year', 'all'].includes(timeframeRaw) ? timeframeRaw : 'today';
        const gradeRaw = String(url.searchParams.get('grade') || 'all').trim().toLowerCase();
        const grade = ['all', '10', '11', '12'].includes(gradeRaw) ? gradeRaw : 'all';
        const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '100', 10) || 100));

        let rawHistoryObj = null;
        let rawAccountsObj = null;
        const nowMs = Date.now();
        const cached = leaderboardHistoryCache.get(dbUrl);
        const cachedAcc = leaderboardAccountsCache.get(dbUrl);

        if (cached && cached.expiresAt > nowMs) {
          rawHistoryObj = cached.data;
        }
        if (cachedAcc && cachedAcc.expiresAt > nowMs) {
          rawAccountsObj = cachedAcc.data;
        }

        if (hasAdminRtdbAuth(env)) {
          const [fetchedHistory, fetchedAccounts] = await Promise.all([
            rawHistoryObj === null
              ? adminRtdbGetJson(env, dbUrl, 'exam_history', { timeoutMs: 5000 })
              : Promise.resolve(rawHistoryObj),
            rawAccountsObj === null
              ? adminRtdbGetJson(env, dbUrl, 'accounts', { timeoutMs: 4000 }).catch(() => null)
              : Promise.resolve(rawAccountsObj)
          ]);
          if (rawHistoryObj === null && fetchedHistory !== null) {
            rawHistoryObj = fetchedHistory;
            leaderboardHistoryCache.set(dbUrl, { data: rawHistoryObj, expiresAt: nowMs + LEADERBOARD_CACHE_MS });
          }
          if (rawAccountsObj === null && fetchedAccounts !== null) {
            rawAccountsObj = fetchedAccounts;
            leaderboardAccountsCache.set(dbUrl, { data: rawAccountsObj, expiresAt: nowMs + LEADERBOARD_ACCOUNTS_CACHE_MS });
          }
        } else if (rawHistoryObj === null) {
          // Dự phòng cho Giáo viên/Admin khi chưa cài khóa quản trị Worker
          const isTeacherOrAdmin = await checkTeacherOrAdminRole(authUser.uid, token, dbUrl, env);
          if (!isTeacherOrAdmin) {
            return jsonResponse({
              error: 'Service Unavailable',
              code: 'ADMIN_AUTH_MISSING',
              message: 'Bảng vinh danh toàn hệ thống đang chờ Quản trị viên cấu hình khóa kết nối máy chủ.'
            }, 503);
          }
          const [fetchedHistory, fetchedAccounts] = await Promise.all([
            fetchRtdbJson(dbUrl, 'exam_history', token, 5000),
            fetchRtdbJson(dbUrl, 'accounts', token, 4000).catch(() => null)
          ]);
          rawHistoryObj = fetchedHistory;
          if (fetchedAccounts) rawAccountsObj = fetchedAccounts;
        }

        const historyList = rawHistoryObj && typeof rawHistoryObj === 'object'
          ? Object.values(rawHistoryObj)
          : [];

        const enrichedHistory = rawAccountsObj
          ? enrichHistoryWithAccounts(historyList, rawAccountsObj)
          : historyList;

        const entries = computeLeaderboard(enrichedHistory, {
          timeframe,
          grade,
          limit,
          stripPii: true
        });

        return jsonResponse({
          success: true,
          timeframe,
          grade,
          schoolYearLabel: getCurrentSchoolYearLabel(),
          entries,
          updatedAt: new Date().toISOString()
        }, 200);
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 5: GET /api/media/status (Kiểm tra kho video R2)
      // -----------------------------------------------------------------------
      if (path === '/api/media/status') {
        if (method !== 'GET') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }
        const auth = await requireTeacherOrAdmin(request, projectId, dbUrl, 'xem trạng thái kho video', env);
        if (auth.response) return auth.response;

        return jsonResponse({
          success: true,
          configured: isMediaConfigured(env),
          bucket: getBucketName(env),
          checkedAt: new Date().toISOString()
        });
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 6: GET /api/media/files (Danh sách video trong kho R2)
      // -----------------------------------------------------------------------
      if (path === '/api/media/files') {
        if (method !== 'GET') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }
        const auth = await requireTeacherOrAdmin(request, projectId, dbUrl, 'xem danh sách video', env);
        if (auth.response) return auth.response;
        if (!isMediaConfigured(env)) {
          return jsonResponse({ error: 'Service Unavailable', message: 'Kho video R2 chưa được gắn vào Worker (thiếu binding VIDEO_BUCKET).' }, 503);
        }
        return jsonResponse(await listMedia(env), 200);
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 7: PUT /api/media/upload/:filename (Tải video lên kho R2)
      // -----------------------------------------------------------------------
      const uploadMatch = path.match(/^\/api\/media\/upload\/(.+)$/);
      if (uploadMatch) {
        if (method !== 'PUT' && method !== 'POST') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }
        const auth = await requireTeacherOrAdmin(request, projectId, dbUrl, 'tải video lên máy chủ', env);
        if (auth.response) return auth.response;
        if (!isMediaConfigured(env)) {
          return jsonResponse({ error: 'Service Unavailable', message: 'Kho video R2 chưa được gắn vào Worker (thiếu binding VIDEO_BUCKET).' }, 503);
        }

        let filename;
        try {
          filename = decodeURIComponent(uploadMatch[1]);
        } catch (e) {
          return jsonResponse({ error: 'Bad Request', message: 'Tên tệp không hợp lệ.' }, 400);
        }
        try {
          const result = await uploadMedia(env, filename, request.body, {
            contentType: request.headers.get('Content-Type') || 'video/mp4',
            contentLength: Number(request.headers.get('Content-Length') || 0)
          });
          return jsonResponse(result, 200);
        } catch (e) {
          if (e.status) return jsonResponse({ error: 'Upload Rejected', message: e.message }, e.status);
          throw e;
        }
      }

      // -----------------------------------------------------------------------
      // ENDPOINT 8: POST /api/role/activate (Kích hoạt vai trò qua mã bí mật máy chủ)
      // -----------------------------------------------------------------------
      if (path === '/api/role/activate') {
        if (method !== 'POST') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }

        const token = extractBearerToken(request);
        if (!token) {
          return jsonResponse({
            error: 'Unauthorized',
            message: 'Yêu cầu không kèm Bearer ID Token trong Authorization header.'
          }, 401);
        }

        const authUser = await verifyFirebaseIdToken(token, projectId);

        let body = {};
        try {
          body = await request.json();
        } catch (e) {
          return jsonResponse({ error: 'Bad Request', message: 'Dữ liệu JSON không hợp lệ.' }, 400);
        }

        const code = String(body?.code || '').trim().toUpperCase();
        if (!code) {
          return jsonResponse({
            error: 'Bad Request',
            message: 'Vui lòng cung cấp mã kích hoạt vai trò.'
          }, 400);
        }

        // So khớp với Secrets trên Cloudflare Worker (thời gian cố định)
        const secretAdmin = String(env.ROLE_CODE_ADMIN || '').trim().toUpperCase();
        const secretTeacher = String(env.ROLE_CODE_TEACHER || '').trim().toUpperCase();

        if (!secretAdmin && !secretTeacher) {
          return jsonResponse({
            error: 'Service Unavailable',
            message: 'Chức năng kích hoạt nhanh bằng mã chưa được bật trên máy chủ. Vui lòng dùng tab "Gửi Yêu Cầu Duyệt" để Quản trị viên phê duyệt.'
          }, 503);
        }

        let assignedRole = null;
        if (secretAdmin && await timingSafeEqualStr(code, secretAdmin)) {
          assignedRole = 'admin';
        } else if (secretTeacher && await timingSafeEqualStr(code, secretTeacher)) {
          assignedRole = 'teacher';
        } else {
          return jsonResponse({
            error: 'Forbidden',
            message: 'Mã kích hoạt vai trò không chính xác hoặc đã hết hạn sử dụng.'
          }, 403);
        }

        const roleLabel = (assignedRole === 'admin') ? 'Quản trị viên' : 'Giáo viên';
        const nowIso = new Date().toISOString();

        // Bắt buộc ghi thực sự lên /roles/$uid bằng quyền Admin Worker; KHÔNG bao giờ báo thành công giả
        if (!hasAdminRtdbAuth(env)) {
          return jsonResponse({
            error: 'Service Unavailable',
            message: 'Máy chủ chưa bật chức năng tự động cấp quyền bằng mã. Vui lòng dùng tab "Gửi Yêu Cầu Duyệt" để Quản trị viên phê duyệt.'
          }, 503);
        }

        const roleRes = await adminRtdbFetch(
          env,
          dbUrl,
          `roles/${encodeURIComponent(authUser.uid)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              role: assignedRole,
              updatedAt: nowIso,
              updatedBy: 'worker_code_activation'
            })
          },
          { timeoutMs: 5000 }
        );

        if (!roleRes || !roleRes.ok) {
          console.warn('[Worker] Không ghi được /roles/$uid:', roleRes && roleRes.status);
          return jsonResponse({
            error: 'Bad Gateway',
            message: 'Không thể cập nhật vai trò trên cơ sở dữ liệu lúc này. Vui lòng thử lại sau hoặc gửi yêu cầu duyệt thủ công.'
          }, 502);
        }

        // Xóa yêu cầu chờ duyệt cũ (nếu có) ở /role_requests/$uid vì vai trò đã được kích hoạt
        try {
          await adminRtdbFetch(
            env,
            dbUrl,
            `role_requests/${encodeURIComponent(authUser.uid)}`,
            { method: 'DELETE' },
            { timeoutMs: 3000 }
          );
        } catch (e) {
          console.warn('[Worker] Lỗi khi dọn /role_requests:', e.message);
        }

        return jsonResponse({
          success: true,
          role: assignedRole,
          roleLabel,
          message: `Chúc mừng! Bạn đã kích hoạt thành công vai trò [${roleLabel}].`
        }, 200);
      }

      // -----------------------------------------------------------------------
      // 404: Endpoint API không tồn tại
      // -----------------------------------------------------------------------
      return jsonResponse({
        error: 'Not Found',
        message: `Đường dẫn API "${url.pathname}" không tồn tại trên hệ thống.`
      }, 404);

    } catch (err) {
      if (err instanceof ExamRoomError) {
        return jsonResponse({ valid: false, success: false, reason: err.reason, error: err.reason, message: err.message }, err.status);
      }
      if (err instanceof ArenaError) {   // không đọc/ghi được RTDB bằng khóa quản trị
        console.warn(`[Worker] RTDB lỗi ${method} ${path}:`, err.code);
        return jsonResponse({ valid: false, success: false, reason: 'BUSY', error: err.code, message: 'Máy chủ đang bận. Vui lòng thử lại sau ít phút.' }, 503);
      }
      if (err instanceof AuthError) {
        console.warn(`[Worker] Xác thực thất bại ${method} ${path}:`, err.message);
        return jsonResponse({
          error: 'Unauthorized',
          message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.'
        }, 401);
      }

      console.error(`[Worker Error] ${method} ${path}:`, err);
      return jsonResponse({
        error: 'Internal Server Error',
        message: 'Đã xảy ra lỗi nội bộ trên máy chủ. Vui lòng thử lại sau.'
      }, 500);
    }
  }
};
