import { ensureXLSX, ensureMammoth } from './lazy-libs.js?v=20261212_347';
/**
 * TIN HỌC HUB - EXAM ROOMS & ASSIGNMENT CONTROLLER
 * Quản lý giao đề thi theo khung giờ, trường học, lớp học, mật khẩu và chống gian lận cho Giáo viên & Admin
 */

import { Storage, CURRENT_BUILD } from './storage.js?v=20261212_347';
import { Auth, SCHOOLS_DATA } from './auth.js?v=20261212_347';
import { escapeHtml, genId, shuffle } from './utils.js?v=20261212_347';
import { loadGrade } from './core/grade-data.js?v=20261212_347';
import { alertDialog, confirmDialog } from './ui/dialog.js?v=20261212_347';
import { apiJson } from './api.js?v=20261212_347';
import { normalizeQuestionForGrading, parseTrueFalseAnswer, filterIndependentQuestions } from './core/question.js?v=20261212_347';
import { VersionGuard } from './core/version-guard.js?v=20261212_347';

/**
 * Cấu hình đề thi cho học sinh vào phòng — NGUỒN DUY NHẤT (trước đây 2 handler tự ghép và
 * handler đang chạy truyền nhầm `questionCount` nên generateExam bỏ qua số câu của phòng).
 */
export function buildRoomExamConfig(room) {
  const fixed = Array.isArray(room.fixedQuestions) && room.fixedQuestions.length > 0
    ? room.fixedQuestions.map(q => normalizeQuestionForGrading(q))
    : null;
  const type = room.type || 'bgd_2025';
  const count = parseInt(room.questionCount, 10);
  return {
    type,
    title: room.title,
    grade: room.grade,
    duration: room.duration || 50,
    roomId: room.id,
    roomTitle: room.title,
    topic: room.topic || null,
    lesson: room.lesson || null,
    contentScope: room.contentScope || (fixed ? 'questions' : (room.selectedLessons?.length ? 'custom' : 'all')),
    selectedTopics: room.selectedTopics || null,
    selectedLessons: room.selectedLessons || null,
    fixedQuestions: fixed,
    count: count > 0 ? count : (fixed ? fixed.length : (type === 'bgd_2025' ? 28 : 30)),
    shuffleQuestions: room.shuffleQuestions !== false,
    shuffleOptions: room.shuffleOptions !== false,
    // Mã đề riêng (mặc định): để trống -> generateExam tự cấp mã ngẫu nhiên cho từng học sinh
    examCode: room.randomExamCode === false ? String(room.examCode || '101') : undefined,
    resultDisplayMode: room.resultDisplayMode || 'both',
    antiCheat: room.antiCheat || { enabled: false }
  };
}

const JOIN_TIMEOUT_MS = 10000;

function withTimeout(promise, ms) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Quá thời gian chờ')), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

export const ExamRooms = {
  container: null,
  manifest: null,
  filterGrade: 'all',
  filterSchool: 'all',
  filterSearch: '',
  currentScope: 'all',
  selectedQuestionsMap: new Map(),
  loadedGradeQuestions: [],
  gradeQuestionsCache: {},
  importedQuestionsList: [],
  onlyViewSelected: false,
  activeImportTab: 'word',
  isJoining: false,
  _guardAttached: false,

  sanitizePin(rawPin) {
    if (!rawPin) return '';
    // Auto-trim whitespace, convert to uppercase, strip non-alphanumeric chars
    return String(rawPin).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  },

  setupPinJoinGuard() {
    if (this._guardAttached || typeof document === 'undefined') return;
    this._guardAttached = true;

    // Lắng nghe sự kiện click trên toàn document (giai đoạn capture) để chặn ngay duplicate click / spam
    document.addEventListener('click', async (e) => {
      const btn = e.target.closest('#btn-enter-room-exam');
      if (!btn) return;

      // 1. Chống duplicate join requests bằng atomic lock isJoining
      if (this.isJoining) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }

      const roomIdInput = document.getElementById('input-enter-room-id');
      const pwdInput = document.getElementById('input-enter-room-pwd');
      const rawCode = roomIdInput ? roomIdInput.value : '';
      const sanitizedPin = this.sanitizePin(rawCode);

      // Tự động chuẩn hóa và cập nhật ô input
      if (roomIdInput) roomIdInput.value = sanitizedPin;

      if (!sanitizedPin) {
        e.preventDefault();
        e.stopImmediatePropagation();
        alertDialog('Em vui lòng nhập Mã bài kiểm tra hoặc mã PIN do Thầy/Cô cung cấp nhé!');
        roomIdInput?.focus();
        return;
      }

      const pwd = pwdInput ? pwdInput.value.trim() : '';

      // Khóa và chuyển trạng thái nút sang spinner
      this.isJoining = true;
      btn.disabled = true;
      const prevHtml = btn.dataset.prevHtml || btn.innerHTML;
      btn.dataset.prevHtml = prevHtml;
      btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang vào phòng...';

      try {
        e.preventDefault();
        e.stopImmediatePropagation();

        const currentUser = (typeof Auth !== 'undefined' && typeof Auth.getCurrentUser === 'function') ? Auth.getCurrentUser() : null;
        const isPrivileged = Boolean(currentUser && (currentUser.role === 'admin' || currentUser.role === 'teacher'));

        // Xác thực mật khẩu, thời gian & nhận đề ĐÃ GỠ ĐÁP ÁN hoàn toàn qua Worker API (/api/exam/enter)
        let enteredRoom = null;
        try {
          // Quá JOIN_TIMEOUT_MS thì bỏ hẳn lượt này: phản hồi đến muộn không được mở đề sau khi đã báo lỗi
          const serverRes = await withTimeout(apiJson('/api/exam/enter', {
            method: 'POST',
            body: {
              roomId: sanitizedPin,
              password: pwd,
              clientBuild: CURRENT_BUILD,
              studentProfile: {
                grade: currentUser?.grade || '',
                school: currentUser?.school || '',
                className: currentUser?.className || ''
              }
            },
            timeoutMs: JOIN_TIMEOUT_MS
          }), JOIN_TIMEOUT_MS);

          if (serverRes && serverRes.ok && serverRes.data && serverRes.data.valid && serverRes.data.room) {
            enteredRoom = {
              ...serverRes.data.room,
              ...(Array.isArray(serverRes.data.fixedQuestions) && serverRes.data.fixedQuestions.length > 0
                ? { fixedQuestions: serverRes.data.fixedQuestions }
                : {})
            };
          } else if (serverRes && (serverRes.status === 426 || serverRes.data?.code === 'OUTDATED_CLIENT')) {
            await VersionGuard.handleOutdatedBuild(serverRes.data?.serverBuild);
            return;
          } else if (serverRes && serverRes.status === 401) {
            alertDialog('Phiên đăng nhập máy chủ đã hết hạn hoặc chưa sẵn sàng.\nEm hãy đăng xuất rồi đăng nhập lại (Google hoặc Email/Mật khẩu) trước khi vào phòng thi nhé!');
            return;
          } else if (serverRes && serverRes.data && serverRes.data.message) {
            alertDialog(`⚠️ KHÔNG THỂ VÀO KIỂM TRA:\n${serverRes.data.message}`);
            return;
          } else {
            alertDialog('⚠️ KHÔNG THỂ VÀO KIỂM TRA:\nMáy chủ không thể xác thực phòng thi lúc này. Vui lòng thử lại.');
            return;
          }
        } catch (netErr) {
          console.warn('Lỗi kết nối /api/exam/enter:', netErr);
          if (isPrivileged) {
            // Chỉ Giáo viên/Admin mới được mở xem thử phòng thi đã lưu cục bộ khi mất mạng
            const access = Storage.validateRoomAccess(sanitizedPin, pwd, currentUser);
            if (!access.valid) {
              alertDialog(`⚠️ KHÔNG THỂ VÀO KIỂM TRA:\n${access.message}`);
              return;
            }
            enteredRoom = access.room;
          } else {
            alertDialog('Không thể kết nối máy chủ để xác thực phòng thi. Em vui lòng kiểm tra kết nối mạng rồi thử lại nhé!');
            return;
          }
        }

        // Đang làm dở chính phòng này (đóng tab, tải lại trang): làm tiếp bài cũ với giờ cũ, không phát đề mới
        const saved = isPrivileged ? null : Storage.getActiveExamSession();
        if (enteredRoom && saved && saved.examConfig?.roomId === enteredRoom.id && window.AppInstance?.resumeActiveExam) {
          await window.AppInstance.resumeActiveExam(saved);
        } else if (enteredRoom && window.AppInstance && typeof window.AppInstance.startExam === 'function') {
          await window.AppInstance.startExam(buildRoomExamConfig(enteredRoom));
        }
      } catch (err) {
        console.error('Lỗi khi vào phòng kiểm tra:', err);
        alertDialog('Có lỗi xảy ra khi kết nối phòng thi. Em vui lòng kiểm tra mạng rồi thử lại.');
      } finally {
        this.isJoining = false;
        btn.disabled = false;
        btn.innerHTML = prevHtml;
        delete btn.dataset.prevHtml;
      }
    }, true);
  },

  init(containerEl, manifest = null) {
    this.container = containerEl;
    if (manifest) this.manifest = manifest;
    this.render();
    this.bindGlobalEvents();
    this.setupPinJoinGuard();
  },

  setManifest(manifest) {
    this.manifest = manifest;
  },

  render() {
    if (!this.container) return;

    // Kiểm tra quyền hạn: Chỉ Giáo viên (GV) & Quản trị viên (Admin)
    if (!Auth.isTeacher() && !Auth.isAdmin()) {
      this.container.innerHTML = `
        <div class="text-center py-20 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-8 shadow-sm max-w-xl mx-auto">
          <div class="w-16 h-16 rounded-3xl bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center text-3xl mx-auto mb-4">
            <i class="fa-solid fa-chalkboard-user"></i>
          </div>
          <h3 class="text-lg font-bold text-slate-800 dark:text-white mb-2">
            Quản Lý Phòng Thi & Giao Đề (Dành Cho Giáo Viên & Admin)
          </h3>
          <p class="text-xs text-slate-500 max-w-md mx-auto mb-6 leading-relaxed">
            Học sinh vui lòng vào mục <b>Thi thử</b> để nhập Mã phòng thi và Mật khẩu làm bài do Thầy Cô cung cấp.
          </p>
          <button onclick="window.AppInstance.switchTab('exam-setup')" class="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-emerald-500/20">
            <i class="fa-solid fa-stopwatch mr-1.5"></i> Đến trang Thi thử & Nhập mã phòng
          </button>
        </div>
      `;
      return;
    }

    const allRooms = Storage.getExamRooms();
    const now = new Date();

    // Phân quyền phạm vi giáo viên (Teacher Scoping)
    const currentUser = Auth.getCurrentUser();
    const isTeacher = Auth.isTeacher() && !Auth.isAdmin();
    const assignedSchools = isTeacher ? Storage.getTeacherAssignedSchools(currentUser?.email) : [];
    const hasAssignments = isTeacher && assignedSchools.length > 0;

    let scopedRooms = allRooms;
    if (hasAssignments) {
      scopedRooms = allRooms.filter(r => {
        const isCreator = r.createdBy && currentUser?.email && (r.createdBy.toLowerCase() === currentUser.email.toLowerCase());
        const isAssigned = Storage.isTeacherAssignedToClass(currentUser, r.targetSchool, r.grade, r.targetClass);
        return isCreator || isAssigned;
      });
    }

    // Lọc phòng thi theo bộ lọc của giáo viên
    const filteredRooms = scopedRooms.filter(room => {
      if (this.filterGrade !== 'all' && room.grade !== this.filterGrade) {
        return false;
      }
      if (this.filterSchool !== 'all') {
        const target = room.targetSchool || 'all';
        if (target !== 'all' && target !== this.filterSchool) {
          return false;
        }
      }
      if (this.filterSearch) {
        const query = this.filterSearch.toLowerCase();
        const matchTitle = (room.title || '').toLowerCase().includes(query);
        const matchId = (room.id || '').toLowerCase().includes(query);
        if (!matchTitle && !matchId) return false;
      }
      return true;
    });

    this.container.innerHTML = `
      <div class="space-y-6">
        <!-- Top Action Bar -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <div>
            <h2 class="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-chalkboard-user text-emerald-600"></i> Quản Lý Phòng Thi & Giao Đề Chuẩn
            </h2>
            <p class="text-xs text-slate-400 mt-1">
              Giao bài theo từng trường, khối lớp và lớp học cụ thể • Cấp mật khẩu và kích hoạt giám sát chống gian lận
            </p>
          </div>

          <div class="flex items-center gap-2 self-start sm:self-auto shrink-0">
            <button id="btn-refresh-rooms-cloud" class="px-3.5 py-2.5 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-2xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs">
              <i class="fa-solid fa-cloud-arrow-down"></i> Tải từ Cloud
            </button>
            <button id="btn-create-room" class="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl text-xs font-bold transition shadow-md shadow-emerald-500/20 flex items-center gap-2">
              <i class="fa-solid fa-plus"></i> Tạo Phòng Thi Mới
            </button>
          </div>
        </div>

        <!-- Filter Bar -->
        <div class="p-4 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs">
          <div class="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
            <!-- Lọc theo Khối -->
            <div class="flex items-center gap-1.5">
              <span class="text-slate-400 font-bold">Khối:</span>
              <select aria-label="Lọc phòng thi theo khối" id="rooms-filter-grade" class="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-700 dark:text-slate-300">
                <option value="all" ${this.filterGrade === 'all' ? 'selected' : ''}>Tất cả khối</option>
                <option value="12" ${this.filterGrade === '12' ? 'selected' : ''}>Khối 12</option>
                <option value="11" ${this.filterGrade === '11' ? 'selected' : ''}>Khối 11</option>
                <option value="10" ${this.filterGrade === '10' ? 'selected' : ''}>Khối 10</option>
              </select>
            </div>

            <!-- Lọc theo Trường -->
            <div class="flex items-center gap-1.5">
              <span class="text-slate-400 font-bold">Trường:</span>
              <select aria-label="Lọc phòng thi theo trường" id="rooms-filter-school" class="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-700 dark:text-slate-300">
                <option value="all" ${this.filterSchool === 'all' ? 'selected' : ''}>Tất cả trường</option>
                ${(hasAssignments ? assignedSchools : Object.keys(Storage.getSchoolsData())).map(s => `
                  <option value="${escapeHtml(s)}" ${this.filterSchool === s ? 'selected' : ''}>${escapeHtml(s)}</option>
                `).join('')}
              </select>
            </div>

            <!-- Tìm kiếm -->
            <div class="relative flex-1 min-w-[180px]">
              <i class="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
              <input aria-label="Tìm phòng thi" type="text" id="rooms-filter-search" value="${escapeHtml(this.filterSearch)}" placeholder="Tìm theo tên bài hoặc mã phòng..." class="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500" />
            </div>
          </div>

          <div class="text-slate-400 font-mono text-[11px] shrink-0">
            Hiển thị <b>${filteredRooms.length}</b> / ${allRooms.length} phòng thi
          </div>
        </div>

        <!-- Room Cards List -->
        ${filteredRooms.length === 0 ? `
          <div class="text-center py-16 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-8">
            <i class="fa-solid fa-folder-open text-4xl text-slate-300 dark:text-slate-600 mb-3"></i>
            <h3 class="text-base font-bold text-slate-700 dark:text-slate-300">
              ${allRooms.length === 0 ? 'Chưa có phòng thi nào được tạo' : 'Không tìm thấy phòng thi phù hợp với bộ lọc'}
            </h3>
            <p class="text-xs text-slate-400 mt-1 max-w-sm mx-auto mb-4">
              ${allRooms.length === 0 ? 'Hãy nhấn nút "Tạo Phòng Thi Mới" để giao đề thi kèm mật khẩu và đối tượng học sinh nhận bài.' : 'Thử đổi lựa chọn Khối lớp, Trường học hoặc xóa từ khóa tìm kiếm.'}
            </p>
            ${allRooms.length === 0 ? `
              <button id="btn-create-room-empty" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-sm">
                Tạo phòng thi đầu tiên
              </button>
            ` : ''}
          </div>
        ` : `
          <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
            ${filteredRooms.map(room => {
              const start = room.startTime ? new Date(room.startTime) : null;
              const end = room.endTime ? new Date(room.endTime) : null;
              
              let statusBadge = { text: 'Đang mở đề', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300' };
              if (start && now < start) {
                statusBadge = { text: 'Sắp mở đề', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300' };
              } else if (end && now > end) {
                statusBadge = { text: 'Đã đóng đề', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 border-slate-300' };
              }

              const antiCheat = room.antiCheat || { enabled: false };

              // Dạng đề thi
              let examTypeLabel = '🏛️ Chuẩn Bộ GD 2025 (28 câu = 10đ)';
              if (room.type === 'by_topic') {
                examTypeLabel = `📁 Theo Chủ đề: ${room.topic || 'Tổng hợp'}`;
              } else if (room.type === 'by_lesson') {
                examTypeLabel = `📖 Theo Bài: ${room.lesson || 'Tổng hợp'}`;
              } else if (room.type === 'custom') {
                examTypeLabel = `⚙️ Ma trận tự chọn (${room.questionCount || 30} câu)`;
              }

              // Đối tượng trường & lớp
              const schoolLabel = (!room.targetSchool || room.targetSchool === 'all')
                ? 'Mọi trường (Công khai)'
                : room.targetSchool;

              const classLabel = (!room.targetClass || room.targetClass === 'all')
                ? 'Tất cả các lớp'
                : `Lớp ${room.targetClass}`;

              return `
                <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow-md transition space-y-4 relative flex flex-col justify-between">
                  <div>
                    <!-- Header Card -->
                    <div class="flex items-start justify-between gap-3 mb-3">
                      <div>
                        <div class="flex items-center gap-1.5 flex-wrap mb-1.5">
                          <span class="inline-block px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border ${statusBadge.cls}">
                            ${statusBadge.text}
                          </span>
                          <span class="inline-block px-2.5 py-0.5 rounded-lg text-[10px] font-bold bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                            Khối ${escapeHtml(room.grade)}
                          </span>
                        </div>
                        <h3 class="text-base font-bold text-slate-800 dark:text-white leading-snug">
                          ${escapeHtml(room.title)}
                        </h3>
                        <p class="text-xs text-slate-400 mt-0.5">
                          Thời lượng: <b>${room.duration} phút</b> • ${escapeHtml(examTypeLabel)}
                        </p>
                        ${((room.fixedQuestions && room.fixedQuestions.length > 0) || room.hasFixedQuestions || Number(room.fixedQuestionCount) > 0) ? `
                          <div class="mt-2 flex flex-wrap items-center gap-1.5">
                            <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold text-[11px] border border-blue-200 dark:border-blue-800">
                              <i class="fa-solid fa-list-check text-[10px]"></i> Đề chọn đích danh (${(room.fixedQuestions && room.fixedQuestions.length) || room.fixedQuestionCount || room.questionCount || 0} câu)
                            </span>
                            <span class="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                              Giáo viên đã đọc và duyệt trực tiếp từng câu
                            </span>
                          </div>
                        ` : ((room.contentScope === 'custom' && room.selectedLessons && room.selectedLessons.length > 0) ? `
                          <div class="mt-2 flex flex-wrap items-center gap-1.5">
                            <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] border border-emerald-200 dark:border-emerald-800">
                              <i class="fa-solid fa-layer-group text-[10px]"></i> ${room.selectedLessons.length} bài học (${room.questionCount || 28} câu)
                            </span>
                            <span class="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                              ${escapeHtml(room.selectedLessons.slice(0, 2).map(l => (l.lesson.split(':')[0] || l.lesson) + ` (${l.count}c)`).join(', '))}${room.selectedLessons.length > 2 ? ` + ${room.selectedLessons.length - 2} bài khác` : ''}
                            </span>
                          </div>
                        ` : '')}
                      </div>

                      <!-- Room ID Badge -->
                      <div class="text-right shrink-0">
                        <span class="text-[10px] text-slate-400 block uppercase font-bold">Mã phòng</span>
                        <div class="flex items-center gap-1.5 mt-0.5">
                          <code class="px-2.5 py-1 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-mono font-black text-sm rounded-xl border border-blue-200 dark:border-blue-800">
                            ${escapeHtml(room.id)}
                          </code>
                          <button data-copy-room="${escapeHtml(room.id)}" class="p-1.5 text-slate-400 hover:text-blue-600 transition" title="Sao chép mã phòng">
                            <i class="fa-regular fa-copy text-xs"></i>
                          </button>
                        </div>
                      </div>
                    </div>

                    <!-- Room Assignment & Security Grid -->
                    <div class="p-3.5 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700/60 space-y-2 text-xs">
                      <!-- Trường & Lớp áp dụng -->
                      <div class="flex items-center justify-between text-slate-600 dark:text-slate-300 pb-2 border-b border-slate-200/50 dark:border-slate-800">
                        <span class="text-slate-400 flex items-center gap-1.5">
                          <i class="fa-solid fa-school text-emerald-500"></i> Đối tượng giao bài:
                        </span>
                        <span class="font-bold text-slate-800 dark:text-white text-right">
                          <span class="text-emerald-600 dark:text-emerald-400">${escapeHtml(schoolLabel)}</span>
                          <span class="text-slate-400 mx-1">•</span>
                          <span class="text-blue-600 dark:text-blue-400">${escapeHtml(classLabel)}</span>
                        </span>
                      </div>

                      <!-- Mật khẩu vào thi -->
                      <div class="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span class="text-slate-400 flex items-center gap-1.5">
                          <i class="fa-solid fa-key text-amber-500"></i> Mật khẩu:
                        </span>
                        <span class="font-mono font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                          <span class="room-pwd-masked" id="pwd-${escapeHtml(room.id)}">••••••</span>
                          <span class="room-pwd-plain hidden text-emerald-600 font-bold" id="pwd-plain-${escapeHtml(room.id)}">${escapeHtml(room.password || '(Không có)')}</span>
                          <button type="button" data-toggle-pwd="${escapeHtml(room.id)}" class="text-slate-400 hover:text-slate-600 text-[11px]">
                            <i class="fa-regular fa-eye"></i>
                          </button>
                        </span>
                      </div>

                      <!-- Thời gian mở / đóng -->
                      <div class="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span class="text-slate-400 flex items-center gap-1.5">
                          <i class="fa-regular fa-clock text-blue-500"></i> Thời gian mở:
                        </span>
                        <span class="font-medium">${start ? start.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : 'Không giới hạn'}</span>
                      </div>

                      <div class="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span class="text-slate-400 flex items-center gap-1.5">
                          <i class="fa-regular fa-calendar-xmark text-rose-500"></i> Thời gian đóng:
                        </span>
                        <span class="font-medium">${end ? end.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : 'Không giới hạn'}</span>
                      </div>

                      <!-- Chống liếc bài & Chống gian lận -->
                      <div class="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-800 text-[11px]">
                        <span class="text-slate-400 flex items-center gap-1.5">
                          <i class="fa-solid fa-shield-halved text-indigo-500"></i> Bảo vệ bài thi:
                        </span>
                        <div class="flex items-center gap-1.5 flex-wrap justify-end">
                          <span class="px-2 py-0.5 rounded font-bold ${antiCheat.enabled ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300' : 'bg-slate-100 text-slate-500'}">
                            ${antiCheat.enabled ? `Giám sát: Bật (Tối đa ${antiCheat.maxViolations || 3})` : 'Giám sát: Tắt'}
                          </span>
                          <span class="px-2 py-0.5 rounded font-bold ${room.randomExamCode ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' : 'bg-slate-100 text-slate-500'}">
                            ${room.randomExamCode ? '🎲 Mã đề riêng' : 'Mã đề chung'}
                          </span>
                        </div>
                      </div>

                      <!-- Công bố kết quả & đáp án -->
                      <div class="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-800 text-[11px]">
                        <span class="text-slate-400 flex items-center gap-1.5">
                          <i class="fa-solid fa-square-poll-vertical text-purple-500"></i> Công bố kết quả:
                        </span>
                        <span class="px-2 py-0.5 rounded font-bold ${
                          room.resultDisplayMode === 'hidden'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : (room.resultDisplayMode === 'score_only'
                              ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300')
                        }">
                          ${
                            room.resultDisplayMode === 'hidden'
                              ? '🔒 Không xem điểm & đáp án'
                              : (room.resultDisplayMode === 'score_only'
                                ? '📊 Chỉ xem điểm (Ẩn đáp án)'
                                : '👁️ Xem điểm & Đáp án')
                          }
                        </span>
                      </div>
                    </div>
                  </div>

                  <!-- Actions -->
                  <div class="pt-3 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between gap-2 flex-wrap">
                    <button data-share-room="${escapeHtml(room.id)}" class="px-3.5 py-1.5 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 text-blue-600 dark:text-blue-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-sm">
                      <i class="fa-solid fa-share-nodes text-[11px]"></i> Copy thông báo lớp
                    </button>

                    <div class="flex items-center gap-1.5">
                      <button data-edit-room="${escapeHtml(room.id)}" class="px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-600 dark:text-amber-300 text-xs font-bold rounded-xl transition flex items-center gap-1" title="Chỉnh sửa phòng thi">
                        <i class="fa-solid fa-pen text-[11px]"></i> Sửa
                      </button>
                      <button data-view-results="${escapeHtml(room.id)}" class="px-3 py-1.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition flex items-center gap-1">
                        <i class="fa-solid fa-chart-simple text-[11px]"></i> Điểm số
                      </button>
                      <button data-delete-room="${escapeHtml(room.id)}" class="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition" title="Xóa phòng thi này">
                        <i class="fa-regular fa-trash-can text-xs"></i>
                      </button>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    this.bindCardEvents();
  },

  bindCardEvents() {
    // Bộ lọc
    const filterGradeSel = this.container.querySelector('#rooms-filter-grade');
    const filterSchoolSel = this.container.querySelector('#rooms-filter-school');
    const filterSearchInput = this.container.querySelector('#rooms-filter-search');

    if (filterGradeSel) {
      filterGradeSel.onchange = (e) => {
        this.filterGrade = e.target.value;
        this.render();
      };
    }
    if (filterSchoolSel) {
      filterSchoolSel.onchange = (e) => {
        this.filterSchool = e.target.value;
        this.render();
      };
    }
    if (filterSearchInput) {
      filterSearchInput.oninput = (e) => {
        this.filterSearch = e.target.value.trim();
        this.render();
      };
    }

    // Nút đồng bộ phòng thi từ Cloud
    const btnRefreshCloud = this.container.querySelector('#btn-refresh-rooms-cloud');
    if (btnRefreshCloud) {
      btnRefreshCloud.onclick = async () => {
        btnRefreshCloud.disabled = true;
        btnRefreshCloud.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang tải...';
        if (window.CloudSync) await window.CloudSync.syncRooms();
        this.render();
      };
    }

    // Nút tạo phòng thi
    const btnCreate = this.container.querySelector('#btn-create-room');
    const btnCreateEmpty = this.container.querySelector('#btn-create-room-empty');
    if (btnCreate) btnCreate.onclick = () => this.openCreateModal();
    if (btnCreateEmpty) btnCreateEmpty.onclick = () => this.openCreateModal();

    // Toggle ẩn / hiện password
    this.container.querySelectorAll('[data-toggle-pwd]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-toggle-pwd');
        const masked = document.getElementById(`pwd-${id}`);
        const plain = document.getElementById(`pwd-plain-${id}`);
        if (masked && plain) {
          const isMaskedHidden = masked.classList.toggle('hidden');
          plain.classList.toggle('hidden', !isMaskedHidden);
          btn.innerHTML = isMaskedHidden ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
        }
      };
    });

    // Copy mã phòng
    this.container.querySelectorAll('[data-copy-room]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-copy-room');
        navigator.clipboard.writeText(id).then(() => {
          alertDialog(`Đã sao chép mã phòng thi: ${id}`);
        });
      };
    });

    // Copy thông báo gửi nhóm lớp
    this.container.querySelectorAll('[data-share-room]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-share-room');
        const room = Storage.getExamRoom(id);
        if (!room) return;

        const start = room.startTime ? new Date(room.startTime).toLocaleString('vi-VN') : 'Mở tự do';
        const end = room.endTime ? new Date(room.endTime).toLocaleString('vi-VN') : 'Không giới hạn';
        const directUrl = `${window.location.origin}${window.location.pathname}?room=${room.id}`;

        let typeDesc = 'Đề chuẩn Bộ GD&ĐT 2025 (28 câu = 10.0đ)';
        if (room.type === 'by_topic') typeDesc = `Trộn đề theo Chủ đề: ${room.topic || 'Tổng hợp'}`;
        else if (room.type === 'by_lesson') typeDesc = `Kiểm tra 15 phút theo Bài: ${room.lesson || 'Tổng hợp'}`;
        else if (room.type === 'custom') typeDesc = `Kiểm tra định kỳ (${room.questionCount || 30} câu)`;

        let scopeDesc = '';
        if ((room.fixedQuestions && room.fixedQuestions.length > 0) || room.hasFixedQuestions || Number(room.fixedQuestionCount) > 0) {
          scopeDesc = `\n📝 Đề thi do Giáo viên trực tiếp chọn lọc từng câu (${(room.fixedQuestions && room.fixedQuestions.length) || room.fixedQuestionCount || room.questionCount || 0} câu)`;
        } else if (room.contentScope === 'custom' && room.selectedLessons && room.selectedLessons.length > 0) {
          scopeDesc = `\n📚 Nội dung bài học kiểm tra (${room.selectedLessons.length} bài):\n` +
            room.selectedLessons.map((l, i) => `   ${i+1}. ${l.lesson} (${l.count} câu - ${l.weight || 0}%)`).join('\n');
        }

        const schoolDesc = (!room.targetSchool || room.targetSchool === 'all') ? 'Tất cả các trường' : room.targetSchool;
        const classDesc = (!room.targetClass || room.targetClass === 'all') ? `Tất cả các lớp Khối ${room.grade}` : `Lớp ${room.targetClass} (Khối ${room.grade})`;

        const msg = `📢 THÔNG BÁO KIỂM TRA MÔN TIN HỌC THPT
🏫 Trường áp dụng: ${schoolDesc}
🎓 Đối tượng: ${classDesc}
📝 Bài thi: ${room.title}
📑 Cấu trúc: ${typeDesc}${scopeDesc}
⏱ Thời gian làm bài: ${room.duration} phút
📅 Thời gian mở đề: ${start}
📅 Thời gian đóng đề: ${end}
🔑 MÃ PHÒNG THI: ${room.id}
🔒 MẬT KHẨU: ${room.password || 'Không có (vào tự do)'}
🛡 Giám sát chống gian lận: ${room.antiCheat?.enabled ? 'BẬT (Khóa chuyển tab/thoát toàn màn hình)' : 'Không'}
🎲 Chống liếc bài: ${room.randomExamCode ? 'Cấp mã đề riêng cho mỗi học sinh' : 'Mã đề tiêu chuẩn'}
📊 Công bố kết quả: ${room.resultDisplayMode === 'hidden' ? 'Bảo mật điểm số & đáp án (Chỉ Giáo viên xem)' : (room.resultDisplayMode === 'score_only' ? 'Biết điểm ngay, ẩn đáp án chi tiết' : 'Xem điểm & đáp án giải thích chi tiết')}
👉 Link vào thi trực tiếp: ${directUrl}
(Hoặc vào https://on-tap.nghiaedu.workers.dev/ -> Chọn mục "Thi Thử" -> Nhập Mã phòng & Mật khẩu)`;

        navigator.clipboard.writeText(msg).then(() => {
          alertDialog('Đã sao chép toàn bộ thông tin phòng thi vào bộ nhớ tạm!\nThầy Cô có thể dán (Paste) ngay vào nhóm Zalo hoặc Facebook của lớp.');
        });
      };
    });

    // Sửa phòng
    this.container.querySelectorAll('[data-edit-room]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-edit-room');
        const room = Storage.getExamRoom(id);
        if (room) this.openCreateModal(room);
      };
    });

    // Xem kết quả của phòng
    this.container.querySelectorAll('[data-view-results]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-view-results');
        window.dispatchEvent(new CustomEvent('filter-gradebook-by-room', { detail: { roomId: id } }));
      };
    });

    // Xóa phòng
    this.container.querySelectorAll('[data-delete-room]').forEach(btn => {
      btn.onclick = async () => {
        if (!Auth.isTeacher() && !Auth.isAdmin()) {
          alertDialog('Chỉ Giáo viên và Quản trị viên mới có quyền xóa phòng thi!');
          return;
        }
        const id = btn.getAttribute('data-delete-room');
        if (await confirmDialog(`Thầy/Cô có chắc chắn muốn xóa phòng thi [${id}] không?`)) {
          Storage.deleteExamRoom(id);
          this.render();
        }
      };
    });
  },

  populateModalClasses(school, grade, selectedClass = 'all') {
    const classSelect = document.getElementById('room-input-target-class');
    const customClassInput = document.getElementById('room-input-target-class-custom');
    if (!classSelect) return;

    const currentUser = Auth.getCurrentUser();
    const isTeacher = Auth.isTeacher() && !Auth.isAdmin();
    const assignedSchools = isTeacher ? Storage.getTeacherAssignedSchools(currentUser?.email) : [];
    const hasAssignments = isTeacher && assignedSchools.length > 0;

    let availableClasses = [];
    if (hasAssignments) {
      availableClasses = Storage.getTeacherAssignedClasses(currentUser?.email, school, grade);
    } else {
      const schoolsData = Storage.getSchoolsData();
      if (schoolsData[school] && schoolsData[school].classes && schoolsData[school].classes[grade]) {
        availableClasses = schoolsData[school].classes[grade];
      }
    }

    let html = '';
    if (!hasAssignments) {
      html += `<option value="all">Tất cả các lớp thuộc Khối ${grade}</option>`;
    }
    availableClasses.forEach(cls => {
      html += `<option value="${escapeHtml(cls)}">${escapeHtml(cls)}</option>`;
    });
    if (!hasAssignments) {
      html += `<option value="__other__">Lớp khác (Tự nhập)...</option>`;
    }
    classSelect.innerHTML = html;

    if (selectedClass && availableClasses.includes(selectedClass)) {
      classSelect.value = selectedClass;
      if (customClassInput) customClassInput.classList.add('hidden');
    } else if (hasAssignments) {
      if (availableClasses.length > 0) classSelect.value = availableClasses[0];
      if (customClassInput) customClassInput.classList.add('hidden');
    } else if (selectedClass && selectedClass !== 'all') {
      classSelect.value = '__other__';
      if (customClassInput) {
        customClassInput.classList.remove('hidden');
        customClassInput.value = selectedClass;
      }
    } else {
      classSelect.value = 'all';
      if (customClassInput) customClassInput.classList.add('hidden');
    }
  },

  // --- NẠP CÂU HỎI CỦA KHỐI ĐỂ GIÁO VIÊN ĐỌC VÀ CHỌN TRỰC TIẾP ---
  async loadGradeQuestions(grade) {
    if (this.gradeQuestionsCache && this.gradeQuestionsCache[grade] && this.gradeQuestionsCache[grade].length > 0) {
      this.loadedGradeQuestions = this.gradeQuestionsCache[grade];
      return this.loadedGradeQuestions;
    }
    if (!this.gradeQuestionsCache) this.gradeQuestionsCache = {};

    let data = [];
    try {
      data = filterIndependentQuestions(await loadGrade(grade));
    } catch (e) {
      data = [];
    }

    // Nếu khối 11 thì bổ sung thêm câu Đúng/Sai (DS) từ khối 12 để GV có thể chọn đề chuẩn Bộ 28 câu
    if (grade === '11') {
      try {
        let q12 = this.gradeQuestionsCache['12'];
        if (!q12) {
          q12 = filterIndependentQuestions(await loadGrade('12'));
          this.gradeQuestionsCache['12'] = q12;
        }
        const ds12 = (q12 || []).filter(q => q.level === 'DS');
        data = [...(data || []), ...ds12];
      } catch (e) {}
    }

    this.loadedGradeQuestions = data || [];
    this.gradeQuestionsCache[grade] = this.loadedGradeQuestions;
    return this.loadedGradeQuestions;
  },

  // --- BỘ ĐIỀU PHỐI 4 CHẾ ĐỘ CHỌN ĐỀ CỦA GIÁO VIÊN ---
  setupScopeSwitcher(activeScope = 'all') {
    const btnScopeAll = document.getElementById('btn-scope-all');
    const btnScopeCustom = document.getElementById('btn-scope-custom');
    const btnScopeQuestions = document.getElementById('btn-scope-questions');
    const btnScopeImport = document.getElementById('btn-scope-import');

    const matrixPanel = document.getElementById('room-lessons-matrix-panel');
    const questionsPanel = document.getElementById('room-specific-questions-panel');
    const importPanel = document.getElementById('room-import-panel');

    const setScope = async (scope) => {
      this.currentScope = scope;

      // Reset style các button
      [btnScopeAll, btnScopeCustom, btnScopeQuestions, btnScopeImport].forEach(b => {
        b?.classList.remove('bg-white', 'dark:bg-slate-800', 'text-emerald-600', 'dark:text-emerald-400', 'text-blue-600', 'dark:text-blue-400', 'text-purple-600', 'dark:text-purple-400', 'shadow-sm');
        b?.classList.add('text-slate-500', 'dark:text-slate-400');
      });

      // Ẩn tất cả panel
      matrixPanel?.classList.add('hidden');
      questionsPanel?.classList.add('hidden');
      importPanel?.classList.add('hidden');

      const grade = document.getElementById('room-input-grade')?.value || '12';

      if (scope === 'custom') {
        matrixPanel?.classList.remove('hidden');
        btnScopeCustom?.classList.add('bg-white', 'dark:bg-slate-800', 'text-emerald-600', 'dark:text-emerald-400', 'shadow-sm');
        btnScopeCustom?.classList.remove('text-slate-500', 'dark:text-slate-400');
        this.updateMatrixSummary();
      } else if (scope === 'questions') {
        questionsPanel?.classList.remove('hidden');
        btnScopeQuestions?.classList.add('bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm');
        btnScopeQuestions?.classList.remove('text-slate-500', 'dark:text-slate-400');
        await this.loadGradeQuestions(grade);
        this.populateQuestionPickFilters(grade);
        this.renderQuestionsPicker();
        this.updateQuestionsPickSummary();
      } else if (scope === 'import') {
        importPanel?.classList.remove('hidden');
        btnScopeImport?.classList.add('bg-white', 'dark:bg-slate-800', 'text-purple-600', 'dark:text-purple-400', 'shadow-sm');
        btnScopeImport?.classList.remove('text-slate-500', 'dark:text-slate-400');
        this.initImportPanelEvents();
      } else {
        btnScopeAll?.classList.add('bg-white', 'dark:bg-slate-800', 'text-emerald-600', 'dark:text-emerald-400', 'shadow-sm');
        btnScopeAll?.classList.remove('text-slate-500', 'dark:text-slate-400');
      }
    };

    if (btnScopeAll) btnScopeAll.onclick = () => setScope('all');
    if (btnScopeCustom) btnScopeCustom.onclick = () => setScope('custom');
    if (btnScopeQuestions) btnScopeQuestions.onclick = () => setScope('questions');
    if (btnScopeImport) btnScopeImport.onclick = () => setScope('import');

    const btnScopeManual = document.getElementById('btn-scope-manual');
    if (btnScopeManual) {
      btnScopeManual.onclick = async () => {
        await setScope('questions');
        this.openManualQuestionModal();
      };
    }

    return setScope(activeScope);
  },

  // Đổ danh sách Chủ đề & Bài học vào bộ lọc của khung chọn từng câu
  populateQuestionPickFilters(grade) {
    const topicSel = document.getElementById('room-qpick-filter-topic');
    const lessonSel = document.getElementById('room-qpick-filter-lesson');
    if (!topicSel || !lessonSel) return;

    const questions = this.loadedGradeQuestions || [];
    const topics = [...new Set(questions.map(q => q.topic).filter(Boolean))];

    let tHtml = '<option value="all">Tất cả chủ đề trong khối</option>';
    topics.forEach(t => {
      tHtml += `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`;
    });
    topicSel.innerHTML = tHtml;

    const updateLessons = () => {
      const curTopic = topicSel.value;
      const filtered = (curTopic === 'all')
        ? questions
        : questions.filter(q => q.topic === curTopic);
      const lessons = [...new Set(filtered.map(q => q.lesson).filter(Boolean))];
      let lHtml = '<option value="all">Tất cả bài học</option>';
      lessons.forEach(l => {
        lHtml += `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`;
      });
      lessonSel.innerHTML = lHtml;
    };

    topicSel.onchange = () => {
      updateLessons();
      this.renderQuestionsPicker();
    };
    lessonSel.onchange = () => this.renderQuestionsPicker();

    updateLessons();
  },

  // Hiển thị danh sách câu hỏi chi tiết để Giáo viên đọc và tick chọn
  renderQuestionsPicker() {
    const listContainer = document.getElementById('room-qpick-list');
    if (!listContainer) return;

    const topicVal = document.getElementById('room-qpick-filter-topic')?.value || 'all';
    const lessonVal = document.getElementById('room-qpick-filter-lesson')?.value || 'all';
    const levelVal = document.getElementById('room-qpick-filter-level')?.value || 'all';
    const query = (document.getElementById('room-qpick-search')?.value || '').trim().toLowerCase();

    let pool = this.loadedGradeQuestions || [];

    // Nếu đang bật chế độ "Chỉ xem các câu đã chọn"
    if (this.onlyViewSelected) {
      pool = Array.from(this.selectedQuestionsMap.values());
    }

    // Áp dụng bộ lọc
    const filtered = pool.filter(q => {
      if (topicVal !== 'all' && q.topic !== topicVal) return false;
      if (lessonVal !== 'all' && q.lesson !== lessonVal) return false;
      if (levelVal !== 'all' && String(q.level) !== levelVal) return false;
      if (query) {
        const text = (q.question || '') + ' ' + (q.options ? q.options.join(' ') : '') + ' ' + (q.topic || '') + ' ' + (q.lesson || '');
        if (!text.toLowerCase().includes(query)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      listContainer.innerHTML = `
        <div class="text-center py-10 bg-slate-50 dark:bg-slate-900/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-400">
          <i class="fa-solid fa-magnifying-glass text-xl mb-2 block opacity-50"></i>
          Không tìm thấy câu hỏi nào phù hợp với bộ lọc hiện tại.
        </div>
      `;
      return;
    }

    listContainer.innerHTML = filtered.map((q, idx) => {
      const qKey = q.id || `q_${idx}_${q.question?.substring(0, 15)}`;
      const isSelected = this.selectedQuestionsMap.has(qKey);

      let levelBadge = 'Mức 2';
      let levelColor = 'bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300';
      if (q.level === '1') {
        levelBadge = 'Mức 1 - Nhận biết';
        levelColor = 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300';
      } else if (q.level === '2') {
        levelBadge = 'Mức 2 - Thông hiểu';
        levelColor = 'bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300';
      } else if (q.level === '3') {
        levelBadge = 'Mức 3 - Vận dụng';
        levelColor = 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
      } else if (q.level === '4') {
        levelBadge = 'Mức 4 - Vận dụng cao';
        levelColor = 'bg-purple-100 text-purple-700 dark:bg-purple-900/60 dark:text-purple-300';
      } else if (q.level === 'DS') {
        levelBadge = 'Đúng / Sai (DS)';
        levelColor = 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300';
      }

      // Xử lý các phương án A, B, C, D hoặc ý Đúng/Sai
      let optionsHtml = '';
      if (q.level === 'DS' && q.subItems && Array.isArray(q.subItems)) {
        optionsHtml = `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            ${q.subItems.map((sub, sIdx) => {
              const letter = sub.letter || String.fromCharCode(97 + sIdx);
              const isTrue = sub.isCorrect ?? (sub.answer === 'Đúng' || sub.answer === true);
              return `
                <div class="p-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 flex items-start justify-between gap-2">
                  <div class="flex items-start gap-1.5 flex-1 min-w-0">
                    <span class="font-bold text-slate-700 dark:text-slate-300">${letter})</span>
                    <span class="text-slate-600 dark:text-slate-400 text-[11px] leading-snug">${escapeHtml(sub.content || '')}</span>
                  </div>
                  <span class="px-2 py-0.5 rounded text-[10px] font-bold ${isTrue ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'} shrink-0">
                    ${isTrue ? 'Đúng' : 'Sai'}
                  </span>
                </div>
              `;
            }).join('')}
          </div>
        `;
      } else if (q.options && Array.isArray(q.options) && q.options.length > 0) {
        optionsHtml = `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            ${q.options.map((opt, oIdx) => {
              const letter = String.fromCharCode(65 + oIdx);
              const isCorrect = (q.answer === letter || q.displayAnswer === letter || q.correctOption === letter);
              return `
                <div class="p-2 rounded-lg text-xs flex items-start gap-2 ${isCorrect ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700/80 text-emerald-900 dark:text-emerald-200 font-bold' : 'bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-300'}">
                  <span class="w-5 h-5 rounded-full flex items-center justify-center text-[10px] shrink-0 font-bold ${isCorrect ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'}">${letter}</span>
                  <span class="flex-1 min-w-0 text-[11px] leading-relaxed">${escapeHtml(opt)}</span>
                  ${isCorrect ? '<i class="fa-solid fa-check text-emerald-600 text-xs shrink-0 mt-0.5"></i>' : ''}
                </div>
              `;
            }).join('')}
          </div>
        `;
      }

      return `
        <div data-qpick-card="${escapeHtml(qKey)}" class="p-3.5 rounded-2xl border transition cursor-pointer select-none ${isSelected ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/30 ring-2 ring-blue-500/20' : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/40'}">
          <!-- Header câu hỏi -->
          <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
            <div class="flex items-center gap-2 flex-wrap">
              <input type="checkbox" data-qpick-checkbox="${escapeHtml(qKey)}" ${isSelected ? 'checked' : ''} class="w-4 h-4 rounded text-blue-600 cursor-pointer pointer-events-none" />
              <span class="font-bold text-xs text-slate-800 dark:text-white">Câu ${idx + 1}</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${levelColor}">${levelBadge}</span>
              ${q.isManualCustom ? `
                <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300">
                  ✍️ Tự Soạn
                </span>
              ` : ''}
              ${q.id ? `<span class="text-[10px] font-mono text-slate-400">#${escapeHtml(q.id)}</span>` : ''}
            </div>
            <div class="flex items-center gap-2">
              <div class="text-[10px] text-slate-400 font-medium truncate max-w-[140px]">
                ${escapeHtml(q.topic || '')}
              </div>
              <button type="button" data-qpick-edit="${escapeHtml(qKey)}" class="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-bold transition flex items-center gap-1 shadow-xs" title="Chỉnh sửa câu hỏi này">
                <i class="fa-solid fa-pen text-[9px]"></i> Sửa
              </button>
              ${q.isManualCustom ? `
                <button type="button" data-qpick-delete="${escapeHtml(qKey)}" class="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-600 text-[10px] font-bold transition" title="Xóa khỏi đề thi">
                  <i class="fa-solid fa-trash-can text-[9px]"></i>
                </button>
              ` : ''}
            </div>
          </div>

          <!-- Nội dung câu hỏi -->
          <div class="text-xs text-slate-800 dark:text-white font-medium leading-relaxed">
            ${escapeHtml(q.question || '')}
          </div>

          <!-- Các phương án lựa chọn A, B, C, D hoặc Đúng/Sai -->
          ${optionsHtml}
        </div>
      `;
    }).join('');

    // Gắn sự kiện sửa câu hỏi
    listContainer.querySelectorAll('[data-qpick-edit]').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const qKey = btn.getAttribute('data-qpick-edit');
        const targetQ = (this.loadedGradeQuestions || []).find(q => (q.id === qKey || `q_${(this.loadedGradeQuestions || []).indexOf(q)}_${q.question?.substring(0, 15)}` === qKey))
          || this.selectedQuestionsMap.get(qKey);
        if (targetQ) {
          this.openManualQuestionModal(targetQ, qKey);
        }
      };
    });

    // Gắn sự kiện xóa câu hỏi tự soạn
    listContainer.querySelectorAll('[data-qpick-delete]').forEach(btn => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const qKey = btn.getAttribute('data-qpick-delete');
        if (await confirmDialog('Thầy Cô có chắc chắn muốn xóa câu hỏi tự soạn này khỏi đề thi không?')) {
          this.selectedQuestionsMap.delete(qKey);
          if (this.loadedGradeQuestions) {
            this.loadedGradeQuestions = this.loadedGradeQuestions.filter(q => q.id !== qKey);
          }
          this.renderQuestionsPicker();
          this.updateQuestionsPickSummary();
        }
      };
    });

    // Gắn sự kiện click để toggle chọn/bỏ chọn câu hỏi
    listContainer.querySelectorAll('[data-qpick-card]').forEach(card => {
      card.onclick = (e) => {
        const qKey = card.getAttribute('data-qpick-card');
        const chk = card.querySelector('[data-qpick-checkbox]');
        const targetQ = (this.loadedGradeQuestions || []).find(q => (q.id === qKey || `q_${(this.loadedGradeQuestions || []).indexOf(q)}_${q.question?.substring(0, 15)}` === qKey))
          || this.selectedQuestionsMap.get(qKey);

        if (this.selectedQuestionsMap.has(qKey)) {
          this.selectedQuestionsMap.delete(qKey);
          if (chk) chk.checked = false;
          card.classList.remove('border-blue-500', 'bg-blue-50/40', 'dark:bg-blue-950/30', 'ring-2', 'ring-blue-500/20');
          card.classList.add('border-slate-200', 'dark:border-slate-700');
        } else if (targetQ) {
          this.selectedQuestionsMap.set(qKey, targetQ);
          if (chk) chk.checked = true;
          card.classList.add('border-blue-500', 'bg-blue-50/40', 'dark:bg-blue-950/30', 'ring-2', 'ring-blue-500/20');
          card.classList.remove('border-slate-200', 'dark:border-slate-700');
        }

        this.updateQuestionsPickSummary();
      };
    });
  },

  // Cập nhật thống kê và badge số câu đã chọn
  updateQuestionsPickSummary() {
    const summaryBadge = document.getElementById('room-qpick-summary-badge');
    const scopeBadge = document.getElementById('badge-scope-q-count');
    const countInput = document.getElementById('room-input-count');
    if (!summaryBadge) return;

    const count = this.selectedQuestionsMap.size;
    const targetTotal = parseInt(countInput?.value || '28', 10);

    let mcqCount = 0;
    let dsCount = 0;
    this.selectedQuestionsMap.forEach(q => {
      if (q.level === 'DS') dsCount++;
      else mcqCount++;
    });

    const isMatch = (count === targetTotal);
    summaryBadge.innerHTML = `Đã chọn: <strong>${count}</strong>/${targetTotal} câu (${mcqCount} MCQ • ${dsCount} DS) ${isMatch ? '✅ (Khớp 100%)' : (count < targetTotal ? `⚠️ (Thiếu ${targetTotal - count}c)` : `⚠️ (Vượt ${count - targetTotal}c)`)}`;
    summaryBadge.className = `px-2.5 py-0.5 rounded-full text-[11px] font-bold ${isMatch ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'}`;

    if (scopeBadge) {
      scopeBadge.textContent = count;
      scopeBadge.classList.toggle('hidden', count === 0);
    }
  },

  // Tự động chọn ngẫu nhiên các câu hỏi cho đủ targetTotal
  autoFillQuestionsRandomly() {
    const countInput = document.getElementById('room-input-count');
    const examTypeSelect = document.getElementById('room-input-type');
    const targetTotal = parseInt(countInput?.value || '28', 10);
    const examType = examTypeSelect?.value || 'bgd_2025';

    const pool = this.loadedGradeQuestions || [];
    if (pool.length === 0) {
      alertDialog('Chưa có câu hỏi nào trong ngân hàng đề để chọn!');
      return;
    }

    if (examType === 'bgd_2025' && targetTotal === 28) {
      // Đề chuẩn Bộ: 24 MCQ + 4 DS
      const mcqPool = pool.filter(q => ['1', '2', '3', '4'].includes(String(q.level)));
      const dsPool = pool.filter(q => q.level === 'DS');

      const shuffledMcq = shuffle(mcqPool).slice(0, 24);
      const shuffledDs = shuffle(dsPool).slice(0, 4);

      this.selectedQuestionsMap.clear();
      [...shuffledMcq, ...shuffledDs].forEach((q, idx) => {
        const qKey = q.id || `q_${idx}_${q.question?.substring(0, 15)}`;
        this.selectedQuestionsMap.set(qKey, q);
      });
    } else {
      // Đề tự do: Chọn ngẫu nhiên đủ số câu
      const shuffled = shuffle(pool).slice(0, targetTotal);
      this.selectedQuestionsMap.clear();
      shuffled.forEach((q, idx) => {
        const qKey = q.id || `q_${idx}_${q.question?.substring(0, 15)}`;
        this.selectedQuestionsMap.set(qKey, q);
      });
    }

    this.renderQuestionsPicker();
    this.updateQuestionsPickSummary();
    alertDialog(`Đã chọn ngẫu nhiên thành công ${this.selectedQuestionsMap.size} câu hỏi theo chuẩn đề! Thầy Cô có thể đọc lại từng câu và chỉnh sửa câu tùy ý.`);
  },

  deselectAllQuestions() {
    this.selectedQuestionsMap.clear();
    this.renderQuestionsPicker();
    this.updateQuestionsPickSummary();
  },

  // ==================== BỘ TỰ SOẠN CÂU HỎI THỦ CÔNG CỦA GIÁO VIÊN ====================
  openManualQuestionModal(editingQuestion = null, qKey = null) {
    const modal = document.getElementById('modal-manual-add-question');
    if (!modal) return;

    const titleEl = document.getElementById('manual-q-modal-title');
    const form = document.getElementById('form-manual-question-submit');
    const btnClose = document.getElementById('btn-close-manual-q-modal');
    const btnCancel = document.getElementById('btn-cancel-manual-q');
    const btnSaveAnother = document.getElementById('btn-save-and-add-another');

    const panelMcq = document.getElementById('manual-q-panel-mcq');
    const panelDs = document.getElementById('manual-q-panel-ds');
    const panelTln = document.getElementById('manual-q-panel-tln');

    const qContent = document.getElementById('manual-q-content');
    const qLevel = document.getElementById('manual-q-level');
    const qTopic = document.getElementById('manual-q-topic');
    const qLesson = document.getElementById('manual-q-lesson');
    const qExplanation = document.getElementById('manual-q-explanation');
    const chkSaveBank = document.getElementById('manual-q-save-to-bank');

    const optA = document.getElementById('manual-opt-a');
    const optB = document.getElementById('manual-opt-b');
    const optC = document.getElementById('manual-opt-c');
    const optD = document.getElementById('manual-opt-d');

    const dsTextA = document.getElementById('manual-ds-text-a');
    const dsTextB = document.getElementById('manual-ds-text-b');
    const dsTextC = document.getElementById('manual-ds-text-c');
    const dsTextD = document.getElementById('manual-ds-text-d');
    const dsAnsA = document.getElementById('manual-ds-ans-a');
    const dsAnsB = document.getElementById('manual-ds-ans-b');
    const dsAnsC = document.getElementById('manual-ds-ans-c');
    const dsAnsD = document.getElementById('manual-ds-ans-d');

    const tlnAnswer = document.getElementById('manual-tln-answer');

    // Mặc định chủ đề và bài học từ bộ lọc nếu đang có
    const filterTopic = document.getElementById('room-qpick-filter-topic')?.value;
    const filterLesson = document.getElementById('room-qpick-filter-lesson')?.value;
    const curGrade = document.getElementById('room-input-grade')?.value || '12';

    // Chuyển đổi giao diện theo dạng câu hỏi (MCQ, DS, TLN)
    const setQuestionType = (type) => {
      panelMcq?.classList.add('hidden');
      panelDs?.classList.add('hidden');
      panelTln?.classList.add('hidden');

      if (type === 'MCQ') {
        panelMcq?.classList.remove('hidden');
        if (optA) optA.required = true;
        if (optB) optB.required = true;
        if (optC) optC.required = true;
        if (optD) optD.required = true;
        if (tlnAnswer) tlnAnswer.required = false;
      } else if (type === 'DS') {
        panelDs?.classList.remove('hidden');
        if (optA) optA.required = false;
        if (optB) optB.required = false;
        if (optC) optC.required = false;
        if (optD) optD.required = false;
        if (tlnAnswer) tlnAnswer.required = false;
      } else if (type === 'TLN') {
        panelTln?.classList.remove('hidden');
        if (optA) optA.required = false;
        if (optB) optB.required = false;
        if (optC) optC.required = false;
        if (optD) optD.required = false;
        if (tlnAnswer) tlnAnswer.required = true;
      }
    };

    modal.querySelectorAll('input[name="manual-q-type"]').forEach(r => {
      r.onchange = () => setQuestionType(r.value);
    });

    if (editingQuestion) {
      if (titleEl) titleEl.innerHTML = '✏️ Chỉnh Sửa Câu Hỏi Trong Đề Thi';
      if (qContent) qContent.value = editingQuestion.question || '';
      if (qTopic) qTopic.value = editingQuestion.topic || '';
      if (qLesson) qLesson.value = editingQuestion.lesson || '';
      if (qExplanation) qExplanation.value = editingQuestion.explanation || '';
      if (qLevel) qLevel.value = String(editingQuestion.level || '2');

      const qType = editingQuestion.type || (editingQuestion.level === 'DS' ? 'DS' : (editingQuestion.level === 'TLN' ? 'TLN' : 'MCQ'));
      const typeRadio = modal.querySelector(`input[name="manual-q-type"][value="${qType}"]`);
      if (typeRadio) typeRadio.checked = true;
      setQuestionType(qType);

      if (qType === 'MCQ' && editingQuestion.options) {
        if (optA) optA.value = editingQuestion.options[0] || '';
        if (optB) optB.value = editingQuestion.options[1] || '';
        if (optC) optC.value = editingQuestion.options[2] || '';
        if (optD) optD.value = editingQuestion.options[3] || '';

        let ansChar = 'A';
        if (typeof editingQuestion.answer === 'number') {
          ansChar = ['A', 'B', 'C', 'D'][editingQuestion.answer] || 'A';
        } else if (typeof editingQuestion.answer === 'string') {
          ansChar = editingQuestion.answer.trim().toUpperCase()[0] || 'A';
        }
        const radioAns = modal.querySelector(`input[name="manual-mcq-correct"][value="${ansChar}"]`);
        if (radioAns) radioAns.checked = true;
      } else if (qType === 'DS' && editingQuestion.subItems) {
        const subs = editingQuestion.subItems;
        if (dsTextA) dsTextA.value = subs[0]?.content || '';
        if (dsTextB) dsTextB.value = subs[1]?.content || '';
        if (dsTextC) dsTextC.value = subs[2]?.content || '';
        if (dsTextD) dsTextD.value = subs[3]?.content || '';
        if (dsAnsA) dsAnsA.value = String(subs[0]?.isCorrect ?? true);
        if (dsAnsB) dsAnsB.value = String(subs[1]?.isCorrect ?? false);
        if (dsAnsC) dsAnsC.value = String(subs[2]?.isCorrect ?? true);
        if (dsAnsD) dsAnsD.value = String(subs[3]?.isCorrect ?? false);
      } else if (qType === 'TLN') {
        if (tlnAnswer) tlnAnswer.value = editingQuestion.correctShortAnswer || editingQuestion.answer || '';
      }
    } else {
      if (titleEl) titleEl.innerHTML = '✍️ Tự Soạn & Thêm Câu Hỏi Mới Vào Đề Thi';
      form?.reset();
      const firstRadio = modal.querySelector('input[name="manual-q-type"][value="MCQ"]');
      if (firstRadio) firstRadio.checked = true;
      setQuestionType('MCQ');

      if (qTopic) qTopic.value = (filterTopic && filterTopic !== 'all') ? filterTopic : `Chủ đề Khối ${curGrade}`;
      if (qLesson) qLesson.value = (filterLesson && filterLesson !== 'all') ? filterLesson : 'Bài học tự chọn';
      if (qLevel) qLevel.value = '2';
    }

    const closeModal = () => modal.classList.add('hidden');
    if (btnClose) btnClose.onclick = closeModal;
    if (btnCancel) btnCancel.onclick = closeModal;

    // Xử lý lưu câu hỏi
    const saveQuestionData = (continueNext = false) => {
      const qText = qContent?.value.trim();
      if (!qText) {
        alertDialog('Vui lòng nhập nội dung câu hỏi!');
        qContent?.focus();
        return false;
      }

      const qType = modal.querySelector('input[name="manual-q-type"]:checked')?.value || 'MCQ';
      const user = Auth.getCurrentUser();
      const id = editingQuestion ? editingQuestion.id : genId('manual_q', 4);

      let optionsArr = [];
      let correctAnswer = 'A';
      let subItemsArr = null;
      let shortAns = '';

      if (qType === 'MCQ') {
        const valA = optA?.value.trim();
        const valB = optB?.value.trim();
        const valC = optC?.value.trim();
        const valD = optD?.value.trim();
        if (!valA || !valB || !valC || !valD) {
          alertDialog('Vui lòng điền đủ 4 phương án A, B, C, D!');
          return false;
        }
        optionsArr = [valA, valB, valC, valD];
        correctAnswer = modal.querySelector('input[name="manual-mcq-correct"]:checked')?.value || 'A';
      } else if (qType === 'DS') {
        const valA = dsTextA?.value.trim();
        const valB = dsTextB?.value.trim();
        const valC = dsTextC?.value.trim();
        const valD = dsTextD?.value.trim();
        if (!valA || !valB || !valC || !valD) {
          alertDialog('Vui lòng điền đủ nội dung cho cả 4 nhận định a, b, c, d!');
          return false;
        }
        subItemsArr = [
          { letter: 'a', content: valA, isCorrect: dsAnsA?.value === 'true' },
          { letter: 'b', content: valB, isCorrect: dsAnsB?.value === 'true' },
          { letter: 'c', content: valC, isCorrect: dsAnsC?.value === 'true' },
          { letter: 'd', content: valD, isCorrect: dsAnsD?.value === 'true' }
        ];
        correctAnswer = subItemsArr.map(s => `${s.letter}:${s.isCorrect ? 'Đ' : 'S'}`).join(', ');
      } else if (qType === 'TLN') {
        shortAns = tlnAnswer?.value.trim();
        if (!shortAns) {
          alertDialog('Vui lòng nhập đáp án ngắn chuẩn xác!');
          tlnAnswer?.focus();
          return false;
        }
        correctAnswer = shortAns;
      }

      const qObj = normalizeQuestionForGrading({
        id,
        type: qType,
        level: qType === 'DS' ? 'DS' : (qType === 'TLN' ? 'TLN' : (qLevel?.value || '2')),
        grade: curGrade,
        topic: qTopic?.value.trim() || `Chủ đề Khối ${curGrade}`,
        lesson: qLesson?.value.trim() || 'Bài học tự chọn',
        question: qText,
        options: optionsArr,
        answer: correctAnswer,
        subItems: subItemsArr,
        correctShortAnswer: shortAns,
        explanation: qExplanation?.value.trim() || '',
        isManualCustom: true,
        createdBy: user?.email || 'Teacher',
        creatorName: user?.fullName || 'Giáo viên',
        createdAt: editingQuestion?.createdAt || Date.now(),
        updatedAt: Date.now()
      });

      // 1. Thêm vào Map câu hỏi đã chọn cho đề thi
      this.selectedQuestionsMap.set(id, qObj);

      // 2. Thêm hoặc cập nhật trong danh sách hiển thị
      if (!this.loadedGradeQuestions) this.loadedGradeQuestions = [];
      const existIdx = this.loadedGradeQuestions.findIndex(x => x.id === id);
      if (existIdx !== -1) {
        this.loadedGradeQuestions[existIdx] = qObj;
      } else {
        this.loadedGradeQuestions.unshift(qObj);
      }

      // 3. Nếu chọn lưu vào ngân hàng câu hỏi chung
      if (chkSaveBank?.checked) {
        Storage.saveQuestion(qObj);
        if (typeof CloudSync !== 'undefined' && CloudSync.pushQuestionsToCloud) {
          CloudSync.pushQuestionsToCloud();
        }
      }

      // 4. Cập nhật UI
      this.renderQuestionsPicker();
      this.updateQuestionsPickSummary();

      // Tự động tăng số câu trong input tổng nếu vượt quá
      const countInput = document.getElementById('room-input-count');
      if (countInput) {
        const curCount = parseInt(countInput.value || '28', 10);
        if (this.selectedQuestionsMap.size > curCount) {
          countInput.value = this.selectedQuestionsMap.size;
        }
      }

      if (continueNext) {
        if (qContent) qContent.value = '';
        if (optA) optA.value = '';
        if (optB) optB.value = '';
        if (optC) optC.value = '';
        if (optD) optD.value = '';
        if (dsTextA) dsTextA.value = '';
        if (dsTextB) dsTextB.value = '';
        if (dsTextC) dsTextC.value = '';
        if (dsTextD) dsTextD.value = '';
        if (tlnAnswer) tlnAnswer.value = '';
        if (qExplanation) qExplanation.value = '';
        qContent?.focus();
        alertDialog('✅ Đã lưu câu hỏi vào đề thi! Thầy Cô có thể tiếp tục soạn câu tiếp theo.');
      } else {
        closeModal();
        alertDialog('🎉 Đã thêm thành công câu hỏi tự soạn vào đề thi!');
      }

      return true;
    };

    if (form) {
      form.onsubmit = (e) => {
        e.preventDefault();
        saveQuestionData(false);
      };
    }

    if (btnSaveAnother) {
      btnSaveAnother.onclick = () => {
        saveQuestionData(true);
      };
    }

    modal.classList.remove('hidden');
    qContent?.focus();
  },

  // ==================== BỘ XỬ LÝ NHẬP CÂU HỎI TỪ WORD / EXCEL ====================
  initImportPanelEvents() {
    const tabWordBtn = document.getElementById('btn-import-tab-word');
    const tabExcelBtn = document.getElementById('btn-import-tab-excel');
    const wordBox = document.getElementById('import-word-container');
    const excelBox = document.getElementById('import-excel-container');

    const switchImportTab = (tab) => {
      this.activeImportTab = tab;
      if (tab === 'word') {
        wordBox?.classList.remove('hidden');
        excelBox?.classList.add('hidden');
        tabWordBtn?.classList.add('bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm');
        tabWordBtn?.classList.remove('text-slate-500', 'dark:text-slate-400');
        tabExcelBtn?.classList.remove('bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm');
        tabExcelBtn?.classList.add('text-slate-500', 'dark:text-slate-400');
      } else {
        excelBox?.classList.remove('hidden');
        wordBox?.classList.add('hidden');
        tabExcelBtn?.classList.add('bg-white', 'dark:bg-slate-800', 'text-emerald-600', 'dark:text-emerald-400', 'shadow-sm');
        tabExcelBtn?.classList.remove('text-slate-500', 'dark:text-slate-400');
        tabWordBtn?.classList.remove('bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm');
        tabWordBtn?.classList.add('text-slate-500', 'dark:text-slate-400');
      }
    };

    if (tabWordBtn) tabWordBtn.onclick = () => switchImportTab('word');
    if (tabExcelBtn) tabExcelBtn.onclick = () => switchImportTab('excel');

    // Nút trích xuất từ Word (Văn bản)
    const btnParseWord = document.getElementById('btn-parse-word-text');
    if (btnParseWord) {
      btnParseWord.onclick = () => {
        const text = document.getElementById('textarea-room-import-word')?.value || '';
        if (!text.trim()) {
          alertDialog('Vui lòng dán nội dung đề thi từ Word vào ô văn bản!');
          return;
        }
        const questions = this.parseWordText(text);
        if (questions.length === 0) {
          alertDialog('Không tìm thấy câu hỏi hợp lệ nào trong văn bản Word vừa dán!\nVui lòng kiểm tra định dạng: "Câu 1: ... A. ... B. ... C. ... D. ... Đáp án: A".');
          return;
        }
        this.displayImportedPreview(questions);
      };
    }

    // Chọn file Word (.docx)
    const inputWordFile = document.getElementById('input-room-import-word-file');
    if (inputWordFile) {
      inputWordFile.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const nameLabel = document.getElementById('label-import-word-filename');
        if (nameLabel) nameLabel.textContent = `Tệp đã chọn: ${file.name}`;

        const reader = new FileReader();
        reader.onload = async (ev) => {
          try {
            const mammoth = await ensureMammoth();
        if (mammoth) {
              const arrayBuffer = ev.target.result;
              const result = await window.mammoth.extractRawText({ arrayBuffer });
              const extractedText = result.value || '';
              const textarea = document.getElementById('textarea-room-import-word');
              if (textarea) textarea.value = extractedText;
              const questions = this.parseWordText(extractedText);
              if (questions.length > 0) {
                this.displayImportedPreview(questions);
              } else {
                alertDialog(`Đã đọc file [${file.name}], vui lòng bấm nút "Trích Xuất Câu Hỏi Từ Word" để phân tích.`);
              }
            } else {
              alertDialog('Thư viện đọc file Word đang được nạp, vui lòng thử lại sau 2 giây.');
            }
          } catch (err) {
            alertDialog('Lỗi khi đọc file Word: ' + err.message);
          }
        };
        reader.readAsArrayBuffer(file);
      };
    }

    // Nút trích xuất từ Excel (Văn bản hoặc File)
    const btnParseExcel = document.getElementById('btn-parse-excel-text');
    if (btnParseExcel) {
      btnParseExcel.onclick = () => {
        const text = document.getElementById('textarea-room-import-excel')?.value || '';
        if (!text.trim()) {
          alertDialog('Vui lòng dán dữ liệu bảng từ Excel vào ô!');
          return;
        }
        const questions = this.parseExcelData(text, true);
        if (questions.length === 0) {
          alertDialog('Không tìm thấy dòng câu hỏi hợp lệ trong bảng Excel vừa dán!');
          return;
        }
        this.displayImportedPreview(questions);
      };
    }

    // Chọn file Excel (.xlsx / .csv)
    const inputExcelFile = document.getElementById('input-room-import-excel-file');
    if (inputExcelFile) {
      inputExcelFile.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const nameLabel = document.getElementById('label-import-excel-filename');
        if (nameLabel) nameLabel.textContent = `Tệp đã chọn: ${file.name}`;

        const reader = new FileReader();
        reader.onload = async (ev) => {
          try {
            const XLSX = await ensureXLSX();
        if (XLSX) {
              const data = new Uint8Array(ev.target.result);
              const workbook = window.XLSX.read(data, { type: 'array' });
              const firstSheetName = workbook.SheetNames[0];
              const worksheet = workbook.Sheets[firstSheetName];
              const jsonData = window.XLSX.utils.sheet_to_json(worksheet, { header: 1 });
              const questions = this.parseExcelData(jsonData, false);
              if (questions.length > 0) {
                this.displayImportedPreview(questions);
              } else {
                alertDialog('Không thể nhận diện câu hỏi từ file Excel này! Vui lòng kiểm tra đúng thứ tự cột.');
              }
            } else {
              alertDialog('Thư viện SheetJS đang nạp, vui lòng thử lại sau 2 giây.');
            }
          } catch (err) {
            alertDialog('Lỗi khi đọc file Excel: ' + err.message);
          }
        };
        reader.readAsArrayBuffer(file);
      };
    }

    // Nút Tải file mẫu Excel & Word
    const btnDownloadTpl = document.getElementById('btn-download-excel-template');
    if (btnDownloadTpl) {
      btnDownloadTpl.onclick = () => this.downloadExcelTemplate();
    }
    const btnDownloadWordTpl = document.getElementById('btn-download-word-template');
    if (btnDownloadWordTpl) {
      btnDownloadWordTpl.onclick = () => this.downloadWordTemplate();
    }

    // Nút Dán mẫu Word thử nghiệm ngay
    const btnPasteSampleWord = document.getElementById('btn-paste-sample-word');
    if (btnPasteSampleWord) {
      btnPasteSampleWord.onclick = () => {
        const t = document.getElementById('textarea-room-import-word');
        if (t) {
          t.value = `Câu 1: Thiết bị mạng nào sau đây có chức năng định tuyến các gói tin giữa các mạng khác nhau trên Internet?
A. Chuột quang
B. Router
C. Bàn phím không dây
D. Máy in màu
Đáp án: B

Câu 2: Ngôn ngữ nào sau đây được sử dụng phổ biến nhất để xây dựng cấu trúc của một trang web?
A. HTML
B. MP3
C. SQL
D. BIOS
Đáp án: A

Câu 3: Bộ xử lý trung tâm của máy tính thường được viết tắt là gì?
A. RAM
B. GPU
C. CPU
D. SSD
Đáp án: C

Câu 4: Trí tuệ nhân tạo (AI) thường được ứng dụng phổ biến trong lĩnh vực nào sau đây?
A. Nhận dạng khuôn mặt và giọng nói
B. Tăng dung lượng vật lý ổ cứng
C. Nạp điện nhanh cho pin
D. Lau bụi bàn phím
Đáp án: A

Câu 5: Cho các nhận định sau về an toàn thông tin và bảo mật trên không gian mạng:
a) Mật khẩu mạnh nên chứa cả chữ hoa, chữ thường, chữ số và ký tự đặc biệt. (Đúng)
b) Có thể sử dụng chung một mật khẩu đơn giản cho tất cả các tài khoản trực tuyến. (Sai)
c) Không nên bấm vào các đường liên kết lạ hoặc tải tệp đính kèm từ người gửi không xác định. (Đúng)
d) Tường lửa (Firewall) không có khả năng bảo vệ máy tính trước các xâm nhập trái phép. (Sai)`;
          const parseBtn = document.getElementById('btn-parse-word-text');
          if (parseBtn) parseBtn.click();
        }
      };
    }

    // Nút Dán mẫu Excel thử nghiệm ngay
    const btnPasteSampleExcel = document.getElementById('btn-paste-sample-excel');
    if (btnPasteSampleExcel) {
      btnPasteSampleExcel.onclick = () => {
        const t = document.getElementById('textarea-room-import-excel');
        if (t) {
          t.value = `Câu hỏi	Phương án A	Phương án B	Phương án C	Phương án D	Đáp án	Mức độ	Chủ đề	Bài học
Thiết bị mạng nào sau đây có chức năng định tuyến các gói tin giữa các mạng khác nhau trên Internet?	Chuột quang	Router	Bàn phím không dây	Máy in màu	B	2	Mạng máy tính và Internet	Bài 03. Một số thiết bị mạng thông dụng
Ngôn ngữ nào sau đây được sử dụng phổ biến nhất để xây dựng cấu trúc của một trang web?	HTML	MP3	SQL	BIOS	A	1	Lập trình Web	Bài 01. Nhập môn HTML
Bộ xử lý trung tâm của máy tính thường được viết tắt là gì?	RAM	GPU	CPU	SSD	C	1	Máy tính và Xã hội tri thức	Bài 01. Hệ thống máy tính
Trí tuệ nhân tạo (AI) thường được ứng dụng phổ biến trong lĩnh vực nào sau đây?	Nhận dạng khuôn mặt và giọng nói	Tăng dung lượng vật lý ổ cứng	Nạp điện nhanh cho pin	Lau bụi bàn phím	A	2	Trí tuệ nhân tạo	Bài 01. Làm quen với AI`;
          const parseBtn = document.getElementById('btn-parse-excel-text');
          if (parseBtn) parseBtn.click();
        }
      };
    }

    // Nút Áp dụng câu hỏi đã nhập vào đề thi phòng này
    const btnApplyImport = document.getElementById('btn-apply-imported-questions');
    if (btnApplyImport) {
      btnApplyImport.onclick = () => this.applyImportedQuestionsToRoom();
    }

    // Xóa trắng văn bản
    document.getElementById('btn-clear-word-text')?.addEventListener('click', () => {
      const t = document.getElementById('textarea-room-import-word');
      if (t) t.value = '';
    });
    document.getElementById('btn-clear-excel-text')?.addEventListener('click', () => {
      const t = document.getElementById('textarea-room-import-excel');
      if (t) t.value = '';
    });
  },

  // Bộ phân tích cú pháp trắc nghiệm từ văn bản Word
  parseWordText(text) {
    if (!text || !text.trim()) return [];
    const lines = text.split(/\r?\n/);
    const questions = [];
    let currentQ = null;

    const finalizeQ = (q) => {
      if (!q || !q.question) return;
      if (q.options && q.options.filter(Boolean).length >= 2) {
        let ans = (q.answer || 'A').toUpperCase().trim();
        const m = ans.match(/[ABCD]/);
        if (m) ans = m[0];
        q.answer = ans;
        questions.push(q);
      } else if (q.subItems && q.subItems.length > 0) {
        q.level = 'DS';
        questions.push(normalizeQuestionForGrading(q));
      }
    };

    const qStartRegex = /^(?:câu|bài|question)\s*(\d+)[\s.:-]+(.*)/i;
    const numStartRegex = /^(\d+)[\s.:-]+(.*)/;
    const optRegex = /^\s*([A-D])[\s.:\)-]+(.*)/i;
    const subItemRegex = /^\s*([a-d])[\s.:\)-]+(.*)/; // ý Đúng/Sai: chữ thường a) b) c) d)
    // Đánh dấu đáp án ý Đúng/Sai ở CUỐI dòng: (Đúng) (Đ) (Sai) (S) [Đúng] ...
    const tfMarkRegex = /\s*[(\[]\s*(đúng|đ|true|sai|s|false)\s*[)\]]\s*\.?\s*$/i;
    const ansRegex = /^(?:đáp án|đáp án đúng|key|answer|dap an)[\s.:-]+([A-D])/i;

    const curGrade = document.getElementById('room-input-grade')?.value || '12';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const qMatch = line.match(qStartRegex) || (!line.match(optRegex) && !line.match(subItemRegex) && line.match(numStartRegex));
      const ansMatch = line.match(ansRegex);
      // Dòng a) b) c) d) là ý Đúng/Sai khi có dấu (Đúng)/(Sai) hoặc câu hiện tại đã là câu Đúng/Sai
      const lowerItem = line.match(subItemRegex);
      const subMatch = (lowerItem && currentQ && (tfMarkRegex.test(line) || (currentQ.subItems && currentQ.subItems.length > 0))) ? lowerItem : null;
      const optMatch = subMatch ? null : line.match(optRegex);

      if (qMatch) {
        if (currentQ) finalizeQ(currentQ);
        currentQ = {
          id: 'w_' + Date.now() + '_' + (questions.length + 1),
          question: qMatch[2] ? qMatch[2].trim() : '',
          options: [],
          answer: 'A',
          level: '2',
          grade: curGrade,
          topic: 'Đề nhập từ Word',
          lesson: 'Bài kiểm tra',
          note: ''
        };
      } else if (ansMatch && currentQ) {
        currentQ.answer = ansMatch[1].toUpperCase();
      } else if (optMatch && currentQ) {
        const letter = optMatch[1].toUpperCase();
        const optText = optMatch[2] ? optMatch[2].trim() : '';

        // Tách phương án nếu trên cùng 1 dòng có nhiều lựa chọn (A. ... B. ... C. ... D. ...)
        const inlineOpts = line.split(/\s+(?=[A-D][\s.:\)-])/i);
        if (inlineOpts.length > 1) {
          inlineOpts.forEach(part => {
            const m = part.trim().match(optRegex);
            if (m) {
              const letCode = m[1].toUpperCase();
              const idx = letCode.charCodeAt(0) - 65;
              if (idx >= 0 && idx < 4) {
                currentQ.options[idx] = m[2] ? m[2].trim() : '';
              }
            }
          });
        } else {
          const idx = letter.charCodeAt(0) - 65;
          if (idx >= 0 && idx < 4) {
            currentQ.options[idx] = optText;
          }
        }
      } else if (subMatch && currentQ) {
        if (!currentQ.subItems) currentQ.subItems = [];
        // Chỉ đọc đáp án từ dấu ở cuối dòng (trước đây /đ/ khớp mọi chữ "đ" trong câu -> sai đáp án)
        const mark = subMatch[2].match(tfMarkRegex);
        const isTrue = mark ? /^(đúng|đ|true)$/i.test(mark[1]) : false;
        currentQ.subItems.push({
          letter: subMatch[1].toLowerCase(),
          content: subMatch[2].replace(tfMarkRegex, '').trim(),
          isCorrect: isTrue
        });
        currentQ.level = 'DS';
      } else if (currentQ) {
        if (currentQ.options.length === 0 && (!currentQ.subItems || currentQ.subItems.length === 0)) {
          currentQ.question += ' ' + line;
        } else if (currentQ.options.length > 0) {
          const lastIdx = currentQ.options.length - 1;
          currentQ.options[lastIdx] += ' ' + line;
        }
      }
    }

    if (currentQ) finalizeQ(currentQ);
    return questions;
  },

  // Bộ phân tích câu hỏi từ Excel
  parseExcelData(dataOrText, isRawText = false) {
    let rows = [];
    if (isRawText) {
      const lines = dataOrText.split(/\r?\n/).filter(l => l.trim());
      rows = lines.map(l => l.split(/\t/).map(c => c.trim()));
    } else {
      rows = dataOrText || [];
    }

    const curGrade = document.getElementById('room-input-grade')?.value || '12';
    const questions = [];

    // Bỏ qua dòng tiêu đề nếu dòng đầu chứa chữ "câu hỏi" hoặc "question"
    const startIdx = (rows.length > 0 && typeof rows[0][0] === 'string' && /câu|question|nội dung/i.test(rows[0][0])) ? 1 : 0;

    for (let i = startIdx; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length < 5) continue;

      const qText = (r[0] || '').toString().trim();
      const optA = (r[1] || '').toString().trim();
      const optB = (r[2] || '').toString().trim();
      const optC = (r[3] || '').toString().trim();
      const optD = (r[4] || '').toString().trim();
      let ans = (r[5] || 'A').toString().trim().toUpperCase();
      const level = (r[6] || '2').toString().trim();
      const topic = (r[7] || 'Đề nhập từ Excel').toString().trim();
      const lesson = (r[8] || 'Bài kiểm tra').toString().trim();

      const isDs = level.toUpperCase() === 'DS';
      if (isDs) {
        // Câu Đúng/Sai: cột đáp án dạng "Đ,S,Đ,S" cho 4 ý A-D
        const parts = parseTrueFalseAnswer(r[5] || '');
        if (!parts || parts.length !== 4 || !optC || !optD) {
          console.warn(`Bỏ qua dòng ${i + 1}: câu Đúng/Sai cần đủ 4 ý và đáp án dạng Đ,S,Đ,S`);
          continue;
        }
        ans = parts.join(',');
      } else {
        const m = ans.match(/[ABCD]/);
        ans = m ? m[0] : 'A';
      }

      if (qText && optA && optB) {
        questions.push({
          id: 'ex_' + Date.now() + '_' + (questions.length + 1),
          question: qText,
          options: [optA, optB, optC, optD].filter(Boolean),
          answer: ans,
          level: isDs ? 'DS' : (['1', '2', '3', '4'].includes(level) ? level : '2'),
          grade: curGrade,
          topic,
          lesson,
          note: ''
        });
      }
    }

    return questions;
  },

  // Tải file mẫu Word (.docx) chuẩn
  downloadWordTemplate() {
    const link = document.createElement('a');
    link.href = 'data/Mau_De_Thi_Tin_Hoc_THPT.docx';
    link.download = 'Mau_De_Thi_Tin_Hoc_THPT.docx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  // Tải file mẫu Excel (.xlsx) chuẩn
  async downloadExcelTemplate() {
    const XLSX = await ensureXLSX();
        if (XLSX) {
      try {
        const headers = ['Câu hỏi', 'Phương án A', 'Phương án B', 'Phương án C', 'Phương án D', 'Đáp án (A/B/C/D; câu DS ghi Đ,S,Đ,S)', 'Mức độ (1-4 hoặc DS)', 'Chủ đề', 'Bài học'];
        const rows = [
          headers,
          [
            'Thiết bị mạng nào sau đây có chức năng định tuyến các gói tin giữa các mạng khác nhau trên Internet?',
            'Chuột quang',
            'Router',
            'Bàn phím không dây',
            'Máy in màu',
            'B',
            '2',
            'Mạng máy tính và Internet',
            'Bài 03. Một số thiết bị mạng thông dụng'
          ],
          [
            'Ngôn ngữ nào sau đây được sử dụng phổ biến nhất để xây dựng cấu trúc của một trang web?',
            'HTML',
            'MP3',
            'SQL',
            'BIOS',
            'A',
            '1',
            'Lập trình Web',
            'Bài 01. Nhập môn HTML'
          ],
          [
            'Bộ xử lý trung tâm của máy tính thường được viết tắt là gì?',
            'RAM',
            'GPU',
            'CPU',
            'SSD',
            'C',
            '1',
            'Máy tính và Xã hội tri thức',
            'Bài 01. Hệ thống máy tính'
          ],
          [
            'Trí tuệ nhân tạo (AI) thường được ứng dụng phổ biến trong lĩnh vực nào sau đây?',
            'Nhận dạng khuôn mặt và giọng nói',
            'Tăng dung lượng vật lý ổ cứng',
            'Nạp điện nhanh cho pin',
            'Lau bụi bàn phím',
            'A',
            '2',
            'Trí tuệ nhân tạo',
            'Bài 01. Làm quen với AI'
          ]
        ];
        const ws = window.XLSX.utils.aoa_to_sheet(rows);
        const wb = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(wb, ws, 'De_Thi_Mau');
        window.XLSX.writeFile(wb, 'Mau_De_Thi_Tin_Hoc_THPT.xlsx');
        return;
      } catch (e) {
        console.warn('Lỗi xuất qua SheetJS, dùng liên kết tải trực tiếp:', e);
      }
    }
    const link = document.createElement('a');
    link.href = 'data/Mau_De_Thi_Tin_Hoc_THPT.xlsx';
    link.download = 'Mau_De_Thi_Tin_Hoc_THPT.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },

  // Hiển thị danh sách câu hỏi trích xuất từ Word / Excel để GV xem trước
  displayImportedPreview(questions) {
    this.importedQuestionsList = questions;
    const wrapper = document.getElementById('room-import-preview-wrapper');
    const badge = document.getElementById('room-import-extracted-badge');
    const list = document.getElementById('room-import-preview-list');
    if (!wrapper || !list) return;

    wrapper.classList.remove('hidden');
    if (badge) badge.textContent = `${questions.length} câu hỏi hợp lệ đã nhận diện`;

    list.innerHTML = questions.map((q, idx) => `
      <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 text-xs">
        <div class="flex items-center justify-between gap-2 mb-1.5 font-bold">
          <span class="text-blue-600">Câu ${idx + 1} (${q.level === 'DS' ? 'Đúng/Sai' : 'MCQ'})</span>
          <span class="px-2 py-0.5 rounded text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            Đáp án: ${escapeHtml(q.answer || 'A')}
          </span>
        </div>
        <p class="font-medium text-slate-800 dark:text-white mb-2 leading-relaxed">${escapeHtml(q.question)}</p>
        <div class="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
          ${q.options ? q.options.map((opt, oIdx) => `
            <div><b>${String.fromCharCode(65 + oIdx)}.</b> ${escapeHtml(opt)}</div>
          `).join('') : ''}
        </div>
      </div>
    `).join('');

    wrapper.scrollIntoView({ behavior: 'smooth' });
  },

  // Áp dụng danh sách câu hỏi vừa import làm đề thi cố định cho phòng này
  applyImportedQuestionsToRoom() {
    if (!this.importedQuestionsList || this.importedQuestionsList.length === 0) {
      alertDialog('Chưa có câu hỏi nào được trích xuất!');
      return;
    }

    const countInput = document.getElementById('room-input-count');
    const shouldSaveToBank = document.getElementById('checkbox-save-imported-to-bank')?.checked;

    // Lưu vào selectedQuestionsMap
    this.selectedQuestionsMap.clear();
    this.importedQuestionsList.forEach((q, idx) => {
      const qKey = q.id || `imp_${idx}`;
      this.selectedQuestionsMap.set(qKey, q);

      // Nếu giáo viên chọn lưu luôn vào ngân hàng câu hỏi
      if (shouldSaveToBank) {
        Storage.saveQuestion({
          grade: q.grade || '12',
          level: q.level || '2',
          topic: q.topic || 'Đề thi phòng',
          lesson: q.lesson || 'Tùy chỉnh',
          question: q.question,
          options: q.options || [],
          answer: q.answer || 'A',
          subItems: q.subItems || null,
          note: q.note || ''
        });
      }
    });

    if (countInput) {
      countInput.value = this.importedQuestionsList.length;
    }

    // Tự động chuyển sang chế độ "Đọc & Chọn Từng Câu" để Giáo viên duyệt lại
    const btnScopeQuestions = document.getElementById('btn-scope-questions');
    if (btnScopeQuestions) {
      btnScopeQuestions.click();
    }

    alertDialog(`🎉 Đã áp dụng thành công ${this.importedQuestionsList.length} câu hỏi vào đề thi của phòng này!\nThầy Cô hãy bấm Lưu Phòng Thi để kích hoạt cho học sinh.`);
  },

  populateModalTopicsAndLessons(grade, existingRoom = null) {
    const listContainer = document.getElementById('room-lessons-matrix-list');
    const countInput = document.getElementById('room-input-count');
    if (!listContainer) return;

    if (!this.manifest || !this.manifest.grades || !this.manifest.grades[grade]) {
      listContainer.innerHTML = '<div class="text-xs text-slate-400 p-3">Đang nạp cấu trúc ngân hàng đề...</div>';
      return;
    }

    const gradeData = this.manifest.grades[grade];
    const topics = Object.entries(gradeData.topics || {});

    // Bản đồ các bài học đã chọn trước đó (nếu đang sửa phòng thi)
    const existingLessonsMap = new Map();
    if (existingRoom && existingRoom.selectedLessons && Array.isArray(existingRoom.selectedLessons)) {
      existingRoom.selectedLessons.forEach(item => {
        existingLessonsMap.set(`${item.topic}__SEP__${item.lesson}`, item.count || 1);
      });
    }

    const targetTotal = parseInt(countInput?.value || '28', 10);
    let html = '';

    topics.forEach(([topicName, topicData], tIdx) => {
      const lessons = Object.entries(topicData.lessons || {});
      const topicTotalQ = topicData.total || 0;

      html += `
        <div class="border border-slate-200 dark:border-slate-700/80 rounded-2xl overflow-hidden bg-slate-50/50 dark:bg-slate-900/30">
          <!-- Header Chủ Đề -->
          <div class="px-3.5 py-2.5 bg-slate-100/90 dark:bg-slate-800 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700">
            <label class="flex items-center gap-2 cursor-pointer font-bold text-xs text-slate-800 dark:text-white select-none">
              <input type="checkbox" data-matrix-topic-toggle="${tIdx}" class="w-4 h-4 rounded text-emerald-600 cursor-pointer" />
              <span>${escapeHtml(topicName)}</span>
            </label>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300">
              ${topicTotalQ} câu • ${lessons.length} bài
            </span>
          </div>

          <!-- Danh sách Bài Học Trong Chủ Đề -->
          <div class="p-2 space-y-1.5" data-matrix-topic-group="${tIdx}">
      `;

      lessons.forEach(([lessonName, lessonData]) => {
        const key = `${topicName}__SEP__${lessonName}`;
        const isChecked = existingLessonsMap.has(key);
        const allocatedCount = isChecked ? existingLessonsMap.get(key) : 5;
        const availableQ = lessonData.total || 0;

        html += `
          <div data-matrix-lesson-row class="flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-white dark:hover:bg-slate-800 transition border border-transparent hover:border-slate-200 dark:hover:border-slate-700">
            <label class="flex items-center gap-2.5 cursor-pointer text-xs text-slate-700 dark:text-slate-300 flex-1 min-w-0 select-none">
              <input type="checkbox" data-matrix-lesson-check 
                data-topic="${escapeHtml(topicName)}" 
                data-lesson="${escapeHtml(lessonName)}" 
                ${isChecked ? 'checked' : ''} 
                class="w-4 h-4 rounded text-emerald-600 cursor-pointer shrink-0" />
              <div class="truncate">
                <span class="font-medium">${escapeHtml(lessonName)}</span>
                <span class="text-[10px] text-slate-400 ml-1.5">(${availableQ} câu)</span>
              </div>
            </label>

            <!-- Ô nhập số lượng câu hỏi + nút đọc và chọn từng câu -->
            <div class="flex items-center gap-2 shrink-0">
              <button type="button" data-jump-to-qpick="${escapeHtml(lessonName)}" class="px-2 py-0.5 rounded-lg text-[11px] font-bold text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 border border-blue-200/60 dark:border-blue-800/60 transition flex items-center gap-1 shrink-0" title="Chuyển sang chế độ Đọc và chọn đích danh từng câu hỏi trong bài này">
                <i class="fa-solid fa-list-check text-[10px]"></i> Đọc & Chọn câu
              </button>
              <div class="flex items-center gap-1.5">
                <span class="text-[11px] text-slate-400">Lấy:</span>
                <input type="number" 
                  data-matrix-lesson-count 
                  data-topic="${escapeHtml(topicName)}" 
                  data-lesson="${escapeHtml(lessonName)}" 
                  data-available="${availableQ}"
                  value="${allocatedCount}" 
                  min="1" 
                  max="${availableQ}" 
                  ${!isChecked ? 'disabled' : ''}
                  class="w-14 px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-center text-slate-800 dark:text-white disabled:opacity-40 focus:ring-2 focus:ring-emerald-500" />
                <span class="text-[11px] font-bold text-slate-500 dark:text-slate-400">câu</span>
                <span data-matrix-percent class="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 min-w-[34px] text-right"></span>
              </div>
            </div>
          </div>
        `;
      });

      html += `
          </div>
        </div>
      `;
    });

    listContainer.innerHTML = html;

    this.bindMatrixListeners();
    this.updateMatrixSummary();
  },

  bindMatrixListeners() {
    const listContainer = document.getElementById('room-lessons-matrix-list');
    if (!listContainer) return;

    // Tích header chủ đề -> bật/tắt toàn bộ bài trong chủ đề đó
    listContainer.querySelectorAll('[data-matrix-topic-toggle]').forEach(topicToggle => {
      topicToggle.onchange = () => {
        const tIdx = topicToggle.getAttribute('data-matrix-topic-toggle');
        const group = listContainer.querySelector(`[data-matrix-topic-group="${tIdx}"]`);
        if (!group) return;
        const checks = group.querySelectorAll('[data-matrix-lesson-check]');
        checks.forEach(chk => {
          chk.checked = topicToggle.checked;
          const countInput = chk.closest('[data-matrix-lesson-row]').querySelector('[data-matrix-lesson-count]');
          if (countInput) countInput.disabled = !chk.checked;
        });
        this.updateMatrixSummary();
      };
    });

    // Nút nhảy nhanh sang đọc & chọn từng câu theo bài học
    listContainer.querySelectorAll('[data-jump-to-qpick]').forEach(btn => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const lName = btn.getAttribute('data-jump-to-qpick');
        this.setupScopeSwitcher('questions');
        const lessonFilter = document.getElementById('room-qpick-filter-lesson');
        if (lessonFilter && lName) {
          lessonFilter.value = lName;
        }
        this.renderQuestionsPicker();
      };
    });

    // Nút banner trên đầu ma trận chuyển sang đọc & chọn câu
    const bannerSwitchBtn = document.getElementById('btn-matrix-switch-to-qpick');
    if (bannerSwitchBtn) {
      bannerSwitchBtn.onclick = () => {
        this.setupScopeSwitcher('questions');
      };
    }

    // Tích từng bài học -> bật/tắt ô nhập số câu
    listContainer.querySelectorAll('[data-matrix-lesson-check]').forEach(chk => {
      chk.onchange = () => {
        const row = chk.closest('[data-matrix-lesson-row]') || chk.closest('[data-matrix-lesson-row]')?.parentElement;
        const countInput = row ? row.querySelector('[data-matrix-lesson-count]') : null;
        if (countInput) countInput.disabled = !chk.checked;
        this.updateMatrixSummary();
      };
    });

    // Thay đổi số câu của bài
    listContainer.querySelectorAll('[data-matrix-lesson-count]').forEach(inp => {
      inp.oninput = () => {
        const val = parseInt(inp.value, 10);
        const max = parseInt(inp.getAttribute('data-available'), 10) || 50;
        if (val < 1) inp.value = 1;
        if (val > max) inp.value = max;
        this.updateMatrixSummary();
      };
    });
  },

  updateMatrixSummary() {
    const listContainer = document.getElementById('room-lessons-matrix-list');
    const summaryBadge = document.getElementById('room-matrix-selected-summary');
    const countInput = document.getElementById('room-input-count');
    if (!listContainer || !summaryBadge) return;

    const targetTotal = parseInt(countInput?.value || '28', 10);
    const checks = listContainer.querySelectorAll('[data-matrix-lesson-check]:checked');
    let totalAllocated = 0;

    checks.forEach(chk => {
      const row = chk.closest('[data-matrix-lesson-row]');
      const countInputEl = row.querySelector('[data-matrix-lesson-count]');
      const cnt = parseInt(countInputEl?.value || '0', 10);
      totalAllocated += cnt;
    });

    // Cập nhật nhãn phần trăm cho từng dòng bài học
    checks.forEach(chk => {
      const row = chk.closest('[data-matrix-lesson-row]');
      const countInputEl = row.querySelector('[data-matrix-lesson-count]');
      const percentEl = row.querySelector('[data-matrix-percent]');
      const cnt = parseInt(countInputEl?.value || '0', 10);
      const pct = targetTotal > 0 ? ((cnt / targetTotal) * 100).toFixed(0) : 0;
      if (percentEl) percentEl.textContent = `${pct}%`;
    });

    listContainer.querySelectorAll('[data-matrix-lesson-check]:not(:checked)').forEach(chk => {
      const row = chk.closest('[data-matrix-lesson-row]');
      const percentEl = row.querySelector('[data-matrix-percent]');
      if (percentEl) percentEl.textContent = '';
    });

    const isMatch = (totalAllocated === targetTotal);
    summaryBadge.innerHTML = `Đã chọn: <strong>${checks.length}</strong> bài • <strong>${totalAllocated}</strong>/${targetTotal} câu ${isMatch ? '✅ (Khớp 100%)' : (totalAllocated < targetTotal ? `⚠️ (Thiếu ${targetTotal - totalAllocated}c)` : `⚠️ (Vượt ${totalAllocated - targetTotal}c)`)}`;
    summaryBadge.className = `px-2.5 py-0.5 rounded-full text-[11px] font-bold ${isMatch ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'}`;
  },

  distributeQuestionsEvenly() {
    const listContainer = document.getElementById('room-lessons-matrix-list');
    const countInput = document.getElementById('room-input-count');
    if (!listContainer) return;

    const targetTotal = parseInt(countInput?.value || '28', 10);
    const checkedRows = [...listContainer.querySelectorAll('[data-matrix-lesson-check]:checked')];
    if (checkedRows.length === 0) {
      alertDialog('Vui lòng tích chọn ít nhất 1 bài học để phân bổ số câu!');
      return;
    }

    const n = checkedRows.length;
    const baseCount = Math.floor(targetTotal / n);
    const remainder = targetTotal % n;

    checkedRows.forEach((chk, idx) => {
      const row = chk.closest('[data-matrix-lesson-row]');
      const countInputEl = row.querySelector('[data-matrix-lesson-count]');
      const available = parseInt(countInputEl?.getAttribute('data-available') || '50', 10);
      let count = baseCount + (idx < remainder ? 1 : 0);
      if (count === 0 && targetTotal > 0) count = 1;
      if (count > available) count = available;
      if (countInputEl) countInputEl.value = count;
    });

    this.updateMatrixSummary();
  },

  openCreateModal(existingRoom = null) {
    const modal = document.getElementById('modal-create-exam-room');
    if (!modal) return;

    const titleInput = document.getElementById('room-input-title');
    const idInput = document.getElementById('room-input-id');
    const schoolSelect = document.getElementById('room-input-target-school');
    const customSchoolInput = document.getElementById('room-input-target-school-custom');
    const gradeSelect = document.getElementById('room-input-grade');
    const durationInput = document.getElementById('room-input-duration');
    const pwdInput = document.getElementById('room-input-pwd');
    const startInput = document.getElementById('room-input-start');
    const endInput = document.getElementById('room-input-end');
    const antiCheatToggle = document.getElementById('room-input-anticheat');
    const maxViolationsInput = document.getElementById('room-input-max-violations');
    const examTypeSelect = document.getElementById('room-input-type');
    const countInput = document.getElementById('room-input-count');
    const shuffleQCheckbox = document.getElementById('room-input-shuffle-q');
    const shuffleOptCheckbox = document.getElementById('room-input-shuffle-opt');
    const randomCodeCheckbox = document.getElementById('room-input-random-code');

    const toInputVal = (d) => {
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

    const targetGrade = existingRoom ? (existingRoom.grade || '12') : (gradeSelect ? gradeSelect.value : '12');
    const targetSchool = existingRoom ? (existingRoom.targetSchool || 'all') : 'all';
    const targetClass = existingRoom ? (existingRoom.targetClass || 'all') : 'all';

    // Populate Trường học động & Phân quyền Giáo viên
    const currentUser = Auth.getCurrentUser();
    const isTeacher = Auth.isTeacher() && !Auth.isAdmin();
    const assignedSchools = isTeacher ? Storage.getTeacherAssignedSchools(currentUser?.email) : [];
    const hasAssignments = isTeacher && assignedSchools.length > 0;

    if (schoolSelect) {
      const allSchools = Object.keys(Storage.getSchoolsData());
      const schools = hasAssignments ? assignedSchools : allSchools;
      let html = '';
      if (!hasAssignments) {
        html += `<option value="all">Mọi trường học (Công khai)</option>`;
      }
      schools.forEach(s => {
        html += `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`;
      });
      if (!hasAssignments) {
        html += `<option value="__other__">Trường khác (Tự nhập)...</option>`;
      }
      schoolSelect.innerHTML = html;

      if (existingRoom && targetSchool) {
        if (schools.includes(targetSchool)) {
          schoolSelect.value = targetSchool;
          if (customSchoolInput) customSchoolInput.classList.add('hidden');
        } else if (!hasAssignments && targetSchool !== 'all') {
          schoolSelect.value = '__other__';
          if (customSchoolInput) {
            customSchoolInput.classList.remove('hidden');
            customSchoolInput.value = targetSchool;
          }
        }
      } else {
        const defaultSchool = hasAssignments ? (schools[0] || 'all') : (currentUser?.school && schools.includes(currentUser.school) ? currentUser.school : 'all');
        schoolSelect.value = defaultSchool;
      }
    }

    if (gradeSelect) gradeSelect.value = targetGrade;

    // Populate Lớp học
    this.populateModalClasses(schoolSelect?.value || 'all', targetGrade, targetClass);

    // Thiết lập số câu & dạng đề
    if (existingRoom) {
      if (titleInput) titleInput.value = existingRoom.title || '';
      if (idInput) idInput.value = existingRoom.id || '';
      if (durationInput) durationInput.value = String(existingRoom.duration || 45);
      if (pwdInput) pwdInput.value = existingRoom.password || '';
      if (startInput) startInput.value = existingRoom.startTime ? toInputVal(new Date(existingRoom.startTime)) : '';
      if (endInput) endInput.value = existingRoom.endTime ? toInputVal(new Date(existingRoom.endTime)) : '';
      if (antiCheatToggle) antiCheatToggle.checked = existingRoom.antiCheat?.enabled ?? true;
      if (maxViolationsInput) maxViolationsInput.value = String(existingRoom.antiCheat?.maxViolations || 3);
      if (examTypeSelect) examTypeSelect.value = existingRoom.type || 'bgd_2025';
      if (countInput) countInput.value = String(existingRoom.questionCount || (existingRoom.type === 'bgd_2025' ? 28 : 30));
      if (shuffleQCheckbox) shuffleQCheckbox.checked = existingRoom.shuffleQuestions ?? true;
      if (shuffleOptCheckbox) shuffleOptCheckbox.checked = existingRoom.shuffleOptions ?? true;
      if (randomCodeCheckbox) randomCodeCheckbox.checked = existingRoom.randomExamCode ?? true;

      const existingMode = existingRoom.resultDisplayMode || 'both';
      const radioExistingMode = document.querySelector(`input[name="room-result-display-mode"][value="${existingMode}"]`);
      if (radioExistingMode) radioExistingMode.checked = true;
    } else {
      if (titleInput) titleInput.value = 'Kiểm tra Tin học ' + targetGrade;
      if (idInput) idInput.value = 'TIN' + targetGrade + '-' + Math.floor(1000 + Math.random() * 9000);
      if (durationInput) durationInput.value = '50';
      if (pwdInput) pwdInput.value = String(Math.floor(1000 + Math.random() * 9000));
      if (examTypeSelect) examTypeSelect.value = 'bgd_2025';
      if (countInput) countInput.value = '28';
      if (shuffleQCheckbox) shuffleQCheckbox.checked = true;
      if (shuffleOptCheckbox) shuffleOptCheckbox.checked = true;
      if (randomCodeCheckbox) randomCodeCheckbox.checked = true;

      const now = new Date();
      const nextWeek = new Date(Date.now() + 7 * 86400000);
      if (startInput) startInput.value = toInputVal(now);
      if (endInput) endInput.value = toInputVal(nextWeek);
      if (antiCheatToggle) antiCheatToggle.checked = true;
      if (maxViolationsInput) maxViolationsInput.value = '3';

      const defaultModeRadio = document.querySelector('input[name="room-result-display-mode"][value="both"]');
      if (defaultModeRadio) defaultModeRadio.checked = true;
    }

    // Populate Ma trận Bài học & Chủ đề
    this.populateModalTopicsAndLessons(targetGrade, existingRoom);

    // Xử lý nạp các câu hỏi đã chọn sẵn nếu phòng thi có fixedQuestions
    this.selectedQuestionsMap.clear();
    this.onlyViewSelected = false;
    const btnToggleOnlySel = document.getElementById('btn-qpick-toggle-view-selected');
    if (btnToggleOnlySel) btnToggleOnlySel.textContent = 'Chỉ xem câu đã chọn';

    if (existingRoom && existingRoom.fixedQuestions && Array.isArray(existingRoom.fixedQuestions) && existingRoom.fixedQuestions.length > 0) {
      existingRoom.fixedQuestions.forEach((q, idx) => {
        const qKey = q.id || `q_exist_${idx}`;
        this.selectedQuestionsMap.set(qKey, q);
      });
    }

    // Kích hoạt Scope Switcher (all vs custom vs questions vs import)
    let initialScope = 'all';
    if (existingRoom && existingRoom.fixedQuestions && existingRoom.fixedQuestions.length > 0) {
      initialScope = 'questions';
    } else if (existingRoom && existingRoom.contentScope) {
      initialScope = existingRoom.contentScope;
    } else if (existingRoom?.selectedLessons?.length) {
      initialScope = 'custom';
    }

    this.setupScopeSwitcher(initialScope);

    modal.classList.remove('hidden');
  },

  bindGlobalEvents() {
    const modal = document.getElementById('modal-create-exam-room');
    if (!modal) return;

    const closeBtn = document.getElementById('btn-close-room-modal');
    if (closeBtn) closeBtn.onclick = () => modal.classList.add('hidden');

    const schoolSelect = document.getElementById('room-input-target-school');
    const customSchoolInput = document.getElementById('room-input-target-school-custom');
    const gradeSelect = document.getElementById('room-input-grade');
    const classSelect = document.getElementById('room-input-target-class');
    const customClassInput = document.getElementById('room-input-target-class-custom');
    const examTypeSelect = document.getElementById('room-input-type');
    const durationInput = document.getElementById('room-input-duration');
    const countInput = document.getElementById('room-input-count');

    // Sự kiện đổi trường học
    if (schoolSelect) {
      schoolSelect.onchange = () => {
        const isOther = (schoolSelect.value === '__other__');
        if (customSchoolInput) {
          customSchoolInput.classList.toggle('hidden', !isOther);
          if (isOther) customSchoolInput.focus();
        }
        const curGrade = gradeSelect ? gradeSelect.value : '12';
        this.populateModalClasses(schoolSelect.value, curGrade, 'all');
      };
    }

    // Sự kiện đổi khối lớp -> nạp lại Lớp, nạp lại Ma trận và nạp lại Danh sách câu hỏi
    if (gradeSelect) {
      gradeSelect.onchange = async () => {
        const curGrade = gradeSelect.value;
        const curSchool = schoolSelect ? schoolSelect.value : 'all';
        this.populateModalClasses(curSchool, curGrade, 'all');
        this.populateModalTopicsAndLessons(curGrade);
        if (this.currentScope === 'questions') {
          await this.loadGradeQuestions(curGrade);
          this.populateQuestionPickFilters(curGrade);
          this.renderQuestionsPicker();
          this.updateQuestionsPickSummary();
        }
      };
    }

    // Sự kiện bộ lọc trong khung Chọn từng câu
    const qpickLevel = document.getElementById('room-qpick-filter-level');
    const qpickSearch = document.getElementById('room-qpick-search');
    const btnQpickAutoFill = document.getElementById('btn-qpick-auto-fill');
    const btnQpickDeselect = document.getElementById('btn-qpick-deselect-all');
    const btnQpickToggleView = document.getElementById('btn-qpick-toggle-view-selected');

    if (qpickLevel) qpickLevel.onchange = () => this.renderQuestionsPicker();
    if (qpickSearch) qpickSearch.oninput = () => this.renderQuestionsPicker();

    const btnQpickManualAdd = document.getElementById('btn-qpick-manual-add');
    if (btnQpickManualAdd) {
      btnQpickManualAdd.onclick = () => this.openManualQuestionModal();
    }

    const btnScopeManual = document.getElementById('btn-scope-manual');
    if (btnScopeManual) {
      btnScopeManual.onclick = async () => {
        await this.setupScopeSwitcher('questions');
        this.openManualQuestionModal();
      };
    }

    if (btnQpickAutoFill) {
      btnQpickAutoFill.onclick = () => this.autoFillQuestionsRandomly();
    }
    if (btnQpickDeselect) {
      btnQpickDeselect.onclick = () => this.deselectAllQuestions();
    }
    if (btnQpickToggleView) {
      btnQpickToggleView.onclick = () => {
        this.onlyViewSelected = !this.onlyViewSelected;
        btnQpickToggleView.textContent = this.onlyViewSelected ? 'Xem tất cả câu hỏi' : 'Chỉ xem câu đã chọn';
        btnQpickToggleView.className = `px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${this.onlyViewSelected ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'}`;
        this.renderQuestionsPicker();
      };
    }

    // Sự kiện đổi lớp
    if (classSelect) {
      classSelect.onchange = () => {
        const isOther = (classSelect.value === '__other__');
        if (customClassInput) {
          customClassInput.classList.toggle('hidden', !isOther);
          if (isOther) customClassInput.focus();
        }
      };
    }

    // Nút Chọn tất cả & Bỏ chọn trong ma trận bài học
    const btnSelectAll = document.getElementById('btn-matrix-select-all');
    const btnDeselectAll = document.getElementById('btn-matrix-deselect-all');
    const btnDistribute = document.getElementById('btn-matrix-distribute-even');
    const listContainer = document.getElementById('room-lessons-matrix-list');

    if (btnSelectAll) {
      btnSelectAll.onclick = () => {
        if (!listContainer) return;
        listContainer.querySelectorAll('[data-matrix-lesson-check]').forEach(chk => {
          chk.checked = true;
          const row = chk.closest('[data-matrix-lesson-row]');
          const countInp = row.querySelector('[data-matrix-lesson-count]');
          if (countInp) countInp.disabled = false;
        });
        listContainer.querySelectorAll('[data-matrix-topic-toggle]').forEach(t => t.checked = true);
        this.distributeQuestionsEvenly();
      };
    }

    if (btnDeselectAll) {
      btnDeselectAll.onclick = () => {
        if (!listContainer) return;
        listContainer.querySelectorAll('[data-matrix-lesson-check]').forEach(chk => {
          chk.checked = false;
          const row = chk.closest('[data-matrix-lesson-row]');
          const countInp = row.querySelector('[data-matrix-lesson-count]');
          if (countInp) countInp.disabled = true;
        });
        listContainer.querySelectorAll('[data-matrix-topic-toggle]').forEach(t => t.checked = false);
        this.updateMatrixSummary();
      };
    }

    if (btnDistribute) {
      btnDistribute.onclick = () => this.distributeQuestionsEvenly();
    }

    // Các nút preset số câu hỏi nhanh
    document.querySelectorAll('[data-preset-count]').forEach(btn => {
      btn.onclick = () => {
        const val = btn.getAttribute('data-preset-count');
        if (countInput) {
          countInput.value = val;
          if (this.currentScope === 'custom') {
            this.distributeQuestionsEvenly();
          }
        }
      };
    });

    if (countInput) {
      countInput.oninput = () => {
        if (this.currentScope === 'custom') {
          this.updateMatrixSummary();
        }
      };
    }

    // Sự kiện đổi hình thức đề thi
    if (examTypeSelect) {
      examTypeSelect.onchange = () => {
        const t = examTypeSelect.value;
        if (t === 'bgd_2025') {
          if (durationInput) durationInput.value = '50';
          if (countInput) countInput.value = '28';
        } else if (t === 'by_topic') {
          if (durationInput) durationInput.value = '30';
          if (countInput) countInput.value = '20';
        } else if (t === 'by_lesson') {
          if (durationInput) durationInput.value = '15';
          if (countInput) countInput.value = '10';
        } else {
          if (durationInput) durationInput.value = '45';
          if (countInput) countInput.value = '30';
        }
        if (this.currentScope === 'custom') {
          this.distributeQuestionsEvenly();
        }
      };
    }

    // Nút Lưu phòng thi
    const saveBtn = document.getElementById('btn-save-exam-room');
    if (saveBtn) {
      saveBtn.onclick = async () => {
        const title = document.getElementById('room-input-title')?.value.trim();
        const rawId = (document.getElementById('room-input-id')?.value || '').trim();
        const id = this.sanitizePin(rawId);
        const grade = document.getElementById('room-input-grade')?.value || '12';
        const duration = parseInt(document.getElementById('room-input-duration')?.value || '45', 10);
        const password = document.getElementById('room-input-pwd')?.value.trim();
        const startTime = document.getElementById('room-input-start')?.value;
        const endTime = document.getElementById('room-input-end')?.value;
        const antiCheatEnabled = document.getElementById('room-input-anticheat')?.checked ?? true;
        const maxViolations = parseInt(document.getElementById('room-input-max-violations')?.value || '3', 10);
        const examType = document.getElementById('room-input-type')?.value || 'bgd_2025';
        const questionCount = parseInt(document.getElementById('room-input-count')?.value || (examType === 'bgd_2025' ? '28' : '30'), 10);
        const shuffleQuestions = document.getElementById('room-input-shuffle-q')?.checked ?? true;
        const shuffleOptions = document.getElementById('room-input-shuffle-opt')?.checked ?? true;
        const randomExamCode = document.getElementById('room-input-random-code')?.checked ?? true;
        const resultDisplayMode = document.querySelector('input[name="room-result-display-mode"]:checked')?.value || 'both';

        // Lấy thông tin Trường & Lớp
        let targetSchool = document.getElementById('room-input-target-school')?.value || 'all';
        if (targetSchool === '__other__') {
          targetSchool = document.getElementById('room-input-target-school-custom')?.value.trim() || 'all';
        }

        let targetClass = document.getElementById('room-input-target-class')?.value || 'all';
        if (targetClass === '__other__') {
          targetClass = document.getElementById('room-input-target-class-custom')?.value.trim() || 'all';
        }

        if (!title) {
          alertDialog('Vui lòng nhập Tên bài kiểm tra / Phòng thi!');
          return;
        }
        if (!id) {
          alertDialog('Vui lòng nhập Mã phòng thi!');
          return;
        }

        // Xử lý Ma Trận Bài Học & Tỉ Lệ hoặc Danh Sách Câu Hỏi Đích Danh
        const isCustomScope = (this.currentScope === 'custom');
        const isQuestionsScope = (this.currentScope === 'questions' || this.currentScope === 'import');
        let selectedLessons = [];
        let selectedTopics = [];
        let fixedQuestions = [];
        let finalQuestionCount = questionCount;

        if (isQuestionsScope) {
          fixedQuestions = Array.from(this.selectedQuestionsMap.values());
          if (fixedQuestions.length === 0) {
            alertDialog('⚠️ Bạn đang ở chế độ "Đọc & Chọn từng câu" nhưng chưa chọn câu hỏi nào!\nVui lòng tick chọn ít nhất 1 câu hỏi hoặc chuyển sang "Toàn khối".');
            return;
          }
          finalQuestionCount = fixedQuestions.length;
        } else if (isCustomScope) {
          const matrixList = document.getElementById('room-lessons-matrix-list');
          if (matrixList) {
            const checks = matrixList.querySelectorAll('[data-matrix-lesson-check]:checked');
            if (checks.length === 0) {
              alertDialog('⚠️ Bạn đang ở chế độ "Chọn bài & Tỉ lệ" nhưng chưa tích chọn bài học nào!\nVui lòng chọn ít nhất 1 bài học hoặc bấm chuyển sang "Toàn bộ khối".');
              return;
            }

            let sumCount = 0;
            checks.forEach(chk => {
              const topic = chk.getAttribute('data-topic');
              const lesson = chk.getAttribute('data-lesson');
              const row = chk.closest('[data-matrix-lesson-row]');
              const countInputEl = row.querySelector('[data-matrix-lesson-count]');
              const count = parseInt(countInputEl?.value || '1', 10);
              sumCount += count;

              if (!selectedTopics.includes(topic)) selectedTopics.push(topic);
              selectedLessons.push({
                topic,
                lesson,
                count,
                weight: questionCount > 0 ? Math.round((count / questionCount) * 100) : 0
              });
            });

            // Nếu tổng số câu phân bổ khác tổng số câu của đề, tự động cân bằng
            if (sumCount !== questionCount) {
              const autoFix = await confirmDialog(`Tổng số câu phân bổ cho các bài (${sumCount} câu) chưa khớp với Tổng số câu của đề thi (${questionCount} câu).\nBạn có muốn hệ thống tự động phân bổ đều lại cho khớp đúng ${questionCount} câu không?`);
              if (autoFix) {
                this.distributeQuestionsEvenly();
                selectedLessons = [];
                checks.forEach(chk => {
                  const topic = chk.getAttribute('data-topic');
                  const lesson = chk.getAttribute('data-lesson');
                  const row = chk.closest('[data-matrix-lesson-row]');
                  const countInputEl = row.querySelector('[data-matrix-lesson-count]');
                  const count = parseInt(countInputEl?.value || '1', 10);
                  selectedLessons.push({
                    topic,
                    lesson,
                    count,
                    weight: questionCount > 0 ? Math.round((count / questionCount) * 100) : 0
                  });
                });
              }
            }
          }
        }

        const user = Auth.currentUser;

        const roomData = {
          id,
          pin: id,
          title,
          grade,
          targetSchool,
          targetClass,
          duration,
          password,
          startTime: startTime ? new Date(startTime).toISOString() : null,
          endTime: endTime ? new Date(endTime).toISOString() : null,
          type: examType,
          contentScope: isQuestionsScope ? 'questions' : (isCustomScope ? 'custom' : 'all'),
          selectedTopics: isCustomScope ? selectedTopics : null,
          selectedLessons: isCustomScope ? selectedLessons : null,
          fixedQuestions: isQuestionsScope ? fixedQuestions.map(q => normalizeQuestionForGrading(q)) : null,
          questionCount: finalQuestionCount,
          shuffleQuestions,
          shuffleOptions,
          randomExamCode,
          resultDisplayMode,
          createdBy: user?.email || '',
          creatorName: user?.fullName || 'Giáo viên',
          antiCheat: {
            enabled: antiCheatEnabled,
            maxViolations,
            enforceFullscreen: true,
            preventTabSwitch: true,
            disableCopyPaste: true,
            blockDevTools: true,
            detectSplitScreen: true
          },
          status: 'active'
        };

        Storage.saveExamRoom(roomData);
        modal.classList.add('hidden');
        this.render();
        let scopeDesc = 'Toàn bộ chương trình';
        if (isQuestionsScope) {
          scopeDesc = `Đề thi gồm ${fixedQuestions.length} câu hỏi được Giáo viên chọn đích danh`;
        } else if (isCustomScope) {
          scopeDesc = `${selectedLessons.length} bài học cụ thể (${finalQuestionCount} câu)`;
        }
        alertDialog(`Tạo phòng thi [${id}] thành công!\n• Cấu trúc: ${scopeDesc}\n• Đối tượng: ${targetSchool === 'all' ? 'Mọi trường' : targetSchool} - Khối ${grade} (${targetClass === 'all' ? 'Tất cả các lớp' : targetClass}).\nThầy Cô hãy bấm nút "Copy thông báo lớp" để gửi thông tin cho học sinh.`);
      };
    }
  }
};

if (typeof window !== 'undefined') {
  window.ExamRooms = ExamRooms;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => ExamRooms.setupPinJoinGuard());
    } else {
      ExamRooms.setupPinJoinGuard();
    }
  }
}
