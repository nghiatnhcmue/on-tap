/**
 * js/storage/results.js — phần `ResultsStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261212_347';
import { genId, toNum } from '../utils.js?v=20261212_347';

const TIME_UP_REASON = 'Hết giờ làm bài';

/**
 * Bản cũ (trước 29/11/2026) chấm 0 điểm + gắn "Đình chỉ" cho MỌI bài nộp tự động khi hết giờ.
 * Bản ghi vẫn giữ điểm gốc (rawScore) -> trả lại điểm thật khi đọc. Bài bị đình chỉ vì vi phạm
 * quy chế (lý do khác) giữ nguyên. Hàm thuần, trả về bản sao khi có sửa.
 */
export function repairTimeUpResult(item) {
  if (!item || typeof item !== 'object' || !item.isDisqualified) return item;
  if (String(item.disqualifiedReason || '').trim() !== TIME_UP_REASON) return item;
  if (item.rawScore === null || item.rawScore === undefined || item.rawScore === '') return item;
  const raw = Number(item.rawScore);
  if (!Number.isFinite(raw)) return item;
  return { ...item, score: Math.min(10, Math.max(0, raw)), isDisqualified: false, disqualifiedReason: '', autoSubmittedOnTimeout: true };
}

const NUMERIC_RESULT_FIELDS = ['score', 'rawScore', 'part1Score', 'part2Score', 'part3Score', 'maxScore',
  'correctCount', 'totalQuestions', 'violationCount', 'timeSpentSeconds'];
const NUMERIC_DETAIL_FIELDS = ['score', 'points', 'correctSub'];

/**
 * Kết quả thi đến từ Cloud do học sinh tự ghi (Rules chỉ kiểm tra uid) -> trường "số" có thể là
 * chuỗi chứa HTML. Ép mọi trường số về số thật ngay khi đọc để mọi màn hình (sổ điểm, admin,
 * lịch sử, vinh danh, xem lại bài) không thể bị chèn mã. Trả về bản sao khi có sửa.
 */
export function sanitizeResultRecord(item) {
  if (!item || typeof item !== 'object') return item;
  let out = item;
  const fix = (obj, key) => {
    if (obj[key] === undefined || obj[key] === null || typeof obj[key] === 'number') return obj;
    return { ...obj, [key]: toNum(obj[key], 0) };
  };
  NUMERIC_RESULT_FIELDS.forEach(k => { out = fix(out, k); });
  if (Array.isArray(out.details) && out.details.some(d => d && NUMERIC_DETAIL_FIELDS.some(k => d[k] !== undefined && d[k] !== null && typeof d[k] !== 'number'))) {
    out = { ...out, details: out.details.map(d => {
      if (!d || typeof d !== 'object') return d;
      let nd = d;
      NUMERIC_DETAIL_FIELDS.forEach(k => { nd = fix(nd, k); });
      return nd;
    }) };
  }
  return out;
}

/** Chỉ kết quả của chế độ Thi (js/exam.js) mới được xóa phiên thi nháp đang dở. */
function isExamModuleResult(result) {
  if (!result || result.isArenaGame) return false;
  const kind = String(result.examType || '');
  if (kind.startsWith('interactive_video') || kind.startsWith('live_video')) return false;
  return Boolean(result.examCode);
}

export const ResultsStore = {
  // --- LỊCH SỬ THI THỬ ---
  getExamResults() {
    return this.getExamHistory();
  },

  getExamHistory() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.EXAM_HISTORY);
      const list = data ? JSON.parse(data) : [];
      return Array.isArray(list) ? list.map(item => repairTimeUpResult(sanitizeResultRecord(item))) : [];
    } catch (e) {
      console.error('Error loading exam history', e);
      return [];
    }
  },

  // Lọc lịch sử thi theo đúng học sinh đang đăng nhập (tránh trộn điểm với tài khoản khác trên cùng thiết bị/Cloud)
  getUserExamHistory(user = null) {
    const history = this.getExamHistory();
    let cur = user;
    if (!cur) {
      try {
        const raw = localStorage.getItem('tinhoc_user');
        if (raw) cur = JSON.parse(raw);
      } catch (e) {}
    }
    if (!cur) return history;

    const email = (cur.email || '').trim().toLowerCase();
    const uid = (cur.uid || '').trim().toLowerCase();
    const username = (cur.username || (email ? email.split('@')[0] : '')).trim().toLowerCase();
    const fullName = (cur.fullName || '').trim().toLowerCase();

    return history.filter(item => {
      const itemEmail = (item.studentEmail || '').trim().toLowerCase();
      const itemName = (item.studentName || '').trim().toLowerCase();
      if (uid && String(item.uid || '').toLowerCase() === uid) return true;
      if (email && itemEmail && itemEmail === email) return true;
      if (uid && itemEmail && (itemEmail === uid || itemEmail.split('@')[0] === uid)) return true;
      if (username && itemEmail && itemEmail.split('@')[0] === username) return true;
      if (fullName && itemName && itemName === fullName) return true;
      return false;
    });
  },

  saveExamResult(result) {
    try {
      const history = this.getExamHistory();
      
      // Lấy thông tin học sinh hiện tại từ auth
      let student = { fullName: 'Thí sinh tự do', className: 'Tự do', school: 'Tự do', email: '' };
      try {
        const u = localStorage.getItem('tinhoc_user');
        if (u) {
          const parsed = JSON.parse(u);
          if (parsed.fullName) student.fullName = parsed.fullName;
          if (parsed.className) student.className = parsed.className;
          if (parsed.school) student.school = parsed.school;
          if (parsed.email) student.email = parsed.email;
        }
      } catch (err) {}
      // Giáo viên lưu điểm hộ học sinh (Đấu trường, Live Video): không điền tên/email của giáo viên vào chỗ thiếu
      if (result.uid && result.studentEmail !== undefined && result.studentEmail !== student.email) {
        student = { fullName: '', className: '', school: '', email: '' };
      }

      const safeScore = Math.min(10, Math.max(0, Number.isFinite(Number(result.score)) ? Number(result.score) : 0));
      const safeGradeRaw = String(result.grade ?? '12').trim();
      const safeGrade = ['10', '11', '12', 'all'].includes(safeGradeRaw) ? safeGradeRaw : '12';
      const entry = {
        ...result,
        id: result.id || (genId('exam', 4)),
        date: result.date || result.completedAt || result.submittedAt || new Date().toISOString(),
        title: String(result.title || result.examTitle || 'Đề thi thử Tin học').trim().slice(0, 300),
        grade: safeGrade,
        score: safeScore, // 0 - 10 (luôn là số để khớp Firebase Rules .validate)
        totalQuestions: Math.min(5000, Math.max(0, Math.round(Number(result.totalQuestions) || 0))),
        correctCount: Math.min(5000, Math.max(0, Math.round(Number(result.correctCount) || 0))),
        timeSpentSeconds: Math.min(86400, Math.max(0, Math.round(Number(result.timeSpentSeconds ?? result.timeSpent) || 0))),
        studentName: String(result.studentName || student.fullName || 'Thí sinh').trim().slice(0, 150),
        studentClass: String(result.studentClass || result.className || student.className || '').trim().slice(0, 80),
        studentSchool: String(result.studentSchool || result.school || student.school || '').trim().slice(0, 150),
        school: String(result.school || result.studentSchool || student.school || '').trim().slice(0, 150),
        className: String(result.className || result.studentClass || student.className || '').trim().slice(0, 80),
        studentEmail: String(result.studentEmail || student.email || '').trim().slice(0, 150),
        roomId: result.roomId || null,
        roomTitle: result.roomTitle || null,
        examCode: result.examCode || null,
        examType: result.examType || result.type || null,
        topic: result.topic || null,
        lesson: result.lesson || null,
        isProctored: !!result.isProctored,
        violationCount: Math.min(1000, Math.max(0, Math.round(Number(result.violationCount) || 0))),
        violationLogs: result.violationLogs || [],
        isDisqualified: !!result.isDisqualified,
        disqualifiedReason: String(result.disqualifiedReason || '').trim().slice(0, 300),
        status: ['completed', 'in_progress', 'valid'].includes(String(result.status || 'completed')) ? String(result.status || 'completed') : 'completed',
        details: result.details || [], // danh sách câu hỏi và câu trả lời
        isArenaGame: !!result.isArenaGame,
        ...(result.scoreHiddenByServer ? { scoreHiddenByServer: true } : {}),
        arenaPin: result.arenaPin || null,
        gameMode: result.gameMode || null,
        blookName: result.blookName || null
      };
      const existingIdx = result.id ? history.findIndex(h => h.id === result.id) : -1;
      if (existingIdx !== -1) {
        history[existingIdx] = entry;
      } else {
        history.unshift(entry);
      }
      // Giữ tối đa 2000 bài thi trên thiết bị để Sổ điểm của Giáo viên luôn đầy đủ
      if (history.length > 2000) history.pop();
      localStorage.setItem(STORAGE_KEYS.EXAM_HISTORY, JSON.stringify(history));
      const cs = this.getCloudSync();
      if (cs && typeof cs.pushExamResultToCloud === 'function' && !entry.isSyncedByWorker) {
        cs.pushExamResultToCloud(entry).catch(() => {});
      }

      // Tự động xóa phiên làm bài nháp sau khi đã nộp bài (KHÔNG xóa khi lưu tiến độ video / Arena)
      if (isExamModuleResult(entry)) this.clearActiveExamSession();

      // Tự động ghi nhận chuỗi ngày học tập
      this.recordDailyActivity();

      // Tự động lưu các câu trả lời sai vào Ngân hàng câu hay sai theo lô tối ưu
      if (Array.isArray(result.details) && !result._batchRecorded) {
        const correctList = [];
        const wrongList = [];
        result.details.forEach(d => {
          if (!d.isCorrect && d.question) {
            wrongList.push(d.question);
          } else if (d.isCorrect && (d.question || d.questionId)) {
            correctList.push(d.question || { id: d.questionId });
          }
        });
        if (correctList.length > 0 || wrongList.length > 0) {
          this.recordMasteredAndWrongBatch(correctList, wrongList);
        }
      }

      this.notifyUserProgressChanged();
      return entry;
    } catch (e) {
      console.error('Error saving exam result', e);
      return null;
    }
  },

  /** Ghi đè toàn bộ lịch sử (dùng khi cập nhật hàng loạt, vd đổi hồ sơ học sinh). */
  setExamHistory(list) {
    try {
      localStorage.setItem(STORAGE_KEYS.EXAM_HISTORY, JSON.stringify(Array.isArray(list) ? list : []));
      return true;
    } catch (e) {
      console.error('Error saving exam history', e);
      return false;
    }
  },

  clearExamHistory() {
    const authObj = (typeof window !== 'undefined' && window.Auth) ? window.Auth : (typeof Auth !== 'undefined' ? Auth : null);
    const isAllowed = authObj && (
      (typeof authObj.isAdmin === 'function' && authObj.isAdmin()) ||
      (typeof authObj.isTeacher === 'function' && authObj.isTeacher())
    );
    if (!isAllowed) {
      console.warn('Học sinh không có quyền xóa toàn bộ lịch sử thi.');
      return false;
    }
    localStorage.removeItem(STORAGE_KEYS.EXAM_HISTORY);
    return true;
  },

  deleteExamResult(id) {
    if (!id) return { success: false, message: 'Thiếu ID bài thi!' };
    const authObj = (typeof window !== 'undefined' && window.Auth) ? window.Auth : (typeof Auth !== 'undefined' ? Auth : null);
    const isAllowed = authObj && (
      (typeof authObj.isAdmin === 'function' && authObj.isAdmin()) ||
      (typeof authObj.isTeacher === 'function' && authObj.isTeacher())
    );
    if (!isAllowed) {
      console.warn('Học sinh không có quyền xóa bài thi trong lịch sử.');
      return { success: false, message: 'Học sinh không có quyền xóa bài thi!' };
    }
    try {
      let history = this.getExamHistory();
      const targetItem = history.find(item => item.id === id);
      if (!targetItem) return { success: false, message: 'Không tìm thấy bài thi!' };

      history = history.filter(item => item.id !== id);
      localStorage.setItem(STORAGE_KEYS.EXAM_HISTORY, JSON.stringify(history));

      const cs = this.getCloudSync();
      if (cs && typeof cs.deleteExamResultFromCloud === 'function') {
        cs.deleteExamResultFromCloud(targetItem).catch(() => {});
      }
      this.notifyUserProgressChanged();
      return { success: true, message: 'Đã xóa bài thi thành công!' };
    } catch (e) {
      console.error('Error deleting exam result', e);
      return { success: false, message: 'Lỗi khi xóa bài thi: ' + e.message };
    }
  },

  updateExamResult(id, updatedData) {
    if (!id || !updatedData) return { success: false, message: 'Thiếu dữ liệu cập nhật!' };
    try {
      const history = this.getExamHistory();
      const idx = history.findIndex(item => item.id === id);
      if (idx < 0) return { success: false, message: 'Không tìm thấy bài thi!' };

      const item = history[idx];
      if (updatedData.score !== undefined) {
        item.score = Number(Number(updatedData.score).toFixed(2));
      }
      if (updatedData.correctCount !== undefined) {
        item.correctCount = parseInt(updatedData.correctCount, 10);
      }
      if (updatedData.totalQuestions !== undefined) {
        item.totalQuestions = parseInt(updatedData.totalQuestions, 10);
      }
      if (updatedData.studentName !== undefined) {
        item.studentName = String(updatedData.studentName).trim();
      }
      if (updatedData.studentClass !== undefined || updatedData.className !== undefined) {
        const c = String(updatedData.studentClass || updatedData.className || '').trim();
        item.studentClass = c;
        item.className = c;
      }
      if (updatedData.studentSchool !== undefined || updatedData.school !== undefined) {
        const s = String(updatedData.studentSchool || updatedData.school || '').trim();
        item.studentSchool = s;
        item.school = s;
      }
      if (updatedData.grade !== undefined) {
        item.grade = String(updatedData.grade).trim();
      }
      if (updatedData.title !== undefined) {
        item.title = String(updatedData.title).trim();
      }
      if (updatedData.examCode !== undefined) {
        item.examCode = String(updatedData.examCode).trim();
      }
      if (updatedData.roomId !== undefined) {
        item.roomId = String(updatedData.roomId).trim() || null;
      }
      if (updatedData.teacherNote !== undefined) {
        item.teacherNote = String(updatedData.teacherNote || '').trim().slice(0, 1000);
      }
      if (updatedData.violationCount !== undefined) {
        item.violationCount = parseInt(updatedData.violationCount, 10) || 0;
      }
      if (updatedData.isDisqualified !== undefined) {
        item.isDisqualified = Boolean(updatedData.isDisqualified);
      }
      if (updatedData.disqualifiedReason !== undefined) {
        item.disqualifiedReason = String(updatedData.disqualifiedReason).trim();
      }
      item.updatedAt = new Date().toISOString();

      localStorage.setItem(STORAGE_KEYS.EXAM_HISTORY, JSON.stringify(history));

      const cs = this.getCloudSync();
      if (cs && typeof cs.pushExamResultToCloud === 'function') {
        cs.pushExamResultToCloud(item).catch(() => {});
      }
      this.notifyUserProgressChanged();
      return { success: true, message: 'Đã cập nhật kết quả bài thi thành công!', item };
    } catch (e) {
      console.error('Error updating exam result', e);
      return { success: false, message: 'Lỗi khi cập nhật bài thi: ' + e.message };
    }
  },

  deleteExamResultsBulk(idsOrFilterFn) {
    const authObj = (typeof window !== 'undefined' && window.Auth) ? window.Auth : (typeof Auth !== 'undefined' ? Auth : null);
    const isAllowed = authObj && (
      (typeof authObj.isAdmin === 'function' && authObj.isAdmin()) ||
      (typeof authObj.isTeacher === 'function' && authObj.isTeacher())
    );
    if (!isAllowed) {
      console.warn('Học sinh không có quyền xóa hàng loạt kết quả thi.');
      return { success: false, message: 'Học sinh không có quyền xóa hàng loạt kết quả thi!' };
    }
    try {
      let history = this.getExamHistory();
      let toDelete = [];
      if (Array.isArray(idsOrFilterFn)) {
        const idSet = new Set(idsOrFilterFn);
        toDelete = history.filter(item => idSet.has(item.id));
        history = history.filter(item => !idSet.has(item.id));
      } else if (typeof idsOrFilterFn === 'function') {
        toDelete = history.filter(idsOrFilterFn);
        history = history.filter(item => !idsOrFilterFn(item));
      } else {
        return { success: false, message: 'Tham số không hợp lệ!' };
      }

      localStorage.setItem(STORAGE_KEYS.EXAM_HISTORY, JSON.stringify(history));

      const cs = this.getCloudSync();
      if (cs && typeof cs.deleteExamResultFromCloud === 'function') {
        toDelete.forEach(item => {
          cs.deleteExamResultFromCloud(item).catch(() => {});
        });
      }
      this.notifyUserProgressChanged();
      return { success: true, message: `Đã xóa ${toDelete.length} bài thi thành công!`, count: toDelete.length };
    } catch (e) {
      console.error('Error bulk deleting exam results', e);
      return { success: false, message: 'Lỗi khi xóa hàng loạt: ' + e.message };
    }
  },

  // --- LƯU NHÁP & KHÔI PHỤC BÀI THI ĐANG LÀM DỞ (AUTO-SAVE SESSION) ---
  /** Người đang dùng máy (email hoặc uid) — để bài thi lưu nháp không bị bạn khác trên máy dùng chung mở ra. */
  getSessionOwner() {
    try {
      const u = JSON.parse(localStorage.getItem('tinhoc_user') || 'null');
      return String(u?.email || u?.uid || '').trim().toLowerCase();
    } catch (e) {
      return '';
    }
  },

  saveActiveExamSession(sessionData) {
    try {
      if (!sessionData || !sessionData.examQuestions || sessionData.examQuestions.length === 0) return;
      const payload = {
        ...sessionData,
        owner: this.getSessionOwner(),
        savedAt: Date.now()
      };
      localStorage.setItem(STORAGE_KEYS.ACTIVE_EXAM_SESSION, JSON.stringify(payload));
    } catch (e) {
      console.error('Error saving active exam session', e);
    }
  },

  /**
   * Phiên thi chưa nộp. Hết giờ mà chưa nộp được (mất mạng) thì phiên vẫn còn, kèm `isLocked: true`:
   * không làm tiếp được nữa, chỉ nộp. Phòng thi tính giờ theo mốc kết thúc nên đóng tab giờ vẫn chạy.
   */
  getActiveExamSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE_EXAM_SESSION);
      if (!raw) return null;
      const data = JSON.parse(raw);
      const isRoom = Boolean(data?.examConfig?.roomId);
      const maxAge = isRoom ? 7 * 86400_000 : 3 * 3600_000;
      if (!data?.savedAt || (Date.now() - data.savedAt) > maxAge) {
        this.clearActiveExamSession();
        return null;
      }
      const owner = this.getSessionOwner();
      if (data.owner && owner && data.owner !== owner) return null;
      const isUnlimited = data.isUnlimitedTime || data.examConfig?.duration === 0;
      if (!isUnlimited) {
        if (isRoom && data.deadlineAt) data.remainingSeconds = Math.ceil((data.deadlineAt - Date.now()) / 1000);
        data.remainingSeconds = Math.max(0, Math.floor(Number(data.remainingSeconds) || 0));
        if (data.remainingSeconds === 0) data.isLocked = true;
      }
      return data;
    } catch (e) {
      return null;
    }
  },

  /** Đánh dấu kết quả đã lưu lên Cloud (để không đẩy lại và để đẩy bù những bản chưa lên). */
  markExamResultCloudSynced(resultId, uid = null) {
    try {
      const history = this.getExamHistory();
      const item = history.find(h => h && h.id === resultId);
      if (!item || item.cloudSyncedAt) return;
      item.cloudSyncedAt = new Date().toISOString();
      if (uid && !item.uid) item.uid = uid;
      localStorage.setItem(STORAGE_KEYS.EXAM_HISTORY, JSON.stringify(history));
    } catch (e) {
      console.warn('markExamResultCloudSynced error', e);
    }
  },

  clearActiveExamSession() {
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_EXAM_SESSION);
  },

  saveActiveVideoSession(videoFile, sessionData) {
    if (!videoFile || !sessionData) return;
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACTIVE_VIDEO_SESSIONS) || '{}');
      all[videoFile] = {
        ...sessionData,
        videoFile,
        savedAt: Date.now()
      };
      localStorage.setItem(STORAGE_KEYS.ACTIVE_VIDEO_SESSIONS, JSON.stringify(all));
    } catch (e) {
      console.error('Error saving active video session', e);
    }
  },

  getActiveVideoSession(videoFile) {
    if (!videoFile) return null;
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACTIVE_VIDEO_SESSIONS) || '{}');
      const sess = all[videoFile];
      if (!sess) return null;
      if (Date.now() - (sess.savedAt || 0) > 7 * 24 * 3600 * 1000) {
        delete all[videoFile];
        localStorage.setItem(STORAGE_KEYS.ACTIVE_VIDEO_SESSIONS, JSON.stringify(all));
        return null;
      }
      return sess;
    } catch (e) {
      return null;
    }
  },

  clearActiveVideoSession(videoFile) {
    if (!videoFile) return;
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_KEYS.ACTIVE_VIDEO_SESSIONS) || '{}');
      delete all[videoFile];
      localStorage.setItem(STORAGE_KEYS.ACTIVE_VIDEO_SESSIONS, JSON.stringify(all));
    } catch (e) {}
  },
};
