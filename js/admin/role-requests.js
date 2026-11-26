/**
 * js/admin/role-requests.js — phần `AdminRoleRequests` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261126_313';
import { Auth } from '../auth.js?v=20261126_313';
import { dbGet, dbPut, dbDelete } from '../core/db.js?v=20261126_313';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261126_313';
import { AdminManager } from './self.js?v=20261126_313';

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
    try {
      await dbPut(`roles/${encodeURIComponent(reqUid)}`, {
          role: requestedRole,
          updatedAt: new Date().toISOString(),
          approvedBy: Auth.currentUser?.uid || 'admin'
        });

      // Cập nhật cả ở storage local nếu có tài khoản này
      Storage.updateAccountRole(reqEmail || reqUid, requestedRole);

      // Xóa khỏi danh sách yêu cầu
      await dbDelete(`role_requests/${encodeURIComponent(reqUid)}`);

      alertDialog(`✅ Đã phê duyệt cấp quyền [${requestedRole === 'admin' ? 'Quản trị viên' : 'Giáo viên'}] thành công cho tài khoản!`);
      await this.loadRoleRequests();
      this.render();
    } catch (e) {
      alertDialog(`⚠️ Lỗi khi phê duyệt: ${e.message}`);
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
      alertDialog(`⚠️ Lỗi khi từ chối: ${e.message}`);
    }
  }
};
