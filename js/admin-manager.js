/**
 * tinhoc-hub: Admin Manager (Quản Trị Hệ Thống) — FACADE.
 * Chỉ dành riêng cho Quản trị viên (Admin).
 * Quản lý: Phân quyền tài khoản (HS <-> GV <-> Admin), Cấu hình mã bảo mật,
 * Cơ sở dữ liệu đám mây, Tải lên Video bài giảng Archive.org S3, Dọn dẹp/Sao lưu.
 *
 * Mã thực tế nằm trong js/admin/*.js.
 */
import { AdminInit } from './admin/init.js?v=20261126_311';
import { AdminRender } from './admin/render.js?v=20261126_311';
import { AdminEditors } from './admin/editors.js?v=20261126_311';
import { AdminBindEvents } from './admin/bind-events.js?v=20261126_311';
import { AdminVideoUpload } from './admin/video-upload.js?v=20261126_311';
import { AdminContributions } from './admin/contributions.js?v=20261126_311';
import { AdminUploadProgress } from './admin/upload-progress.js?v=20261126_311';
import { AdminRoleRequests } from './admin/role-requests.js?v=20261126_311';
import { setAdminManager } from './admin/self.js?v=20261126_311';

// Mã thực tế nằm trong js/admin/*.js; file này ghép các phần theo đúng thứ tự cũ.
export const AdminManager = Object.assign(
  {},
  AdminInit,
  AdminRender,
  AdminEditors,
  AdminBindEvents,
  AdminVideoUpload,
  AdminContributions,
  AdminUploadProgress,
  AdminRoleRequests
);
setAdminManager(AdminManager);
