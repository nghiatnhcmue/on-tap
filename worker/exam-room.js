/**
 * worker/exam-room.js — Luật vào phòng thi và nộp bài phía MÁY CHỦ.
 *
 * - Mỗi học sinh có MỘT bài cho mỗi phòng. Lượt làm bài lưu ở /exam_attempts/<phòng>/<uid>
 *   (nhánh không khai trong Rules nên chỉ khóa quản trị của Worker đọc/ghi được):
 *     { enteredAt, submissionId?, submittedAt? }
 *   Khóa bằng ETag để bấm "Nộp bài" hai lần cùng lúc không tạo hai bài.
 * - Giáo viên xóa bài trong Sổ điểm -> học sinh đó được vào phòng và nộp lại.
 * - Số câu và điểm tối đa của đề do máy chủ tính, nên nộp thiếu câu không được thang điểm nhỏ hơn.
 *
 * Các hàm nhận `rtdb` (bộ truy cập RTDB quyền quản trị, xem createAdminRtdb) để test được không cần mạng.
 */
import { bankCounts } from './data/bank_counts.js';

const MINUTE = 60_000;
export const SUBMIT_GRACE_MS = 5 * MINUTE;   // bù mạng chậm và lệch đồng hồ
const PENDING_MS = 20_000;                   // một lượt nộp đang ghi dở được coi là còn sống trong thời gian này

export const ALREADY_SUBMITTED_MESSAGE =
  'Em đã nộp bài của phòng thi này rồi nên không vào làm lại được.\nNếu cần làm lại, em nhờ Thầy/Cô xóa bài cũ trong Sổ điểm nhé.';

export class ExamRoomError extends Error {
  constructor(status, reason, message) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

const listOf = (v) => (Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []));
const toMs = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isNaN(t) ? null : t; };
const normRoomId = (v) => String(v || '').trim().toUpperCase();

export function roomDurationMs(room) {
  const minutes = Number(room?.duration);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 50) * MINUTE;
}

/** Hạn nộp chung của phòng: em vào sát giờ đóng vẫn đủ thời gian làm bài. null = phòng không hẹn giờ đóng. */
export function submitDeadlineMs(room) {
  const end = toMs(room?.endTime);
  return end === null ? null : end + roomDurationMs(room) + SUBMIT_GRACE_MS;
}

/** Phòng đã đóng nhưng em này vào từ trước và còn trong thời lượng của mình. */
export function isWithinOwnTime(room, attempt, now) {
  const entered = Number(attempt?.enteredAt);
  return Number.isFinite(entered) && entered > 0 && now <= entered + roomDurationMs(room) + SUBMIT_GRACE_MS;
}

/**
 * Số câu và điểm tối đa mà đề ngẫu nhiên của phòng phải có (cùng quy tắc với Exam.generateExam).
 * Câu gốc giáo viên đã xóa được trừ ra để không đòi nhiều hơn số câu còn lại.
 */
export function expectedExamShape(room, { counts = bankCounts, deletedCount = 0 } = {}) {
  const type = room?.type || 'bgd_2025';
  const gradeCounts = counts[String(room?.grade || '12')];
  if (!gradeCounts) return null;
  const left = (n) => Math.max(0, (n || 0) - deletedCount);
  if (type === 'bgd_2025') return { count: 28, maxPoints: 10 };   // 24 câu 0,25đ + 4 câu Đúng/Sai 1đ

  const wanted = parseInt(room?.questionCount, 10);
  const target = wanted > 0 ? wanted : 30;
  let pool = gradeCounts.total;
  if (listOf(room?.selectedLessons).length === 0) {
    const topic = room?.topic && room.topic !== 'all' ? room.topic : null;
    const lesson = type === 'by_lesson' && room?.lesson && room.lesson !== 'all' ? room.lesson : null;
    const topics = topic ? [gradeCounts.topics[topic]].filter(Boolean) : Object.values(gradeCounts.topics);
    pool = topics.reduce((sum, t) => sum + (lesson ? (t.lessons[lesson] || 0) : t.total), 0);
  }
  const count = Math.min(target, left(pool));
  return count > 0 ? { count, maxPoints: count } : null;
}

// ---------------------------------------------------------------------------
// Lượt làm bài
// ---------------------------------------------------------------------------
const attemptPath = (roomKey, uid) => `exam_attempts/${encodeURIComponent(roomKey)}/${encodeURIComponent(uid)}`;

/** Bài đã nộp từ trước khi có /exam_attempts: tìm trong Sổ điểm theo uid + phòng. */
export async function findLegacySubmission(rtdb, uid, room) {
  const own = await rtdb.get(`exam_history?orderBy=%22uid%22&equalTo=${encodeURIComponent(JSON.stringify(uid))}`);
  const ids = new Set([normRoomId(room.id), normRoomId(room.pin)].filter(Boolean));
  for (const [key, rec] of Object.entries(own || {})) {
    if (rec && !rec.isDeleted && rec.status !== 'in_progress' && ids.has(normRoomId(rec.roomId))) return { ...rec, id: rec.id || key };
  }
  return null;
}

/**
 * Đọc lượt làm bài: `submission` = bài đã nộp (chưa bị giáo viên xóa), `pending` = một lượt nộp khác
 * đã giữ chỗ nhưng chưa ghi xong Sổ điểm.
 */
async function loadAttempt(rtdb, room, roomKey, uid, now) {
  const { value: attempt, etag } = await rtdb.getWithEtag(attemptPath(roomKey, uid));
  if (!attempt) return { attempt: null, etag, submission: await findLegacySubmission(rtdb, uid, room), pending: false };
  const id = attempt.submissionId;
  if (!id) return { attempt, etag, submission: null, pending: false };
  const rec = await rtdb.get(`exam_history/${encodeURIComponent(id)}`);
  return {
    attempt, etag,
    submission: rec && !rec.isDeleted ? { ...rec, id: rec.id || id } : null,
    pending: !rec && now - (Number(attempt.submittedAt) || 0) < PENDING_MS
  };
}

/** Ghi nhận em này vào phòng (đã qua kiểm tra mật khẩu và đối tượng). Ném lỗi nếu đã nộp bài. */
export async function recordEntry(rtdb, room, roomKey, uid, now) {
  for (let tries = 0; tries < 3; tries++) {
    const { etag, submission, pending } = await loadAttempt(rtdb, room, roomKey, uid, now);
    if (submission || pending) throw new ExamRoomError(403, 'ALREADY_SUBMITTED', ALREADY_SUBMITTED_MESSAGE);
    if (await rtdb.putIf(attemptPath(roomKey, uid), { enteredAt: now }, etag)) return;
  }
  throw new ExamRoomError(503, 'BUSY', 'Phòng thi đang bận. Em vui lòng thử lại sau ít giây nhé.');
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * Giữ quyền nộp bài. Trả về:
 *   { submission }            bài đã nộp trước đó -> trả lại kết quả đã lưu
 *   { attempt, release }      được nộp; gọi release() nếu ghi Sổ điểm thất bại
 */
export async function claimSubmission(rtdb, room, roomKey, uid, submissionId, now, { check, waitMs = 700 } = {}) {
  for (let tries = 0; tries < 4; tries++) {
    const { attempt, etag, submission, pending } = await loadAttempt(rtdb, room, roomKey, uid, now);
    if (submission) return { submission };
    if (!pending) {
      if (check) check(attempt);
      const next = { ...(attempt?.enteredAt ? { enteredAt: attempt.enteredAt } : {}), submissionId, submittedAt: now };
      if (await rtdb.putIf(attemptPath(roomKey, uid), next, etag)) {
        return {
          attempt,
          release: () => rtdb.patch(attemptPath(roomKey, uid), { submissionId: null, submittedAt: null }).catch(() => {})
        };
      }
    }
    await sleep(waitMs);
  }
  throw new ExamRoomError(409, 'IN_PROGRESS', 'Bài của em đang được nộp. Em chờ vài giây rồi bấm "Nộp bài" lại để xem kết quả nhé.');
}

/** Phòng còn nhận bài của em này không? Ném ExamRoomError nếu không. */
export function assertCanSubmit(room, attempt, now, { hasPassword, eligibility }) {
  const deadline = submitDeadlineMs(room);
  if (deadline !== null && now > deadline) {
    throw new ExamRoomError(403, 'EXPIRED', 'Phòng thi đã quá hạn nộp bài. Bài làm vẫn được giữ trên máy, em báo Thầy/Cô để được hỗ trợ nhé.');
  }
  const closed = room.isDeleted || room.status === 'closed' || room.status === 'archived';
  if (closed && !isWithinOwnTime(room, attempt, now)) {
    throw new ExamRoomError(403, 'CLOSED', 'Phòng thi đã đóng nên không nhận thêm bài. Bài làm vẫn được giữ trên máy, em báo Thầy/Cô để được hỗ trợ nhé.');
  }
  if (attempt?.enteredAt) return;            // mật khẩu và đối tượng đã được kiểm lúc vào phòng
  if (hasPassword) {
    throw new ExamRoomError(403, 'NOT_ENTERED', 'Em cần vào phòng thi bằng mã phòng và mật khẩu trước khi nộp bài.');
  }
  const verdict = eligibility();
  if (!verdict.valid) throw new ExamRoomError(403, verdict.reason, verdict.message);
}
