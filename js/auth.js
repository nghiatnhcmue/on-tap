/**
 * tinhoc-hub: Auth & User Management (Firebase Google Authentication)
 * Quản lý xác thực tài khoản Google trực tiếp qua Google Firebase Authentication.
 * Hỗ trợ: Đăng nhập Google Popup, Đồng bộ Firebase Realtime Database, Hồ sơ học sinh.
 */

import { AuthUiState } from './auth/ui-state.js?v=20261130_319';
import { AuthSession } from './auth/session.js?v=20261130_319';
import { AuthRoles } from './auth/roles.js?v=20261130_319';
import { AuthProfileCheck } from './auth/profile-check.js?v=20261130_319';
import { AuthFirebaseSignIn } from './auth/firebase-signin.js?v=20261130_319';
import { AuthCredentials } from './auth/credentials.js?v=20261130_319';
import { AuthProfile } from './auth/profile.js?v=20261130_319';
import { AuthSchoolAliases } from './auth/school-aliases.js?v=20261130_319';
import { AuthModals } from './auth/modals.js?v=20261130_319';
import { AuthTeacherAssignments } from './auth/teacher-assignments.js?v=20261130_319';
export { getSchoolsData, SCHOOLS_DATA } from './auth/shared.js?v=20261130_319';
import { setAuth } from './auth/self.js?v=20261130_319';

// Mã thực tế nằm trong js/auth/*.js; file này ghép các phần theo đúng thứ tự cũ.
export const Auth = Object.assign(
  {},
  AuthUiState,
  AuthSession,
  AuthRoles,
  AuthProfileCheck,
  AuthFirebaseSignIn,
  AuthCredentials,
  AuthProfile,
  AuthSchoolAliases,
  AuthModals,
  AuthTeacherAssignments
);
setAuth(Auth);

if (typeof window !== 'undefined') {
  window.Auth = Auth;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => Auth.setupAuthGuards());
    } else {
      Auth.setupAuthGuards();
    }
  }
}
