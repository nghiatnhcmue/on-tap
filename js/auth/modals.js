/**
 * js/auth/modals.js — phần `AuthModals` của Auth (ghép tại js/auth.js).
 * Phương thức dùng `this` = Auth, gọi chéo được sang các phần khác.
 */

export const AuthModals = {
  openRequiredProfileModal() {
    const modal = document.getElementById('modal-required-profile');
    if (!modal) return;

    this.isEditingProfile = true;
    const isComplete = this.isProfileComplete();

    // Ẩn nút Đóng (X) và nút Đóng phụ nếu học sinh đăng nhập lần đầu chưa chọn Trường & Lớp
    const closeTopBtn = document.getElementById('btn-close-profile-modal');
    const closeBottomBtn = document.getElementById('btn-cancel-profile-close');
    if (closeTopBtn) closeTopBtn.classList.toggle('hidden', !isComplete);
    if (closeBottomBtn) closeBottomBtn.classList.toggle('hidden', !isComplete);

    const titleEl = document.getElementById('profile-modal-title');
    const subtitleEl = document.getElementById('profile-modal-subtitle');
    const submitBtnEl = document.getElementById('btn-submit-required-profile');
    if (titleEl) {
      titleEl.textContent = isComplete
        ? 'Cập Nhật Hồ Sơ Học Sinh (Lớp & Trường)'
        : 'Chào Mừng Em! Vui Lòng Chọn Trường & Lớp Học';
    }
    if (subtitleEl) {
      subtitleEl.textContent = isComplete
        ? 'Đồng bộ chính xác Trường, Khối, Lớp để nhận đề kiểm tra và tính điểm'
        : 'Bước bắt buộc trong lần đăng nhập đầu tiên để nhận đúng bài tập và phòng thi của lớp em';
    }
    if (submitBtnEl) {
      submitBtnEl.innerHTML = isComplete
        ? '<i class="fa-solid fa-floppy-disk"></i> Lưu Cập Nhật Lớp & Trường'
        : '<i class="fa-solid fa-circle-check"></i> Xác Nhận Trường Lớp & Vào Học Ngay';
    }

    const emailEl = document.getElementById('profile-email-display');
    const nameInput = document.getElementById('profile-input-fullname');

    if (this.currentUser) {
      if (emailEl) emailEl.textContent = this.currentUser.email || this.currentUser.username || this.currentUser.uid || '-';
      if (nameInput) {
        const defaultPlaceholderNames = ['Người dùng Google', 'Học sinh Google', 'Người dùng TinHocHub', 'Người dùng'];
        nameInput.value = (this.currentUser.fullName && !defaultPlaceholderNames.includes(this.currentUser.fullName))
          ? this.currentUser.fullName
          : (isComplete ? (this.currentUser.fullName || '') : '');
      }
      this.setupSchoolClassSync({
        schoolSelectId: 'profile-input-school',
        customSchoolInputId: 'profile-input-school-custom',
        gradeSelectId: 'profile-input-grade',
        classSelectId: 'profile-input-class',
        customClassInputId: 'profile-input-class-custom',
        initialSchool: isComplete ? (this.currentUser.school || '') : '',
        initialGrade: this.currentUser.grade || '12',
        initialClass: isComplete ? (this.currentUser.className || '') : ''
      });
    }

    modal.classList.remove('hidden');
    modal.style.setProperty('display', 'flex', 'important');
  },

  closeRequiredProfileModal() {
    this.isEditingProfile = false;
    const modal = document.getElementById('modal-required-profile');
    if (modal) {
      modal.classList.add('hidden');
      modal.style.removeProperty('display');
    }
  },

  openLoginModal(tab = 'login') {
    this.setupAuthGuards();
    if (typeof window !== 'undefined' && typeof window.openLoginModal === 'function') {
      window.openLoginModal();
    } else {
      const modal = document.getElementById('modal-login');
      if (modal) {
        modal.classList.remove('hidden');
        modal.style.setProperty('display', 'flex', 'important');
      }
    }
    if (window.AppInstance && typeof window.AppInstance.switchAuthModalTab === 'function') {
      window.AppInstance.switchAuthModalTab(tab);
    }
    if (window.AppInstance && typeof window.AppInstance.renderSavedAccountsList === 'function') {
      window.AppInstance.renderSavedAccountsList();
    }
  },

  closeLoginModal() {
    if (typeof window !== 'undefined' && typeof window.closeLoginModal === 'function') {
      window.closeLoginModal();
    } else {
      const modal = document.getElementById('modal-login');
      if (modal) {
        modal.classList.add('hidden');
        modal.style.setProperty('display', 'none', 'important');
      }
    }
  },
};
