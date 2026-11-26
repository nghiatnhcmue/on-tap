/**
 * js/core/roles.js — Xác định vai trò người dùng (một nguồn duy nhất).
 *
 * Vai trò CHỈ lấy từ dữ liệu vai trò của tài khoản:
 *   - user.role (đồng bộ từ node /roles/{uid} trên máy chủ khi có — xem Auth.syncRoleFromServer)
 *   - user.customClaims (Firebase custom claims, khi Worker cấp)
 * KHÔNG suy đoán theo email (trước đây: email bắt đầu bằng "admin" hay chứa "gv"
 * đều được coi là Quản trị/Giáo viên — cửa sau, vi phạm AGENTS.md B2/B3).
 *
 * Lưu ý: đây chỉ là quyết định HIỂN THỊ giao diện. Quyền thật do Firebase Security
 * Rules (đọc /roles) và Worker quyết định.
 */

export const ROLES = Object.freeze({ STUDENT: 'student', TEACHER: 'teacher', ADMIN: 'admin' });

/** Chuẩn hóa chuỗi vai trò lịch sử ('quantri', 'gv', 'giáo viên'...) về admin|teacher|student. */
export function normalizeRole(raw) {
  const r = String(raw ?? '').trim().toLowerCase();
  if (!r) return ROLES.STUDENT;
  if (r === 'quantri' || r.includes('admin') || r.includes('quản trị')) return ROLES.ADMIN;
  if (r === 'teacher' || r === 'gv' || r === 'giao_vien' || r.includes('giáo viên')) return ROLES.TEACHER;
  return ROLES.STUDENT;
}

/** Vai trò hiệu lực của một hồ sơ người dùng. */
export function roleOf(user) {
  if (!user || typeof user !== 'object') return ROLES.STUDENT;
  if (user.customClaims?.admin === true || user.isAdmin === true) return ROLES.ADMIN;
  const role = normalizeRole(user.role);
  if (role !== ROLES.STUDENT) return role;
  if (user.customClaims?.teacher === true || user.isTeacher === true) return ROLES.TEACHER;
  return ROLES.STUDENT;
}

export const isAdminUser = user => roleOf(user) === ROLES.ADMIN;
/** Giáo viên HOẶC Quản trị viên. */
export const isPrivilegedUser = user => roleOf(user) !== ROLES.STUDENT;
