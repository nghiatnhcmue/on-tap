/**
 * js/storage/backup.js — phần `BackupStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */

import { STORAGE_KEYS } from './constants.js?v=20261226_348';
import { mergeProgress } from '../core/progress-merge.js?v=20261226_348';

const fail = (message) => ({ success: false, message });
const time = (v) => new Date(v || 0).getTime() || 0;

export const BackupStore = {
  // --- SAO LƯU & PHỤC HỒI DỮ LIỆU ---
  exportBackup() {
    return JSON.stringify({
      version: '1.2',
      exportedAt: new Date().toISOString(),
      progressOwner: this.getProgressSyncState().owner || '',
      progress: this.getUserProgressSnapshot(),
      history: this.getExamHistory(),
      settings: this.getSettings(),
      examRooms: this.getExamRooms(),
      accounts: this.getAccountsList(),
      adminConfig: this.getAdminConfig(),
      customQuestions: this.getCustomQuestions(),
      modifiedQuestions: this.getModifiedQuestions(),
      deletedQuestions: this.getDeletedQuestionIds(),
      schoolsData: this.getSchoolsData(),
      subjectsList: this.getSubjectsList(),
      teacherAssignments: this.getAllTeacherAssignments()
    }, null, 2);
  },

  /**
   * Phục hồi từ tệp sao lưu, trên cả máy này và Cloud (nếu chỉ ghi trên máy thì lần đồng bộ sau sẽ xóa mất).
   * Dữ liệu tạo sau khi sao lưu được giữ lại. Trả về { success, message }.
   */
  async importBackup(jsonString) {
    let data;
    try {
      data = JSON.parse(jsonString);
    } catch (e) { /* báo bên dưới */ }
    if (!data || typeof data !== 'object' || !data.exportedAt) {
      return fail('Tệp sao lưu không hợp lệ! Vui lòng chọn đúng tệp JSON sao lưu của TinHocHub.');
    }

    try {
      // Bảng điểm đi trước: nếu chưa kết nối được Cloud thì dừng khi chưa thay đổi gì
      const cs = this.getCloudSync();
      const scores = await cs.restoreExamHistory(Array.isArray(data.history) ? data.history : []);
      if (!scores) return fail('Chưa kết nối được với Cloud nên chưa phục hồi gì. Thầy/Cô kiểm tra mạng, đăng nhập lại rồi thử lại nhé.');

      this.restoreQuestionBank({ custom: data.customQuestions, modified: data.modifiedQuestions, deleted: data.deletedQuestions });

      let failedRooms = 0;
      for (const room of Array.isArray(data.examRooms) ? data.examRooms : []) {
        if (!room?.id) continue;
        const current = this.getExamRooms().find(r => r.id === room.id);
        if (current && time(current.updatedAt) >= time(room.updatedAt)) continue;
        const saved = this.saveExamRoom(room, true);
        if (!saved || !await cs.pushRoomToCloud(saved, { notify: false })) failedRooms++;
      }

      // Tiến trình học là của riêng tài khoản đã sao lưu. Tệp bản 1.1 chỉ có câu đã lưu và thống kê.
      const { owner } = this.getProgressSyncState();
      if (!data.progressOwner || !owner || data.progressOwner === owner) {
        const progress = data.progress || { bookmarks: data.bookmarks, practiceStats: data.stats };
        this.applyUserProgressSnapshot(mergeProgress(this.getUserProgressSnapshot(), progress));
        this.notifyUserProgressChanged();
      }

      if (data.settings) localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(data.settings));
      if (data.accounts) localStorage.setItem(STORAGE_KEYS.ACCOUNTS, JSON.stringify(data.accounts));
      if (data.adminConfig) localStorage.setItem(STORAGE_KEYS.ADMIN_CONFIG, JSON.stringify(data.adminConfig));
      if (data.schoolsData) this.saveSchoolsData(data.schoolsData);
      if (data.subjectsList) this.saveSubjectsList(data.subjectsList);
      if (data.teacherAssignments) this.saveAllTeacherAssignments(data.teacherAssignments);

      const missed = [scores.failed && `${scores.failed} bài thi`, failedRooms && `${failedRooms} phòng thi`].filter(Boolean).join(' và ');
      return missed
        ? fail(`Đã phục hồi, nhưng Cloud chưa nhận ${missed}. Thầy/Cô thử phục hồi lại từ cùng tệp này nhé.`)
        : { success: true, message: `Đã phục hồi dữ liệu sao lưu, gồm ${scores.restored} bài thi. Dữ liệu tạo sau khi sao lưu vẫn được giữ.` };
    } catch (e) {
      console.error('Lỗi phục hồi sao lưu:', e);
      return fail('Có lỗi khi phục hồi. Thầy/Cô thử lại từ cùng tệp này nhé.');
    }
  },
};
