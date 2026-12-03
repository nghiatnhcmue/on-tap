/**
 * js/auth/roles.js — phần `AuthRoles` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 *
 * Vai trò được kiểm soát hoàn toàn ở phía server (/roles/$uid và Worker POST /api/role/activate).
 * KHÔNG kiểm tra mã kích hoạt vai trò ở trình duyệt / localStorage (AGENTS.md B2).
 */
import { dbGet, dbPut, firebaseKey } from '../core/db.js?v=20261203_337';
import { roleOf, normalizeRole } from '../core/roles.js?v=20261203_337';
import { getFirebaseUser, apiJson } from '../api.js?v=20261203_337';
import { normalizeEmailIdentity } from './credentials.js?v=20261203_337';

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

  /**
   * Kích hoạt vai trò Giáo viên / Admin hoàn toàn trên Cloudflare Worker API (/api/role/activate).
   * Máy chủ đối chiếu với Worker Secrets (ROLE_CODE_TEACHER / ROLE_CODE_ADMIN) và tự ghi /roles/$uid.
   */
  async activateRoleWithCode(secretCode) {
    if (!this.currentUser) {
      return { success: false, message: 'Vui lòng đăng nhập trước khi kích hoạt vai trò!' };
    }
    const code = String(secretCode || '').trim();
    if (!code) {
      return { success: false, message: 'Vui lòng nhập mã kích hoạt vai trò do Quản trị viên cung cấp.' };
    }
    const fbUser = getFirebaseUser();
    if (!fbUser || !fbUser.uid) {
      return {
        success: false,
        message: 'Phiên đăng nhập máy chủ chưa sẵn sàng. Vui lòng đăng xuất và đăng nhập lại bằng Google hoặc Email/Mật khẩu rồi thử lại.'
      };
    }

    try {
      const res = await apiJson('/api/role/activate', {
        method: 'POST',
        body: { code },
        timeoutMs: 10000
      });

      if (!res.ok || !res.data || !res.data.success) {
        return {
          success: false,
          message: res.data?.message || 'Mã kích hoạt vai trò không chính xác hoặc máy chủ từ chối. Vui lòng kiểm tra lại.'
        };
      }

      const assignedRole = normalizeRole(res.data.role);
      // Đọc lại từ /roles/$uid để xác nhận nguồn chân lý trên RTDB
      const syncedRole = await this.syncRoleFromServer(fbUser.uid);
      const finalRole = syncedRole || assignedRole;

      this.currentUser.role = finalRole;
      this.currentUser.firebaseUid = fbUser.uid;
      this.saveUser(this.currentUser);
      if (window.AppInstance && typeof window.AppInstance.updateRolePermissionsUI === 'function') {
        window.AppInstance.updateRolePermissionsUI(this.currentUser);
      }

      return {
        success: true,
        role: finalRole,
        message: res.data.message || `Chúc mừng! Bạn đã kích hoạt thành công vai trò [${this.getRoleLabel(finalRole)}].`
      };
    } catch (e) {
      console.warn('Lỗi gọi /api/role/activate:', e);
      return {
        success: false,
        message: 'Không thể kết nối máy chủ để xác thực mã kích hoạt. Vui lòng kiểm tra kết nối mạng và thử lại.'
      };
    }
  },

  /** Alias giữ tương thích tên hàm cũ — luôn xác thực phía máy chủ, KHÔNG kiểm tra localStorage. */
  async upgradeRoleWithCode(secretCode) {
    return this.activateRoleWithCode(secretCode);
  },

  async requestRoleUpgrade({ requestedRole, school, reason }) {
    if (!this.currentUser) return { success: false, message: 'Vui lòng đăng nhập trước khi gửi yêu cầu!' };
    // Rules chỉ cho ghi role_requests/<auth.uid> và Admin cấp quyền vào /roles/<auth.uid>
    const fbUser = getFirebaseUser();
    if (!fbUser || !fbUser.uid) {
      return {
        success: false,
        message: 'Phiên đăng nhập máy chủ chưa sẵn sàng. Vui lòng đăng nhập lại bằng Google hoặc Email/Mật khẩu trước khi gửi yêu cầu cấp quyền.'
      };
    }
    const nowIso = new Date().toISOString();
    try {
      const res = await dbPut(`role_requests/${firebaseKey(fbUser.uid)}`, {
        uid: this.currentUser.uid,
        firebaseUid: fbUser.uid,
        fullName: this.currentUser.fullName || '',
        email: this.currentUser.email || '',
        requestedRole: requestedRole || 'teacher',
        school: school || '',
        reason: reason || '',
        requestedAt: nowIso,
        createdAt: nowIso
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
    const norm = normalizeEmailIdentity(email);
    if (!norm) {
      return { success: false, message: 'Vui lòng nhập đúng địa chỉ Email (ví dụ: hocsinh@gmail.com)!' };
    }
    if (norm.email.endsWith('@tinhoc.edu.vn')) {
      return {
        success: false,
        message: 'Tài khoản tên đăng nhập ngắn (@tinhoc.edu.vn) không có hộp thư thật để nhận email khôi phục. Vui lòng liên hệ Thầy/Cô hoặc đăng nhập bằng tài khoản Google.'
      };
    }

    if (typeof this.ensureFirebaseInitialized === 'function') {
      this.ensureFirebaseInitialized();
    }
    if (!this.firebaseAuth || typeof this.firebaseAuth.sendPasswordResetEmail !== 'function') {
      return {
        success: false,
        message: 'Dịch vụ khôi phục mật khẩu chưa sẵn sàng. Vui lòng kiểm tra mạng và thử lại!'
      };
    }

    try {
      await this.firebaseAuth.sendPasswordResetEmail(norm.email);
      return {
        success: true,
        message: `Hệ thống đã gửi liên kết đặt lại mật khẩu đến email [${norm.email}]. Vui lòng kiểm tra hộp thư đến (và thư mục Spam).`
      };
    } catch (e) {
      const code = String(e?.code || '');
      if (code === 'auth/user-not-found') {
        return { success: false, message: `Không tìm thấy tài khoản nào đăng ký bằng email [${norm.email}].` };
      }
      if (code === 'auth/invalid-email') {
        return { success: false, message: 'Địa chỉ Email không đúng định dạng.' };
      }
      if (code === 'auth/too-many-requests') {
        return { success: false, message: 'Bạn vừa gửi yêu cầu quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.' };
      }
      return {
        success: false,
        message: 'Chưa gửi được email đặt lại mật khẩu lúc này. Vui lòng thử lại sau hoặc liên hệ Thầy/Cô.'
      };
    }
  },
};
