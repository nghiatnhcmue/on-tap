/**
 * TIN HỌC HUB - MASTER APP CONTROLLER
 * Hệ thống Ôn tập & Thi thử Tin học THPT - Chuẩn GDPT 2018
 */

import { Storage, CURRENT_BUILD } from './storage.js?v=20261226_349';
import { Practice } from './practice.js?v=20261226_349';
import { Exam } from './exam.js?v=20261226_349';
import { Search } from './search.js?v=20261226_349';
import { PrintManager } from './print.js?v=20261226_349';
import { Auth } from './auth.js?v=20261226_349';
import { Leaderboard } from './leaderboard.js?v=20261226_349';
import { QuestionsManager } from './questions-manager.js?v=20261226_349';
import { ExamRooms } from './exam-rooms.js?v=20261226_349';
import { Proctor } from './proctor.js?v=20261226_349';
import { Gradebook } from './gradebook.js?v=20261226_349';
import { CloudSync } from './cloud-sync.js?v=20261226_349';
import { fetchRawGrade, cleanGradeKey, loadManifest as loadManifestData } from './core/grade-data.js?v=20261226_349';
import { alertDialog, confirmDialog } from './ui/dialog.js?v=20261226_349';
import { getAdminManager, getInteractiveVideo, getLiveVideo, getArena, getRandomPicker } from './app/lazy-modules.js?v=20261226_349';
import { AppHome } from './app/home.js?v=20261226_349';
import { AppPracticeSetup } from './app/practice-setup.js?v=20261226_349';
import { AppStudy } from './app/study.js?v=20261226_349';
import { AppExamSetup } from './app/exam-setup.js?v=20261226_349';
import { AppLibrary } from './app/library.js?v=20261226_349';
import { AppAuthUi } from './app/auth-ui.js?v=20261226_349';
import { resolveUserGrade } from './core/emasi-exams.js?v=20261226_349';
import { VersionGuard, AUTO_RESUME_KEY } from './core/version-guard.js?v=20261226_349';

if (typeof window !== 'undefined') {
  window.CURRENT_BUILD = CURRENT_BUILD;
  window.Auth = Auth;
  window.Storage = Storage;
  window.Practice = Practice;
  window.Exam = Exam;
  window.Search = Search;
  window.PrintManager = PrintManager;
  window.Leaderboard = Leaderboard;
  window.QuestionsManager = QuestionsManager;
  window.Proctor = Proctor;
  window.ExamRooms = ExamRooms;
  window.Gradebook = Gradebook;
  window.CloudSync = CloudSync;
  window.VersionGuard = VersionGuard;
}

class App {
  constructor() {
    this.manifest = null;
    this.currentGrade = '12';
    this.gradeCache = {};
    this.currentTab = 'home';
    this.pendingRoomParam = null;
  }

  async init() {
    window.App = this;
    window.AppInstance = this;
    // Khởi động bộ kiểm tra phiên bản & bắt buộc tải lại bản mới nhất
    VersionGuard.start();
    // Đảm bảo dừng giám sát Proctor khi tải trang/khởi động
    Proctor.stop();
    this.initTheme();
    Auth.init();
    this.initAuthUI();
    this.bindGlobalEvents();

    // Khởi tạo Cloud Sync Engine chuyển đổi sang Web Động Đa Nền Tảng
    Storage.cloudSync = CloudSync;
    CloudSync.init();
    this.initCloudSyncUI();

    // Lắng nghe sự kiện đồng bộ Cloud toàn cục để tự động re-render các màn hình đang mở
    window.addEventListener('tinhoc-cloud-synced', () => {
      if (this.currentTab === 'home') {
        this.renderHome();
      } else if (this.currentTab === 'practice') {
        this.refreshStudyToday();
      } else if (this.currentTab === 'gradebook') {
        this.renderGradebook();
      } else if (this.currentTab === 'leaderboard') {
        if (typeof Leaderboard !== 'undefined') Leaderboard.render();
      } else if (this.currentTab === 'exam-rooms') {
        if (typeof ExamRooms !== 'undefined') ExamRooms.render();
      } else if (this.currentTab === 'history') {
        this.renderHistory();
      } else if (this.currentTab === 'bookmarks') {
        this.renderBookmarks();
      } else if (this.currentTab === 'questions-manage') {
        if (typeof QuestionsManager !== 'undefined') QuestionsManager.render();
      } else if (this.currentTab === 'admin-system') {
        if (window.AdminManager && typeof window.AdminManager.syncS3InputsFromStorage === 'function') {
          window.AdminManager.syncS3InputsFromStorage();
        }
      }
      this.renderSavedAccountsInLoginModal();
    });

    // (Đã bỏ) Tự đẩy cấu hình Auth lên máy chủ mỗi lần mở trang: getFirebaseAuthConfig() luôn có API key
    // mặc định nên MỌI máy đều PUT config/auth (Rules trả 401) và máy admin giữ bản cũ có thể ghi đè bản mới.
    // Admin lưu cấu hình qua trang Quản trị -> CloudSync.pushAuthConfigToCloud.

    // Khởi tạo Auth xong -> đồng bộ ngay khối lớp của học sinh đang đăng nhập
    const initialUser = Auth.getCurrentUser();
    const initialStudentGrade = (initialUser && Auth.isStudent()) ? resolveUserGrade(initialUser) : null;
    if (initialStudentGrade) {
      this.currentGrade = initialStudentGrade;
      this.emasiGradeFilter = initialStudentGrade;
    }

    // Mở khóa giao diện và hiển thị ngay bộ đề thi thử EMASI (không chờ nạp toàn bộ ngân hàng đề)
    this.enforceAuthentication();
    if (typeof this.renderEmasiExamsHub === 'function') {
      this.renderEmasiExamsHub('home-emasi-exams-hub');
    }

    await this.loadManifest();
    await this.switchGrade(this.currentGrade);
    this.renderHome();

    // Tự động nhận diện mã phòng thi hoặc đấu trường game qua URL param
    const urlParams = new URLSearchParams(window.location.search);
    const arenaParam = urlParams.get('game') || urlParams.get('pin');
    if (arenaParam) {
      setTimeout(() => this.switchTab('arena'), 300);
    }
    const roomParam = urlParams.get('room') || urlParams.get('phong');
    if (roomParam) {
      this.pendingRoomParam = roomParam.trim().toUpperCase();
    }

    const liveParam = urlParams.get('live_video') || urlParams.get('live_room');
    if (liveParam) {
      this.pendingLiveVideoParam = liveParam.trim().toUpperCase();
    }

    // Bắt buộc đăng ký / đăng nhập trước khi vào trang (đồng thời xử lý pendingRoomParam nếu đã đăng nhập)
    this.enforceAuthentication();

    // Tự động khôi phục bài thi đang làm dở nếu vừa reload bắt buộc để cập nhật phiên bản
    // hoặc còn bài phòng thi hết giờ mà lần trước chưa nộp được
    try {
      const afterUpdate = typeof sessionStorage !== 'undefined' && sessionStorage.getItem(AUTO_RESUME_KEY) === '1';
      if (afterUpdate) sessionStorage.removeItem(AUTO_RESUME_KEY);
      const savedSession = Auth.isLoggedIn() ? Storage.getActiveExamSession() : null;
      const unsent = Boolean(savedSession?.isLocked && savedSession.examConfig?.roomId);
      if (savedSession && (afterUpdate || unsent)) await this.resumeActiveExam(savedSession);
    } catch (e) {
      console.warn('Không thể tự động khôi phục phiên thi sau khi cập nhật:', e);
    }

    // Lắng nghe sự kiện lọc bảng điểm theo phòng thi
    window.addEventListener('filter-gradebook-by-room', async (e) => {
      const roomId = e.detail?.roomId;
      await this.switchTab('gradebook');
      // Chỉ hiện điểm của đúng kỳ thi (trước đây tìm #gb-filter-room — id không tồn tại -> hiện toàn bộ điểm)
      if (roomId && this.currentTab === 'gradebook') {
        Gradebook.filterRoom = roomId;
        Gradebook.render();
      }
    });
  }

  // --- THEME ---
  initTheme() {
    const settings = Storage.getSettings();
    if (settings.theme === 'dark' || (!settings.theme && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }

    const themeToggleBtn = document.getElementById('btn-toggle-theme');
    if (themeToggleBtn) {
      themeToggleBtn.addEventListener('click', () => {
        const isDark = document.documentElement.classList.toggle('dark');
        Storage.saveSettings({ theme: isDark ? 'dark' : 'light' });
      });
    }
  }

  // --- CLOUD SYNC UI & STATUS BADGE ---
  initCloudSyncUI() {
    const btnStatus = document.getElementById('btn-cloud-sync-status');
    const textStatus = document.getElementById('cloud-sync-status-text');

    const updateUI = (status) => {
      if (!btnStatus || !textStatus) return;
      if (status.isSyncing) {
        btnStatus.className = 'px-2.5 py-1.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-[11px] font-bold text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 transition flex items-center gap-1.5 shadow-sm';
        textStatus.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đồng bộ...';
      } else if (status.isConfigured) {
        btnStatus.className = 'px-2.5 py-1.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 transition flex items-center gap-1.5 shadow-sm';
        textStatus.innerHTML = '🟢 Cloud';
      } else {
        btnStatus.className = 'px-2.5 py-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-300 border border-slate-200 dark:border-slate-700 transition flex items-center gap-1.5';
        textStatus.innerHTML = '⚪ Local';
      }
    };

    CloudSync.onStatusChange(updateUI);
    updateUI(CloudSync.getStatus());

    if (btnStatus) {
      btnStatus.onclick = () => {
        if (Auth.isAdmin()) {
          this.switchTab('admin-system');
          setTimeout(() => {
            document.getElementById('admin-cloud-sync-card')?.scrollIntoView({ behavior: 'smooth' });
          }, 200);
        } else {
          CloudSync.syncAll(true);
        }
      };
    }
  }

  // --- DATA LOADING & CLIENT PERSISTENT CACHE ---
  async loadManifest() {
    const manifest = await loadManifestData();
    if (!manifest) return null;
    this.manifest = manifest;
    this.updateManifestBadges();
    if (window.LiveVideo) window.LiveVideo.manifest = this.manifest;
    return this.manifest;
  }

  async loadGradeData(grade) {
    const cleanGrade = cleanGradeKey(grade);
    try {
      const raw = await fetchRawGrade(cleanGrade, { onNetwork: loading => this.showGlobalLoading(loading) });
      const customized = Storage.applyCustomizations(cleanGrade, raw);
      this.gradeCache[grade] = customized;
      this.gradeCache[cleanGrade] = customized;
      return customized;
    } catch (e) {
      console.error(`Không thể nạp dữ liệu Khối ${grade}`, e);
      return [];
    }
  }

  showGlobalLoading(show) {
    const loader = document.getElementById('global-loading');
    if (loader) {
      loader.classList.toggle('hidden', !show);
    }
  }

  updateManifestBadges() {
    if (!this.manifest) return;
    const totalEl = document.getElementById('stat-total-q');
    if (totalEl) totalEl.textContent = this.manifest.total_questions.toLocaleString('vi-VN');

    const k10 = document.getElementById('stat-k10-q');
    if (k10 && this.manifest.grades['10']) k10.textContent = this.manifest.grades['10'].total;

    const k11 = document.getElementById('stat-k11-q');
    if (k11 && this.manifest.grades['11']) k11.textContent = this.manifest.grades['11'].total;

    const k12 = document.getElementById('stat-k12-q');
    if (k12 && this.manifest.grades['12']) k12.textContent = this.manifest.grades['12'].total;
  }

  async switchGrade(grade) {
    this.currentGrade = grade;

    // Cập nhật giao diện nút chọn khối trên navbar
    document.querySelectorAll('[data-nav-grade]').forEach(btn => {
      const g = btn.getAttribute('data-nav-grade');
      if (g === grade) {
        btn.className = 'px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-600 text-white shadow-sm';
      } else {
        btn.className = 'px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800';
      }
    });

    const questions = await this.loadGradeData(grade);

    // Cập nhật cho các module
    if (this.currentTab === 'practice') {
      this.initPracticeView();
    } else if (this.currentTab === 'home') {
      this.renderHome();
    } else if (this.currentTab === 'interactive-video') {
      if (window.InteractiveVideo) window.InteractiveVideo.setGrade(grade);
    } else if (this.currentTab === 'exam-setup') {
      this.renderExamSetup();
    } else if (this.currentTab === 'search') {
      await this.initSearchView();
    } else if (this.currentTab === 'print') {
      this.renderPrintSetup();
    } else if (this.currentTab === 'questions-manage') {
      QuestionsManager.currentGrade = grade;
      await QuestionsManager.render(); // render() tự nạp dữ liệu khối
    }
  }

  // --- ROUTING / TABS ---
  async switchTab(tab, submode = null) {
    // Cảnh báo nếu thí sinh đang làm bài thi mà bấm chuyển sang tab khác
    if (this.currentTab === 'exam-room' && tab !== 'exam-room' && Exam.examState === 'taking') {
      const confirmLeave = await confirmDialog('Bạn đang trong quá trình làm bài thi thử. Nếu rời khỏi phòng thi lúc này, bài làm chưa nộp sẽ bị hủy.\nBạn có chắc chắn muốn thoát không?');
      if (!confirmLeave) return false;
      Exam.resetState();
    }

    // Tự động dọn dẹp phòng học video tương tác nếu rời tab
    if (this.currentTab === 'interactive-video' && tab !== 'interactive-video') {
      if (window.InteractiveVideo && window.InteractiveVideo.activeLesson) {
        window.InteractiveVideo.cleanupActivePlayer();
        window.InteractiveVideo.activeLesson = null;
      }
      if (window.LiveVideo && window.LiveVideo.activeRoom) {
        window.LiveVideo.cleanupSession();
      }
    }

    // Proctor CHỈ được hoạt động trong phòng thi (exam-room) hoặc video tương tác (interactive-video)
    if (tab !== 'exam-room' && tab !== 'interactive-video') {
      Proctor.stop();
    }

    // Cho phép truy cập tự do các tính năng ôn tập/thi thử/xem điểm công khai;
    // Chỉ yêu cầu đăng nhập với các tab nghiệp vụ Giáo viên/Admin
    const publicTabs = new Set(['home', 'practice', 'exam-room', 'exam-setup', 'leaderboard', 'history', 'bookmarks', 'interactive-video', 'arena']);
    if (!Auth.isLoggedIn() && !publicTabs.has(tab)) {
      if (typeof window.openLoginModal === 'function') {
        window.openLoginModal('login');
      } else {
        document.getElementById('modal-login')?.classList.remove('hidden');
      }
      alertDialog('Vui lòng Đăng nhập tài khoản Giáo viên / Quản trị viên để sử dụng chức năng này!');
      return false;
    }

    // Kiểm tra hoàn tất hồ sơ
    if (Auth.isLoggedIn() && !Auth.isProfileComplete() && tab !== 'home') {
      Auth.openRequiredProfileModal();
      alertDialog('Vui lòng hoàn tất thông tin Họ và tên, Lớp, Trường để tiếp tục!');
      return false;
    }

    // Kiểm tra quyền truy cập theo vai trò (RBAC)
    if (tab === 'admin-system' && !Auth.isAdmin()) {
      alertDialog('Chức năng Quản Trị Hệ Thống chỉ dành riêng cho Quản trị viên (Admin)!');
      return false;
    }
    if (tab === 'gradebook' && !Auth.isTeacher()) {
      // Học sinh không xem được sổ điểm lớp -> Tự động chuyển hướng sang Lịch sử làm bài của chính học sinh
      this.switchTab('history');
      return false;
    }
    if (tab === 'exam-rooms' && !Auth.isTeacher()) {
      // Học sinh không quản lý phòng thi -> Tự động chuyển hướng sang màn hình Kiểm tra trực tuyến
      this.switchTab('exam-setup');
      return false;
    }
    if ((tab === 'questions-manage' || tab === 'print') && !Auth.isTeacher()) {
      alertDialog('Chức năng này dành cho Giáo viên (GV) & Quản trị viên (Admin)!\nHọc sinh vui lòng tham gia thi thử và xem bảng vinh danh.');
      return false;
    }

    this.currentTab = tab;
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Tự động kéo dữ liệu mới nhất từ Cloud ngay khi chuyển sang các tab kết quả / phòng thi
    if (['home', 'gradebook', 'leaderboard', 'exam-rooms', 'history', 'questions-manage'].includes(tab)) {
      if (CloudSync && typeof CloudSync.syncAll === 'function') {
        CloudSync.syncAll(false);
      }
    }

    // Cập nhật trạng thái active của menu
    document.querySelectorAll('[data-tab-target]').forEach(btn => {
      const target = btn.getAttribute('data-tab-target');
      if (target === tab) {
        btn.classList.add('text-blue-600', 'dark:text-blue-400', 'font-bold');
        btn.classList.remove('text-slate-600', 'dark:text-slate-300', 'font-medium');
      } else {
        btn.classList.remove('text-blue-600', 'dark:text-blue-400', 'font-bold');
        btn.classList.add('text-slate-600', 'dark:text-slate-300', 'font-medium');
      }
    });

    // Ẩn tất cả view
    const views = [
      'view-home', 'view-practice', 'view-exam-setup', 'view-exam-room',
      'view-search', 'view-bookmarks', 'view-history', 'view-print',
      'view-gradebook', 'view-leaderboard', 'view-questions-manage', 'view-admin-system',
      'view-exam-rooms', 'view-interactive-video', 'view-arena', 'view-random-picker'
    ];
    views.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    });

    // Hiển thị view tương ứng
    switch (tab) {
      case 'home':
        document.getElementById('view-home')?.classList.remove('hidden');
        this.renderHome();
        break;
      case 'practice':
        document.getElementById('view-practice')?.classList.remove('hidden');
        await this.initPracticeView(submode || 'questions');
        break;
      case 'exam-setup':
        document.getElementById('view-exam-setup')?.classList.remove('hidden');
        this.renderExamSetup();
        break;
      case 'exam-rooms':
        document.getElementById('view-exam-rooms')?.classList.remove('hidden');
        ExamRooms.init(document.getElementById('exam-rooms-list-area'), this.manifest);
        CloudSync.syncRooms().then(() => ExamRooms.render()).catch(() => {});
        break;
      case 'exam-room':
        document.getElementById('view-exam-room')?.classList.remove('hidden');
        break;
      case 'search':
        document.getElementById('view-search')?.classList.remove('hidden');
        await this.initSearchView();
        break;
      case 'bookmarks':
        document.getElementById('view-bookmarks')?.classList.remove('hidden');
        this.renderBookmarks();
        break;
      case 'history':
        document.getElementById('view-history')?.classList.remove('hidden');
        this.renderHistory();
        CloudSync.syncHistory().then(() => this.renderHistory()).catch(() => {});
        break;
      case 'print':
        document.getElementById('view-print')?.classList.remove('hidden');
        this.renderPrintSetup();
        break;
      case 'gradebook':
        document.getElementById('view-gradebook')?.classList.remove('hidden');
        this.renderGradebook();
        Promise.all([
          CloudSync.syncAccounts(),
          CloudSync.syncHistory()
        ]).then(() => this.renderGradebook()).catch(() => {});
        break;
      case 'leaderboard':
        document.getElementById('view-leaderboard')?.classList.remove('hidden');
        Leaderboard.init(document.getElementById('leaderboard-area'));
        Promise.all([
          CloudSync.syncAccounts(),
          CloudSync.syncHistory()
        ]).then(() => Leaderboard.render()).catch(() => {});
        break;
      case 'interactive-video':
        document.getElementById('view-interactive-video')?.classList.remove('hidden');
        {
          const iv = await getInteractiveVideo();
          await iv.init(
            document.getElementById('view-interactive-video'),
            this.manifest,
            (g) => this.loadGradeData(g),
            this.currentGrade
          );
        }
        break;
      case 'arena':
        document.getElementById('view-arena')?.classList.remove('hidden');
        {
          const ar = await getArena();
          await ar.init(
            document.getElementById('view-arena'),
            this.manifest,
            (g) => this.loadGradeData(g)
          );
        }
        break;
      case 'random-picker':
        if (!Auth.isTeacher() && !Auth.isAdmin()) {
          alertDialog('Tính năng Vòng quay gọi tên & Chia nhóm lớp học chỉ dành riêng cho Thầy/Cô Giáo viên tổ chức hoạt động lớp!');
          this.switchTab('home');
          return;
        }
        document.getElementById('view-random-picker')?.classList.remove('hidden');
        {
          const rp = await getRandomPicker();
          await rp.init(
            document.getElementById('view-random-picker'),
            this.manifest,
            (g) => this.loadGradeData(g)
          );
        }
        break;
      case 'questions-manage':
        document.getElementById('view-questions-manage')?.classList.remove('hidden');
        QuestionsManager.init(document.getElementById('questions-manage-area'), this.manifest, (g) => this.loadGradeData(g));
        CloudSync.syncCustomQuestions().then(() => QuestionsManager.render()).catch(() => {});
        break;
      case 'admin-system':
        document.getElementById('view-admin-system')?.classList.remove('hidden');
        {
          const am = await getAdminManager();
          am.init(document.getElementById('admin-system-area'), this.manifest);
        }
        break;
    }
  }

  // --- HOME VIEW ---

  // --- PRACTICE & MOCK EXAMS VIEW ---

  // --- MOCK EXAM SETUP (BỘ CÔNG CỤ TỰ THI THỬ TRONG PHÂN KHU ÔN TẬP) ---

  // --- SEARCH VIEW ---

  // --- AUTH UI & PROFILE MANAGEMENT ---

  // --- GLOBAL EVENTS ---
  bindGlobalEvents() {
    // Event delegation cho toàn bộ nút điều hướng & đóng/mở modal (kể cả phần tử render động sau này)
    document.addEventListener('click', async (e) => {
      const tabBtn = e.target.closest('[data-tab-target]');
      if (tabBtn) {
        e.preventDefault();
        const tab = tabBtn.getAttribute('data-tab-target');
        const mobileMenu = document.getElementById('mobile-nav-drawer');
        if (mobileMenu && mobileMenu.contains(tabBtn)) {
          mobileMenu.classList.add('hidden');
        }
        // Học sinh bấm Ôn Tập thì vào bài ôn hôm nay; Thầy/Cô vào thẳng ngân hàng câu hỏi
        const isStaff = Auth.isTeacher() || Auth.isAdmin();
        await this.switchTab(tab, tab === 'practice' && !isStaff ? 'today' : null);
        return;
      }

      const gradeBtn = e.target.closest('[data-nav-grade]');
      if (gradeBtn) {
        e.preventDefault();
        const grade = gradeBtn.getAttribute('data-nav-grade');
        await this.switchGrade(grade);
        return;
      }

      const closeModalBtn = e.target.closest('[data-close-modal]');
      if (closeModalBtn) {
        const modalId = closeModalBtn.getAttribute('data-close-modal');
        if (modalId === 'modal-login') {
          Auth.closeLoginModal();
          return;
        }
        const m = document.getElementById(modalId);
        if (m) {
          m.classList.add('hidden');
          m.style.removeProperty('display');
        }
        return;
      }

      const openLoginBtn = e.target.closest('[data-open-login-modal]');
      if (openLoginBtn) {
        e.preventDefault();
        const tab = openLoginBtn.getAttribute('data-open-login-modal') || 'login';
        Auth.openLoginModal(tab);
        if (typeof window.switchAuthTab === 'function') window.switchAuthTab(tab);
        return;
      }
    });

    // Custom nav event
    window.addEventListener('nav-to-tab', (e) => {
      if (e.detail) this.switchTab(e.detail);
    });

    // Tự động làm mới Sổ điểm / Lịch sử / Vinh danh sau khi CloudSync hoàn tất
    window.addEventListener('tinhoc-cloud-synced', () => {
      if (this.currentTab === 'gradebook') this.renderGradebook();
      else if (this.currentTab === 'history') this.renderHistory();
      else if (this.currentTab === 'leaderboard') Leaderboard.render();
    });

    // Nút tạo phòng live video tại Hub Giáo Viên ở trang chủ
    const homeLiveBtn = document.getElementById('btn-home-teacher-live-video');
    if (homeLiveBtn) {
      homeLiveBtn.addEventListener('click', async () => {
        if (!Auth.isTeacher()) {
          alertDialog('Chức năng tạo phòng học video trực tuyến chỉ dành riêng cho Giáo viên (GV) và Quản trị viên (Admin)!\nHọc sinh chỉ có quyền tham gia phòng học do Thầy/Cô cung cấp.');
          return;
        }
        const lv = await getLiveVideo(); lv.openCreateModal();
      });
    }

    // Mobile menu toggle
    const mobileMenuBtn = document.getElementById('btn-mobile-menu');
    const mobileMenu = document.getElementById('mobile-nav-drawer');
    if (mobileMenuBtn && mobileMenu) {
      mobileMenuBtn.addEventListener('click', () => {
        mobileMenu.classList.toggle('hidden');
      });
    }
  }
}

// Các nhóm phương thức lớn nằm ở js/app/*.js; gắn vào prototype dạng non-enumerable như method của class.
for (const part of [AppHome, AppPracticeSetup, AppStudy, AppExamSetup, AppLibrary, AppAuthUi]) {
  for (const [key, desc] of Object.entries(Object.getOwnPropertyDescriptors(part))) {
    Object.defineProperty(App.prototype, key, { ...desc, enumerable: false });
  }
}

// Khởi tạo ứng dụng an toàn cho cả khi DOM đã sẵn sàng hoặc đang nạp
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      window.AppInstance = new App();
      window.AppInstance.init();
    });
  } else {
    window.AppInstance = new App();
    window.AppInstance.init();
  }
}

