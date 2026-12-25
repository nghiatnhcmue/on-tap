/**
 * js/storage/teacher-content.js — phần `TeacherContentStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261212_347';
import { genId } from '../utils.js?v=20261212_347';
import { isBaseQuestionId } from '../core/question-bank.js?v=20261212_347';

/** Hai kho giáo viên đóng góp có cùng vòng đời: nháp -> chờ duyệt -> đã duyệt / bị từ chối. */
const KINDS = {
  contribution: { key: STORAGE_KEYS.TEACHER_CONTRIBUTIONS, prefix: 'cont_q', push: 'syncTeacherContributions', remove: 'deleteTeacherContributionFromCloud', name: 'gói câu hỏi' },
  video: { key: STORAGE_KEYS.TEACHER_VIDEOS, prefix: 'cont_v', push: 'syncTeacherVideos', remove: 'deleteTeacherVideoFromCloud', name: 'video bài giảng' }
};

export const TeacherContentStore = {
  _readTeacherItems(kind) {
    try {
      const list = JSON.parse(localStorage.getItem(KINDS[kind].key) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  },

  _writeTeacherItems(kind, list) {
    localStorage.setItem(KINDS[kind].key, JSON.stringify(list));
  },

  _pushTeacherItems(kind) {
    this.getCloudSync()?.[KINDS[kind].push]?.()?.catch?.(() => {});
  },

  _saveTeacherItem(kind, data) {
    if (!data) return null;
    const all = this._readTeacherItems(kind);
    const now = new Date().toISOString();
    const idx = data.id ? all.findIndex(x => x.id === data.id) : -1;
    if (!data.id) Object.assign(data, { id: genId(KINDS[kind].prefix), createdAt: now, status: data.status || 'draft' });
    data.updatedAt = now;
    if (idx >= 0) all[idx] = { ...all[idx], ...data };
    else all.unshift(data);
    this._writeTeacherItems(kind, all);
    this._pushTeacherItems(kind);
    return data;
  },

  /** Đổi trạng thái một mục. Trả { success, message, item }. */
  _setTeacherItemStatus(kind, id, fields, message) {
    const all = this._readTeacherItems(kind);
    const item = all.find(x => x.id === id);
    if (!item) return { success: false, message: `Không tìm thấy ${KINDS[kind].name} này. Có thể mục đã bị xóa.` };
    Object.assign(item, fields, { updatedAt: new Date().toISOString() });
    this._writeTeacherItems(kind, all);
    this._pushTeacherItems(kind);
    return { success: true, message, item };
  },

  /** Xóa trên Cloud trước rồi mới xóa ở máy, để mục đã xóa không hiện lại ở lần đồng bộ sau. */
  async _deleteTeacherItem(kind, id) {
    const item = this._readTeacherItems(kind).find(x => x.id === id);
    if (item?.cloudSyncedAt && !(await this.getCloudSync()?.[KINDS[kind].remove]?.(id))) {
      return { success: false, message: `Chưa xóa được ${KINDS[kind].name} trên Cloud. Thầy/Cô kiểm tra mạng rồi thử lại nhé.` };
    }
    this._writeTeacherItems(kind, this._readTeacherItems(kind).filter(x => x.id !== id));
    return { success: true, message: `Đã xóa ${KINDS[kind].name}.` };
  },

  // --- GÓI CÂU HỎI ĐÓNG GÓP (EXCEL & SOẠN TAY) ---
  getAllTeacherContributions() {
    return this._readTeacherItems('contribution');
  },

  setAllTeacherContributions(list) {
    this._writeTeacherItems('contribution', list);
  },

  getTeacherContributions(teacherEmail = null) {
    const all = this.getAllTeacherContributions();
    if (!teacherEmail) return all;
    return all.filter(c => c.teacherEmail && c.teacherEmail.toLowerCase() === teacherEmail.toLowerCase());
  },

  saveTeacherContribution(pkg) {
    return this._saveTeacherItem('contribution', pkg);
  },

  deleteTeacherContribution(id) {
    return this._deleteTeacherItem('contribution', id);
  },

  submitContributionForApproval(id) {
    return this._setTeacherItemStatus('contribution', id,
      { status: 'pending', submittedAt: new Date().toISOString(), rejectReason: '' }, 'Đã gửi gói câu hỏi lên Kho chung.');
  },

  /** Phê duyệt: đưa các câu hợp lệ của gói vào ngân hàng dùng chung. Duyệt lại không tạo câu trùng. */
  approveContribution(id, adminName = 'Admin') {
    const pkg = this.getAllTeacherContributions().find(c => c.id === id);
    if (!pkg) return { success: false, message: 'Không tìm thấy gói câu hỏi này. Có thể gói đã bị xóa.' };
    const questions = (Array.isArray(pkg.questions) ? pkg.questions : Object.values(pkg.questions || {}))
      .map((q, i) => (q?.question ? {
        ...q,
        id: q.id && !isBaseQuestionId(q.id) ? q.id : `${pkg.id}_${i + 1}`,
        contributedBy: pkg.teacherName || pkg.teacherEmail || '',
        contributedSchool: pkg.teacherSchool || '',
        contributionId: pkg.id
      } : null)).filter(Boolean);
    if (questions.length === 0) return { success: false, message: 'Gói này không có câu hỏi nào hợp lệ nên chưa thể phê duyệt.' };
    if (this.saveQuestions(questions).length !== questions.length) {
      return { success: false, message: 'Chưa lưu được câu hỏi vào ngân hàng. Bộ nhớ trình duyệt có thể đã đầy.' };
    }
    return this._setTeacherItemStatus('contribution', id,
      { status: 'approved', approvedAt: new Date().toISOString(), approvedBy: adminName, rejectReason: '' },
      `Đã phê duyệt và đưa ${questions.length} câu hỏi vào ngân hàng chung.`);
  },

  rejectContribution(id, reason = '', adminName = 'Admin') {
    return this._setTeacherItemStatus('contribution', id, {
      status: 'rejected', rejectedAt: new Date().toISOString(), rejectedBy: adminName,
      rejectReason: reason || 'Nội dung câu hỏi chưa đạt yêu cầu chuẩn hóa.'
    }, 'Đã từ chối gói câu hỏi và gửi lý do cho giáo viên.');
  },

  // --- VIDEO BÀI GIẢNG ĐÓNG GÓP ---
  getAllTeacherVideos() {
    return this._readTeacherItems('video');
  },

  setAllTeacherVideos(list) {
    this._writeTeacherItems('video', list);
  },

  getTeacherVideos(teacherEmail = null, status = null) {
    let list = this.getAllTeacherVideos();
    if (teacherEmail) list = list.filter(v => v.teacherEmail && v.teacherEmail.toLowerCase() === teacherEmail.toLowerCase());
    if (status) list = list.filter(v => v.status === status);
    return list;
  },

  getApprovedTeacherVideos() {
    return this.getAllTeacherVideos().filter(v => v.status === 'approved');
  },

  saveTeacherVideo(video) {
    return this._saveTeacherItem('video', video);
  },

  deleteTeacherVideo(id) {
    return this._deleteTeacherItem('video', id);
  },

  submitVideoForApproval(id) {
    return this._setTeacherItemStatus('video', id,
      { status: 'pending', submittedAt: new Date().toISOString(), rejectReason: '' }, 'Đã gửi video bài giảng lên Kho chung.');
  },

  approveVideo(id, adminName = 'Admin') {
    return this._setTeacherItemStatus('video', id,
      { status: 'approved', approvedAt: new Date().toISOString(), approvedBy: adminName, rejectReason: '' },
      'Đã phê duyệt và phát hành video bài giảng.');
  },

  rejectVideo(id, reason = '', adminName = 'Admin') {
    return this._setTeacherItemStatus('video', id, {
      status: 'rejected', rejectedAt: new Date().toISOString(), rejectedBy: adminName,
      rejectReason: reason || 'Video bài giảng chưa phù hợp chuẩn sư phạm.'
    }, 'Đã từ chối video và gửi lý do cho giáo viên.');
  },

  importBackup(jsonString) {
    try {
      const data = JSON.parse(jsonString);
      if (data.bookmarks) localStorage.setItem(STORAGE_KEYS.BOOKMARKS, JSON.stringify(data.bookmarks));
      if (data.history) localStorage.setItem(STORAGE_KEYS.EXAM_HISTORY, JSON.stringify(data.history));
      if (data.settings) localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(data.settings));
      if (data.stats) localStorage.setItem(STORAGE_KEYS.PRACTICE_STATS, JSON.stringify(data.stats));
      if (data.examRooms) localStorage.setItem(STORAGE_KEYS.EXAM_ROOMS, JSON.stringify(data.examRooms));
      if (data.accounts) localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(data.accounts));
      if (data.adminConfig) localStorage.setItem(STORAGE_KEYS.ADMIN_CONFIG, JSON.stringify(data.adminConfig));
      if (data.customQuestions) localStorage.setItem(STORAGE_KEYS.CUSTOM_QUESTIONS, JSON.stringify(data.customQuestions));
      if (data.modifiedQuestions) localStorage.setItem(STORAGE_KEYS.MODIFIED_QUESTIONS, JSON.stringify(data.modifiedQuestions));
      if (data.deletedQuestions) localStorage.setItem(STORAGE_KEYS.DELETED_QUESTIONS, JSON.stringify(data.deletedQuestions));
      if (data.schoolsData) this.saveSchoolsData(data.schoolsData);
      if (data.subjectsList) this.saveSubjectsList(data.subjectsList);
      if (data.teacherAssignments) this.saveAllTeacherAssignments(data.teacherAssignments);
      return true;
    } catch (e) {
      console.error('Invalid backup data', e);
      return false;
    }
  },
};
