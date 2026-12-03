/**
 * js/auth/profile.js — phần `AuthProfile` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261203_333';
import { CloudSync } from '../cloud-sync.js?v=20261203_333';
import { AUTH_STORAGE_KEY } from '../auth/shared.js?v=20261203_333';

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
      const userFbUid = (this.currentUser.firebaseUid || '').trim().toLowerCase();
      const history = Storage.getExamHistory ? Storage.getExamHistory() : [];
      let historyChanged = false;
      history.forEach(h => {
        const hEmail = (h.studentEmail || '').trim().toLowerCase();
        const hUid = (h.uid || h.studentUid || h.firebaseUid || '').trim().toLowerCase();
        const uidMatches = Boolean(hUid && ((userUid && hUid === userUid) || (userFbUid && hUid === userFbUid)));
        if ((userEmail && hEmail === userEmail) || uidMatches) {
          const name = newFullName || h.studentName;
          const school = newSchool || h.studentSchool || h.school;
          const cls = newClassName || h.studentClass || h.className;
          // Sổ điểm / Vinh danh đọc studentClass & studentSchool -> cập nhật cả hai cặp trường.
          // Chỉ đẩy lại bài thật sự thay đổi (trước đây đẩy lại TOÀN BỘ lịch sử mỗi lần lưu hồ sơ).
          if (h.studentName === name && h.studentSchool === school && h.school === school &&
              h.studentClass === cls && h.className === cls) return;
          h.studentName = name;
          h.school = school;
          h.studentSchool = school;
          h.className = cls;
          h.studentClass = cls;
          h.updatedAt = nowIso;
          historyChanged = true;
          if (CloudSync && typeof CloudSync.pushExamResultToCloud === 'function') {
            CloudSync.pushExamResultToCloud(h).catch(() => {});
          }
        }
      });
      if (historyChanged) {
        Storage.setExamHistory(history);
      }
      if (typeof window !== 'undefined' && window.Leaderboard?.remoteCache?.clear) {
        window.Leaderboard.remoteCache.clear();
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
