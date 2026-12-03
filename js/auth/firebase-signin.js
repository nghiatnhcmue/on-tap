/**
 * js/auth/firebase-signin.js — phần `AuthFirebaseSignIn` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261203_335';
import { FIREBASE_PROJECT_ID, FIREBASE_AUTH_DOMAIN, FIREBASE_DB_URL, cleanFirebaseApiKey, isFirebaseApiKey, resolveFirebaseApiKey } from '../core/firebase-config.js?v=20261203_335';
import { CloudSync } from '../cloud-sync.js?v=20261203_335';
import { alertDialog } from '../ui/dialog.js?v=20261203_335';
import { getAvatarDataUrl } from '../avatars.js?v=20261203_335';
import { AUTH_STORAGE_KEY } from '../auth/shared.js?v=20261203_335';
import { Auth } from './self.js?v=20261203_335';

export const AuthFirebaseSignIn = {
  // ==================== FIREBASE AUTHENTICATION (GOOGLE SIGN-IN) ====================
  cleanFirebaseApiKey(key) {
    return cleanFirebaseApiKey(key);
  },

  isFirebaseApiKey(key) {
    return isFirebaseApiKey(key);
  },

  async testFirebaseApiKey(apiKey) {
    const clean = this.cleanFirebaseApiKey(apiKey);
    if (!clean) {
      return { ok: false, message: 'Vui lòng nhập mã Web API Key (bắt đầu bằng "AIzaSy...")' };
    }
    if (!clean.startsWith('AIza') || clean.length < 25) {
      return { ok: false, message: 'Định dạng không đúng! Khóa Web API Key của Google/Firebase phải bắt đầu bằng "AIzaSy..."' };
    }

    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${clean}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (data && data.error) {
        const msg = data.error.message || '';
        const reason = data.error.details?.[0]?.reason || '';
        if (msg.includes('API key not valid') || reason === 'API_KEY_INVALID') {
          return {
            ok: false,
            message: 'Mã API Key không tồn tại trên Google Cloud (hoặc bị sao chép thiếu/sai ký tự). Vui lòng vào Firebase Console -> Project Settings -> General -> Your apps để copy đúng mã.'
          };
        } else if (msg.includes('Identity Toolkit API') || msg.includes('disabled') || reason === 'SERVICE_DISABLED') {
          return {
            ok: false,
            message: 'Dịch vụ Identity Toolkit API chưa được bật trên dự án Firebase này! Vui lòng vào Firebase Console -> Authentication -> Bấm "Get started" và bật "Google Sign-in".'
          };
        }
      }
      return { ok: true, message: 'Khóa Web API Key hoàn toàn HỢP LỆ và đã kết nối thành công tới Google Identity Toolkit!' };
    } catch (e) {
      console.warn('Kiểm tra khóa API:', e);
      return { ok: false, message: 'Không kiểm tra được do lỗi kết nối mạng. Vui lòng thử lại.' };
    }
  },

  waitForFirebaseSDK(timeoutMs = 3000) {
    if (typeof firebase !== 'undefined' && typeof firebase.auth === 'function') {
      return Promise.resolve(true);
    }
    return new Promise(resolve => {
      const start = Date.now();
      const timer = setInterval(() => {
        if (typeof firebase !== 'undefined' && typeof firebase.auth === 'function') {
          clearInterval(timer);
          resolve(true);
        } else if (Date.now() - start >= timeoutMs) {
          clearInterval(timer);
          resolve(false);
        }
      }, 50);
    });
  },

  ensureFirebaseInitialized() {
    if (this.firebaseAuth && this.isFirebaseInitialized) return true;

    if (typeof firebase === 'undefined' || typeof firebase.auth !== 'function') {
      return false;
    }

    const cfg = Storage.getFirebaseAuthConfig ? Storage.getFirebaseAuthConfig() : {};
    const cleanKey = resolveFirebaseApiKey(cfg.apiKey);

    try {
      if (!firebase.apps || firebase.apps.length === 0) {
        firebase.initializeApp({
          apiKey: cleanKey,
          authDomain: cfg.authDomain || (cfg.projectId ? `${cfg.projectId}.firebaseapp.com` : FIREBASE_AUTH_DOMAIN),
          projectId: cfg.projectId || FIREBASE_PROJECT_ID,
          databaseURL: cfg.databaseURL || FIREBASE_DB_URL
        });
      }

      this.firebaseAuth = firebase.auth();
      this.isFirebaseInitialized = true;

      // Lắng nghe thay đổi trạng thái xác thực Firebase
      this.firebaseAuth.onAuthStateChanged((user) => {
        if (user) {
          this.handleFirebaseUser(user);
          return;
        }
        // Phiên cũ đăng nhập "cục bộ" (trước khi chuyển sang Firebase Auth) không có ID Token ->
        // không đồng bộ được điểm, không vào được phòng thi. Đăng xuất 1 lần kèm lời nhắn rõ ràng.
        if (this.currentUser && !this._pendingEmailRegistrationProfile && !this.isSubmitting) {
          this.currentUser = null;
          try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (e) {}
          this.notifyAuthChange();
          if (typeof this.showToast === 'function') {
            this.showToast('Hệ thống vừa nâng cấp bảo mật đăng nhập. Em vui lòng đăng nhập lại (Google hoặc Email/Mật khẩu) để tiếp tục lưu điểm và vào phòng thi nhé!', 'info');
          }
          if (typeof window !== 'undefined' && typeof window.openLoginModal === 'function') {
            window.openLoginModal('login');
          }
        }
      });

      // Kiểm tra kết quả Redirect nếu người dùng vừa xác thực Google Redirect về trang
      if (typeof this.firebaseAuth.getRedirectResult === 'function') {
        this.firebaseAuth.getRedirectResult().then((result) => {
          if (result && result.user) {
            console.log("Đã đăng nhập thành công qua Google Redirect:", result.user);
            this.handleFirebaseUser(result.user);
          }
        }).catch((err) => {
          if (err && err.code !== 'auth/null-user') {
            console.warn("Lỗi getRedirectResult:", err);
          }
        });
      }

      return true;
    } catch (err) {
      console.warn('Lỗi khởi tạo Firebase Auth:', err);
      return false;
    }
  },

  initFirebaseAuth() {
    const ok = this.ensureFirebaseInitialized();
    this.bindGoogleAuthButtons();
    return ok;
  },

  bindGoogleAuthButtons() {
    const selector = '#btn-firebase-google-signin, #btn-firebase-google-signup, [data-trigger-google-firebase]';
    document.querySelectorAll(selector).forEach(btn => {
      btn.onclick = (e) => {
        if (e && e.preventDefault) e.preventDefault();
        this.signInWithGoogleFirebase();
      };
    });
  },

  // Tương thích ngược với các lệnh gọi cũ
  initGoogleIdentity() {
    return this.initFirebaseAuth();
  },

  setGoogleClientId(clientId) {
    if (clientId) {
      const clean = clientId.trim();
      if (this.isFirebaseApiKey(clean)) {
        Storage.saveFirebaseAuthConfig({ apiKey: clean });
        this.initFirebaseAuth();
      } else if (clean.includes('googleusercontent.com')) {
        Storage.saveAdminConfig({ googleClientId: clean });
      }
    }
  },

  getGoogleClientId() {
    const cfg = Storage.getFirebaseAuthConfig ? Storage.getFirebaseAuthConfig() : {};
    return (cfg.apiKey && this.isFirebaseApiKey(cfg.apiKey)) ? cfg.apiKey : '';
  },

  setupFirebaseAuthUI() {
    // Bắt sự kiện form cấu hình Firebase Auth
    const formCfg = document.getElementById('form-firebase-auth-cfg');
    if (formCfg) {
      formCfg.onsubmit = (e) => {
        e.preventDefault();
        const rawKey = document.getElementById('input-firebase-api-key')?.value || '';
        const cleanKey = this.cleanFirebaseApiKey(rawKey);
        const projectId = document.getElementById('input-firebase-project-id')?.value.trim() || '';
        let authDomain = document.getElementById('input-firebase-auth-domain')?.value.trim() || '';

        if (!authDomain && projectId) {
          authDomain = `${projectId}.firebaseapp.com`;
        }

        if (!cleanKey) {
          alertDialog('Vui lòng nhập Firebase Web API Key!');
          return;
        }

        if (!this.isFirebaseApiKey(cleanKey)) {
          alertDialog('Mã Firebase Web API Key không đúng định dạng!\nMã hợp lệ phải bắt đầu bằng "AIzaSy..." và có độ dài tối thiểu 25 ký tự.');
          return;
        }

        const savedAuth = Storage.saveFirebaseAuthConfig({
          apiKey: cleanKey,
          projectId,
          authDomain
        });

        // Tự động đẩy lên máy chủ Cloud (Firebase RTDB) để toàn bộ học sinh được thừa hưởng
        if (CloudSync && typeof CloudSync.pushAuthConfigToCloud === 'function') {
          CloudSync.pushAuthConfigToCloud(savedAuth);
        }

        alertDialog('✅ Đã lưu cấu hình Firebase Auth lên máy chủ thành công!\nToàn bộ học sinh và giáo viên sẽ tự động đăng nhập được bằng Google mà không cần nhập key.');
        const modal = document.getElementById('modal-firebase-config');
        if (modal) modal.classList.add('hidden');

        this.initFirebaseAuth();
        this.signInWithGoogleFirebase();
      };
    }

    // Nút Kiểm Tra Khóa Web API Key trực tiếp với Google Identity Toolkit
    const btnTestKey = document.getElementById('btn-test-firebase-api-key');
    if (btnTestKey) {
      btnTestKey.onclick = async () => {
        const rawKey = document.getElementById('input-firebase-api-key')?.value || '';
        btnTestKey.disabled = true;
        btnTestKey.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang test...';

        const res = await this.testFirebaseApiKey(rawKey);
        btnTestKey.disabled = false;
        btnTestKey.innerHTML = '<i class="fa-solid fa-bolt"></i> Kiểm Tra Khóa';

        const hintEl = document.getElementById('firebase-cfg-hint-msg');
        if (hintEl) {
          hintEl.textContent = res.message;
          hintEl.parentElement?.classList.remove('hidden');
          if (res.ok) {
            hintEl.parentElement.className = 'p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed mb-4 flex items-start gap-2.5';
          } else {
            hintEl.parentElement.className = 'p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 leading-relaxed mb-4 flex items-start gap-2.5';
          }
        }
        alertDialog(res.ok ? `🎉 ${res.message}` : `❌ ${res.message}`);
      };
    }

    // Tự động phân tích khi dán mã cấu hình Firebase JSON
    const textConfig = document.getElementById('input-firebase-config-json');
    if (textConfig) {
      textConfig.oninput = () => {
        const val = textConfig.value;
        const apiKeyMatch = val.match(/apiKey["']?\s*:\s*["']([^"']+)["']/);
        const authDomainMatch = val.match(/authDomain["']?\s*:\s*["']([^"']+)["']/);
        const projectIdMatch = val.match(/projectId["']?\s*:\s*["']([^"']+)["']/);

        if (apiKeyMatch && apiKeyMatch[1]) {
          const inputKey = document.getElementById('input-firebase-api-key');
          if (inputKey) inputKey.value = apiKeyMatch[1];
        }
        if (authDomainMatch && authDomainMatch[1]) {
          const inputDomain = document.getElementById('input-firebase-auth-domain');
          if (inputDomain) inputDomain.value = authDomainMatch[1];
        }
        if (projectIdMatch && projectIdMatch[1]) {
          const inputProj = document.getElementById('input-firebase-project-id');
          if (inputProj) inputProj.value = projectIdMatch[1];
        }
      };
    }

    // Nút Bỏ qua cấu hình để vào học ngay
    const btnBypass = document.getElementById('btn-bypass-firebase-login');
    if (btnBypass) {
      btnBypass.onclick = () => {
        const modal = document.getElementById('modal-firebase-config');
        if (modal) modal.classList.add('hidden');
        const inputId = document.getElementById('login-input-identity');
        if (inputId) inputId.focus();
      };
    }

    // Nút Xóa cấu hình Firebase API key
    const btnClearCfg = document.getElementById('btn-clear-firebase-config');
    if (btnClearCfg) {
      btnClearCfg.onclick = () => {
        Storage.saveFirebaseAuthConfig({ apiKey: '', projectId: '', authDomain: '' });
        const inputKey = document.getElementById('input-firebase-api-key');
        if (inputKey) inputKey.value = '';
        if (this.firebaseAuth) {
          try { firebase.app().delete(); } catch(e) {}
          this.firebaseAuth = null;
          this.isFirebaseInitialized = false;
        }
        alertDialog('Đã xóa cấu hình Firebase API Key.');
        const modal = document.getElementById('modal-firebase-config');
        if (modal) modal.classList.add('hidden');
      };
    }

    // Mở modal cài đặt Firebase Auth
    const openBtns = [
      document.getElementById('btn-open-google-config'),
      document.getElementById('btn-open-firebase-config'),
      document.getElementById('btn-google-quick-open-oauth-cfg')
    ];
    openBtns.forEach(btn => {
      if (btn) btn.onclick = () => this.openFirebaseConfigModal();
    });
  },

  openFirebaseConfigModal(hintMessage = '') {
    // Chỉ Admin mới được phép mở modal cấu hình kỹ thuật Firebase Web API Key
    if (!this.isAdmin()) {
      alertDialog('Chức năng cài đặt API Key chỉ dành riêng cho Quản trị viên (Admin).\nNếu em là học sinh, hãy đăng nhập trực tiếp bằng Email/Tài khoản và Mật khẩu ở bên dưới nhé!');
      return;
    }
    const modal = document.getElementById('modal-firebase-config');
    if (modal) {
      modal.classList.remove('hidden');
      const cfg = Storage.getFirebaseAuthConfig ? Storage.getFirebaseAuthConfig() : {};
      const inputKey = document.getElementById('input-firebase-api-key');
      const inputProj = document.getElementById('input-firebase-project-id');
      const inputDomain = document.getElementById('input-firebase-auth-domain');
      if (inputKey) inputKey.value = (cfg.apiKey && this.isFirebaseApiKey(cfg.apiKey)) ? cfg.apiKey : '';
      if (inputProj && !inputProj.value) inputProj.value = cfg.projectId || '';
      if (inputDomain && !inputDomain.value) inputDomain.value = cfg.authDomain || '';

      const hintEl = document.getElementById('firebase-cfg-hint-msg');
      if (hintEl) {
        if (hintMessage) {
          hintEl.textContent = hintMessage;
          hintEl.parentElement?.classList.remove('hidden');
        } else {
          hintEl.parentElement?.classList.add('hidden');
        }
      }
      inputKey?.focus();
    }
  },

  renderFallbackGoogleButtons() {
    const googleSvg = `
      <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24">
        <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
        <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.08.72-2.45 1.16-4.23 1.16-3.26 0-6.02-2.2-7-5.15H1.01v3.14C3.03 21.16 7.21 24 12 24z"/>
        <path fill="#FBBC05" d="M5 14c-.25-.72-.39-1.49-.39-2.3s.14-1.58.39-2.3V6.26H1.01C.37 7.54 0 8.98 0 11.7s.37 4.16 1.01 5.44L5 14z"/>
        <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.21 0 3.03 2.84 1.01 6.86L5 10c.98-2.95 3.74-5.25 7-5.25z"/>
      </svg>
    `;

    const signInContainer = document.getElementById('google-signin-btn-container');
    if (signInContainer) {
      signInContainer.innerHTML = `
        <button type="button" data-trigger-google-firebase="signin" class="w-full max-w-xs px-5 py-2.5 rounded-full bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 shadow-sm text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2.5 transition hover:scale-[1.01]">
          ${googleSvg}
          <span>Đăng nhập với Google (Firebase)</span>
        </button>
      `;
    }

    const signUpContainer = document.getElementById('google-signup-btn-container');
    if (signUpContainer) {
      signUpContainer.innerHTML = `
        <button type="button" data-trigger-google-firebase="signup" class="w-full max-w-xs px-5 py-2.5 rounded-full bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 shadow-sm text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-2.5 transition hover:scale-[1.01]">
          ${googleSvg}
          <span>Đăng ký nhanh với Google (Firebase)</span>
        </button>
      `;
    }

    document.querySelectorAll('[data-trigger-google-firebase]').forEach(btn => {
      btn.onclick = () => this.signInWithGoogleFirebase();
    });
  },

  async signInWithGoogleFirebase() {
    if (this.isSubmitting || this.isSigningIn) {
      console.warn('Đang có một tiến trình xác thực đang diễn ra...');
      this.showToast('Hệ thống đang mở xác thực Google, vui lòng chờ trong giây lát...', 'warning');
      return;
    }
    this.setAuthButtonsLoading(true, 'google');

    // Watchdog an toàn 8 giây: Tự động khôi phục nút và báo lỗi nếu mạng bị nghẽn hoặc popup bị treo
    let hasTimedOut = false;
    const watchdogTimer = setTimeout(() => {
      hasTimedOut = true;
      this.setAuthButtonsLoading(false, 'google');
      this.showToast('Quá thời gian chờ xác thực Google (8 giây). Vui lòng thử lại!', 'warning');
    }, 8000);

    try {
      // Đảm bảo Firebase SDK đã sẵn sàng
      if (typeof firebase === 'undefined' || typeof firebase.auth !== 'function') {
        const ready = await this.waitForFirebaseSDK(3000);
        if (!ready) {
          this.showToast('Không thể kết nối đến thư viện Google Firebase. Vui lòng đăng nhập bằng Email/Tài khoản!', 'error');
          document.getElementById('login-input-identity')?.focus();
          return;
        }
      }

      const ok = this.ensureFirebaseInitialized();
      if (!ok || !this.firebaseAuth) {
        this.showToast('Đang kết nối xác thực Google. Em vui lòng đăng nhập bằng Email/Tài khoản để vào học ngay nhé!', 'warning');
        document.getElementById('login-input-identity')?.focus();
        return;
      }

      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      // Thử xác thực qua Popup, tự động chuyển đổi sang Redirect nếu gặp lỗi chặn COOP/Tracking
      let result = null;
      try {
        result = await this.firebaseAuth.signInWithPopup(provider);
      } catch (popupErr) {
        console.warn('Popup gặp lỗi hoặc bị chặn COOP/Tracking, tự động chuyển sang signInWithRedirect:', popupErr);
        const isCoopOrBlocked = popupErr.code === 'auth/popup-blocked' ||
                                popupErr.code === 'auth/cancelled-popup-request' ||
                                popupErr.code === 'auth/internal-error' ||
                                (popupErr.message && (
                                  popupErr.message.includes('Cross-Origin-Opener-Policy') ||
                                  popupErr.message.includes('window.closed') ||
                                  popupErr.message.includes('tracking')
                                ));

        if (isCoopOrBlocked && typeof this.firebaseAuth.signInWithRedirect === 'function') {
          const btns = document.querySelectorAll('#btn-firebase-google-signin, #btn-firebase-google-signup, [data-trigger-google-firebase]');
          btns.forEach(b => {
            b.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i> Đang chuyển hướng Google...';
          });
          await this.firebaseAuth.signInWithRedirect(provider);
          return;
        }
        throw popupErr;
      }

      if (result && result.user) {
        this.handleFirebaseUser(result.user);
      }
    } catch (err) {
      console.error('Lỗi đăng nhập Google Firebase:', err);
      if (hasTimedOut) return;

      const isApiKeyErr = err.code === 'auth/api-key-not-valid' ||
                          err.code === 'auth/invalid-api-key' ||
                          (err.code && String(err.code).includes('api-key-not-valid')) ||
                          (err.message && String(err.message).includes('api-key-not-valid'));

      if (isApiKeyErr) {
        this.showToast('Đăng nhập Google tạm thời gián đoạn. Vui lòng đăng nhập bằng Email/Tài khoản bên dưới!', 'error');
        document.getElementById('login-input-identity')?.focus();
      } else if (err.code === 'auth/popup-blocked') {
        this.showToast('Trình duyệt đã chặn cửa sổ Pop-up. Vui lòng cho phép Pop-up hoặc dùng Email/Mật khẩu!', 'error');
      } else if (err.code === 'auth/popup-closed-by-user') {
        this.showToast('Bạn đã đóng cửa sổ đăng nhập Google. Vui lòng bấm lại khi sẵn sàng!', 'warning');
      } else if (err.code === 'auth/cancelled-popup-request') {
        this.showToast('Yêu cầu đăng nhập bị hủy do mở nhiều lần. Vui lòng thử lại!', 'warning');
      } else if (err.code === 'auth/network-request-failed' || (err.message && String(err.message).toLowerCase().includes('network'))) {
        this.showToast('Lỗi kết nối mạng khi xác thực. Vui lòng kiểm tra internet và thử lại!', 'error');
      } else if (err.code === 'auth/unauthorized-domain' || err.code === 'auth/invalid-continue-uri' || (err.message && err.message.includes('invalid-continue-uri'))) {
        this.showToast('Tên miền này chưa được cấp quyền đăng nhập Google. Vui lòng đăng nhập bằng Email/Mật khẩu hoặc liên hệ Quản trị viên.', 'error');
        document.getElementById('login-input-identity')?.focus();
      } else if (err.code === 'auth/operation-not-allowed') {
        this.showToast('Hệ thống chưa bật đăng nhập bằng Google. Vui lòng báo Quản trị viên.', 'error');
      } else {
        console.warn('Đăng nhập Google thất bại:', err);
        this.showToast('Đăng nhập Google chưa thành công. Em vui lòng thử lại hoặc đăng nhập bằng Email/Mật khẩu.', 'error');
        document.getElementById('login-input-identity')?.focus();
      }
    } finally {
      clearTimeout(watchdogTimer);
      this.setAuthButtonsLoading(false, 'google');
    }
  },

  handleFirebaseUser(firebaseUser) {
    if (!firebaseUser) return null;
    const email = (firebaseUser.email || '').trim().toLowerCase();
    const pendingReg = this._pendingEmailRegistrationProfile;
    const isPendingMatch = Boolean(pendingReg && pendingReg.email && pendingReg.email === email);
    const providerIds = Array.isArray(firebaseUser.providerData)
      ? firebaseUser.providerData.map(p => p && p.providerId).filter(Boolean)
      : [];
    const isPasswordProvider = isPendingMatch || (providerIds.length > 0 && providerIds.includes('password') && !providerIds.includes('google.com'));
    const fullName = (isPendingMatch ? pendingReg.fullName : '') || (firebaseUser.displayName || '').trim() || (isPasswordProvider ? (email ? email.split('@')[0] : 'Học sinh') : 'Người dùng Google');
    // Không gửi họ tên học sinh tới dịch vụ bên thứ ba (ui-avatars.com) — sinh ảnh SVG cục bộ
    const avatar = firebaseUser.photoURL || getAvatarDataUrl(fullName || 'HS');
    const uid = firebaseUser.uid || ('firebase_' + Date.now());

    const profile = this.loginOrRegisterWithGoogleInfo({
      email,
      fullName,
      picture: avatar,
      sub: uid,
      provider: isPasswordProvider ? 'password' : 'google',
      extraProfile: isPendingMatch ? pendingReg : null
    });
    this.syncRoleFromServer(firebaseUser.uid);

    const modalLogin = document.getElementById('modal-login');
    if (modalLogin) {
      modalLogin.classList.add('hidden');
      modalLogin.style.setProperty('display', 'none', 'important');
    }

    if (this.isProfileComplete()) {
      document.documentElement.classList.add('is-authenticated');
      document.documentElement.classList.remove('has-incomplete-profile');
      if (typeof window.closeLoginModal === 'function') {
        window.closeLoginModal();
      }
      const profileModal = document.getElementById('modal-required-profile');
      if (profileModal && !this.isEditingProfile) {
        profileModal.classList.add('hidden');
        profileModal.style.removeProperty('display');
      }
      const gatekeeperOverlay = document.getElementById('auth-gatekeeper-overlay');
      if (gatekeeperOverlay) {
        gatekeeperOverlay.classList.add('hidden');
      }
    } else {
      document.documentElement.classList.remove('is-authenticated');
      document.documentElement.classList.add('has-incomplete-profile');
      this.openRequiredProfileModal();

      // Đồng bộ ngầm hồ sơ của chính mình từ /accounts/$uid (Rules cho phép học sinh đọc node của chính mình)
      const syncPromise = (CloudSync && typeof CloudSync.syncOwnAccount === 'function')
        ? CloudSync.syncOwnAccount(firebaseUser.uid)
        : (CloudSync && typeof CloudSync.syncAccounts === 'function' ? CloudSync.syncAccounts().then(() => null) : Promise.resolve(null));

      syncPromise.then((ownRemote) => {
        const syncedAccounts = Storage.getAccountsList();
        const remoteFound = ownRemote || syncedAccounts.find(a =>
          (firebaseUser.uid && (a.firebaseUid === firebaseUser.uid || a.uid === firebaseUser.uid)) ||
          (email && a.email && a.email.toLowerCase() === email)
        );
        if (remoteFound && ((remoteFound.school && remoteFound.className) || remoteFound.profileCompleted || remoteFound.firstLoginDone)) {
          this.currentUser = {
            ...this.currentUser,
            fullName: remoteFound.fullName || this.currentUser.fullName,
            grade: remoteFound.grade || this.currentUser.grade || '12',
            school: remoteFound.school || this.currentUser.school || '',
            className: remoteFound.className || this.currentUser.className || '',
            profileCompleted: true,
            firstLoginDone: true,
            profileUpdatedAt: remoteFound.profileUpdatedAt || new Date().toISOString()
          };
          localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(this.currentUser));
          this.closeRequiredProfileModal();
          this.notifyAuthChange();
          if (window.AppInstance) {
            if (typeof window.AppInstance.renderHome === 'function') window.AppInstance.renderHome();
            if (typeof window.AppInstance.enforceAuthentication === 'function') window.AppInstance.enforceAuthentication();
          }
        }
      }).catch(() => {});
    }

    // Đẩy bù điểm & đồng bộ tiến trình khi đã có phiên Firebase hợp lệ
    if (CloudSync) {
      Promise.all([
        typeof CloudSync.syncHistory === 'function' ? CloudSync.syncHistory() : Promise.resolve(),
        typeof CloudSync.syncUserProgress === 'function' ? CloudSync.syncUserProgress(null, this.currentUser) : Promise.resolve()
      ]).catch(() => {});
    }

    if (window.AppInstance) {
      if (typeof window.AppInstance.renderHome === 'function') {
        window.AppInstance.renderHome();
      }
      if (typeof window.AppInstance.enforceAuthentication === 'function') {
        window.AppInstance.enforceAuthentication();
      }
    }
    return profile;
  },
};
