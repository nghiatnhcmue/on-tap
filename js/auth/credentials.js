/**
 * js/auth/credentials.js — phần `AuthCredentials` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261126_315';
import { CloudSync } from '../cloud-sync.js?v=20261126_315';
import { getAvatarDataUrl } from '../avatars.js?v=20261126_315';
import { normalizeRole } from '../core/roles.js?v=20261126_315';
import { AUTH_STORAGE_KEY } from '../auth/shared.js?v=20261126_315';

export const AuthCredentials = {
  loginOrRegisterWithGoogleInfo({ email, fullName, picture = '', sub = '' }) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (fullName || '').trim() || 'Người dùng Google';
    // Không gửi họ tên học sinh tới dịch vụ bên thứ ba (ui-avatars.com) — sinh ảnh SVG cục bộ
    const avatar = picture || getAvatarDataUrl(cleanName || 'HS');


    // Tìm xem tài khoản Gmail này đã từng đăng ký hoặc cập nhật trên thiết bị chưa
    const savedAccounts = Storage.getAccountsList();
    const found = savedAccounts.find(a => a.email && a.email.toLowerCase() === cleanEmail);
    const curSame = (this.currentUser && this.currentUser.email && this.currentUser.email.toLowerCase() === cleanEmail) ? this.currentUser : null;
    const existing = (curSame && (curSame.profileCompleted || curSame.profileUpdatedAt || (curSame.school && curSame.className))) ? curSame : (found || curSame);

    // Vai trò lấy từ hồ sơ đã có (đồng bộ /roles sau đăng nhập), không suy đoán theo email
    const userRole = normalizeRole(existing?.role);
    const isAdminEmail = userRole === 'admin';
    const hasExistingProfile = Boolean(existing && existing.school && existing.className);

    const profile = {
      uid: sub ? ('google_' + sub) : (existing?.uid || 'google_' + Date.now()),
      email: cleanEmail,
      fullName: (hasExistingProfile && existing?.fullName) ? existing.fullName : (cleanName || existing?.fullName || (isAdminEmail ? 'Thầy Nghĩa (Quản trị viên)' : 'Học sinh Google')),
      avatar: avatar,
      grade: existing?.grade || '12',
      className: isAdminEmail ? (existing?.className || 'Quản trị hệ thống') : (userRole === 'teacher' ? (existing?.className || 'Tổ Tin học') : (existing?.className || '')),
      school: isAdminEmail ? (existing?.school || 'Ban Quản Trị TinHocHub') : (userRole === 'teacher' ? (existing?.school || 'THPT Thực Hành HCMUE') : (existing?.school || '')),
      role: userRole,
      profileCompleted: Boolean(isAdminEmail || userRole === 'teacher' || hasExistingProfile || existing?.profileCompleted || existing?.firstLoginDone),
      firstLoginDone: Boolean(hasExistingProfile || existing?.firstLoginDone || existing?.profileCompleted),
      profileUpdatedAt: existing?.profileUpdatedAt || (hasExistingProfile ? new Date().toISOString() : null),
      lastActive: new Date().toISOString(),
      createdAt: existing?.createdAt || new Date().toISOString()
    };

    this.saveUser(profile);
    return profile;
  },

  // Đăng nhập an toàn bằng Email / Tên tài khoản + Mật khẩu
  loginWithCredentials(identity, password) {
    const raw = String(identity || '').trim();
    const pwd = String(password || '').trim();
    if (!raw) return { success: false, message: 'Vui lòng nhập Email hoặc Tên tài khoản!' };
    if (!pwd) return { success: false, message: 'Vui lòng nhập Mật khẩu cá nhân!' };

    const lower = raw.toLowerCase();
    const accounts = Storage.getAccountsList();

    // 1. Tìm theo Email, UID, hoặc Tên tài khoản (username / tiền tố email trước @)
    let match = accounts.find(a =>
      (a.email && a.email.toLowerCase() === lower) ||
      (a.uid && a.uid.toLowerCase() === lower) ||
      (a.username && a.username.toLowerCase() === lower) ||
      (a.email && a.email.split('@')[0].toLowerCase() === lower)
    );

    // 2. Nếu không thấy, tìm theo Họ và tên chính xác
    if (!match) {
      match = accounts.find(a => a.fullName && a.fullName.toLowerCase() === lower);
    }

    if (!match) {
      return {
        success: false,
        code: 'NOT_FOUND',
        rawIdentity: raw,
        message: `Tài khoản [${raw}] chưa tồn tại trên hệ thống!\n\nBạn có muốn chuyển sang tab "Đăng Ký Mới" để tạo tài khoản ngay không?`
      };
    }

    // 3. Kiểm tra mật khẩu: CHỈ chấp nhận mật khẩu riêng của tài khoản (không mật khẩu vạn năng — AGENTS.md B3)
    if (!match.password) {
      return {
        success: false,
        code: 'NO_PASSWORD',
        message: 'Tài khoản này chưa đặt mật khẩu. Vui lòng đăng nhập bằng Google hoặc nhờ Thầy/Cô đặt lại mật khẩu.'
      };
    }
    const isPwdValid = match.password === pwd;

    if (!isPwdValid) {
      return {
        success: false,
        code: 'WRONG_PASSWORD',
        message: 'Mật khẩu không chính xác! Vui lòng kiểm tra lại mật khẩu của bạn.'
      };
    }

    if ((match.school && match.className) || match.profileCompleted || match.firstLoginDone) {
      match.profileCompleted = true;
      match.firstLoginDone = true;
    } else if (match.role === 'student') {
      // Tài khoản đã có trong hệ thống -> Đánh dấu không tự động chặn modal
      match.firstLoginDone = true;
      match.profileCompleted = true;
    }

    this.saveUser(match);
    return { success: true, user: match };
  },

  // Đăng nhập bất đồng bộ: Tự động kiểm tra trên Cloud nếu máy mới chưa kịp đồng bộ danh sách tài khoản
  async loginWithCredentialsAsync(identity, password) {
    if (this.isSubmitting) {
      console.warn('Đang có tiến trình đăng nhập đang thực hiện...');
      return { success: false, code: 'IN_FLIGHT', message: 'Hệ thống đang xử lý đăng nhập, vui lòng đợi trong giây lát...' };
    }
    this.setAuthButtonsLoading(true, 'login');

    const safetyTimer = setTimeout(() => {
      this.setAuthButtonsLoading(false, 'login');
      this.showToast('Quá thời gian kết nối đăng nhập (8 giây). Vui lòng thử lại!', 'warning');
    }, 8000);

    try {
      let res = this.loginWithCredentials(identity, password);
      if (!res.success && CloudSync && typeof CloudSync.syncAccounts === 'function') {
        await CloudSync.syncAccounts();
        res = this.loginWithCredentials(identity, password);
      }
      if (res.success && CloudSync) {
        Promise.all([
          CloudSync.syncUserProgress ? CloudSync.syncUserProgress(null, res.user) : Promise.resolve(),
          CloudSync.syncHistory ? CloudSync.syncHistory() : Promise.resolve(),
          CloudSync.syncRooms ? CloudSync.syncRooms() : Promise.resolve()
        ]).then(() => {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('tinhoc-cloud-synced', { detail: { timestamp: new Date().toISOString() } }));
          }
        }).catch(() => {});
      }
      return res;
    } catch (e) {
      console.error('Lỗi loginWithCredentialsAsync:', e);
      this.showToast('Có lỗi xảy ra khi kết nối máy chủ. Vui lòng thử lại!', 'error');
      return { success: false, message: 'Lỗi đăng nhập: ' + (e.message || '') };
    } finally {
      clearTimeout(safetyTimer);
      this.setAuthButtonsLoading(false, 'login');
    }
  },

  // Tương thích ngược với các lệnh gọi cũ
  registerUser({ fullName, grade, className, school, email, password = '', role = 'student', secretCode = '' }) {
    if (this.isSubmitting) {
      console.warn('Đang có tiến trình đăng ký đang thực hiện...');
      return { success: false, message: 'Hệ thống đang xử lý đăng ký, vui lòng đợi trong giây lát...' };
    }
    this.setAuthButtonsLoading(true, 'register');

    const safetyTimer = setTimeout(() => {
      this.setAuthButtonsLoading(false, 'register');
      this.showToast('Quá thời gian xử lý đăng ký (8 giây). Vui lòng thử lại!', 'warning');
    }, 8000);

    try {
      // Tự động làm sạch và cắt khoảng trắng đầu/cuối của các trường nhập liệu
      const cleanName = String(fullName || '').trim().replace(/\s+/g, ' ');
      const cleanClass = String(className || '').trim();
      const cleanSchool = String(school || '').trim().replace(/\s+/g, ' ');
      const cleanGrade = String(grade || '12').trim();
      const rawEmailOrUser = String(email || '').trim().toLowerCase();
      const cleanUsername = rawEmailOrUser.includes('@') ? rawEmailOrUser.split('@')[0].trim() : rawEmailOrUser;
      const cleanEmail = rawEmailOrUser.includes('@') ? rawEmailOrUser : (rawEmailOrUser ? `${rawEmailOrUser}@tinhoc.edu.vn` : '');
      const cleanPassword = String(password || '').trim();

      if (!cleanName) {
        return { success: false, message: 'Vui lòng nhập Họ và tên của bạn!' };
      }
      if (!cleanSchool) {
        return { success: false, message: 'Vui lòng chọn hoặc nhập Trường học của bạn!' };
      }
      if (!cleanClass) {
        return { success: false, message: 'Vui lòng chọn hoặc nhập Lớp học của bạn!' };
      }
      if (!cleanEmail) {
        return { success: false, message: 'Vui lòng nhập Email hoặc Tên tài khoản của bạn để định danh duy nhất!' };
      }
      if (!cleanPassword || cleanPassword.length < 6) {
        return { success: false, message: 'Mật khẩu phải có tối thiểu 6 ký tự để bảo mật tài khoản và điểm số của bạn!' };
      }

      // Kiểm tra tính duy nhất của Email / Tên tài khoản (Chống trùng lặp tài khoản)
      const accounts = Storage.getAccountsList();
      const existing = accounts.find(a =>
        (a.email && a.email.toLowerCase() === cleanEmail) ||
        (a.username && a.username.toLowerCase() === cleanUsername) ||
        (a.uid && a.uid.toLowerCase() === cleanUsername)
      );
      if (existing) {
        return {
          success: false,
          message: `Tài khoản [${rawEmailOrUser}] đã được đăng ký trước đó!\nNếu đây là tài khoản của bạn, vui lòng chuyển sang tab "Đăng Nhập" và nhập mật khẩu để vào học.`
        };
      }

      let finalRole = 'student';
      const adminConfig = Storage.getAdminConfig();

      if (role === 'admin') {
        if (secretCode && secretCode === adminConfig.adminSecretCode) {
          finalRole = 'admin';
        } else {
          return { success: false, message: 'Mã xác thực Quản trị viên (Admin) không đúng! Vui lòng liên hệ Quản trị viên hệ thống.' };
        }
      } else if (role === 'teacher') {
        if (secretCode && secretCode === adminConfig.teacherSecretCode) {
          finalRole = 'teacher';
        } else {
          return { success: false, message: 'Mã kích hoạt quyền Giáo viên (GV) không đúng! Vui lòng liên hệ Quản trị viên.' };
        }
      }

      const nowIso = new Date().toISOString();
      const newUser = {
        uid: cleanUsername || ('user_' + Date.now()),
        username: cleanUsername,
        email: cleanEmail,
        password: cleanPassword,
        fullName: cleanName,
        avatar: getAvatarDataUrl(cleanName, finalRole),
        grade: cleanGrade,
        className: cleanClass,
        school: cleanSchool,
        role: finalRole,
        profileCompleted: true,
        firstLoginDone: true,
        profileUpdatedAt: nowIso,
        createdAt: nowIso
      };

      this.saveUser(newUser);
      return { success: true, user: newUser, message: 'Đăng ký tài khoản thành công!' };
    } finally {
      clearTimeout(safetyTimer);
      this.setAuthButtonsLoading(false, 'register');
    }
  },

  /**
   * Chọn tài khoản đã lưu trên máy: chỉ trả về định danh để điền sẵn vào ô đăng nhập.
   * Không đăng nhập khi chưa nhập mật khẩu (trước đây là "vào nhanh không cần mật khẩu" — AGENTS.md B3).
   */
  getSavedAccountIdentity(uidOrEmail) {
    const list = Storage.getAccountsList();
    const cleanQuery = String(uidOrEmail || '').trim().toLowerCase();
    const target = list.find(u =>
      (u.uid && u.uid.toLowerCase() === cleanQuery) ||
      (u.email && u.email.toLowerCase() === cleanQuery) ||
      (u.username && u.username.toLowerCase() === cleanQuery)
    );
    if (!target) return null;
    return target.email || target.username || target.uid || null;
  },

  saveUser(user) {
    this.currentUser = user;
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(user));
    Storage.saveAccountRecord(user);
    if (CloudSync && typeof CloudSync.syncUserProgress === 'function') {
      CloudSync.syncUserProgress(null, user).then(() => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('tinhoc-cloud-synced', { detail: { timestamp: new Date().toISOString() } }));
        }
      }).catch(() => {});
    }
    this.notifyAuthChange();
  },
};
