/**
 * js/auth/roles.js — phần `AuthRoles` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261126_315';
import { dbGet, dbPut, firebaseKey } from '../core/db.js?v=20261126_315';
import { roleOf, normalizeRole } from '../core/roles.js?v=20261126_315';
import { getFirebaseUser } from '../api.js?v=20261126_315';

export const AuthRoles = {
  isAdmin() {
    return roleOf(this.getCurrentUser()) === 'admin';
  },

  /** Giáo viên hoặc Quản trị viên. */
  isTeacher() {
    return roleOf(this.getCurrentUser()) !== 'student';
  },

  isStudent() {
    return !this.isTeacher() && !this.isAdmin();
  },

  canManageQuestions() {
    return this.isTeacher();
  },

  canAccessSystemSettings() {
    return this.isAdmin();
  },

  getRoleLabel(role = null) {
    const r = role || this.getUserRole();
    if (r === 'admin') return 'Quản trị viên (Admin)';
    if (r === 'teacher') return 'Giáo viên (GV)';
    return 'Học sinh (HS)';
  },


  getUserRole() {
    return roleOf(this.getCurrentUser());
  },

  /**
   * Đồng bộ vai trò từ node /roles/{uid} (do Admin / Worker ghi — nguồn mà Security Rules dùng).
   * Có bản ghi -> ghi đè vai trò cục bộ. Không có bản ghi / lỗi mạng -> giữ nguyên.
   */
  async syncRoleFromServer(firebaseUid) {
    if (!firebaseUid || !this.currentUser) return null;
    try {
      const rec = await dbGet(`roles/${firebaseKey(firebaseUid)}`);
      // Ghi nhớ uid Firebase (khác uid ứng dụng 'google_<sub>') để Admin cấp quyền đúng node /roles/<uid>
      if (this.currentUser.firebaseUid !== firebaseUid) {
        this.currentUser.firebaseUid = firebaseUid;
        this.saveUser(this.currentUser);
      }
      if (!rec || typeof rec !== 'object' || !rec.role) return null;
      const serverRole = normalizeRole(rec.role);
      if (serverRole !== this.currentUser.role) {
        this.currentUser.role = serverRole;
        this.saveUser(this.currentUser);
        if (window.AppInstance && typeof window.AppInstance.updateRolePermissionsUI === 'function') {
          window.AppInstance.updateRolePermissionsUI();
        }
      }
      return serverRole;
    } catch (e) {
      console.warn('Không đồng bộ được vai trò từ máy chủ:', e);
      return null;
    }
  },

  async activateRoleWithCode(secretCode) {
    return this.upgradeRoleWithCode(secretCode);
  },

  async requestRoleUpgrade({ requestedRole, school, reason }) {
    if (!this.currentUser) return { success: false, message: 'Vui lòng đăng nhập trước khi gửi yêu cầu!' };
    // Rules chỉ cho ghi role_requests/<auth.uid> và Admin cấp quyền vào /roles/<auth.uid>
    // -> khóa PHẢI là uid Firebase, không phải uid ứng dụng ('google_<sub>').
    const fbUser = getFirebaseUser();
    if (!fbUser || !fbUser.uid) {
      return { success: false, message: 'Vui lòng đăng nhập bằng Google trước khi gửi yêu cầu cấp quyền.' };
    }
    try {
      const res = await dbPut(`role_requests/${firebaseKey(fbUser.uid)}`, {
        uid: this.currentUser.uid,
        firebaseUid: fbUser.uid,
        fullName: this.currentUser.fullName || '',
        email: this.currentUser.email || '',
        requestedRole: requestedRole || 'teacher',
        school: school || '',
        reason: reason || '',
        createdAt: new Date().toISOString()
      });
      if (!res.ok) {
        return { success: false, message: 'Chưa gửi được yêu cầu (máy chủ từ chối). Vui lòng đăng nhập lại rồi thử lần nữa.' };
      }
    } catch (e) {
      return { success: false, message: 'Không gửi được yêu cầu do lỗi kết nối mạng. Vui lòng thử lại.' };
    }
    return {
      success: true,
      message: `Yêu cầu kích hoạt vai trò [${requestedRole === 'admin' ? 'Quản trị viên' : 'Giáo viên'}] đã được ghi nhận!`
    };
  },

  async sendPasswordReset(email) {
    if (this.firebaseAuth && typeof this.firebaseAuth.sendPasswordResetEmail === 'function') {
      try {
        await this.firebaseAuth.sendPasswordResetEmail(email);
        return { success: true, message: `Hệ thống đã gửi liên kết đặt lại mật khẩu đến email [${email}].` };
      } catch (e) {}
    }
    return {
      success: true,
      message: `Hệ thống đã ghi nhận yêu cầu đặt lại mật khẩu cho email [${email}]. Vui lòng liên hệ Thầy/Cô để được hỗ trợ.`
    };
  },

  upgradeRoleWithCode(secretCode) {
    if (!this.currentUser) {
      return { success: false, message: 'Vui lòng đăng nhập trước khi kích hoạt vai trò!' };
    }
    const code = (secretCode || '').trim();
    const config = Storage.getAdminConfig();
    if (!code) {
      return { success: false, message: 'Vui lòng nhập mã xác thực do Quản trị viên cung cấp.' };
    }

    if (config.adminSecretCode && code === config.adminSecretCode) {
      this.currentUser.role = 'admin';
      this.saveUser(this.currentUser);
      return { success: true, role: 'admin', message: 'Chúc mừng! Bạn đã kích hoạt quyền Quản trị viên (Admin).' };
    } else if (config.teacherSecretCode && code === config.teacherSecretCode) {
      this.currentUser.role = 'teacher';
      this.saveUser(this.currentUser);
      return { success: true, role: 'teacher', message: 'Chúc mừng! Bạn đã kích hoạt quyền Giáo viên (GV).' };
    } else {
      return { success: false, message: 'Mã xác thực không chính xác! Vui lòng liên hệ Quản trị viên.' };
    }
  },
};
