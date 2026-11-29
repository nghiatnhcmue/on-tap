/**
 * js/storage/teacher-content.js — phần `TeacherContentStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261129_316';
import { genId } from '../utils.js?v=20261129_316';

export const TeacherContentStore = {
  // ==========================================
  // QUẢN LÝ CÂU HỎI ĐÓNG GÓP TỪ GIÁO VIÊN (EXCEL & SOẠN TAY)
  // ==========================================
  getAllTeacherContributions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.TEACHER_CONTRIBUTIONS);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  },

  getTeacherContributions(teacherEmail = null) {
    const all = this.getAllTeacherContributions();
    if (!teacherEmail) return all;
    return all.filter(c => c.teacherEmail && c.teacherEmail.toLowerCase() === teacherEmail.toLowerCase());
  },

  saveTeacherContribution(pkg) {
    if (!pkg) return null;
    const all = this.getAllTeacherContributions();
    const now = new Date().toISOString();
    if (!pkg.id) {
      pkg.id = genId('cont_q');
      pkg.createdAt = now;
      pkg.status = pkg.status || 'draft';
      all.unshift(pkg);
    } else {
      const idx = all.findIndex(c => c.id === pkg.id);
      pkg.updatedAt = now;
      if (idx >= 0) {
        all[idx] = { ...all[idx], ...pkg };
      } else {
        all.unshift(pkg);
      }
    }
    localStorage.setItem(STORAGE_KEYS.TEACHER_CONTRIBUTIONS, JSON.stringify(all));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherContributionsToCloud === 'function') {
      window.CloudSync.pushTeacherContributionsToCloud().catch(() => {});
    }
    return pkg;
  },

  deleteTeacherContribution(id) {
    const all = this.getAllTeacherContributions();
    const filtered = all.filter(c => c.id !== id);
    localStorage.setItem(STORAGE_KEYS.TEACHER_CONTRIBUTIONS, JSON.stringify(filtered));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherContributionsToCloud === 'function') {
      window.CloudSync.pushTeacherContributionsToCloud().catch(() => {});
    }
  },

  submitContributionForApproval(id) {
    const all = this.getAllTeacherContributions();
    const item = all.find(c => c.id === id);
    if (!item) return false;
    item.status = 'pending';
    item.submittedAt = new Date().toISOString();
    item.rejectReason = '';
    localStorage.setItem(STORAGE_KEYS.TEACHER_CONTRIBUTIONS, JSON.stringify(all));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherContributionsToCloud === 'function') {
      window.CloudSync.pushTeacherContributionsToCloud().catch(() => {});
    }
    return true;
  },

  approveContribution(id, adminName = 'Admin') {
    const all = this.getAllTeacherContributions();
    const item = all.find(c => c.id === id);
    if (!item) return false;
    item.status = 'approved';
    item.approvedAt = new Date().toISOString();
    item.approvedBy = adminName;
    item.rejectReason = '';
    localStorage.setItem(STORAGE_KEYS.TEACHER_CONTRIBUTIONS, JSON.stringify(all));

    // Tự động nạp các câu hỏi trong gói vào Ngân hàng câu hỏi dùng chung (Storage.saveQuestion)
    if (Array.isArray(item.questions) && item.questions.length > 0) {
      item.questions.forEach(q => {
        if (q && q.question) {
          this.saveQuestion({
            ...q,
            contributedBy: item.teacherName || item.teacherEmail,
            contributedSchool: item.teacherSchool || '',
            contributionId: item.id
          });
        }
      });
    }

    if (typeof window !== 'undefined' && window.CloudSync) {
      if (typeof window.CloudSync.pushTeacherContributionsToCloud === 'function') {
        window.CloudSync.pushTeacherContributionsToCloud().catch(() => {});
      }
      if (typeof window.CloudSync.pushCustomQuestionsToCloud === 'function') {
        window.CloudSync.pushCustomQuestionsToCloud().catch(() => {});
      }
    }
    return true;
  },

  rejectContribution(id, reason = '', adminName = 'Admin') {
    const all = this.getAllTeacherContributions();
    const item = all.find(c => c.id === id);
    if (!item) return false;
    item.status = 'rejected';
    item.rejectedAt = new Date().toISOString();
    item.rejectedBy = adminName;
    item.rejectReason = reason || 'Nội dung câu hỏi chưa đạt yêu cầu chuẩn hóa.';
    localStorage.setItem(STORAGE_KEYS.TEACHER_CONTRIBUTIONS, JSON.stringify(all));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherContributionsToCloud === 'function') {
      window.CloudSync.pushTeacherContributionsToCloud().catch(() => {});
    }
    return true;
  },

  // ==========================================
  // QUẢN LÝ VIDEO BÀI GIẢNG ĐÓNG GÓP TỰ DO TỪ GIÁO VIÊN
  // ==========================================
  getAllTeacherVideos() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.TEACHER_VIDEOS);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  },

  getTeacherVideos(teacherEmail = null, status = null) {
    let list = this.getAllTeacherVideos();
    if (teacherEmail) {
      list = list.filter(v => v.teacherEmail && v.teacherEmail.toLowerCase() === teacherEmail.toLowerCase());
    }
    if (status) {
      list = list.filter(v => v.status === status);
    }
    return list;
  },

  getApprovedTeacherVideos() {
    return this.getAllTeacherVideos().filter(v => v.status === 'approved');
  },

  saveTeacherVideo(video) {
    if (!video) return null;
    const all = this.getAllTeacherVideos();
    const now = new Date().toISOString();
    if (!video.id) {
      video.id = genId('cont_v');
      video.createdAt = now;
      video.status = video.status || 'draft';
      all.unshift(video);
    } else {
      const idx = all.findIndex(v => v.id === video.id);
      video.updatedAt = now;
      if (idx >= 0) {
        all[idx] = { ...all[idx], ...video };
      } else {
        all.unshift(video);
      }
    }
    localStorage.setItem(STORAGE_KEYS.TEACHER_VIDEOS, JSON.stringify(all));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherVideosToCloud === 'function') {
      window.CloudSync.pushTeacherVideosToCloud().catch(() => {});
    }
    return video;
  },

  deleteTeacherVideo(id) {
    const all = this.getAllTeacherVideos();
    const filtered = all.filter(v => v.id !== id);
    localStorage.setItem(STORAGE_KEYS.TEACHER_VIDEOS, JSON.stringify(filtered));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherVideosToCloud === 'function') {
      window.CloudSync.pushTeacherVideosToCloud().catch(() => {});
    }
  },

  submitVideoForApproval(id) {
    const all = this.getAllTeacherVideos();
    const item = all.find(v => v.id === id);
    if (!item) return false;
    item.status = 'pending';
    item.submittedAt = new Date().toISOString();
    item.rejectReason = '';
    localStorage.setItem(STORAGE_KEYS.TEACHER_VIDEOS, JSON.stringify(all));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherVideosToCloud === 'function') {
      window.CloudSync.pushTeacherVideosToCloud().catch(() => {});
    }
    return true;
  },

  approveVideo(id, adminName = 'Admin') {
    const all = this.getAllTeacherVideos();
    const item = all.find(v => v.id === id);
    if (!item) return false;
    item.status = 'approved';
    item.approvedAt = new Date().toISOString();
    item.approvedBy = adminName;
    item.rejectReason = '';
    localStorage.setItem(STORAGE_KEYS.TEACHER_VIDEOS, JSON.stringify(all));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherVideosToCloud === 'function') {
      window.CloudSync.pushTeacherVideosToCloud().catch(() => {});
    }
    return true;
  },

  rejectVideo(id, reason = '', adminName = 'Admin') {
    const all = this.getAllTeacherVideos();
    const item = all.find(v => v.id === id);
    if (!item) return false;
    item.status = 'rejected';
    item.rejectedAt = new Date().toISOString();
    item.rejectedBy = adminName;
    item.rejectReason = reason || 'Video bài giảng chưa phù hợp chuẩn sư phạm.';
    localStorage.setItem(STORAGE_KEYS.TEACHER_VIDEOS, JSON.stringify(all));
    if (typeof window !== 'undefined' && window.CloudSync && typeof window.CloudSync.pushTeacherVideosToCloud === 'function') {
      window.CloudSync.pushTeacherVideosToCloud().catch(() => {});
    }
    return true;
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
