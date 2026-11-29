/**
 * js/auth/ui-state.js — phần `AuthUiState` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */
import { showToast } from '../ui/toast.js?v=20261130_318';

export const AuthUiState = {
  currentUser: null,
  firebaseAuth: null,
  isFirebaseInitialized: false,
  onAuthChangeCallbacks: [],
  isSigningIn: false,
  isSubmitting: false,
  isEditingProfile: false,
  authWatchdogTimer: null,
  _toastTimer: null,

  showToast(msg, type = 'error') {
    showToast(msg, type);
  },

  setAuthButtonsLoading(isLoading, actionType = 'auth') {
    this.isSubmitting = isLoading;
    if (actionType === 'google') {
      this.isSigningIn = isLoading;
    }
    if (typeof document === 'undefined') return;

    const selectors = [
      '#btn-firebase-google-signin',
      '#btn-firebase-google-signup',
      '[data-trigger-google-firebase]',
      '#form-login-direct button[type="submit"]',
      '#form-register-account button[type="submit"]',
      '#auth-btn-login'
    ];
    const buttons = document.querySelectorAll(selectors.join(', '));

    buttons.forEach(btn => {
      if (isLoading) {
        btn.disabled = true;
        btn.classList.add('opacity-75', 'cursor-not-allowed');
        if (!btn.dataset.prevHtml) {
          btn.dataset.prevHtml = btn.innerHTML;
        }

        if (actionType === 'google' && (btn.id.includes('google') || btn.hasAttribute('data-trigger-google-firebase'))) {
          btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-2"></i> Đang mở xác thực Google...';
        } else if (actionType === 'login' && btn.closest('#form-login-direct')) {
          btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang đăng nhập...';
        } else if (actionType === 'register' && btn.closest('#form-register-account')) {
          btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang đăng ký...';
        }
      } else {
        btn.disabled = false;
        btn.classList.remove('opacity-75', 'cursor-not-allowed');
        if (btn.dataset.prevHtml) {
          btn.innerHTML = btn.dataset.prevHtml;
          delete btn.dataset.prevHtml;
        }
      }
    });

    if (!isLoading) {
      if (this.authWatchdogTimer) {
        clearTimeout(this.authWatchdogTimer);
        this.authWatchdogTimer = null;
      }
    }
  },

  setupAuthGuards() {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;

    // 1. Guard form login
    const formLogin = document.getElementById('form-login-direct');
    if (formLogin) {
      if (!formLogin.dataset) formLogin.dataset = {};
      if (!formLogin.dataset.authGuarded) {
        formLogin.dataset.authGuarded = 'true';
        formLogin.addEventListener('submit', (e) => {
          if (this.isSubmitting) {
            e.preventDefault();
            e.stopImmediatePropagation();
            this.showToast('Đang xử lý đăng nhập, vui lòng chờ trong giây lát...', 'warning');
            return;
          }
          const idInput = document.getElementById('login-input-identity');
          if (idInput) idInput.value = idInput.value.trim();
        }, true);
      }
    }

    // 2. Guard form register
    const formRegister = document.getElementById('form-register-account');
    if (formRegister) {
      if (!formRegister.dataset) formRegister.dataset = {};
      if (!formRegister.dataset.authGuarded) {
        formRegister.dataset.authGuarded = 'true';
        formRegister.addEventListener('submit', (e) => {
          if (this.isSubmitting) {
            e.preventDefault();
            e.stopImmediatePropagation();
            this.showToast('Đang xử lý đăng ký, vui lòng chờ trong giây lát...', 'warning');
            return;
          }
          const nameInput = document.getElementById('reg-input-fullname');
          if (nameInput) nameInput.value = nameInput.value.trim().replace(/\s+/g, ' ');
          const emailInput = document.getElementById('reg-input-email');
          if (emailInput) emailInput.value = emailInput.value.trim();
        }, true);
      }
    }

    // 3. Guard Google Auth buttons
    const googleBtns = document.querySelectorAll('#btn-firebase-google-signin, #btn-firebase-google-signup, [data-trigger-google-firebase]');
    googleBtns.forEach(btn => {
      if (!btn) return;
      if (!btn.dataset) btn.dataset = {};
      if (!btn.dataset.authGuarded) {
        btn.dataset.authGuarded = 'true';
        btn.addEventListener('click', (e) => {
          if (this.isSubmitting || this.isSigningIn) {
            e.preventDefault();
            e.stopImmediatePropagation();
            this.showToast('Đang mở xác thực Google, vui lòng chờ...', 'warning');
            return;
          }
        }, true);
      }
    });
  },
};
