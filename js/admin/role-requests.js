/**
 * js/admin/role-requests.js — phần `AdminRoleRequests` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261203_335';
import { Auth } from '../auth.js?v=20261203_335';
import { dbGet, dbPut, dbDelete } from '../core/db.js?v=20261203_335';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261203_335';
import { AdminManager } from './self.js?v=20261203_335';

export const AdminRoleRequests = {
  async loadRoleRequests() {
    try {
      const data = await dbGet(`role_requests`);
      if (data !== undefined) {
        this.roleRequests = data ? Object.entries(data).map(([uid, val]) => ({ uid, ...val })) : [];
      } else {
        this.roleRequests = [];
      }
    } catch (e) {
      console.warn('AdminManager.loadRoleRequests error:', e);
      this.roleRequests = [];
    }
  },

  async approveRoleRequest(reqUid, requestedRole, reqEmail = '') {
    if (!reqUid) return;
    // Yêu cầu mới lưu firebaseUid; yêu cầu cũ có khóa 'google_<sub>' không dùng được cho /roles
    const req = (this.roleRequests || []).find(r => r.uid === reqUid) || {};
    const targetUid = req.firebaseUid || (String(reqUid).startsWith('google_') ? '' : reqUid);
    if (!targetUid) {
      alertDialog('Yêu cầu này được gửi từ phiên bản cũ nên chưa có mã tài khoản Firebase. Hãy nhờ người dùng đăng nhập lại và gửi lại yêu cầu cấp quyền.');
      return;
    }
    try {
      const res = await dbPut(`roles/${encodeURIComponent(targetUid)}`, {
          role: requestedRole,
          updatedAt: new Date().toISOString(),
          approvedBy: Auth.currentUser?.firebaseUid || Auth.currentUser?.uid || 'admin'
        });
      if (!res.ok) {
        alertDialog('Máy chủ từ chối cấp quyền. Tài khoản của thầy/cô cần có quyền Quản trị viên trong /roles.');
        return;
      }

      // Cập nhật cả ở storage local nếu có tài khoản này
      Storage.updateAccountRole(reqEmail || reqUid, requestedRole);

      // Xóa khỏi danh sách yêu cầu
      await dbDelete(`role_requests/${encodeURIComponent(reqUid)}`);

      alertDialog(`✅ Đã phê duyệt cấp quyền [${requestedRole === 'admin' ? 'Quản trị viên' : 'Giáo viên'}] thành công cho tài khoản!`);
      await this.loadRoleRequests();
      this.render();
    } catch (e) {
      console.error('approveRoleRequest:', e);
      alertDialog('⚠️ Không phê duyệt được do lỗi kết nối. Vui lòng thử lại.');
    }
  },

  async rejectRoleRequest(reqUid) {
    if (!await confirmDialog('Bạn có chắc chắn muốn từ chối yêu cầu cấp quyền này không?')) return;
    try {
      await dbDelete(`role_requests/${encodeURIComponent(reqUid)}`);
      alertDialog('Đã từ chối và xóa yêu cầu cấp quyền.');
      await this.loadRoleRequests();
      this.render();
    } catch (e) {
      console.error('rejectRoleRequest:', e);
      alertDialog('⚠️ Không từ chối được do lỗi kết nối. Vui lòng thử lại.');
    }
  }
};
