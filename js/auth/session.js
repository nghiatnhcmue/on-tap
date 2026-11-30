/**
 * js/auth/session.js — phần `AuthSession` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261130_319';
import { AUTH_STORAGE_KEY } from '../auth/shared.js?v=20261130_319';

export const AuthSession = {
  init() {
    this.loadUserFromStorage();
    this.ensureFirebaseInitialized();
    this.setupFirebaseAuthUI();
    this.bindGoogleAuthButtons();
    this.setupAuthGuards();

    // Gán sự kiện nút Google qua bindGoogleAuthButtons()

    // Nếu Firebase SDK tải chậm từ CDN, đợi và khởi tạo ngay khi sẵn sàng
    if (typeof firebase === 'undefined' || !this.firebaseAuth) {
      this.waitForFirebaseSDK(3000).then(ready => {
        if (ready) {
          this.ensureFirebaseInitialized();
          this.bindGoogleAuthButtons();
          this.setupAuthGuards();
        }
      });
    }

    this.setupSchoolClassSync({
      schoolSelectId: 'reg-input-school',
      customSchoolInputId: 'reg-input-school-custom',
      gradeSelectId: 'reg-input-grade',
      classSelectId: 'reg-input-class',
      customClassInputId: 'reg-input-class-custom',
      initialSchool: 'TT GDNN GDTX Chu Văn An',
      initialGrade: '12',
      initialClass: '12A1'
    });
  },

  loadUserFromStorage() {
    try {
      const data = localStorage.getItem(AUTH_STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        if (parsed && ('password' in parsed || 'passwordHash' in parsed || 'pass' in parsed)) {
          delete parsed.password;
          delete parsed.passwordHash;
          delete parsed.pass;
          localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(parsed));
        }
        this.currentUser = parsed;
        if (this.currentUser) {
          // Chuẩn hóa tự động: Nếu đã có trường và lớp thì coi như đã hoàn tất hồ sơ
          if (this.currentUser.school && this.currentUser.className) {
            if (!this.currentUser.profileCompleted || !this.currentUser.firstLoginDone) {
              this.currentUser.profileCompleted = true;
              this.currentUser.firstLoginDone = true;
              localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
            }
          } else {
            // Kiểm tra tìm trong cơ sở dữ liệu accounts hệ thống nếu là tài khoản đã có sẵn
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
                if (found && (found.school && found.className)) {
                  this.currentUser.school = found.school;
                  this.currentUser.className = found.className;
                  this.currentUser.grade = found.grade || this.currentUser.grade || '12';
                  this.currentUser.fullName = found.fullName || this.currentUser.fullName || 'Học sinh';
                  this.currentUser.profileCompleted = true;
                  this.currentUser.firstLoginDone = true;
                  localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
                }
              }
            } catch (e) {}
          }
        }
      } else {
        this.currentUser = null;
      }
    } catch (e) {
      console.error('Lỗi nạp thông tin user', e);
      this.currentUser = null;
    }
    this.notifyAuthChange();
  },

  onAuthChange(callback) {
    this.onAuthChangeCallbacks.push(callback);
    callback(this.currentUser);
  },

  notifyAuthChange() {
    this.onAuthChangeCallbacks.forEach(cb => {
      try { cb(this.currentUser); } catch (e) { console.error(e); }
    });
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('tinhoc-auth-changed', { detail: this.currentUser }));
      } catch (e) {}
    }
  },

  getCurrentUser() {
    if (!this.currentUser) {
      try {
        const raw = localStorage.getItem(AUTH_STORAGE_KEY) || localStorage.getItem('user');
        if (raw) this.currentUser = JSON.parse(raw);
      } catch (e) {}
    }
    return this.currentUser;
  },

  isLoggedIn() {
    const user = this.getCurrentUser();
    return !!(user && (user.email || user.fullName || user.uid));
  },
};
