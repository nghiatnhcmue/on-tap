/**
 * js/auth/profile.js — phần `AuthProfile` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261126_313';
import { CloudSync } from '../cloud-sync.js?v=20261126_313';
import { AUTH_STORAGE_KEY } from '../auth/shared.js?v=20261126_313';

export const AuthProfile = {
  updateProfile(profileData) {
    if (!this.currentUser) return false;

    const nowIso = new Date().toISOString();
    const newFullName = (profileData.fullName || this.currentUser.fullName || '').trim();
    const newGrade = String(profileData.grade || this.currentUser.grade || '12').trim();
    const newClassName = (profileData.className || this.currentUser.className || '').trim();
    const newSchool = (profileData.school || this.currentUser.school || '').trim();

    this.currentUser = {
      ...this.currentUser,
      fullName: newFullName,
      grade: newGrade,
      className: newClassName,
      school: newSchool,
      profileCompleted: true,
      firstLoginDone: true,
      profileUpdatedAt: nowIso,
      lastActive: nowIso
    };

    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
    Storage.saveAccountRecord(this.currentUser);

    // Đồng bộ cập nhật Lớp & Trường vào lịch sử bài thi của học sinh này (để Sổ điểm & Bảng vinh danh cập nhật tức thì)
    try {
      const userEmail = (this.currentUser.email || '').trim().toLowerCase();
      const userUid = (this.currentUser.uid || '').trim().toLowerCase();
      const history = Storage.getExamHistory ? Storage.getExamHistory() : [];
      let historyChanged = false;
      history.forEach(h => {
        const hEmail = (h.studentEmail || '').trim().toLowerCase();
        const hUid = (h.studentUid || '').trim().toLowerCase();
        if ((userEmail && hEmail === userEmail) || (userUid && hUid === userUid)) {
          h.studentName = newFullName || h.studentName;
          h.school = newSchool || h.school;
          h.className = newClassName || h.className;
          historyChanged = true;
          if (CloudSync && typeof CloudSync.pushExamResultToCloud === 'function') {
            CloudSync.pushExamResultToCloud(h).catch(() => {});
          }
        }
      });
      if (historyChanged) {
        localStorage.setItem('tinhoc_exam_history', JSON.stringify(history));
      }
    } catch (e) {}

    if (CloudSync && typeof CloudSync.pushAccountToCloud === 'function') {
      CloudSync.pushAccountToCloud(this.currentUser).catch(() => {});
    }
    if (CloudSync && typeof CloudSync.syncUserProgress === 'function') {
      CloudSync.syncUserProgress(null, this.currentUser).catch(() => {});
    }

    this.notifyAuthChange();
    return true;
  },

  logout() {
    if (this.firebaseAuth) {
      this.firebaseAuth.signOut().catch(() => {});
    }
    this.currentUser = null;
    localStorage.removeItem(AUTH_STORAGE_KEY);
    this.notifyAuthChange();
  },
};
