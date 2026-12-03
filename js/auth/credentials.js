/**
 * js/auth/credentials.js — phần `AuthCredentials` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 *
 * Xác thực Email/Mật khẩu đi trực tiếp qua Firebase Authentication (signInWithEmailAndPassword /
 * createUserWithEmailAndPassword) để mọi học sinh đều có phiên Firebase ID Token thật và đồng bộ
 * điểm/tiến trình lên Cloud. TUYỆT ĐỐI không lưu mật khẩu vào localStorage hay RTDB (AGENTS.md B1).
 */
import { Storage } from '../storage.js?v=20261203_335';
import { CloudSync } from '../cloud-sync.js?v=20261203_335';
import { getAvatarDataUrl } from '../avatars.js?v=20261203_335';
import { normalizeRole } from '../core/roles.js?v=20261203_335';
import { AUTH_STORAGE_KEY } from '../auth/shared.js?v=20261203_335';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9._-]{3,64}$/i;

/**
 * Chuẩn hóa định danh đăng nhập Email hoặc Tên tài khoản (username).
 * Từ chối Họ và tên (chứa dấu cách) — AGENTS.md B3.
 */
export function normalizeEmailIdentity(rawIdentity) {
  const raw = String(rawIdentity || '').trim().toLowerCase();
  if (!raw || /\s/.test(raw)) return null;
  if (raw.includes('@')) {
    if (!EMAIL_RE.test(raw)) return null;
    return { email: raw, username: raw.split('@')[0] };
  }
  if (!USERNAME_RE.test(raw)) return null;
  return { email: `${raw}@tinhoc.edu.vn`, username: raw };
}

/** Chuyển mã lỗi Firebase Auth sang thông báo tiếng Việt chuẩn mực, sư phạm. */
export function mapFirebaseEmailAuthError(err, mode = 'login') {
  const code = String(err?.code || '').trim();
  if (code === 'auth/email-already-in-use') {
    return {
      code: 'EMAIL_EXISTS',
      message: 'Email hoặc Tên tài khoản này đã được đăng ký! Vui lòng chuyển sang tab "Đăng Nhập" hoặc bấm "Quên mật khẩu?".'
    };
  }
  if (code === 'auth/invalid-email') {
    return {
      code: 'INVALID_EMAIL',
      message: 'Địa chỉ Email không đúng định dạng. Vui lòng kiểm tra lại!'
    };
  }
  if (code === 'auth/weak-password') {
    return {
      code: 'WEAK_PASSWORD',
      message: 'Mật khẩu quá yếu! Vui lòng đặt mật khẩu tối thiểu 6 ký tự.'
    };
  }
  if (code === 'auth/user-not-found') {
    return {
      code: 'NOT_FOUND',
      message: 'Tài khoản chưa được đăng ký trên hệ thống xác thực!\n\nBạn có muốn chuyển sang tab "Đăng Ký Mới" để tạo tài khoản ngay không?'
    };
  }
  if (code === 'auth/wrong-password') {
    return {
      code: 'WRONG_PASSWORD',
      message: 'Mật khẩu không chính xác! Vui lòng kiểm tra lại hoặc bấm "Quên mật khẩu?".'
    };
  }
  if (code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') {
    return {
      code: 'INVALID_CREDENTIAL',
      message: 'Email hoặc mật khẩu chưa chính xác (hoặc tài khoản cũ chưa đăng ký trên hệ thống xác thực mới). Em vui lòng kiểm tra lại, bấm "Quên mật khẩu?", hoặc chọn "Đăng Ký Mới" / "Tiếp tục với Google".'
    };
  }
  if (code === 'auth/user-disabled') {
    return {
      code: 'USER_DISABLED',
      message: 'Tài khoản này đang bị tạm khóa. Vui lòng liên hệ Giáo viên hoặc Quản trị viên.'
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      code: 'TOO_MANY_REQUESTS',
      message: 'Bạn đã thử quá nhiều lần liên tiếp. Vui lòng đợi vài phút rồi thử lại hoặc bấm "Quên mật khẩu?".'
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      code: 'PROVIDER_DISABLED',
      message: mode === 'register'
        ? 'Hệ thống chưa bật đăng ký bằng Email/Mật khẩu trên Firebase Console. Vui lòng dùng "Đăng ký nhanh với Google" hoặc báo Quản trị viên.'
        : 'Hệ thống chưa bật đăng nhập bằng Email/Mật khẩu trên Firebase Console. Vui lòng dùng "Tiếp tục với Google" hoặc báo Quản trị viên.'
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code: 'NETWORK_ERROR',
      message: 'Không thể kết nối máy chủ xác thực. Vui lòng kiểm tra internet và thử lại!'
    };
  }
  return {
    code: 'AUTH_ERROR',
    message: mode === 'register'
      ? 'Đăng ký tài khoản chưa thành công. Vui lòng kiểm tra thông tin và thử lại!'
      : 'Đăng nhập chưa thành công. Vui lòng kiểm tra lại Email/Mật khẩu hoặc thử lại sau!'
  };
}

export const AuthCredentials = {
  loginOrRegisterWithGoogleInfo({ email, fullName, picture = '', sub = '', provider = 'google', extraProfile = null }) {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (fullName || '').trim() || (provider === 'password' ? (cleanEmail ? cleanEmail.split('@')[0] : 'Học sinh') : 'Người dùng Google');
    // Không gửi họ tên học sinh tới dịch vụ bên thứ ba (ui-avatars.com) — sinh ảnh SVG cục bộ
    const avatar = picture || getAvatarDataUrl(cleanName || 'HS');

    const savedAccounts = Storage.getAccountsList();
    const found = savedAccounts.find(a =>
      (sub && (a.firebaseUid === sub || a.uid === sub)) ||
      (cleanEmail && a.email && a.email.toLowerCase() === cleanEmail)
    );
    const curSame = (this.currentUser && (
      (sub && (this.currentUser.firebaseUid === sub || this.currentUser.uid === sub)) ||
      (cleanEmail && this.currentUser.email && this.currentUser.email.toLowerCase() === cleanEmail)
    )) ? this.currentUser : null;
    const existing = (curSame && (curSame.profileCompleted || curSame.profileUpdatedAt || (curSame.school && curSame.className))) ? curSame : (found || curSame);

    // Vai trò lấy từ hồ sơ đã có (sẽ đồng bộ lại từ /roles sau đăng nhập), không suy đoán theo email
    const userRole = normalizeRole(existing?.role);
    const isAdminEmail = userRole === 'admin';
    const extra = (extraProfile && typeof extraProfile === 'object') ? extraProfile : null;
    const resolvedSchool = extra?.school || (isAdminEmail ? (existing?.school || 'Ban Quản Trị TinHocHub') : (userRole === 'teacher' ? (existing?.school || 'THPT Thực Hành HCMUE') : (existing?.school || '')));
    const resolvedClass = extra?.className || (isAdminEmail ? (existing?.className || 'Quản trị hệ thống') : (userRole === 'teacher' ? (existing?.className || 'Tổ Tin học') : (existing?.className || '')));
    const resolvedGrade = extra?.grade || existing?.grade || '12';
    const resolvedName = extra?.fullName || ((existing?.school && existing?.className && existing?.fullName) ? existing.fullName : (cleanName || existing?.fullName || 'Học sinh'));
    const hasExistingProfile = Boolean(resolvedSchool && resolvedClass);

    const uid = provider === 'password'
      ? (sub || existing?.firebaseUid || existing?.uid || ('user_' + Date.now()))
      : (sub ? ('google_' + sub) : (existing?.uid || 'google_' + Date.now()));

    const profile = {
      uid,
      firebaseUid: sub || existing?.firebaseUid || '',
      username: extra?.username || existing?.username || (cleanEmail ? cleanEmail.split('@')[0] : ''),
      email: cleanEmail,
      fullName: resolvedName,
      avatar,
      grade: resolvedGrade,
      className: resolvedClass,
      school: resolvedSchool,
      role: userRole,
      authProvider: provider,
      profileCompleted: Boolean(isAdminEmail || userRole === 'teacher' || hasExistingProfile || existing?.profileCompleted || existing?.firstLoginDone),
      firstLoginDone: Boolean(hasExistingProfile || existing?.firstLoginDone || existing?.profileCompleted),
      profileUpdatedAt: extra ? new Date().toISOString() : (existing?.profileUpdatedAt || (hasExistingProfile ? new Date().toISOString() : null)),
      lastActive: new Date().toISOString(),
      createdAt: existing?.createdAt || new Date().toISOString()
    };

    this.saveUser(profile);
    return profile;
  },

  /**
   * Kiểm tra nhanh định dạng đầu vào. Không còn xác thực mật khẩu dạng chữ thường từ localStorage
   * (AGENTS.md B1/B3) — đăng nhập thật đi qua loginWithCredentialsAsync() với Firebase Auth.
   */
  loginWithCredentials(identity, password) {
    const raw = String(identity || '').trim();
    const pwd = String(password || '').trim();
    if (!raw) return { success: false, code: 'EMPTY_IDENTITY', message: 'Vui lòng nhập Email hoặc Tên tài khoản!' };
    if (!pwd) return { success: false, code: 'EMPTY_PASSWORD', message: 'Vui lòng nhập Mật khẩu cá nhân!' };
    const norm = normalizeEmailIdentity(raw);
    if (!norm) {
      return {
        success: false,
        code: 'NOT_FOUND',
        rawIdentity: raw,
        message: 'Vui lòng nhập đúng địa chỉ Email (vd: hocsinh@gmail.com) hoặc Tên tài khoản viết liền không dấu cách!'
      };
    }
    return {
      success: false,
      code: 'REQUIRES_FIREBASE_AUTH',
      message: 'Hệ thống xác thực Email/Mật khẩu yêu cầu kết nối Firebase Authentication.'
    };
  },

  /**
   * Đăng nhập thật bằng Email/Tên tài khoản + Mật khẩu qua Firebase Authentication.
   * Học sinh có phiên Firebase ID Token thật để đồng bộ điểm số, tiến trình & phòng thi lên Cloud.
   */
  async loginWithCredentialsAsync(identity, password) {
    if (this.isSubmitting) {
      console.warn('Đang có tiến trình đăng nhập đang thực hiện...');
      return { success: false, code: 'IN_FLIGHT', message: 'Hệ thống đang xử lý đăng nhập, vui lòng đợi trong giây lát...' };
    }

    const raw = String(identity || '').trim();
    const pwd = String(password || '').trim();
    if (!raw) return { success: false, code: 'EMPTY_IDENTITY', message: 'Vui lòng nhập Email hoặc Tên tài khoản!' };
    if (!pwd) return { success: false, code: 'EMPTY_PASSWORD', message: 'Vui lòng nhập Mật khẩu cá nhân!' };

    const norm = normalizeEmailIdentity(raw);
    if (!norm) {
      return {
        success: false,
        code: 'NOT_FOUND',
        rawIdentity: raw,
        message: 'Vui lòng nhập đúng Email (vd: hocsinh@gmail.com) hoặc Tên tài khoản không chứa dấu cách. Hệ thống không đăng nhập bằng Họ và tên.'
      };
    }

    this.setAuthButtonsLoading(true, 'login');
    const safetyTimer = setTimeout(() => {
      this.setAuthButtonsLoading(false, 'login');
      this.showToast('Quá thời gian kết nối đăng nhập (8 giây). Vui lòng thử lại!', 'warning');
    }, 8000);

    try {
      if (typeof firebase === 'undefined' || typeof firebase.auth !== 'function') {
        const ready = await this.waitForFirebaseSDK(3000);
        if (!ready) {
          return {
            success: false,
            code: 'SDK_UNAVAILABLE',
            message: 'Không thể tải thư viện xác thực Firebase. Vui lòng kiểm tra kết nối mạng và thử lại!'
          };
        }
      }

      const ok = this.ensureFirebaseInitialized();
      if (!ok || !this.firebaseAuth || typeof this.firebaseAuth.signInWithEmailAndPassword !== 'function') {
        return {
          success: false,
          code: 'AUTH_NOT_READY',
          message: 'Dịch vụ xác thực chưa sẵn sàng. Vui lòng tải lại trang hoặc đăng nhập bằng Google!'
        };
      }

      const cred = await this.firebaseAuth.signInWithEmailAndPassword(norm.email, pwd);
      const fbUser = cred && cred.user;
      if (!fbUser || !fbUser.uid) {
        return { success: false, code: 'AUTH_ERROR', message: 'Không nhận được phiên xác thực từ máy chủ.' };
      }

      // Kéo hồ sơ cá nhân từ /accounts/$uid (Rules cho phép auth.uid === $uid đọc)
      let remoteProfile = null;
      if (CloudSync && typeof CloudSync.syncOwnAccount === 'function') {
        remoteProfile = await CloudSync.syncOwnAccount(fbUser.uid).catch(() => null);
      }

      const profile = this.loginOrRegisterWithGoogleInfo({
        email: fbUser.email || norm.email,
        fullName: remoteProfile?.fullName || fbUser.displayName || norm.username,
        picture: fbUser.photoURL || '',
        sub: fbUser.uid,
        provider: 'password',
        extraProfile: remoteProfile ? {
          fullName: remoteProfile.fullName,
          school: remoteProfile.school,
          className: remoteProfile.className,
          grade: remoteProfile.grade,
          username: remoteProfile.username || norm.username
        } : null
      });

      await this.syncRoleFromServer(fbUser.uid);

      // Đồng bộ toàn bộ dữ liệu học tập & đẩy bù điểm cũ lên Cloud ngay khi đã có ID Token
      if (CloudSync) {
        Promise.all([
          CloudSync.syncUserProgress ? CloudSync.syncUserProgress(null, this.currentUser) : Promise.resolve(),
          CloudSync.syncHistory ? CloudSync.syncHistory() : Promise.resolve(),
          CloudSync.syncRooms ? CloudSync.syncRooms() : Promise.resolve()
        ]).then(() => {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('tinhoc-cloud-synced', { detail: { timestamp: new Date().toISOString() } }));
          }
        }).catch(() => {});
      }

      return { success: true, user: this.currentUser || profile };
    } catch (e) {
      console.warn('Lỗi đăng nhập Email/Mật khẩu Firebase:', e);
      const mapped = mapFirebaseEmailAuthError(e, 'login');
      return { success: false, rawIdentity: raw, ...mapped };
    } finally {
      clearTimeout(safetyTimer);
      this.setAuthButtonsLoading(false, 'login');
    }
  },

  /**
   * Đăng ký tài khoản mới qua Firebase Auth (createUserWithEmailAndPassword).
   * KHÔNG lưu mật khẩu vào localStorage/RTDB; KHÔNG tự kiểm tra mã GV/Admin ở trình duyệt.
   */
  async registerUser({ fullName, grade, className, school, email, password = '', role = 'student', secretCode = '' }) {
    if (this.isSubmitting) {
      console.warn('Đang có tiến trình đăng ký đang thực hiện...');
      return { success: false, message: 'Hệ thống đang xử lý đăng ký, vui lòng đợi trong giây lát...' };
    }

    const cleanName = String(fullName || '').trim().replace(/\s+/g, ' ');
    const cleanClass = String(className || '').trim();
    const cleanSchool = String(school || '').trim().replace(/\s+/g, ' ');
    const cleanGrade = String(grade || '12').trim();
    const cleanPassword = String(password || '').trim();
    const requestedRole = String(role || 'student').trim().toLowerCase();
    const cleanSecretCode = String(secretCode || '').trim();

    if (!cleanName) return { success: false, message: 'Vui lòng nhập Họ và tên của bạn!' };
    if (!cleanSchool) return { success: false, message: 'Vui lòng chọn hoặc nhập Trường học của bạn!' };
    if (!cleanClass) return { success: false, message: 'Vui lòng chọn hoặc nhập Lớp học của bạn!' };

    const norm = normalizeEmailIdentity(email);
    if (!norm) {
      return {
        success: false,
        message: 'Email hoặc Tên tài khoản chưa hợp lệ! Hãy nhập địa chỉ Email (vd: hocsinh@gmail.com) hoặc tên viết liền không dấu cách (tối thiểu 3 ký tự).'
      };
    }
    if (!cleanPassword || cleanPassword.length < 6) {
      return { success: false, message: 'Mật khẩu phải có tối thiểu 6 ký tự để bảo mật tài khoản và điểm số của bạn!' };
    }
    if ((requestedRole === 'teacher' || requestedRole === 'admin') && !cleanSecretCode) {
      return {
        success: false,
        message: 'Vui lòng nhập mã kích hoạt vai trò do Quản trị viên cung cấp (hoặc đăng ký tài khoản Học sinh trước rồi gửi yêu cầu duyệt).'
      };
    }

    this.setAuthButtonsLoading(true, 'register');
    const safetyTimer = setTimeout(() => {
      this.setAuthButtonsLoading(false, 'register');
      this.showToast('Quá thời gian xử lý đăng ký (8 giây). Vui lòng thử lại!', 'warning');
    }, 8000);

    // Giữ sẵn thông tin hồ sơ để onAuthStateChanged không ghi đè thành hồ sơ trống
    this._pendingEmailRegistrationProfile = {
      email: norm.email,
      username: norm.username,
      fullName: cleanName,
      grade: cleanGrade,
      className: cleanClass,
      school: cleanSchool
    };

    try {
      if (typeof firebase === 'undefined' || typeof firebase.auth !== 'function') {
        const ready = await this.waitForFirebaseSDK(3000);
        if (!ready) {
          return {
            success: false,
            message: 'Không thể tải thư viện xác thực Firebase. Vui lòng kiểm tra kết nối mạng và thử lại!'
          };
        }
      }

      const ok = this.ensureFirebaseInitialized();
      if (!ok || !this.firebaseAuth || typeof this.firebaseAuth.createUserWithEmailAndPassword !== 'function') {
        return {
          success: false,
          message: 'Dịch vụ đăng ký chưa sẵn sàng. Vui lòng tải lại trang hoặc đăng ký nhanh bằng Google!'
        };
      }

      const cred = await this.firebaseAuth.createUserWithEmailAndPassword(norm.email, cleanPassword);
      const fbUser = cred && cred.user;
      if (!fbUser || !fbUser.uid) {
        return { success: false, message: 'Không thể khởi tạo phiên tài khoản. Vui lòng thử lại!' };
      }

      if (typeof fbUser.updateProfile === 'function') {
        try { await fbUser.updateProfile({ displayName: cleanName }); } catch (e) {}
      }

      const nowIso = new Date().toISOString();
      const newUser = {
        uid: fbUser.uid,
        firebaseUid: fbUser.uid,
        username: norm.username,
        email: fbUser.email || norm.email,
        fullName: cleanName,
        avatar: getAvatarDataUrl(cleanName, 'student'),
        grade: cleanGrade,
        className: cleanClass,
        school: cleanSchool,
        role: 'student',
        authProvider: 'password',
        profileCompleted: true,
        firstLoginDone: true,
        profileUpdatedAt: nowIso,
        lastActive: nowIso,
        createdAt: nowIso
      };

      this.saveUser(newUser);
      if (CloudSync && typeof CloudSync.pushAccountToCloud === 'function') {
        await CloudSync.pushAccountToCloud(newUser).catch(() => {});
      }

      // Nếu người dùng chọn vai trò Giáo viên / Admin: xác thực mã hoàn toàn trên Worker API
      if (requestedRole === 'teacher' || requestedRole === 'admin') {
        const act = await this.activateRoleWithCode(cleanSecretCode);
        if (!act.success) {
          return {
            success: true,
            user: this.currentUser,
            roleActivationFailed: true,
            message: `Tài khoản đã được tạo ở vai trò Học sinh, nhưng chưa kích hoạt được quyền nâng cao: ${act.message}\nBạn có thể nhập lại mã hoặc gửi yêu cầu duyệt trong menu Tài khoản.`
          };
        }
        return {
          success: true,
          user: this.currentUser,
          message: `Đăng ký tài khoản và kích hoạt vai trò [${this.getRoleLabel()}] thành công!`
        };
      }

      return { success: true, user: this.currentUser, message: 'Đăng ký tài khoản thành công!' };
    } catch (e) {
      console.warn('Lỗi đăng ký tài khoản Firebase:', e);
      const mapped = mapFirebaseEmailAuthError(e, 'register');
      return { success: false, ...mapped };
    } finally {
      this._pendingEmailRegistrationProfile = null;
      clearTimeout(safetyTimer);
      this.setAuthButtonsLoading(false, 'register');
    }
  },

  /**
   * Chọn tài khoản đã lưu trên máy: chỉ trả về định danh để điền sẵn vào ô đăng nhập.
   * Không đăng nhập khi chưa nhập mật khẩu (AGENTS.md B3).
   */
  getSavedAccountIdentity(uidOrEmail) {
    const list = Storage.getAccountsList();
    const cleanQuery = String(uidOrEmail || '').trim().toLowerCase();
    const target = list.find(u =>
      (u.uid && u.uid.toLowerCase() === cleanQuery) ||
      (u.firebaseUid && u.firebaseUid.toLowerCase() === cleanQuery) ||
      (u.email && u.email.toLowerCase() === cleanQuery) ||
      (u.username && u.username.toLowerCase() === cleanQuery)
    );
    if (!target) return null;
    return target.email || target.username || target.uid || null;
  },

  saveUser(user) {
    if (!user) return;
    // Không bao giờ lưu mật khẩu trong session localStorage (AGENTS.md B1/C3)
    const { password, passwordHash, pass, ...safeUser } = user;
    this.currentUser = safeUser;
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(safeUser));
    Storage.saveAccountRecord(safeUser);
    if (CloudSync && typeof CloudSync.syncUserProgress === 'function') {
      CloudSync.syncUserProgress(null, safeUser).then(() => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('tinhoc-cloud-synced', { detail: { timestamp: new Date().toISOString() } }));
        }
      }).catch(() => {});
    }
    this.notifyAuthChange();
  },
};
