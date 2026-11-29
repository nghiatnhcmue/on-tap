/**
 * js/app/auth-ui.js — nhóm phương thức `AppAuthUi` của class App (mixin vào App.prototype tại js/app.js).
 */
import { Storage } from '../storage.js?v=20261129_316';
import { getAvatarDataUrl, resolveAvatarSrc } from '../avatars.js?v=20261129_316';
import { Auth } from '../auth.js?v=20261129_316';
import { escapeHtml } from '../utils.js?v=20261129_316';
import { CloudSync } from '../cloud-sync.js?v=20261129_316';
import { roleOf } from '../core/roles.js?v=20261129_316';
import { alertDialog, confirmDialog, promptDialog } from '../ui/dialog.js?v=20261129_316';
import { getLiveVideo } from './lazy-modules.js?v=20261129_316';

export const AppAuthUi = {
  initAuthUI() {
    // Lắng nghe thay đổi trạng thái user
    Auth.onAuthChange((user) => {
      const loginBtn = document.getElementById('auth-btn-login');
      const profileMenu = document.getElementById('auth-profile-menu');
      const userNameEl = document.getElementById('auth-user-name');
      const userBadgeEl = document.getElementById('auth-user-badge');
      const userAvatarEl = document.getElementById('auth-user-avatar');
      const dropdownRoleBadge = document.getElementById('dropdown-user-role-badge');
      const dropdownEmail = document.getElementById('dropdown-user-email');

      if (user) {
        if (loginBtn) loginBtn.classList.add('hidden');
        if (profileMenu) profileMenu.classList.remove('hidden');
        if (userNameEl) userNameEl.textContent = user.fullName || 'Người dùng';

        let roleName = 'Học sinh';
        let roleBadgeColor = 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300';
        if (user.role === 'admin') {
          roleName = 'Quản trị viên (Admin)';
          roleBadgeColor = 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300 font-bold';
        } else if (user.role === 'teacher') {
          roleName = 'Giáo viên (GV)';
          roleBadgeColor = 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 font-bold';
        } else if (user.className) {
          roleName = `Lớp ${user.className}`;
        }

        if (userBadgeEl) {
          userBadgeEl.textContent = roleName;
          if (user.role === 'admin') userBadgeEl.className = 'text-[10px] text-rose-600 dark:text-rose-400 font-bold block';
          else if (user.role === 'teacher') userBadgeEl.className = 'text-[10px] text-purple-600 dark:text-purple-400 font-bold block';
          else userBadgeEl.className = 'text-[10px] text-blue-600 dark:text-blue-400 font-semibold block';
        }

        if (dropdownRoleBadge) {
          dropdownRoleBadge.textContent = Auth.getRoleLabel();
          dropdownRoleBadge.className = `px-2 py-0.5 rounded text-[10px] ${roleBadgeColor}`;
        }
        if (dropdownEmail) {
          dropdownEmail.textContent = user.email || '';
        }
        if (userAvatarEl) userAvatarEl.src = resolveAvatarSrc(user.avatar, user.fullName, user.role);
      } else {
        if (loginBtn) loginBtn.classList.remove('hidden');
        if (profileMenu) profileMenu.classList.add('hidden');
      }

      this.updateRolePermissionsUI(user);
      this.enforceAuthentication();
    });

    // Mở modal đăng nhập
    document.querySelectorAll('[data-open-login-modal]').forEach(btn => {
      btn.addEventListener('click', () => {
        const modal = document.getElementById('modal-login');
        if (modal) {
          modal.classList.remove('hidden');
          modal.style.display = 'flex';
        }
        this.renderSavedAccountsInLoginModal();
        Auth.initGoogleIdentity();
      });
    });

    // Chuyển tab giữa Đăng Nhập & Đăng Ký trong modal
    const tabLoginBtn = document.getElementById('tab-btn-auth-login');
    const tabRegBtn = document.getElementById('tab-btn-auth-register');
    const panelLogin = document.getElementById('auth-panel-login');
    const panelRegister = document.getElementById('auth-panel-register');
    const btnSwitchToReg = document.getElementById('btn-switch-to-register');
    const btnSwitchToLogin = document.getElementById('btn-switch-to-login');

    const switchAuthTab = (tab) => {
      if (tab === 'register') {
        panelLogin?.classList.add('hidden');
        panelRegister?.classList.remove('hidden');
        tabLoginBtn?.classList.remove('bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm');
        tabLoginBtn?.classList.add('text-slate-500', 'dark:text-slate-400');
        tabRegBtn?.classList.add('bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm');
        tabRegBtn?.classList.remove('text-slate-500', 'dark:text-slate-400');
        Auth.initGoogleIdentity();
        Auth.setupSchoolClassSync({
          schoolSelectId: 'reg-input-school',
          customSchoolInputId: 'reg-input-school-custom',
          gradeSelectId: 'reg-input-grade',
          classSelectId: 'reg-input-class',
          customClassInputId: 'reg-input-class-custom',
          initialSchool: document.getElementById('reg-input-school')?.value || 'TT GDNN GDTX Chu Văn An',
          initialGrade: document.getElementById('reg-input-grade')?.value || '12',
          initialClass: document.getElementById('reg-input-class')?.value || '12A1'
        });
      } else {
        panelRegister?.classList.add('hidden');
        panelLogin?.classList.remove('hidden');
        tabRegBtn?.classList.remove('bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm');
        tabRegBtn?.classList.add('text-slate-500', 'dark:text-slate-400');
        tabLoginBtn?.classList.add('bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm');
        tabLoginBtn?.classList.remove('text-slate-500', 'dark:text-slate-400');
        this.renderSavedAccountsInLoginModal();
        Auth.initGoogleIdentity();
      }
    };

    tabLoginBtn?.addEventListener('click', () => switchAuthTab('login'));
    tabRegBtn?.addEventListener('click', () => switchAuthTab('register'));
    btnSwitchToReg?.addEventListener('click', () => switchAuthTab('register'));
    btnSwitchToLogin?.addEventListener('click', () => switchAuthTab('login'));

    // Chuyển quyền trong form Đăng Ký
    const regRoleSelect = document.getElementById('reg-input-role');
    const regSecretWrapper = document.getElementById('reg-secret-code-wrapper');
    if (regRoleSelect && regSecretWrapper) {
      regRoleSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === 'teacher' || val === 'admin') {
          regSecretWrapper.classList.remove('hidden');
        } else {
          regSecretWrapper.classList.add('hidden');
        }
      });
    }

    // Submit Form Đăng Ký Tài Khoản
    const formRegister = document.getElementById('form-register-account');
    if (formRegister) {
      formRegister.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fullName = document.getElementById('reg-input-fullname')?.value || '';
        const grade = document.getElementById('reg-input-grade')?.value || '12';
        const schoolSelectVal = document.getElementById('reg-input-school')?.value || '';
        const school = (schoolSelectVal === '__other__' ? document.getElementById('reg-input-school-custom')?.value?.trim() : schoolSelectVal) || '';
        const classSelectVal = document.getElementById('reg-input-class')?.value || '';
        const className = (classSelectVal === '__other__' ? document.getElementById('reg-input-class-custom')?.value?.trim() : classSelectVal) || '';
        const email = document.getElementById('reg-input-email')?.value || '';
        const password = document.getElementById('reg-input-password')?.value || '';
        const passwordConfirm = document.getElementById('reg-input-password-confirm')?.value || '';
        const role = document.getElementById('reg-input-role')?.value || 'student';
        const secretCode = document.getElementById('reg-input-secret')?.value || '';

        if (!school) {
          alertDialog('Vui lòng chọn hoặc nhập tên Trường của bạn!');
          return;
        }
        if (!className) {
          alertDialog('Vui lòng chọn hoặc nhập Lớp học của bạn!');
          return;
        }
        if (!email) {
          alertDialog('Vui lòng nhập Email của bạn để phân biệt và định danh tài khoản duy nhất!');
          document.getElementById('reg-input-email')?.focus();
          return;
        }
        if (!password || password.length < 6) {
          alertDialog('Mật khẩu cá nhân phải có tối thiểu 6 ký tự để bảo mật tài khoản!');
          document.getElementById('reg-input-password')?.focus();
          return;
        }
        if (password !== passwordConfirm) {
          alertDialog('Mật khẩu xác nhận không khớp! Vui lòng nhập lại.');
          document.getElementById('reg-input-password-confirm')?.focus();
          return;
        }

        const submitBtn = formRegister.querySelector('button[type="submit"]');
        const prevHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang đăng ký...';
        }

        const res = await Auth.registerUser({ fullName, grade, className, school, email, password, role, secretCode });

        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = prevHtml;
        }

        if (!res.success) {
          alertDialog(res.message);
          return;
        }

        alertDialog(`🎉 Chúc mừng bạn ${res.user.fullName} đã đăng ký tài khoản thành công!`);
        if (grade !== this.currentGrade) {
          await this.switchGrade(grade);
        }
        this.enforceAuthentication();
      });
    }

    // Đóng các modal (ngăn không cho đóng nếu chưa xác thực)
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => {
        const modalId = btn.getAttribute('data-close-modal');
        if (modalId === 'modal-login' && !Auth.isLoggedIn()) {
          alertDialog('Hệ thống yêu cầu Đăng ký hoặc Đăng nhập để truy cập trang web!');
          return;
        }
        if (modalId === 'modal-required-profile') {
          if (!Auth.isProfileComplete()) {
            alertDialog('Bạn bắt buộc phải điền đầy đủ Họ và tên, Lớp, Trường để tiếp tục!');
            return;
          }
          Auth.closeRequiredProfileModal();
          return;
        }
        document.getElementById(modalId)?.classList.add('hidden');
      });
    });

    // Ngăn chặn tắt modal khi click ra backdrop nếu chưa đăng nhập
    const modalLoginEl = document.getElementById('modal-login');
    if (modalLoginEl) {
      modalLoginEl.addEventListener('click', (e) => {
        if (e.target === modalLoginEl && !Auth.isLoggedIn()) {
          e.stopPropagation();
        }
      });
    }
    const modalProfileEl = document.getElementById('modal-required-profile');
    if (modalProfileEl) {
      modalProfileEl.addEventListener('click', (e) => {
        if (e.target === modalProfileEl && !Auth.isProfileComplete()) {
          e.stopPropagation();
        }
      });
    }

    // Nút mở modal nâng cấp vai trò
    const btnOpenUpgrade = document.getElementById('btn-open-upgrade-role');
    const modalUpgrade = document.getElementById('modal-upgrade-role');
    const formUpgrade = document.getElementById('form-upgrade-role');
    const formActivateCode = document.getElementById('form-activate-role-code');
    const inputRoleCode = document.getElementById('input-role-activation-code');
    const tabBtnCode = document.getElementById('tab-btn-upgrade-code');
    const tabBtnRequest = document.getElementById('tab-btn-upgrade-request');
    const btnToggleCode = document.getElementById('btn-toggle-role-code');

    if (btnToggleCode && inputRoleCode) {
      btnToggleCode.addEventListener('click', () => {
        const isPass = inputRoleCode.type === 'password';
        inputRoleCode.type = isPass ? 'text' : 'password';
        btnToggleCode.innerHTML = isPass ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>';
      });
    }

    if (tabBtnCode && tabBtnRequest && formActivateCode && formUpgrade) {
      tabBtnCode.addEventListener('click', () => {
        tabBtnCode.className = 'pb-2.5 border-b-2 border-blue-600 text-blue-600 dark:text-blue-400 px-3 flex items-center gap-1.5 transition';
        tabBtnRequest.className = 'pb-2.5 border-b-2 border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 px-3 flex items-center gap-1.5 transition';
        formActivateCode.classList.remove('hidden');
        formUpgrade.classList.add('hidden');
      });

      tabBtnRequest.addEventListener('click', () => {
        tabBtnRequest.className = 'pb-2.5 border-b-2 border-blue-600 text-blue-600 dark:text-blue-400 px-3 flex items-center gap-1.5 transition';
        tabBtnCode.className = 'pb-2.5 border-b-2 border-transparent text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 px-3 flex items-center gap-1.5 transition';
        formUpgrade.classList.remove('hidden');
        formActivateCode.classList.add('hidden');
      });
    }

    if (btnOpenUpgrade) {
      btnOpenUpgrade.addEventListener('click', () => {
        if (!Auth.isLoggedIn()) {
          alertDialog('Vui lòng đăng nhập trước khi kích hoạt vai trò!');
          document.getElementById('modal-login')?.classList.remove('hidden');
          return;
        }
        modalUpgrade?.classList.remove('hidden');
        if (inputRoleCode) inputRoleCode.value = '';
      });
    }

    // Xử lý nộp mã kích hoạt vai trò qua Worker API
    if (formActivateCode) {
      formActivateCode.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = inputRoleCode?.value?.trim() || '';
        if (!code) {
          alertDialog('Vui lòng nhập mã kích hoạt vai trò!');
          return;
        }

        const submitBtn = formActivateCode.querySelector('button[type="submit"]');
        const prevHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang kiểm tra mã...';
        }

        const res = await Auth.activateRoleWithCode(code);

        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = prevHtml;
        }

        alertDialog(res.message);
        if (res.success) {
          modalUpgrade?.classList.add('hidden');
          if (inputRoleCode) inputRoleCode.value = '';
          this.updateRolePermissionsUI(Auth.currentUser);
        }
      });
    }

    if (formUpgrade) {
      formUpgrade.addEventListener('submit', async (e) => {
        e.preventDefault();
        const requestedRole = document.getElementById('input-upgrade-requested-role')?.value || 'teacher';
        const school = document.getElementById('input-upgrade-school')?.value || '';
        const reason = document.getElementById('input-upgrade-reason')?.value || '';

        const submitBtn = formUpgrade.querySelector('button[type="submit"]');
        const prevHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang gửi yêu cầu...';
        }

        const res = await Auth.requestRoleUpgrade({ requestedRole, school, reason });

        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = prevHtml;
        }

        alertDialog(res.message);
        if (res.success) {
          modalUpgrade?.classList.add('hidden');
        }
      });
    }

    // Toggle dropdown profile menu
    const profilePillBtn = document.getElementById('btn-user-profile-pill');
    const profileDropdown = document.getElementById('user-profile-dropdown');
    if (profilePillBtn && profileDropdown) {
      profilePillBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        profileDropdown.classList.toggle('hidden');
      });
      document.addEventListener('click', () => {
        profileDropdown.classList.add('hidden');
      });
    }

    // Menu Nghiệp vụ Giáo viên: Hỗ trợ cả Rê chuột mượt (có trễ 280ms chống mất menu) lẫn Bấm Click ghim mở
    const teacherWrap = document.getElementById('teacher-nav-dropdown-wrap');
    const teacherBtn = document.getElementById('btn-teacher-nav-dropdown');
    const teacherMenu = document.getElementById('teacher-nav-dropdown-menu');
    const teacherChevron = document.getElementById('icon-teacher-nav-chevron');
    if (teacherWrap && teacherBtn && teacherMenu) {
      let closeTimer = null;
      let isPinnedByClick = false;

      const openTeacherMenu = () => {
        if (closeTimer) {
          clearTimeout(closeTimer);
          closeTimer = null;
        }
        teacherMenu.classList.remove('hidden');
        teacherBtn.setAttribute('aria-expanded', 'true');
        if (teacherChevron) teacherChevron.classList.add('rotate-180');
      };

      const closeTeacherMenu = (force = false) => {
        if (isPinnedByClick && !force) return;
        if (closeTimer) clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
          teacherMenu.classList.add('hidden');
          teacherBtn.setAttribute('aria-expanded', 'false');
          if (teacherChevron) teacherChevron.classList.remove('rotate-180');
          isPinnedByClick = false;
        }, force ? 0 : 280);
      };

      teacherWrap.addEventListener('mouseenter', openTeacherMenu);
      teacherWrap.addEventListener('mouseleave', () => closeTeacherMenu(false));

      teacherBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!teacherMenu.classList.contains('hidden') && isPinnedByClick) {
          isPinnedByClick = false;
          closeTeacherMenu(true);
        } else {
          isPinnedByClick = true;
          openTeacherMenu();
        }
      });

      teacherMenu.querySelectorAll('[data-tab-target]').forEach(item => {
        item.addEventListener('click', () => {
          isPinnedByClick = false;
          closeTeacherMenu(true);
        });
      });

      document.addEventListener('click', (e) => {
        if (!teacherWrap.contains(e.target)) {
          isPinnedByClick = false;
          closeTeacherMenu(true);
        }
      });
    }

    // Nút Đăng xuất
    const logoutBtn = document.getElementById('btn-auth-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        if (await confirmDialog('Bạn có chắc chắn muốn đăng xuất tài khoản?')) {
          Auth.logout();
          this.switchTab('home');
        }
      });
    }

    // Nút Sửa hồ sơ học sinh
    const editProfileBtn = document.getElementById('btn-edit-profile');
    if (editProfileBtn) {
      editProfileBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        document.getElementById('user-profile-dropdown')?.classList.add('hidden');
        Auth.openRequiredProfileModal();
      });
    }

    // Form lưu thông tin bắt buộc: Họ và tên, Lớp, Trường
    const formProfile = document.getElementById('form-required-profile');
    if (formProfile) {
      formProfile.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fullName = document.getElementById('profile-input-fullname')?.value || '';
        const grade = document.getElementById('profile-input-grade')?.value || '12';
        const schoolSelectVal = document.getElementById('profile-input-school')?.value || '';
        const school = (schoolSelectVal === '__other__' ? document.getElementById('profile-input-school-custom')?.value?.trim() : schoolSelectVal) || '';
        const classSelectVal = document.getElementById('profile-input-class')?.value || '';
        const className = (classSelectVal === '__other__' ? document.getElementById('profile-input-class-custom')?.value?.trim() : classSelectVal) || '';

        if (!fullName.trim()) {
          alertDialog('Vui lòng nhập Họ và tên của bạn!');
          return;
        }
        if (!school) {
          alertDialog('Vui lòng chọn hoặc nhập tên Trường của bạn!');
          return;
        }
        if (!className) {
          alertDialog('Vui lòng chọn hoặc nhập Lớp của bạn!');
          return;
        }

        Auth.updateProfile({ fullName, grade, className, school });
        Auth.closeRequiredProfileModal();

        if (grade && grade !== this.currentGrade) {
          await this.switchGrade(grade);
        }
        this.renderHome();
        if (this.currentTab === 'exam-setup') {
          this.renderExamSetup();
        }
        alertDialog(`✅ Đã cập nhật thông tin học sinh thành công!\n• Họ tên: ${fullName.trim()}\n• Trường: ${school}\n• Khối ${grade} - Lớp: ${className}`);
        this.enforceAuthentication();
      });
    }

    // Modal cấu hình Google Client ID cho giáo viên
    const btnOpenGoogleConfig = document.getElementById('btn-open-google-config');
    const modalGoogleConfig = document.getElementById('modal-google-config');
    const inputClientId = document.getElementById('input-google-client-id');
    const btnSaveClientId = document.getElementById('btn-save-client-id');

    if (btnOpenGoogleConfig) {
      btnOpenGoogleConfig.addEventListener('click', () => {
        if (inputClientId) inputClientId.value = Auth.getGoogleClientId();
        modalGoogleConfig?.classList.remove('hidden');
      });
    }

    if (btnSaveClientId && inputClientId) {
      btnSaveClientId.addEventListener('click', () => {
        Auth.setGoogleClientId(inputClientId.value);
        modalGoogleConfig?.classList.add('hidden');
        alertDialog('Đã lưu Google Client ID thành công!');
      });
    }

    // Form đăng nhập / đăng ký nhanh bằng Google (Gmail)
    const formGoogleQuick = document.getElementById('form-google-quick-signin');
    const modalGoogleQuick = document.getElementById('modal-google-quick-prompt');
    const btnQuickOpenOAuthCfg = document.getElementById('btn-google-quick-open-oauth-cfg');

    if (formGoogleQuick) {
      formGoogleQuick.addEventListener('submit', (e) => {
        e.preventDefault();
        const email = document.getElementById('google-quick-email')?.value || '';
        const fullName = document.getElementById('google-quick-name')?.value || '';
        if (!email.trim()) {
          alertDialog('Vui lòng nhập địa chỉ Email Google của bạn!');
          return;
        }
        modalGoogleQuick?.classList.add('hidden');
        Auth.loginOrRegisterWithGoogleInfo({ email, fullName });
        this.enforceAuthentication();
      });
    }

    if (btnQuickOpenOAuthCfg) {
      btnQuickOpenOAuthCfg.addEventListener('click', () => {
        modalGoogleQuick?.classList.add('hidden');
        if (inputClientId) inputClientId.value = Auth.getGoogleClientId();
        modalGoogleConfig?.classList.remove('hidden');
      });
    }

    // Form đăng nhập bảo mật bằng Email / Tên tài khoản + Mật khẩu
    const formLoginDirect = document.getElementById('form-login-direct');
    if (formLoginDirect) {
      formLoginDirect.addEventListener('submit', async (e) => {
        e.preventDefault();
        const identity = document.getElementById('login-input-identity')?.value?.trim();
        const password = document.getElementById('login-input-password')?.value?.trim();
        if (!identity) {
          alertDialog('Vui lòng nhập Email hoặc Tên tài khoản của bạn!');
          document.getElementById('login-input-identity')?.focus();
          return;
        }
        if (!password) {
          alertDialog('Vui lòng nhập Mật khẩu cá nhân để xác thực!');
          document.getElementById('login-input-password')?.focus();
          return;
        }
        const submitBtn = formLoginDirect.querySelector('button[type="submit"]');
        const prevBtnHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang xác thực...';
        }
        const res = await Auth.loginWithCredentialsAsync(identity, password);
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = prevBtnHtml;
        }
        if (res.success) {
          this.renderHome();
          this.enforceAuthentication();
        } else {
          if (res.code === 'NOT_FOUND') {
            const wantReg = await confirmDialog(`${res.message || 'Tài khoản chưa tồn tại!'}\n\n👉 Bấm OK để chuyển sang tab "Đăng Ký Mới" tạo tài khoản.`);
            if (wantReg) {
              const tabRegBtn = document.getElementById('tab-btn-auth-register');
              if (tabRegBtn) tabRegBtn.click();
              const regEmail = document.getElementById('reg-input-email');
              if (regEmail && identity) {
                regEmail.value = identity;
              }
              const regName = document.getElementById('reg-input-fullname');
              if (regName && identity && !identity.includes('@')) {
                regName.value = identity;
              }
              document.getElementById('reg-input-fullname')?.focus();
            }
          } else {
            alertDialog(res.message || 'Email/Tài khoản hoặc mật khẩu không chính xác!');
          }
        }
      });
    }

    // Nút bật/tắt xem mật khẩu trên form đăng nhập & đăng ký
    // Nút Quên mật khẩu
    const btnForgot = document.getElementById('btn-forgot-password');
    if (btnForgot) {
      btnForgot.addEventListener('click', async () => {
        const currentEmail = document.getElementById('login-input-identity')?.value?.trim() || '';
        const email = await promptDialog('Vui lòng nhập địa chỉ Email của bạn để nhận liên kết khôi phục mật khẩu:', currentEmail);
        if (email === null) return;
        if (!email.trim() || !email.includes('@')) {
          alertDialog('Vui lòng nhập đúng định dạng email (ví dụ: hocsinh@gmail.com)!');
          return;
        }
        const res = await Auth.sendPasswordReset(email.trim());
        alertDialog(res.message);
      });
    }

    const btnToggleLoginPwd = document.getElementById('btn-toggle-login-pwd');
    if (btnToggleLoginPwd) {
      btnToggleLoginPwd.onclick = () => {
        const inp = document.getElementById('login-input-password');
        if (inp) {
          inp.type = inp.type === 'password' ? 'text' : 'password';
          btnToggleLoginPwd.innerHTML = inp.type === 'password' ? '<i class="fa-solid fa-eye"></i>' : '<i class="fa-solid fa-eye-slash"></i>';
        }
      };
    }
    const btnToggleRegPwd = document.getElementById('btn-toggle-reg-pwd');
    if (btnToggleRegPwd) {
      btnToggleRegPwd.onclick = () => {
        const inp = document.getElementById('reg-input-password');
        if (inp) {
          inp.type = inp.type === 'password' ? 'text' : 'password';
          btnToggleRegPwd.innerHTML = inp.type === 'password' ? '<i class="fa-solid fa-eye"></i>' : '<i class="fa-solid fa-eye-slash"></i>';
        }
      };
    }

    // Nút hủy/đổi tài khoản khác trên modal hoàn tất hồ sơ
    const btnCancelProfile = document.getElementById('btn-cancel-profile-logout');
    if (btnCancelProfile) {
      btnCancelProfile.addEventListener('click', () => {
        Auth.closeRequiredProfileModal();
        Auth.logout();
        this.enforceAuthentication();
      });
    }
  },

  // --- BẮT BUỘC ĐĂNG KÝ / ĐĂNG NHẬP TRƯỚC KHI VÀO TRANG ---
  enforceAuthentication() {
    const mainEl = document.getElementById('app-main');
    const headerEl = document.getElementById('app-header');
    const mobileBarEl = document.getElementById('mobile-bottom-nav');
    const loginModal = document.getElementById('modal-login');
    const closeBtn = document.getElementById('btn-close-login-modal');
    const gatekeeperOverlay = document.getElementById('auth-gatekeeper-overlay');
    const desktopNav = document.getElementById('desktop-nav');
    const authBtnLogin = document.getElementById('auth-btn-login');

    if (!Auth.isLoggedIn()) {
      document.documentElement.classList.remove('is-authenticated');
      document.documentElement.classList.remove('has-incomplete-profile');
      // Chưa đăng nhập -> KHÔNG khóa header để nút Đăng nhập trên navbar luôn bấm được!
      if (headerEl) headerEl.classList.remove('pointer-events-none');
      if (authBtnLogin) authBtnLogin.classList.remove('hidden');

      // Vô hiệu hóa thanh điều hướng tab trang
      if (desktopNav) {
        desktopNav.querySelectorAll('button').forEach(b => {
          b.classList.add('pointer-events-none', 'opacity-40');
        });
      }
      if (mobileBarEl) mobileBarEl.classList.add('hidden');
      if (closeBtn) closeBtn.classList.add('hidden');

      // Khóa vùng nội dung chính
      if (mainEl) mainEl.classList.add('pointer-events-none', 'select-none', 'filter', 'blur-sm');

      // Hiển thị modal đăng nhập và thanh nhắc nhở
      if (loginModal) {
        loginModal.classList.remove('hidden');
        loginModal.style.setProperty('display', 'flex', 'important');
        this.renderSavedAccountsInLoginModal();
        Auth.initGoogleIdentity();
      }
      if (gatekeeperOverlay) gatekeeperOverlay.classList.remove('hidden');
    } else if (!Auth.isProfileComplete()) {
      document.documentElement.classList.remove('is-authenticated');
      document.documentElement.classList.add('has-incomplete-profile');
      // Đã đăng nhập nhưng chưa hoàn tất Họ tên, Lớp, Trường
      if (headerEl) headerEl.classList.remove('pointer-events-none');
      if (desktopNav) {
        desktopNav.querySelectorAll('button').forEach(b => {
          b.classList.add('pointer-events-none', 'opacity-40');
        });
      }
      if (mainEl) mainEl.classList.add('pointer-events-none', 'select-none', 'filter', 'blur-sm');
      if (mobileBarEl) mobileBarEl.classList.add('hidden');
      if (loginModal) {
        loginModal.classList.add('hidden');
        loginModal.style.setProperty('display', 'none', 'important');
      }
      if (gatekeeperOverlay) gatekeeperOverlay.classList.remove('hidden');
      Auth.openRequiredProfileModal();
    } else {
      document.documentElement.classList.add('is-authenticated');
      document.documentElement.classList.remove('has-incomplete-profile');
      // Đã đăng nhập và hoàn tất hồ sơ -> Mở khóa toàn bộ hệ thống
      if (mainEl) mainEl.classList.remove('pointer-events-none', 'select-none', 'filter', 'blur-sm');
      if (headerEl) headerEl.classList.remove('pointer-events-none');
      if (desktopNav) {
        desktopNav.querySelectorAll('button').forEach(b => {
          b.classList.remove('pointer-events-none', 'opacity-40');
        });
      }
      if (mobileBarEl) mobileBarEl.classList.remove('hidden');
      if (loginModal) {
        loginModal.classList.add('hidden');
        loginModal.style.setProperty('display', 'none', 'important');
      }
      if (closeBtn) closeBtn.classList.remove('hidden');
      if (gatekeeperOverlay) gatekeeperOverlay.classList.add('hidden');
      if (!Auth.isEditingProfile) {
        Auth.closeRequiredProfileModal();
      }

      // Nếu học sinh truy cập qua link phòng live video (?live_video=XYZ)
      if (this.pendingLiveVideoParam) {
        const liveCode = this.pendingLiveVideoParam;
        this.pendingLiveVideoParam = null;
        setTimeout(async () => {
          await this.switchTab('interactive-video');
          const lv = await getLiveVideo();
          if (lv && typeof lv.handleJoinRoomSubmit === 'function') {
            lv.handleJoinRoomSubmit(liveCode);
          }
        }, 300);
      }

      // Nếu học sinh truy cập qua link phòng thi trực tiếp (?room=XYZ), tự động kéo phòng từ Cloud và mở màn hình vào phòng thi
      if (this.pendingRoomParam) {
        const roomCode = this.pendingRoomParam;
        this.pendingRoomParam = null;
        CloudSync.fetchRoomFromCloud(roomCode).finally(() => {
          this.switchTab('exam-setup');
          setTimeout(() => {
            const input = document.getElementById('input-enter-room-id');
            if (input) {
              input.value = roomCode;
              document.getElementById('input-enter-room-pwd')?.focus();
            }
          }, 150);
        });
      }
    }
  },

  renderSavedAccountsInLoginModal() {
    const section = document.getElementById('saved-accounts-section');
    const listEl = document.getElementById('saved-accounts-list');
    if (!section || !listEl) return;

    const rawAccounts = Storage.getAccountsList();
    if (rawAccounts.length === 0) {
      section.classList.add('hidden');
      return;
    }

    // Sắp xếp ưu tiên tài khoản Admin và Giáo viên lên đầu danh sách
    const accounts = [...rawAccounts].sort((a, b) => {
      const rank = { admin: 3, teacher: 2, student: 1 };
      const scoreA = rank[roleOf(a)];
      const scoreB = rank[roleOf(b)];
      return scoreB - scoreA;
    });

    section.classList.remove('hidden');
    listEl.innerHTML = accounts.slice(0, 15).map(acc => {
      const avatar = resolveAvatarSrc(acc.avatar, acc.fullName || 'HS', acc.role);
      let roleLabel = 'Học sinh';
      let roleBg = 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300';
      if (roleOf(acc) === 'admin') {
        roleLabel = 'Admin';
        roleBg = 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300';
      } else if (acc.role === 'teacher') {
        roleLabel = 'Giáo viên';
        roleBg = 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300';
      }

      const idAttr = acc.uid ? `data-login-uid="${escapeHtml(acc.uid)}"` : `data-login-email="${escapeHtml(acc.email)}"`;

      return `
        <button type="button" ${idAttr} class="w-full p-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500 bg-white dark:bg-slate-800 text-left flex items-center justify-between gap-3 transition shadow-sm hover:scale-[1.01]">
          <div class="flex items-center gap-2.5 min-w-0">
            <img src="${escapeHtml(avatar)}" alt="avatar" class="w-8 h-8 rounded-xl object-cover shrink-0" />
            <div class="min-w-0">
              <span class="block text-xs font-bold text-slate-800 dark:text-white truncate">${escapeHtml(acc.fullName)}</span>
              <span class="block text-[10px] text-slate-400 truncate">${escapeHtml(acc.className ? `Lớp ${acc.className}` : '')} ${escapeHtml(acc.school ? `• ${acc.school}` : '')}</span>
            </div>
          </div>
          <div class="shrink-0 flex items-center gap-1.5">
            <span class="text-[9px] font-bold px-2 py-0.5 rounded ${roleBg}">${roleLabel}</span>
            <i class="fa-solid fa-chevron-right text-[10px] text-slate-400"></i>
          </div>
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('[data-login-uid], [data-login-email]').forEach(btn => {
      btn.onclick = () => {
        const uid = btn.getAttribute('data-login-uid');
        const email = btn.getAttribute('data-login-email');
        const identity = Auth.getSavedAccountIdentity(uid || email);
        const identityInput = document.getElementById('login-input-identity');
        const passwordInput = document.getElementById('login-input-password');
        if (identity && identityInput) {
          identityInput.value = identity;
          if (passwordInput) {
            passwordInput.value = '';
            passwordInput.focus();
          }
        }
      };
    });
  },

  updateRolePermissionsUI(user) {
    const isTeacher = Auth.isTeacher();
    const isAdmin = Auth.isAdmin();
    const isStudent = Auth.isStudent();

    // Ẩn/hiển thị các tab & nút theo quyền yêu cầu triệt để (ngăn chặn mọi class responsive như xl:flex override display)
    document.querySelectorAll('[data-role-req="teacher"]').forEach(el => {
      if (isTeacher) {
        el.classList.remove('hidden');
        el.style.removeProperty('display');
      } else {
        el.classList.add('hidden');
        el.style.setProperty('display', 'none', 'important');
      }
    });

    document.querySelectorAll('[data-role-req="admin"]').forEach(el => {
      if (isAdmin) {
        el.classList.remove('hidden');
        el.style.removeProperty('display');
      } else {
        el.classList.add('hidden');
        el.style.setProperty('display', 'none', 'important');
      }
    });

    document.querySelectorAll('[data-role-req="student"]').forEach(el => {
      if (isStudent) {
        el.classList.remove('hidden');
        el.style.removeProperty('display');
      } else {
        el.classList.add('hidden');
        el.style.setProperty('display', 'none', 'important');
      }
    });

    // Cập nhật nhãn vai trò tại Hub Giáo viên trên Home (nếu có)
    const hubRoleLabel = document.getElementById('home-teacher-role-label');
    if (hubRoleLabel) {
      hubRoleLabel.textContent = Auth.getRoleLabel();
    }

    // Tự động làm mới và cập nhật giao diện Đấu trường nếu view đang mở
    if (typeof window !== 'undefined' && window.Arena && typeof window.Arena.renderMainView === 'function') {
      const arenaView = document.getElementById('view-arena');
      if (arenaView && !arenaView.classList.contains('hidden')) {
        window.Arena.renderMainView();
      }
    }
  },
};
