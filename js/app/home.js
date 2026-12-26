/**
 * js/app/home.js — nhóm phương thức `AppHome` của class App (mixin vào App.prototype tại js/app.js).
 */
import { Storage } from '../storage.js?v=20261226_349';
import { dbGet } from '../core/db.js?v=20261226_349';
import { Practice } from '../practice.js?v=20261226_349';
import { Exam } from '../exam.js?v=20261226_349';
import { Auth } from '../auth.js?v=20261226_349';
import { escapeHtml, toNum } from '../utils.js?v=20261226_349';
import { CloudSync } from '../cloud-sync.js?v=20261226_349';
import { confirmDialog } from '../ui/dialog.js?v=20261226_349';
import { showToast } from '../ui/toast.js?v=20261226_349';
import { getLiveVideo } from './lazy-modules.js?v=20261226_349';
import { loadEmasiExams, getEmasiExamById, getEmasiExamStats, resolveUserGrade } from '../core/emasi-exams.js?v=20261226_349';

export const AppHome = {
  renderHome() {
    this.renderEmasiExamsHub('home-emasi-exams-hub');
    const stats = Storage.getPracticeStats();
    const history = Auth.isStudent() ? Storage.getUserExamHistory(Auth.getCurrentUser()) : Storage.getExamHistory();
    const bookmarks = Storage.getBookmarks();
    const wrongQuestions = Storage.getWrongQuestions();
    const streakInfo = Storage.getStudyStreak();
    const activeSession = Storage.getActiveExamSession();

    const validHistory = history.filter(h => !h.isDisqualified);
    const avgScore = validHistory.length > 0
      ? (validHistory.reduce((sum, h) => sum + (Number(h.score) || 0), 0) / validHistory.length).toFixed(2)
      : null;
    const maxScore = validHistory.length > 0
      ? Math.max(...validHistory.map(h => Number(h.score) || 0)).toFixed(2)
      : null;

    let homeTrendBadge = '';
    if (validHistory.length >= 2) {
      const latestScore = Number(validHistory[0].score) || 0;
      const prevScore = Number(validHistory[1].score) || 0;
      const scoreDiff = Math.round((latestScore - prevScore) * 100) / 100;
      if (scoreDiff >= 0.5) {
        homeTrendBadge = `<div class="mt-1"><span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Đang tiến bộ 🚀 (+${scoreDiff > 0 ? scoreDiff : 0.5}đ)</span></div>`;
      } else if (Number(avgScore) >= 8.5 && latestScore >= 8.0) {
        homeTrendBadge = `<div class="mt-1"><span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">Xuất sắc 🏆</span></div>`;
      } else if (latestScore < 5.0 || Number(avgScore) < 5.0 || scoreDiff <= -1.0) {
        homeTrendBadge = `<div class="mt-1"><span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">Cần cố gắng ⚠️</span></div>`;
      } else if (Number(avgScore) >= 6.5) {
        homeTrendBadge = `<div class="mt-1"><span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300">Khá & Ổn định ⚡</span></div>`;
      } else {
        homeTrendBadge = `<div class="mt-1"><span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">Trung bình 📊</span></div>`;
      }
    } else if (validHistory.length === 1) {
      homeTrendBadge = `<div class="mt-1"><span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300">Mới bắt đầu 🔄</span></div>`;
    }

    // Hiển thị danh sách nhiệm vụ & bài tập Thầy/Cô đã giao cho lớp của học sinh này
    this.renderStudentAssignedTasks();

    this.renderStudyHomeCard();
    const homeStatsContainer = document.getElementById('home-user-stats');
    if (homeStatsContainer) {
      homeStatsContainer.innerHTML = `
        <div class="space-y-4">
          ${activeSession ? this.getActiveSessionBannerHtml(activeSession) : ''}

          <!-- Hàng 1: 4 chỉ số tổng quan -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center gap-4">
              <div class="w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xl shrink-0">
                <i class="fa-solid fa-list-check"></i>
              </div>
              <div>
                <span class="text-xs text-slate-400 block font-medium">Đã luyện tập</span>
                <span class="text-xl font-black text-slate-800 dark:text-white">${stats.total} câu</span>
              </div>
            </div>

            <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center gap-4">
              <div class="w-12 h-12 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl shrink-0">
                <i class="fa-solid fa-bullseye"></i>
              </div>
              <div>
                <span class="text-xs text-slate-400 block font-medium">Tỷ lệ đúng</span>
                <span class="text-xl font-black text-emerald-600 dark:text-emerald-400">
                  ${stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0}%
                </span>
              </div>
            </div>

            <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center gap-4">
              <div class="w-12 h-12 rounded-xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400 flex items-center justify-center text-xl shrink-0">
                <i class="fa-solid fa-graduation-cap"></i>
              </div>
              <div>
                <span class="text-xs text-slate-400 block font-medium">Đề đã thi / Điểm TB</span>
                <span class="text-xl font-black text-purple-600 dark:text-purple-400">${history.length} đề ${avgScore !== null ? `<span class="text-xs font-bold text-slate-400">(${avgScore}đ)</span>` : ''}</span>
                ${homeTrendBadge}
              </div>
            </div>

            <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center gap-4">
              <div class="w-12 h-12 rounded-xl bg-orange-100 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400 flex items-center justify-center text-xl shrink-0">
                <i class="fa-solid fa-fire-flame-curved"></i>
              </div>
              <div>
                <span class="text-xs text-slate-400 block font-medium">Chuỗi ngày học</span>
                <span class="text-xl font-black text-orange-600 dark:text-orange-400">${streakInfo.streak} ngày 🔥</span>
              </div>
            </div>
          </div>

          <!-- Hàng 2: Luyện Câu Hay Sai & Năng Lực Cá Nhân -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between gap-4">
              <div class="flex items-center gap-3.5">
                <div class="w-11 h-11 rounded-xl bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center text-lg shrink-0">
                  <i class="fa-solid fa-rotate"></i>
                </div>
                <div>
                  <h4 class="text-xs sm:text-sm font-bold text-slate-800 dark:text-white">
                    Ngân Hàng Câu Hỏi Hay Sai (${wrongQuestions.length} câu)
                  </h4>
                  <p class="text-[11px] text-slate-400 mt-0.5">
                    Tập trung rèn luyện các câu hỏi chưa làm đúng để củng cố kiến thức nhanh chóng
                  </p>
                </div>
              </div>
              <button type="button" id="btn-home-practice-wrong" ${wrongQuestions.length === 0 ? 'disabled' : ''} class="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 dark:disabled:bg-slate-700 text-white disabled:text-slate-400 text-xs font-bold transition shrink-0 shadow-sm">
                Ôn câu sai ngay
              </button>
            </div>

            <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between gap-4">
              <div class="flex items-center gap-3.5">
                <div class="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center text-lg shrink-0">
                  <i class="fa-solid fa-bookmark"></i>
                </div>
                <div>
                  <h4 class="text-xs sm:text-sm font-bold text-slate-800 dark:text-white">
                    Đã lưu ${bookmarks.length} câu hỏi • Kỷ lục: ${maxScore !== null ? maxScore + ' điểm' : 'Chưa thi'}
                  </h4>
                  <p class="text-[11px] text-slate-400 mt-0.5">
                    Lưu các câu hỏi trọng tâm để ôn lại bất cứ lúc nào và nắm chắc bài học
                  </p>
                </div>
              </div>
              <button type="button" id="btn-home-open-bookmarks" class="px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold transition shrink-0">
                Xem câu đã lưu
              </button>
            </div>
          </div>

          <!-- Hàng 3: Mini-Game & Random Picker Lớp Học -->
          ${(Auth.isTeacher() || Auth.isAdmin()) ? `
<div class="bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 text-white p-5 rounded-3xl border border-white/10 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
            <div class="flex items-center gap-4">
              <div class="w-12 h-12 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center text-2xl shrink-0 shadow-lg shadow-amber-500/30 animate-bounce">
                🎲
              </div>
              <div>
                <h4 class="text-sm font-black text-white flex items-center gap-2">
                  <span>Trợ Giảng Thông Minh: Vòng Quay Gọi Tên & Chia Nhóm Học Tập</span>
                  <span class="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black uppercase">Mới</span>
                </h4>
                <p class="text-xs text-slate-300 mt-0.5">
                  Vòng quay may mắn, Máy quay xèng, Hộp quà bí ẩn, Bom nổ chậm & Chia nhóm ngẫu nhiên
                </p>
              </div>
            </div>
            <button type="button" id="btn-home-open-random-picker" class="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 text-xs font-black transition shrink-0 shadow-lg flex items-center justify-center gap-2">
              <i class="fa-solid fa-play"></i> <span>Mở Trò Chơi Ngay</span>
            </button>
          </div>
` : ''}
        </div>
      `;

      this.bindActiveSessionBannerEvents(homeStatsContainer);

      homeStatsContainer.querySelector('#btn-home-practice-wrong')?.addEventListener('click', async () => {
        if (wrongQuestions.length === 0) return;
        await this.switchTab('practice');
        const practiceArea = document.getElementById('practice-question-area');
        Practice.init(practiceArea, wrongQuestions, this.manifest);
        Practice.setQuestions(wrongQuestions);
      });

      homeStatsContainer.querySelector('#btn-home-open-bookmarks')?.addEventListener('click', () => {
        this.switchTab('bookmarks');
      });

      homeStatsContainer.querySelector('#btn-home-open-random-picker')?.addEventListener('click', () => {
        this.switchTab('random-picker');
      });
    }

    // Render danh sách chủ đề nổi bật của khối hiện tại
    if (this.manifest && this.manifest.grades[this.currentGrade]) {
      const gradeInfo = this.manifest.grades[this.currentGrade];
      const topicsList = Object.values(gradeInfo.topics || {});
      const topicGrid = document.getElementById('home-topics-grid');
      if (topicGrid) {
        topicGrid.innerHTML = topicsList.map(t => `
          <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-blue-400 dark:hover:border-blue-500 transition group flex flex-col justify-between">
            <div>
              <span class="inline-block px-2.5 py-0.5 rounded-lg text-[10px] font-bold bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300 mb-2">
                ${Object.keys(t.lessons || {}).length} bài học
              </span>
              <h4 class="text-sm font-bold text-slate-800 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition line-clamp-2 mb-2">
                ${escapeHtml(t.name)}
              </h4>
            </div>
            <div class="pt-4 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between">
              <span class="text-xs text-slate-400 font-medium">${t.total} câu hỏi</span>
              <button data-practice-topic="${escapeHtml(t.name)}" class="text-xs font-bold text-blue-600 dark:text-blue-400 group-hover:translate-x-1 transition flex items-center gap-1">
                Luyện ngay <i class="fa-solid fa-arrow-right text-[10px]"></i>
              </button>
            </div>
          </div>
        `).join('');

        topicGrid.querySelectorAll('[data-practice-topic]').forEach(btn => {
          btn.addEventListener('click', async () => {
            const topic = btn.getAttribute('data-practice-topic');
            await this.switchTab('practice');
            const topicSelect = document.getElementById('practice-topic-select');
            if (topicSelect) {
              topicSelect.value = topic;
              topicSelect.dispatchEvent(new Event('change'));
            }
          });
        });
      }
    }
  },

  getActiveSessionBannerHtml(activeSession) {
    const mins = Math.floor((activeSession.remainingSeconds || 0) / 60);
    const secs = (activeSession.remainingSeconds || 0) % 60;
    const answered = Object.keys(activeSession.userAnswers || {}).length;
    const total = (activeSession.examQuestions || []).length;
    const title = activeSession.examConfig?.title || 'Đề thi thử Tin học';
    const locked = Boolean(activeSession.isLocked);   // hết giờ mà chưa nộp được: chỉ còn việc nộp

    return `
      <div class="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-lg shadow-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="flex items-start gap-3">
          <div class="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center text-lg shrink-0 mt-0.5">
            <i class="fa-solid fa-clock-rotate-left"></i>
          </div>
          <div>
            <span class="text-[10px] font-black uppercase tracking-wider bg-black/20 px-2 py-0.5 rounded">${locked ? 'Bài thi chưa nộp được' : 'Phát hiện bài thi đang làm dở'}</span>
            <h4 class="text-sm font-black mt-1">${escapeHtml(title)}</h4>
            <p class="text-xs text-amber-100 mt-0.5">
              Đã làm: <b>${answered}/${total} câu</b> • ${locked ? 'Bài đã khóa và vẫn được giữ trên máy này' : `Thời gian còn lại: <b>${mins} phút ${secs} giây</b>`}
            </p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" data-resume-exam-session class="px-4 py-2.5 bg-white text-orange-600 hover:bg-orange-50 font-black rounded-xl text-xs transition shadow-sm flex items-center gap-1.5">
            ${locked ? '<i class="fa-solid fa-cloud-arrow-up"></i> Nộp bài ngay' : '<i class="fa-solid fa-play"></i> Tiếp tục làm bài'}
          </button>
          <button type="button" data-discard-exam-session class="px-3 py-2.5 bg-black/20 hover:bg-black/30 text-white font-bold rounded-xl text-xs transition">
            ${locked ? 'Bỏ bài này' : 'Hủy nháp'}
          </button>
        </div>
      </div>
    `;
  },

  /** Mở lại bài thi đang dở (hoặc nộp nốt bài đã hết giờ). Trả false nếu không có bài nào. */
  async resumeActiveExam(session = Storage.getActiveExamSession()) {
    if (!session) return false;
    const grade = session.examConfig?.grade || this.currentGrade;
    await this.loadGradeData(grade);
    const questions = [...(this.gradeCache[grade] || [])];
    await this.switchTab('exam-room');
    Exam.init(document.getElementById('view-exam-room'), questions, this.manifest);
    return Exam.resumeSavedSession(session);
  },

  bindActiveSessionBannerEvents(containerEl) {
    if (!containerEl) return;
    const resumeBtn = containerEl.querySelector('[data-resume-exam-session]');
    const discardBtn = containerEl.querySelector('[data-discard-exam-session]');

    if (resumeBtn) {
      resumeBtn.onclick = async () => {
        await this.resumeActiveExam();
      };
    }

    if (discardBtn) {
      discardBtn.onclick = async () => {
        const locked = Storage.getActiveExamSession()?.isLocked;
        if (await confirmDialog(locked
          ? 'Bài này chưa được nộp. Bỏ bài thì Thầy/Cô sẽ không nhận được bài làm của em. Em chắc chắn muốn bỏ?'
          : 'Bạn có chắc chắn muốn hủy bỏ bài thi đang làm dở này không?')) {
          Storage.clearActiveExamSession();
          if (this.currentTab === 'home') this.renderHome();
          else if (this.currentTab === 'exam-setup') this.renderExamSetup();
        }
      };
    }
  },

  // --- NHIỆM VỤ & BÀI THI THẦY/CÔ GIAO CHO HỌC SINH (STUDENT ASSIGNED TASKS DASHBOARD) ---
  async renderStudentAssignedTasks() {
    const container = document.getElementById('home-student-assigned-tasks');
    if (!container) return;

    const user = Auth.getCurrentUser();
    const isStudent = Auth.isStudent();
    const isTeacher = Auth.isTeacher() || Auth.isAdmin();

    // 1. Nếu chưa đăng nhập: Hiển thị banner khuyến khích đăng nhập
    if (!Auth.isLoggedIn()) {
      container.innerHTML = `
        <div class="p-6 rounded-3xl bg-gradient-to-r from-blue-900/40 via-indigo-900/30 to-purple-900/40 border border-blue-500/30 text-white flex flex-col sm:flex-row items-center justify-between gap-4 animate-fadeIn">
          <div class="flex items-center gap-3.5 text-center sm:text-left">
            <div class="w-12 h-12 rounded-2xl bg-blue-500/20 text-blue-300 flex items-center justify-center text-xl shrink-0 mx-auto sm:mx-0 shadow-inner">
              <i class="fa-solid fa-user-graduate"></i>
            </div>
            <div>
              <h4 class="text-sm sm:text-base font-bold">Xem bài tập & đề thi Thầy/Cô giao cho lớp em</h4>
              <p class="text-xs text-slate-300 mt-0.5">Đăng nhập tài khoản để nhận ngay các bài kiểm tra do Giáo viên trường em phân công.</p>
            </div>
          </div>
          <button type="button" id="btn-home-task-login" class="px-5 py-2.5 rounded-xl bg-white text-slate-900 hover:bg-blue-50 text-xs font-black transition shadow-lg shrink-0 hover:scale-[1.02] active:scale-[0.98]">
            <i class="fa-solid fa-arrow-right-to-bracket text-blue-600"></i> Đăng Nhập Ngay
          </button>
        </div>
      `;
      container.querySelector('#btn-home-task-login')?.addEventListener('click', () => {
        Auth.openLoginModal();
      });
      return;
    }

    // 2. Kéo danh sách phòng thi mới nhất
    const rooms = Storage.getExamRooms();
    const history = isStudent ? Storage.getUserExamHistory(user) : Storage.getExamHistory();
    const now = new Date();

    // Lọc các phòng thi khớp với học sinh (theo Trường, Khối, Lớp)
    const matchingRooms = rooms.filter(room => {
      // Nếu là Giáo viên/Admin đang xem trang chủ, hiển thị tất cả bài thi đang mở
      if (isTeacher) return true;

      // Khớp Khối lớp
      const matchGrade = (!room.grade || room.grade === user?.grade);

      // Khớp Trường
      const matchSchool = (room.targetSchool === 'all' || !room.targetSchool || (user?.school && room.targetSchool.toLowerCase() === user.school.toLowerCase()));

      // Khớp Lớp
      const matchClass = (room.targetClass === 'all' || !room.targetClass || (user?.className && room.targetClass.toLowerCase() === user.className.toLowerCase()));

      return matchGrade && matchSchool && matchClass;
    });

    // 3. Kiểm tra tiết học Live Video đang diễn ra trên Firebase RTDB
    let activeLiveRoom = null;
    try {
      const liveData = await dbGet(`live_video_rooms`);
      if (liveData !== undefined) {
        if (liveData) {
          const list = Object.values(liveData);
          activeLiveRoom = list.find(r => {
            if (!r || r.state === 'finished' || r.state === 'closed') return false;
            const isActivelyLive = (window.LiveVideo && typeof window.LiveVideo.isRoomActivelyLive === 'function')
              ? window.LiveVideo.isRoomActivelyLive(r)
              : ((Date.now() - Number(r.updatedAt || r.createdAt || 0)) < 30 * 60 * 1000);
            if (!isActivelyLive) {
              // Tự động đóng ngầm phòng cũ bị treo để không bao giờ hiện nhầm là đang Live
              if (window.LiveVideo && typeof window.LiveVideo.closeOrDeleteRoom === 'function' && r.roomId) {
                window.LiveVideo.closeOrDeleteRoom(r.roomId, true);
              }
              return false;
            }
            if (isTeacher) return true;
            const matchGrade = (!r.grade || r.grade === user?.grade);
            const matchSchool = (r.school === 'all' || !r.school || (user?.school && r.school.toLowerCase() === user.school.toLowerCase()));
            const matchClass = (r.className === 'all' || !r.className || (user?.className && r.className.toLowerCase() === user.className.toLowerCase()));
            return matchGrade && matchSchool && matchClass;
          });
        }
      }
    } catch (e) {}

    // Phân loại phòng thi theo trạng thái đối với học sinh này
    const categorized = matchingRooms.map(room => {
      // Kiểm tra xem đã nộp bài chưa
      const record = history.find(h => (h.roomId && h.roomId.toUpperCase() === room.id.toUpperCase()) || (h.examTitle && h.examTitle.includes(room.id)));
      
      const start = room.startTime ? new Date(room.startTime) : null;
      const end = room.endTime ? new Date(room.endTime) : null;

      let status = 'pending'; // 'pending' | 'completed' | 'upcoming' | 'expired'
      if (record) {
        status = 'completed';
      } else if (start && now < start) {
        status = 'upcoming';
      } else if (end && now > end) {
        status = 'expired';
      } else {
        status = 'pending';
      }

      return { room, record, status, start, end };
    });

    // Sắp xếp: Cần làm ngay lên đầu -> Sắp mở -> Đã nộp -> Quá hạn
    const statusOrder = { pending: 1, upcoming: 2, completed: 3, expired: 4 };
    categorized.sort((a, b) => (statusOrder[a.status] || 99) - (statusOrder[b.status] || 99));

    const pendingCount = categorized.filter(c => c.status === 'pending').length;
    const completedCount = categorized.filter(c => c.status === 'completed').length;

    let html = `
      <div class="space-y-4 animate-fadeIn">
        
        <!-- BANNER TIẾT HỌC TRỰC TUYẾN LIVE VIDEO (NẾU CÓ PHÒNG ĐANG MỞ) -->
        ${activeLiveRoom ? `
          <div class="p-5 rounded-3xl bg-gradient-to-r from-rose-600 via-rose-700 to-indigo-800 text-white shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border border-rose-400/40 relative overflow-hidden group">
            <div class="relative z-10 flex items-center gap-4">
              <div class="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-2xl shrink-0 shadow-inner group-hover:scale-110 transition animate-pulse">
                <i class="fa-solid fa-tower-broadcast text-white"></i>
              </div>
              <div>
                <div class="flex items-center gap-2 mb-1">
                  <span class="px-2.5 py-0.5 rounded-full bg-white text-rose-700 text-[10px] font-black uppercase tracking-wider shadow-sm animate-pulse">
                    🔴 Đang phát trực tiếp
                  </span>
                  <span class="text-xs font-mono text-rose-200">Mã: <strong>${escapeHtml(activeLiveRoom.roomId)}</strong></span>
                </div>
                <h4 class="text-sm sm:text-base font-black text-white leading-snug">
                  ${escapeHtml(activeLiveRoom.title || activeLiveRoom.lessonTitle)}
                </h4>
                <p class="text-xs text-rose-100 mt-0.5">
                  Thầy/Cô: <strong>${escapeHtml(activeLiveRoom.hostName || 'Giáo viên')}</strong> • Lớp: <strong>${escapeHtml(activeLiveRoom.className)}</strong>
                </p>
              </div>
            </div>

            <div class="relative z-10 flex items-center gap-2 w-full sm:w-auto shrink-0">
              <button type="button" data-home-join-live="${escapeHtml(activeLiveRoom.roomId)}" class="flex-1 sm:flex-initial px-6 py-3 rounded-2xl bg-white text-rose-700 hover:bg-slate-100 font-black text-xs sm:text-sm shadow-xl transition flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-[0.98]">
                <i class="fa-solid ${isTeacher ? 'fa-sliders' : 'fa-ticket'}"></i> ${isTeacher ? 'Vào Điều Khiển Phòng Live' : 'Vào Lớp Trực Tuyến Ngay'}
              </button>
              ${isTeacher ? `
                <button type="button" data-home-close-live="${escapeHtml(activeLiveRoom.roomId)}" class="px-4 py-3 rounded-2xl bg-rose-950/60 hover:bg-rose-900 text-rose-100 border border-rose-400/40 font-bold text-xs shadow-lg transition flex items-center justify-center gap-1.5" title="Đóng / Kết thúc phòng Live này">
                  <i class="fa-solid fa-power-off"></i> Đóng Phòng
                </button>
              ` : ''}
            </div>
            <div class="absolute -right-8 -bottom-8 w-40 h-40 bg-white/10 rounded-full blur-2xl pointer-events-none"></div>
          </div>
        ` : ''}

        <!-- KHUNG NHIỆM VỤ CHÍNH -->
        <div class="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
          
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 text-xs font-bold uppercase tracking-wider mb-1.5 border border-rose-200/60 dark:border-rose-900/60">
                <i class="fa-solid fa-list-check"></i> Nhiệm vụ & Bài tập Thầy / Cô giao
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="text-lg sm:text-xl font-black text-slate-800 dark:text-white">
                  Bài Kiểm Tra Của Lớp ${escapeHtml(user?.className || 'Của Em')} ${user?.school ? `• ${escapeHtml(user.school)}` : ''}
                </h3>
                <button type="button" onclick="window.openEditProfileModal()" class="px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-400 text-[11px] font-bold border border-blue-200 dark:border-blue-800 transition flex items-center gap-1" title="Đổi Lớp hoặc Trường học">
                  <i class="fa-solid fa-pen-to-square"></i> Đổi Lớp / Trường
                </button>
              </div>
              <p class="text-xs text-slate-400 mt-0.5">
                Các đề kiểm tra định kỳ, 15 phút và bài tập do Giáo viên phân công cho lớp
              </p>
            </div>

            <div class="flex items-center gap-2">
              ${pendingCount > 0 ? `
                <span class="px-3.5 py-1.5 rounded-full bg-rose-500 text-white font-black text-xs shadow-md shadow-rose-500/30 flex items-center gap-1.5 animate-pulse">
                  <span class="w-2 h-2 rounded-full bg-white"></span> ${pendingCount} bài cần làm ngay
                </span>
              ` : `
                <span class="px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 font-bold text-xs border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5">
                  <i class="fa-solid fa-circle-check"></i> ${completedCount > 0 ? `Đã hoàn thành ${completedCount} bài` : 'Chưa có bài tồn đọng'}
                </span>
              `}
            </div>
          </div>

          <!-- Danh sách thẻ bài tập -->
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            ${categorized.length === 0 ? `
              <div class="col-span-full py-8 text-center space-y-3">
                <div class="w-14 h-14 rounded-3xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-2xl mx-auto shadow-inner">
                  <i class="fa-solid fa-circle-check"></i>
                </div>
                <div class="space-y-1">
                  <h4 class="text-sm font-bold text-slate-800 dark:text-white">Tuyệt vời! Lớp ${escapeHtml(user?.className || '')} không có bài tập nào tồn đọng</h4>
                  <p class="text-xs text-slate-400 max-w-md mx-auto">Em có thể luyện tập thêm các câu hỏi hay sai hoặc làm bài thi thử tự do để chuẩn bị tốt cho kỳ thi nhé.</p>
                </div>
                <div class="flex items-center justify-center gap-3 pt-2">
                  <button type="button" onclick="window.AppInstance.switchTab('practice', 'mockexam')" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-sm">
                    <i class="fa-solid fa-stopwatch"></i> Tự thi thử
                  </button>
                  <button type="button" onclick="window.AppInstance.switchTab('practice', 'questions')" class="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold transition">
                    <i class="fa-solid fa-book-open"></i> Ôn tập câu hỏi
                  </button>
                </div>
              </div>
            ` : categorized.map(item => this.renderAssignedTaskCard(item)).join('')}
          </div>

        </div>

      </div>
    `;

    container.innerHTML = html;
    this.bindStudentAssignedTasksEvents(container);
  },

  renderAssignedTaskCard({ room, record, status, start, end }) {
    const isPending = (status === 'pending');
    const isCompleted = (status === 'completed');
    const isUpcoming = (status === 'upcoming');
    const isExpired = (status === 'expired');

    const durationText = `${toNum(room.duration, 50) || 50} phút`;
    const questionCountText = `${toNum(room.questionCount, 28) || 28} câu`;
    const teacherName = room.creatorName || 'Thầy/Cô Giáo viên';

    let timeLabel = '';
    if (end) {
      const diffMs = end - new Date();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays > 0) timeLabel = `Còn ${diffDays} ngày (Hạn: ${end.toLocaleDateString('vi-VN')})`;
      else if (diffMs > 0) timeLabel = `Hạn chót: Hôm nay ${end.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
      else timeLabel = `Hết hạn: ${end.toLocaleDateString('vi-VN')}`;
    }

    if (isPending) {
      return `
        <div class="p-5 rounded-2xl border-2 border-rose-500/50 bg-rose-50/30 dark:bg-rose-950/20 shadow-md hover:shadow-lg transition flex flex-col justify-between space-y-4 relative group">
          <div class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black uppercase tracking-wider animate-pulse flex items-center gap-1 shadow-sm">
                <i class="fa-solid fa-circle-exclamation"></i> CẦN LÀM NGAY
              </span>
              <span class="text-xs font-mono font-bold text-rose-600 dark:text-rose-400">
                ${durationText} • ${questionCountText}
              </span>
            </div>

            <div>
              <h4 class="text-sm font-black text-slate-800 dark:text-white line-clamp-2 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition">
                ${escapeHtml(room.title)}
              </h4>
              <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-2">
                <span><i class="fa-solid fa-chalkboard-user text-blue-500"></i> ${escapeHtml(teacherName)}</span>
                <span>•</span>
                <span class="font-mono text-slate-400">Mã: ${escapeHtml(room.id)}</span>
              </p>
            </div>
          </div>

          <div class="space-y-2 pt-2 border-t border-rose-200/40 dark:border-rose-900/40">
            ${timeLabel ? `<div class="text-[11px] text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-1"><i class="fa-regular fa-clock"></i> ${timeLabel}</div>` : ''}
            <button type="button" data-enter-assigned-room="${escapeHtml(room.id)}" data-room-has-pwd="${(room.hasPassword || room.password) ? '1' : '0'}" class="w-full py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-indigo-600 hover:from-rose-500 hover:to-indigo-500 text-white text-xs font-black transition shadow-lg shadow-rose-600/25 flex items-center justify-center gap-2 hover:scale-[1.01] active:scale-[0.98]">
              <i class="fa-solid fa-rocket"></i> ${(room.hasPassword || room.password) ? 'Nhập Mật Khẩu & Vào Thi' : 'Vào Làm Bài Ngay'}
            </button>
          </div>
        </div>
      `;
    }

    if (isCompleted) {
      const score = Number(record.score) || 0;
      const scoreColor = score >= 8.0 ? 'text-emerald-600 dark:text-emerald-400' : (score >= 5.0 ? 'text-blue-600 dark:text-blue-400' : 'text-amber-600 dark:text-amber-400');
      const displayMode = record.resultDisplayMode || room.resultDisplayMode || 'both';
      const isPrivileged = Auth.isTeacher() || Auth.isAdmin();
      const isHidden = !isPrivileged && displayMode === 'hidden';
      const isScoreOnly = !isPrivileged && displayMode === 'score_only';

      return `
        <div class="p-5 rounded-2xl border border-emerald-500/30 bg-emerald-50/20 dark:bg-emerald-950/10 shadow-sm flex flex-col justify-between space-y-4">
          <div class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold flex items-center gap-1">
                <i class="fa-solid fa-circle-check text-emerald-500"></i> ĐÃ HOÀN THÀNH
              </span>
              ${isHidden ? `
                <span class="text-xs font-bold font-mono px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300">
                  <i class="fa-solid fa-lock text-[10px] mr-1"></i>ĐÃ NỘP BÀI
                </span>
              ` : `
                <span class="text-sm font-black font-mono ${scoreColor}">
                  ${score.toFixed(1)} / 10đ
                </span>
              `}
            </div>

            <div>
              <h4 class="text-sm font-bold text-slate-800 dark:text-white line-clamp-2">
                ${escapeHtml(room.title)}
              </h4>
              <p class="text-[11px] text-slate-400 mt-1 flex items-center gap-2">
                ${isHidden ? `
                  <span>Đã lưu vào Sổ điểm</span>
                ` : `
                  <span>Đúng ${record.correctCount || 0}/${record.totalQuestions || 0} câu</span>
                `}
                <span>•</span>
                <span>${record.submittedAt ? new Date(record.submittedAt).toLocaleDateString('vi-VN') : ''}</span>
              </p>
            </div>
          </div>

          <div class="pt-2 border-t border-slate-100 dark:border-slate-800">
            <button type="button" data-view-assigned-result="${escapeHtml(record.id || room.id)}" class="w-full py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold transition flex items-center justify-center gap-1.5">
              ${isHidden ? `
                <i class="fa-solid fa-receipt text-purple-500"></i> Xem Biên Bản Nộp Bài
              ` : (isScoreOnly ? `
                <i class="fa-solid fa-chart-simple text-blue-500"></i> Xem Điểm Số Của Bạn
              ` : `
                <i class="fa-solid fa-eye text-blue-500"></i> Xem Lại Kết Quả & Đáp Án
              `)}
            </button>
          </div>
        </div>
      `;
    }

    if (isUpcoming) {
      return `
        <div class="p-5 rounded-2xl border border-amber-500/30 bg-amber-50/20 dark:bg-amber-950/10 shadow-sm flex flex-col justify-between space-y-4 opacity-90">
          <div class="space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold flex items-center gap-1">
                <i class="fa-solid fa-clock"></i> SẮP MỞ ĐỀ
              </span>
              <span class="text-xs font-mono text-slate-400">${durationText}</span>
            </div>

            <div>
              <h4 class="text-sm font-bold text-slate-800 dark:text-white line-clamp-2">
                ${escapeHtml(room.title)}
              </h4>
              <p class="text-[11px] text-slate-400 mt-1">
                Thầy/Cô: ${escapeHtml(teacherName)}
              </p>
            </div>
          </div>

          <div class="space-y-2 pt-2 border-t border-amber-200/40 dark:border-amber-900/40">
            <div class="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
              Mở lúc: ${start ? start.toLocaleString('vi-VN') : 'Đang cập nhật'}
            </div>
            <button type="button" disabled class="w-full py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 text-xs font-medium cursor-not-allowed">
              Chưa Đến Giờ Mở Thi
            </button>
          </div>
        </div>
      `;
    }

    // isExpired
    return `
      <div class="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 shadow-sm flex flex-col justify-between space-y-4 opacity-60">
        <div class="space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2.5 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
              ĐÃ HẾT HẠN
            </span>
            <span class="text-xs font-mono text-slate-400">Mã: ${escapeHtml(room.id)}</span>
          </div>

          <div>
            <h4 class="text-sm font-bold text-slate-700 dark:text-slate-300 line-clamp-2">
              ${escapeHtml(room.title)}
            </h4>
            <p class="text-[11px] text-slate-400 mt-1">Đã đóng đề lúc: ${end ? end.toLocaleDateString('vi-VN') : ''}</p>
          </div>
        </div>

        <div class="pt-2 border-t border-slate-200 dark:border-slate-700">
          <button type="button" disabled class="w-full py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 text-xs font-medium cursor-not-allowed">
            Đã Kết Thúc Đợt Thi
          </button>
        </div>
      </div>
    `;
  },

  bindStudentAssignedTasksEvents(container) {
    // 1. Vào làm bài (nếu phòng có mật khẩu, chuyển sang ô nhập mật khẩu — KHÔNG tự điền mật khẩu)
    container.querySelectorAll('[data-enter-assigned-room]').forEach(btn => {
      btn.onclick = () => {
        const roomId = btn.getAttribute('data-enter-assigned-room');
        const hasPwd = btn.getAttribute('data-room-has-pwd') === '1';
        this.enterRoomDirectly(roomId, { hasPassword: hasPwd });
      };
    });

    // 2. Xem lại kết quả bài đã thi
    container.querySelectorAll('[data-view-assigned-result]').forEach(btn => {
      btn.onclick = async () => {
        const targetId = btn.getAttribute('data-view-assigned-result');
        const history = Storage.getExamHistory();
        const record = history.find(h => h.id === targetId || h.roomId === targetId);
        if (record) {
          const grade = record.grade || this.currentGrade || '12';
          await this.loadGradeData(grade);
          const questions = [...(this.gradeCache[grade] || [])];
          await this.switchTab('exam-room');
          const roomEl = document.getElementById('view-exam-room');
          Exam.init(roomEl, questions, this.manifest);
          Exam.viewSavedResult(record);
        } else {
          this.switchTab('history');
        }
      };
    });

    // 3. Vào lớp Live Video trực tuyến
    container.querySelectorAll('[data-home-join-live]').forEach(btn => {
      btn.onclick = async () => {
        const liveId = btn.getAttribute('data-home-join-live');
        const lv = await getLiveVideo();
        await lv.handleJoinRoomSubmit(liveId);
      };
    });

    // 4. Đóng phòng Live Video trực tuyến (Dành cho Admin & GV)
    container.querySelectorAll('[data-home-close-live]').forEach(btn => {
      btn.onclick = async () => {
        const liveId = btn.getAttribute('data-home-close-live');
        if (await confirmDialog(`Bạn có chắc chắn muốn đóng / kết thúc phòng trực tuyến "${liveId}"?`)) {
          if (window.LiveVideo && typeof window.LiveVideo.closeOrDeleteRoom === 'function') {
            await window.LiveVideo.closeOrDeleteRoom(liveId, false);
            this.renderStudentAssignedTasks();
          }
        }
      };
    });
  },

  async enterRoomDirectly(roomId, opts = {}) {
    if (!roomId) return;
    const hasPassword = typeof opts === 'object' && opts !== null ? Boolean(opts.hasPassword) : Boolean(opts);
    const isPrivileged = Boolean(Auth.isTeacher() || Auth.isAdmin());
    await this.switchTab('exam-setup');

    setTimeout(async () => {
      const idInput = document.getElementById('input-enter-room-id');
      const pwdInput = document.getElementById('input-enter-room-pwd');
      const btnEnter = document.getElementById('btn-enter-room-exam');

      if (idInput) idInput.value = roomId.trim().toUpperCase();
      if (pwdInput) pwdInput.value = '';

      if (hasPassword && !isPrivileged) {
        if (pwdInput) pwdInput.focus();
        showToast('Phòng thi có mật khẩu bảo mật — em hãy nhập mật khẩu do Thầy/Cô cung cấp rồi bấm Vào thi.', 'info', { duration: 5000 });
        return;
      }

      if (btnEnter) {
        btnEnter.click();
      }
    }, 150);
  },

  async renderEmasiExamsHub(containerId = 'home-emasi-exams-hub') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const data = await loadEmasiExams();
    const exams = Array.isArray(data?.exams) ? data.exams : [];
    if (exams.length === 0) {
      container.innerHTML = '';
      return;
    }

    const currentUser = Auth.getCurrentUser();
    const isLoggedStudent = Auth.isLoggedIn() && Auth.isStudent();
    const studentGrade = isLoggedStudent ? resolveUserGrade(currentUser) : null;

    if (!this._emasiFilterManual && studentGrade) {
      this.emasiGradeFilter = studentGrade;
    } else if (!this.emasiGradeFilter) {
      this.emasiGradeFilter = 'all';
    }
    if (this.emasiShuffle === undefined) this.emasiShuffle = true;

    const history = isLoggedStudent ? Storage.getUserExamHistory(currentUser) : Storage.getExamHistory();
    const visibleGrades = this.emasiGradeFilter === 'all' ? ['10', '11', '12'] : [this.emasiGradeFilter];

    const studentBannerLine = (isLoggedStudent && studentGrade)
      ? `<div class="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-white/15 border border-white/20 text-xs font-bold text-white">
          <i class="fa-solid fa-user-check text-emerald-300"></i>
          <span>Đề thi thử cho <b>${escapeHtml(currentUser.fullName || 'Học sinh')}</b> • ${escapeHtml(currentUser.className ? `Lớp ${currentUser.className}` : `Khối ${studentGrade}`)}${currentUser.school ? ` (${escapeHtml(currentUser.school)})` : ''}</span>
        </div>`
      : '';

    const gradeFilterButtons = [
      { key: 'all', label: 'Tất cả (12 đề)' },
      { key: '10', label: 'Khối 10 (4 đề)' },
      { key: '11', label: 'Khối 11 (4 đề)' },
      { key: '12', label: 'Khối 12 (4 đề)' }
    ];

    const gradeSectionsHtml = visibleGrades.map(g => {
      const gradeExams = exams.filter(ex => ex.grade === g);
      if (gradeExams.length === 0) return '';
      const scope = gradeExams[0]?.scope || '';
      const accentBorder = g === '10' ? 'border-emerald-200 dark:border-emerald-800/60' : (g === '11' ? 'border-blue-200 dark:border-blue-800/60' : 'border-purple-200 dark:border-purple-800/60');
      const badgeCls = g === '10'
        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
        : (g === '11'
          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
          : 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300');
      const btnCls = g === '10'
        ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/20'
        : (g === '11'
          ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-500/20'
          : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/20');

      return `
        <div class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="px-3 py-1 rounded-xl text-xs font-black ${badgeCls}">
                Tin học Khối ${escapeHtml(g)}
              </span>
              <span class="text-xs font-semibold text-slate-600 dark:text-slate-300">
                ${escapeHtml(scope)}
              </span>
            </div>
            <span class="text-[11px] font-bold text-slate-400">
              ${gradeExams.length} đề thi thử • 28 câu/đề
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            ${gradeExams.map(ex => {
              const st = getEmasiExamStats(ex.id, history);
              const timeText = `${ex.duration || 50} phút`;
              return `
                <div class="bg-white dark:bg-slate-800 rounded-2xl border ${accentBorder} p-4 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-3">
                  <div class="space-y-2">
                    <div class="flex items-center justify-between gap-2">
                      <span class="px-2.5 py-0.5 rounded-lg text-[11px] font-black ${badgeCls}">
                        ${escapeHtml(ex.shortTitle || `Đề số ${ex.number}`)}
                      </span>
                      <span class="text-[11px] font-mono font-bold text-slate-400">
                        ${ex.totalQuestions || 28} câu • ${timeText}
                      </span>
                    </div>

                    <h4 class="text-sm font-extrabold text-slate-800 dark:text-white leading-snug">
                      ${escapeHtml(ex.subtitle || ex.title)}
                    </h4>

                    <p class="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      24 câu Trắc nghiệm (6đ) + 4 câu Đúng/Sai (4đ)
                    </p>
                  </div>

                  <div class="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-700/70">
                    ${st.attempts > 0 ? `
                      <div class="flex items-center justify-between text-[11px] font-bold">
                        <span class="text-slate-500 dark:text-slate-400">Đã làm ${st.attempts} lần</span>
                        <span class="text-emerald-600 dark:text-emerald-400 font-mono">Cao nhất: ${st.bestScore.toFixed(2)}đ</span>
                      </div>
                    ` : `
                      <div class="text-[11px] font-medium text-slate-400">
                        <i class="fa-solid fa-infinity text-blue-500 mr-1"></i> Mở tự do • Không giới hạn lượt
                      </div>
                    `}
                    <button type="button" data-start-emasi-exam="${escapeHtml(ex.id)}" class="w-full py-2.5 px-3 rounded-xl ${btnCls} text-white text-xs font-black transition shadow-md flex items-center justify-center gap-1.5 hover:scale-[1.01] active:scale-[0.98]">
                      <i class="fa-solid fa-play text-[10px]"></i>
                      <span>${st.attempts > 0 ? 'Làm lại đề ngay' : 'Làm đề ngay'}</span>
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');

    container.innerHTML = `
      <div class="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg overflow-hidden">
        <!-- Header nổi bật EMASI -->
        <div class="bg-gradient-to-br from-slate-900 via-indigo-950 to-blue-950 text-white p-5 sm:p-6 space-y-4">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div class="space-y-1.5">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-3 py-1 rounded-full bg-white/15 text-white text-[11px] font-black uppercase tracking-wider border border-white/20">
                  <i class="fa-solid fa-graduation-cap text-amber-300 mr-1"></i> EMASI Nam Long • Cuối HK1 (2026–2027)
                </span>
                <span class="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-bold border border-white/15">
                  <i class="fa-solid fa-infinity mr-1"></i> Đăng nhập để làm bài • Không giới hạn lượt
                </span>
              </div>
              <h2 class="text-xl sm:text-2xl font-black tracking-tight text-white">
                Bộ 12 Đề Thi Thử Tin Học (Khối 10 • 11 • 12)
              </h2>
              <p class="text-xs sm:text-sm text-blue-200 leading-relaxed max-w-3xl">
                Biên soạn đầy đủ từ 3 Đề cương ôn tập Cuối Học kì I (SGK Kết nối tri thức). Thi thử 50 phút như thi thật, bật chống gian lận và yêu cầu chọn đủ tất cả câu hỏi trước khi nộp bài.
              </p>
              ${studentBannerLine}
            </div>

            <!-- Bộ lọc khối -->
            <div class="flex flex-wrap items-center gap-1.5 bg-black/20 p-1.5 rounded-2xl border border-white/15 shrink-0 self-start lg:self-center">
              ${gradeFilterButtons.map(b => {
                const active = this.emasiGradeFilter === b.key;
                return `
                  <button type="button" data-emasi-grade-filter="${b.key}" class="px-3 py-1.5 rounded-xl text-xs font-bold transition ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-200 hover:bg-white/20'}">
                    ${b.label}
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Quy chế & Tùy chọn thi thử chuẩn thi thật -->
          <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/15 text-xs">
            <div class="flex flex-wrap items-center gap-3 text-slate-200">
              <span class="inline-flex items-center gap-1.5 font-semibold"><i class="fa-regular fa-clock text-amber-300"></i> Thời gian: 50 phút</span>
              <span class="inline-flex items-center gap-1.5 font-semibold"><i class="fa-solid fa-shield-halved text-emerald-300"></i> Chống gian lận (tối đa 3 lần)</span>
              <span class="inline-flex items-center gap-1.5 font-semibold"><i class="fa-solid fa-list-check text-blue-300"></i> Chọn đủ 28/28 câu mới được nộp</span>
            </div>
            <label class="flex items-center gap-2 cursor-pointer font-semibold text-slate-200 select-none">
              <input type="checkbox" data-emasi-opt="shuffle" ${this.emasiShuffle ? 'checked' : ''} class="w-4 h-4 rounded text-blue-500 cursor-pointer" />
              <span><i class="fa-solid fa-shuffle text-amber-300 mr-1"></i> Đảo câu hỏi & phương án (A, B, C, D)</span>
            </label>
          </div>
        </div>

        <!-- Danh sách các đề thi theo khối -->
        <div class="p-5 sm:p-6 space-y-6 bg-slate-50 dark:bg-slate-900">
          ${gradeSectionsHtml}
        </div>
      </div>
    `;

    // Gắn sự kiện lọc khối
    container.querySelectorAll('[data-emasi-grade-filter]').forEach(btn => {
      btn.onclick = () => {
        this._emasiFilterManual = true;
        this.emasiGradeFilter = btn.getAttribute('data-emasi-grade-filter') || 'all';
        this.renderEmasiExamsHub('home-emasi-exams-hub');
        this.renderEmasiExamsHub('practice-emasi-exams-hub');
      };
    });

    // Gắn sự kiện tùy chọn đảo câu
    container.querySelectorAll('[data-emasi-opt]').forEach(cb => {
      cb.onchange = () => {
        const opt = cb.getAttribute('data-emasi-opt');
        if (opt === 'shuffle') this.emasiShuffle = cb.checked;
        this.renderEmasiExamsHub('home-emasi-exams-hub');
        this.renderEmasiExamsHub('practice-emasi-exams-hub');
      };
    });

    // Gắn sự kiện mở đề thi thử
    container.querySelectorAll('[data-start-emasi-exam]').forEach(btn => {
      btn.onclick = async () => {
        const examId = btn.getAttribute('data-start-emasi-exam');
        await this.startEmasiMockExam(examId);
      };
    });
  },

  async startEmasiMockExam(examId) {
    const exam = await getEmasiExamById(examId);
    if (!exam || !Array.isArray(exam.questions) || exam.questions.length === 0) {
      showToast('Không tìm thấy dữ liệu đề thi thử này!', 'error');
      return;
    }

    const doShuffle = this.emasiShuffle !== false;

    await this.startExam({
      type: 'bgd_2025',
      emasiExamId: exam.id,
      title: exam.title,
      grade: exam.grade,
      duration: exam.duration || 50,
      count: exam.questions.length,
      examCode: exam.examCode || `${exam.grade}0${exam.number}`,
      fixedQuestions: exam.questions,
      preservePartOrder: true,
      requireAllAnswered: true,
      shuffleQuestions: doShuffle,
      shuffleOptions: doShuffle,
      antiCheat: {
        enabled: true,
        maxViolations: 3,
        enforceFullscreen: true,
        preventTabSwitch: true,
        disableCopyPaste: true,
        blockDevTools: true,
        detectSplitScreen: true
      }
    });
  },
};
