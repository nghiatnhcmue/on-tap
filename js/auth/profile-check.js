/**
 * js/auth/profile-check.js — phần `AuthProfileCheck` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261126_312';
import { AUTH_STORAGE_KEY } from '../auth/shared.js?v=20261126_312';

export const AuthProfileCheck = {
  isProfileComplete() {
    if (!this.currentUser) return false;
    // 1. Quản trị viên và Giáo viên luôn hoàn tất hồ sơ
    if (this.currentUser.role === 'admin' || this.currentUser.role === 'teacher') {
      if (!this.currentUser.fullName) this.currentUser.fullName = this.currentUser.role === 'admin' ? 'Quản trị viên TinHocHub' : 'Giáo viên TinHocHub';
      if (!this.currentUser.school) this.currentUser.school = this.currentUser.role === 'admin' ? 'Ban Quản Trị TinHocHub' : 'THPT Thực Hành HCMUE';
      if (!this.currentUser.className) this.currentUser.className = this.currentUser.role === 'admin' ? 'Quản trị hệ thống' : 'Tổ Tin học';
      if (!this.currentUser.grade) this.currentUser.grade = '12';
      return true;
    }

    // 2. Học sinh đã có Trường và Lớp -> ĐÃ HOÀN TẤT
    const hasSchool = Boolean(this.currentUser.school && String(this.currentUser.school).trim());
    const hasClass = Boolean(this.currentUser.className && String(this.currentUser.className).trim());
    if (hasSchool && hasClass) {
      if (!this.currentUser.profileCompleted || !this.currentUser.firstLoginDone) {
        this.currentUser.profileCompleted = true;
        this.currentUser.firstLoginDone = true;
        try { localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser)); } catch (e) {}
      }
      return true;
    }

    // 3. Học sinh đã từng hoàn tất hoặc đã qua lần đăng nhập đầu tiên
    if (this.currentUser.profileCompleted || this.currentUser.firstLoginDone) {
      return true;
    }

    // 4. Kiểm tra tài khoản trong danh sách hệ thống (Storage.getAccountsList)
    try {
      if (typeof Storage !== 'undefined' && typeof Storage.getAccountsList === 'function') {
        const email = (this.currentUser.email || '').trim().toLowerCase();
        const uid = (this.currentUser.uid || '').trim().toLowerCase();
        const uname = (this.currentUser.username || '').trim().toLowerCase();
        const accounts = Storage.getAccountsList();
        const found = accounts.find(a =>
          (email && a.email && a.email.toLowerCase() === email) ||
          (uid && a.uid && a.uid.toLowerCase() === uid) ||
          (uname && a.username && a.username.toLowerCase() === uname)
        );

        if (found) {
          // Học sinh đã có trong hệ thống -> Tự động khôi phục và không tự bật modal bắt buộc
          this.currentUser.school = found.school || this.currentUser.school || 'TT GDNN GDTX Chu Văn An';
          this.currentUser.className = found.className || this.currentUser.className || '12A1';
          this.currentUser.grade = found.grade || this.currentUser.grade || '12';
          this.currentUser.fullName = found.fullName || this.currentUser.fullName || 'Học sinh';
          this.currentUser.profileCompleted = true;
          this.currentUser.firstLoginDone = true;
          try {
            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
            Storage.saveAccountRecord(this.currentUser);
          } catch (e) {}
          return true;
        }
      }
    } catch (e) {}

    // Chỉ trả về false khi là học sinh hoàn toàn mới đăng nhập lần đầu tiên chưa từng có trong hệ thống
    return false;
  },
};
