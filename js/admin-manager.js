/**
 * tinhoc-hub: Admin Manager (Quản Trị Hệ Thống) — FACADE.
 * Chỉ dành riêng cho Quản trị viên (Admin).
 * Quản lý: Phân quyền tài khoản (HS <-> GV <-> Admin), Cấu hình mã bảo mật,
 * Cơ sở dữ liệu đám mây, Kho video bài giảng Cloudflare R2, Dọn dẹp/Sao lưu.
 *
 * Mã thực tế nằm trong js/admin/*.js.
 */
import { AdminInit } from './admin/init.js?v=20261205_338';
import { AdminRender } from './admin/render.js?v=20261205_338';
import { AdminEditors } from './admin/editors.js?v=20261205_338';
import { AdminBindEvents } from './admin/bind-events.js?v=20261205_338';
import { AdminVideoUpload } from './admin/video-upload.js?v=20261205_338';
import { AdminContributions } from './admin/contributions.js?v=20261205_338';
import { AdminUploadProgress } from './admin/upload-progress.js?v=20261205_338';
import { AdminRoleRequests } from './admin/role-requests.js?v=20261205_338';
import { setAdminManager } from './admin/self.js?v=20261205_338';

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
