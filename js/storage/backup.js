/**
 * js/storage/backup.js — phần `BackupStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */

export const BackupStore = {
  // --- SAO LƯU & PHỤC HỒI DỮ LIỆU ---
  exportBackup() {
    return JSON.stringify({
      version: '1.1',
      exportedAt: new Date().toISOString(),
      bookmarks: this.getBookmarks(),
      history: this.getExamHistory(),
      settings: this.getSettings(),
      stats: this.getPracticeStats(),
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
};
