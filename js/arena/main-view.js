/**
 * js/arena/main-view.js — phần `ArenaMainView` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261203_336';
import { getDbBaseUrl } from '../core/db.js?v=20261203_336';
import { Auth } from '../auth.js?v=20261203_336';
import { CloudSync } from '../cloud-sync.js?v=20261203_336';
import { escapeHtml } from '../utils.js?v=20261203_336';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261203_336';
import { Arena } from './self.js?v=20261203_336';

export const ArenaMainView = {
  // ==========================================
  // 2. KHỞI TẠO & RENDER VIEW CHÍNH
  // ==========================================
  async init(containerEl, manifest = null, loadGradeFn = null) {
    this.container = containerEl;
    this.manifest = manifest;
    this.loadGradeFn = loadGradeFn;

    // Lắng nghe thay đổi trạng thái xác thực để tự động làm mới giao diện
    if (!this._authListenerRegistered) {
      this._authListenerRegistered = true;
      const authObj = (typeof window !== 'undefined' && window.Auth) ? window.Auth : (typeof Auth !== 'undefined' ? Auth : null);
      if (authObj && typeof authObj.onAuthChange === 'function') {
        authObj.onAuthChange(() => {
          const arenaView = document.getElementById('view-arena');
          if (arenaView && !arenaView.classList.contains('hidden') && this.container) {
            this.renderMainView();
          }
        });
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('tinhoc-auth-changed', () => {
          const arenaView = document.getElementById('view-arena');
          if (arenaView && !arenaView.classList.contains('hidden') && this.container) {
            this.renderMainView();
          }
        });
      }
    }

    // Kiểm tra query parameter ?game=XYZ hoặc ?pin=XYZ
    const urlParams = new URLSearchParams(window.location.search);
    const pinParam = urlParams.get('game') || urlParams.get('pin');

    this.renderMainView();

    if (pinParam) {
      setTimeout(() => {
        const pinInput = document.getElementById('arena-input-pin');
        if (pinInput) {
          pinInput.value = pinParam.trim();
          this.joinArenaByPin(pinParam.trim());
        }
      }, 200);
    }
  },

  checkIsTeacher() {
    return Auth.isTeacher();
  },

  getBaseDbUrl() {
    return getDbBaseUrl();
  },

  renderMainView() {
    const isTeacher = this.checkIsTeacher();
    const authObj = (typeof window !== 'undefined' && window.Auth) ? window.Auth : (typeof Auth !== 'undefined' ? Auth : null);
    const currentUser = (authObj && typeof authObj.getCurrentUser === 'function') ? authObj.getCurrentUser() : null;
    const savedPlayer = Storage.getArenaPlayer() || {};

    this.container.innerHTML = `
      <div class="space-y-8 animate-fadeIn pb-12">
        
        <!-- Header Banner Đấu Trường -->
        <div class="relative overflow-hidden rounded-3xl bg-gradient-to-r from-purple-700 via-indigo-700 to-rose-600 text-white p-6 sm:p-10 shadow-2xl border border-white/10">
          <div class="absolute -top-16 -right-16 w-80 h-80 bg-pink-500/20 rounded-full blur-3xl pointer-events-none"></div>
          <div class="absolute -bottom-16 -left-16 w-80 h-80 bg-purple-500/20 rounded-full blur-3xl pointer-events-none"></div>
          
          <div class="relative z-10 max-w-3xl space-y-4">
            <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/20 backdrop-blur-md text-white text-xs font-bold uppercase tracking-wider">
              <i class="fa-solid fa-gamepad text-amber-300"></i> Đấu Trường Game Trí Tuệ (Blooket & Wayground)
            </div>

            <h2 class="text-2xl sm:text-4xl font-black tracking-tight leading-tight">
              Học Mà Chơi, Chơi Mà Học Cùng <span class="text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-pink-200 to-cyan-200">TinHocHub Arena</span>!
            </h2>
            <p class="text-xs sm:text-sm text-white/90 leading-relaxed max-w-2xl">
              Hóa thân thành các Linh thú Blooks ngộ nghĩnh, tham gia Đào Vàng Mở Rương, Đua Top Bứt Tốc hay Hợp Lực Cả Lớp Săn Boss để ôn luyện kiến thức cực đỉnh!
            </p>

            <div class="pt-2 flex flex-wrap items-center gap-3">
              <button type="button" id="btn-open-create-arena" data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-900 text-xs font-black transition flex items-center gap-2 shadow-lg shadow-black/20 hover:scale-[1.02] active:scale-[0.98] cursor-pointer">
                <i class="fa-solid fa-crown text-base"></i> Tạo Đấu Trường Mới (Dành Cho Giáo Viên)
              </button>

              <button type="button" id="arena-btn-toggle-sound" class="w-10 h-10 rounded-2xl bg-white/10 hover:bg-white/20 backdrop-blur-md flex items-center justify-center text-white transition text-sm cursor-pointer" title="Bật/Tắt âm thanh">
                ${this.isMuted ? '<i class="fa-solid fa-volume-xmark text-rose-300"></i>' : '<i class="fa-solid fa-volume-high text-emerald-300"></i>'}
              </button>
            </div>
          </div>
        </div>

        <!-- Khung 2 Cột: Tham Gia Ngay (Học Sinh) & Chọn Chế Độ Game -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          <!-- Cột Trái (lg:col-span-5): Cổng Vào Đấu Trường Học Sinh -->
          <div class="lg:col-span-5 bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-xl space-y-6">
            <div class="border-b border-slate-100 dark:border-slate-700 pb-4">
              <span class="text-[11px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400 flex items-center gap-1.5">
                <i class="fa-solid fa-right-to-bracket"></i> Dành Cho Học Sinh
              </span>
              <h3 class="text-xl font-black text-slate-800 dark:text-white mt-1">
                Vào Phòng Đấu Trường Ngay
              </h3>
              <p class="text-xs text-slate-400 mt-0.5">Nhập mã PIN 6 chữ số do Thầy/Cô cung cấp trên máy chiếu lớp học</p>
            </div>

            <form id="form-join-arena" class="space-y-4">
              <!-- Mã PIN -->
              <div>
                <label for="arena-input-pin" class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Mã PIN Trận Đấu *</label>
                <div class="relative">
                  <input type="text" id="arena-input-pin" required maxlength="6" placeholder="Ví dụ: 829104" class="w-full text-center tracking-[0.35em] text-2xl font-black px-4 py-3 bg-purple-50 dark:bg-purple-950/30 border-2 border-purple-300 dark:border-purple-700 rounded-2xl text-purple-700 dark:text-purple-300 focus:ring-4 focus:ring-purple-500/20 uppercase" />
                  <div class="absolute right-3.5 top-1/2 -translate-y-1/2 text-purple-400 pointer-events-none">
                    <i class="fa-solid fa-hashtag text-sm"></i>
                  </div>
                </div>
              </div>

              <!-- Tên Hiển Thị -->
              <div>
                <label for="arena-input-name" class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Tên / Biệt Danh Của Em *</label>
                <input type="text" id="arena-input-name" required value="${escapeHtml(currentUser?.fullName || savedPlayer.name || '')}" placeholder="Nhập họ tên (Ví dụ: Nguyễn Minh Khôi)" class="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-purple-500" />
              </div>

              <!-- Gợi ý chọn Linh Thú tại Hàng Đợi Phòng Chờ -->
              <div class="p-3.5 rounded-2xl bg-purple-50/80 dark:bg-purple-950/30 border border-purple-200/70 dark:border-purple-800/50 flex items-center gap-3">
                <div class="shrink-0">
                  ${this.renderBlookIcon(savedPlayer.blookId || this.BLOOKS[0].id, 'w-11 h-11 rounded-xl', { badge: true })}
                </div>
                <div class="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong class="font-black text-purple-700 dark:text-purple-300 block">🎭 Chọn Nhân Vật Ở Hàng Đợi Phòng Chờ</strong>
                  Sau khi kết nối vào phòng chờ, em sẽ tự do chọn & đổi giữa <strong>${this.BLOOKS.length} Linh Thú Blook</strong> trong lúc đợi Thầy/Cô bấm Bắt đầu!
                </div>
              </div>

              <button type="submit" id="btn-submit-join-arena" class="w-full py-3.5 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-black text-sm transition shadow-lg shadow-purple-500/25 flex items-center justify-center gap-2 hover:scale-[1.01] active:scale-[0.99] cursor-pointer">
                <i class="fa-solid fa-rocket"></i> KẾT NỐI VÀO PHÒNG CHỜ NGAY
              </button>
            </form>
          </div>

          <!-- Cột Phải (lg:col-span-7): Giới Thiệu 4 Chế Độ Đấu Trường Gamification -->
          <div class="lg:col-span-7 space-y-4">
            <div>
              <span class="text-xs font-bold text-slate-400 uppercase tracking-wider block">Các Đấu Trường Nổi Bật</span>
              <h3 class="text-lg font-black text-slate-800 dark:text-white mt-0.5">Khám Phá Cơ Chế Chơi Gamification Đỉnh Cao</h3>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <!-- Mode 1: Gold Quest -->
              <div class="p-5 rounded-3xl bg-gradient-to-br from-amber-50 to-orange-50 dark:from-slate-800 dark:to-slate-800 border-2 border-amber-200 dark:border-amber-800/60 flex flex-col justify-between space-y-3 relative overflow-hidden group hover:shadow-lg transition">
                <div class="space-y-3">
                  <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-500 text-white flex items-center justify-center text-2xl shadow-sm">
                    <i class="fa-solid fa-coins"></i>
                  </div>
                  <div>
                    <div class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-200/60 dark:bg-amber-950 text-amber-900 dark:text-amber-300 text-[10px] font-bold uppercase">
                      Blooket Style
                    </div>
                    <h4 class="text-base font-black text-slate-800 dark:text-white mt-1">Đào Vàng & Rương Báu</h4>
                    <p class="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      Trả lời đúng để mở 1 trong 3 rương báu bí mật: nhận Vàng, x2 Vàng Jackpot, Khiên Thần, hoặc Cướp vàng của bạn khác!
                    </p>
                  </div>
                </div>
                <div class="pt-2 flex items-center gap-2">
                  <button type="button" data-solo-arena-mode="resource_quest" class="flex-1 py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer">
                    <i class="fa-solid fa-play"></i> Chơi Thử Ngay
                  </button>
                  <button type="button" data-host-arena-mode="resource_quest" data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}py-2 px-3 rounded-xl bg-white dark:bg-slate-700 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-xs font-black transition flex items-center justify-center gap-1 cursor-pointer" title="Tạo phòng cho lớp">
                    <i class="fa-solid fa-crown"></i> Tạo Phòng
                  </button>
                </div>
              </div>

              <!-- Mode 2: Speed Racer -->
              <div class="p-5 rounded-3xl bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-slate-800 dark:to-slate-800 border-2 border-blue-200 dark:border-blue-800/60 flex flex-col justify-between space-y-3 relative overflow-hidden group hover:shadow-lg transition">
                <div class="space-y-3">
                  <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-blue-500 to-indigo-600 text-white flex items-center justify-center text-2xl shadow-sm">
                    <i class="fa-solid fa-bolt-lightning"></i>
                  </div>
                  <div>
                    <div class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-blue-200/60 dark:bg-blue-950 text-blue-900 dark:text-blue-300 text-[10px] font-bold uppercase">
                      Wayground Style
                    </div>
                    <h4 class="text-base font-black text-slate-800 dark:text-white mt-1">Đua Top & Combo Power-Ups</h4>
                    <p class="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      Tốc độ phản xạ quyết định vị trí! Chuỗi trả lời đúng tạo combo x1.5, x2, x3 và mở khóa thẻ trợ giúp 50/50, Đóng băng đối thủ.
                    </p>
                  </div>
                </div>
                <div class="pt-2 flex items-center gap-2">
                  <button type="button" data-solo-arena-mode="speed_race" class="flex-1 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer">
                    <i class="fa-solid fa-play"></i> Chơi Thử Ngay
                  </button>
                  <button type="button" data-host-arena-mode="speed_race" data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}py-2 px-3 rounded-xl bg-white dark:bg-slate-700 hover:bg-blue-100 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-700 text-xs font-black transition flex items-center justify-center gap-1 cursor-pointer" title="Tạo phòng cho lớp">
                    <i class="fa-solid fa-crown"></i> Tạo Phòng
                  </button>
                </div>
              </div>

              <!-- Mode 3: Boss Raid -->
              <div class="p-5 rounded-3xl bg-gradient-to-br from-rose-50 to-red-50 dark:from-slate-800 dark:to-slate-800 border-2 border-rose-200 dark:border-rose-800/60 flex flex-col justify-between space-y-3 relative overflow-hidden group hover:shadow-lg transition">
                <div class="space-y-3">
                  <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-rose-500 to-red-600 text-white flex items-center justify-center text-2xl shadow-sm">
                    <i class="fa-solid fa-dragon"></i>
                  </div>
                  <div>
                    <div class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-rose-200/60 dark:bg-rose-950 text-rose-900 dark:text-rose-300 text-[10px] font-bold uppercase">
                      Co-op Battle
                    </div>
                    <h4 class="text-base font-black text-slate-800 dark:text-white mt-1">Hợp Lực Diệt Siêu Trùm Bug</h4>
                    <p class="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      Cả lớp cùng nhìn lên máy chiếu hợp sức đánh Siêu Trùm! Mỗi câu đúng phóng một chưởng phép thuật trừ máu Boss trước khi hết giờ.
                    </p>
                  </div>
                </div>
                <div class="pt-2 flex items-center gap-2">
                  <button type="button" data-solo-arena-mode="boss_hunt" class="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer">
                    <i class="fa-solid fa-play"></i> Chơi Thử Ngay
                  </button>
                  <button type="button" data-host-arena-mode="boss_hunt" data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}py-2 px-3 rounded-xl bg-white dark:bg-slate-700 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 text-xs font-black transition flex items-center justify-center gap-1 cursor-pointer" title="Tạo phòng cho lớp">
                    <i class="fa-solid fa-crown"></i> Tạo Phòng
                  </button>
                </div>
              </div>

              <!-- Mode 4: Classic Arena -->
              <div class="p-5 rounded-3xl bg-gradient-to-br from-purple-50 to-pink-50 dark:from-slate-800 dark:to-slate-800 border-2 border-purple-200 dark:border-purple-800/60 flex flex-col justify-between space-y-3 relative overflow-hidden group hover:shadow-lg transition">
                <div class="space-y-3">
                  <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-purple-500 to-pink-600 text-white flex items-center justify-center text-2xl shadow-sm">
                    <i class="fa-solid fa-stopwatch"></i>
                  </div>
                  <div>
                    <div class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-purple-200/60 dark:bg-purple-950 text-purple-900 dark:text-purple-300 text-[10px] font-bold uppercase">
                      Kahoot Style
                    </div>
                    <h4 class="text-base font-black text-slate-800 dark:text-white mt-1">Tốc Độ Cổ Điển & Bảng Điểm</h4>
                    <p class="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      Trải nghiệm cổ điển với biểu đồ cột thống kê đáp án A, B, C, D sau mỗi câu và bục vinh danh Podium 3D trao cúp rực rỡ.
                    </p>
                  </div>
                </div>
                <div class="pt-2 flex items-center gap-2">
                  <button type="button" data-solo-arena-mode="classic" class="flex-1 py-2 px-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer">
                    <i class="fa-solid fa-play"></i> Chơi Thử Ngay
                  </button>
                  <button type="button" data-host-arena-mode="classic" data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}py-2 px-3 rounded-xl bg-white dark:bg-slate-700 hover:bg-purple-100 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-700 text-xs font-black transition flex items-center justify-center gap-1 cursor-pointer" title="Tạo phòng cho lớp">
                    <i class="fa-solid fa-crown"></i> Tạo Phòng
                  </button>
                </div>
              </div>
            </div>

            <!-- Classroom Random Games Banner -->
            <div data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}p-4 rounded-2xl bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 text-white border border-white/10 flex items-center justify-between gap-3 shadow-md">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center text-xl shrink-0 animate-bounce">
                  🦆
                </div>
                <div>
                  <strong class="text-xs font-black block text-amber-300">9 Mini-Game Gọi Tên, Đua Vịt & Chia Nhóm Lớp Học</strong>
                  <span class="text-[11px] text-slate-300 block">Đua vịt đường sông, gắp thú bông, rút thẻ bài ma thuật, vòng quay, quay xèng & bom hẹn giờ</span>
                </div>
              </div>
              <button type="button" id="btn-arena-open-random-picker" class="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black transition shrink-0 shadow-sm cursor-pointer">
                Mở Ngay ➔
              </button>
            </div>
          </div>
        </div>

        ${this.renderSavedRoomsAndHistoryHtml(isTeacher)}
      </div>
    `;

    this.bindMainEvents();
  },

  renderSavedRoomsAndHistoryHtml(isTeacher = false) {
    const roomsObj = (typeof Storage !== 'undefined' && typeof Storage.getArenaRooms === 'function')
      ? Storage.getArenaRooms()
      : {};
    const activeRooms = Object.values(roomsObj || {})
      .filter(r => r && r.pin && !r.isSoloPractice && (r.status === 'lobby' || r.status === 'playing'))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const historyList = (typeof Storage !== 'undefined' && typeof Storage.getArenaHistory === 'function')
      ? Storage.getArenaHistory()
      : [];

    if (activeRooms.length === 0 && historyList.length === 0) return '';

    return `
      <div class="grid grid-cols-1 ${activeRooms.length > 0 && historyList.length > 0 ? 'lg:grid-cols-2' : ''} gap-6 pt-2">
        ${activeRooms.length > 0 ? `
          <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping"></span>
                <h3 class="text-sm font-black text-slate-800 dark:text-white uppercase tracking-wider">
                  Phòng Đấu Trường Đang Mở (${activeRooms.length})
                </h3>
              </div>
              <span class="text-[11px] font-bold text-slate-400">Bấm 1 chạm để tham gia</span>
            </div>
            <div class="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              ${activeRooms.map(r => {
                const pCount = Object.keys(r.players || {}).length;
                return `
                  <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center gap-2 flex-wrap">
                        <span class="px-2 py-0.5 rounded-lg bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-mono text-xs font-black">
                          PIN: ${escapeHtml(r.pin)}
                        </span>
                        <span class="text-xs font-black text-slate-800 dark:text-white truncate">${escapeHtml(r.title || 'Đấu Trường TinHocHub')}</span>
                      </div>
                      <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        ${this.getModeTitle(r.gameMode)} • ${r.totalQuestions || (r.questions || []).length || 15} câu • 👥 ${pCount} người chơi
                      </p>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <button type="button" data-quick-join-arena-pin="${escapeHtml(r.pin)}" class="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black transition cursor-pointer">
                        🚀 Vào Ngay
                      </button>
                      <div data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}flex items-center gap-1.5 shrink-0">
                        <button type="button" data-reopen-host-pin="${escapeHtml(r.pin)}" class="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold transition cursor-pointer" title="Mở màn hình Máy chiếu (Host)">
                          <i class="fa-solid fa-tv"></i> Host
                        </button>
                        <button type="button" data-delete-arena-room="${escapeHtml(r.pin)}" class="px-2.5 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 text-xs font-bold transition cursor-pointer" title="Đóng / Xóa phòng">
                          <i class="fa-solid fa-trash-can"></i>
                        </button>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}

        ${historyList.length > 0 ? `
          <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-black text-slate-800 dark:text-white uppercase tracking-wider flex items-center gap-2">
                <i class="fa-solid fa-trophy text-amber-500"></i> Lịch Sử Trận Đấu Gần Đây (${historyList.length})
              </h3>
              <span class="text-[11px] font-bold text-slate-400">Lưu tối đa 50 trận</span>
            </div>
            <div class="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              ${historyList.slice(0, 10).map(h => {
                const hid = h.id || h.pin;
                const topPlayer = h.rankings && h.rankings[0] ? h.rankings[0].name : 'Chưa có';
                return `
                  <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                    <div class="min-w-0 flex-1">
                      <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-xs font-black text-slate-800 dark:text-white truncate">${escapeHtml(h.title || 'Trận Đấu Arena')}</span>
                        <span class="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                          🏆 Top 1: ${escapeHtml(topPlayer)}
                        </span>
                      </div>
                      <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        ${this.getModeTitle(h.gameMode)} • 👥 ${h.playerCount || (h.rankings || []).length || 0} HS • ${h.finishedAt ? new Date(h.finishedAt).toLocaleDateString('vi-VN') : ''}
                      </p>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      ${Array.isArray(h.rankings) && h.rankings.length > 0 ? `
                        <button type="button" data-export-arena-hist="${escapeHtml(hid)}" class="px-2.5 py-1.5 rounded-xl bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition cursor-pointer" title="Xuất báo cáo Excel">
                          <i class="fa-solid fa-file-excel"></i> Excel
                        </button>
                      ` : ''}
                      <div data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}shrink-0">
                        <button type="button" data-delete-arena-hist="${escapeHtml(hid)}" class="px-2.5 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 text-xs font-bold transition cursor-pointer" title="Xóa lịch sử này">
                          <i class="fa-solid fa-trash-can"></i>
                        </button>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  },

  bindMainEvents() {
    const savedPlayer = Storage.getArenaPlayer() || {};
    const selectedBlookId = (savedPlayer.blookId && this.BLOOKS.some(x => x.id === savedPlayer.blookId))
      ? savedPlayer.blookId
      : this.BLOOKS[0].id;

    // 2. Submit Vào Phòng (Tìm trận)
    const formJoin = document.getElementById('form-join-arena');
    if (formJoin) {
      formJoin.onsubmit = (e) => {
        e.preventDefault();
        if (!this.debounceAction('tim_tran', 500)) return;
        const rawPin = document.getElementById('arena-input-pin')?.value || '';
        const pin = String(rawPin).replace(/[\s\-_]/g, '').trim();
        const name = document.getElementById('arena-input-name')?.value.trim();
        if (!pin || pin.length < 4) {
          alertDialog('Vui lòng nhập đúng mã PIN trận đấu (tối thiểu 4-6 số)!');
          return;
        }
        if (!name) {
          alertDialog('Vui lòng nhập tên của em!');
          return;
        }

        // Lưu thông tin người chơi
        Storage.saveArenaPlayer({ pin, name, blookId: selectedBlookId });
        this.joinArenaByPin(pin, name, selectedBlookId);
      };
    }

    // 3. Mở Modal Tạo Đấu Trường (Giáo viên)
    const btnOpenCreate = document.getElementById('btn-open-create-arena');
    if (btnOpenCreate) {
      btnOpenCreate.onclick = () => {
        this.openCreateArenaModal();
      };
    }

    // 4. Bật/Tắt Âm Thanh
    const btnSound = document.getElementById('arena-btn-toggle-sound');
    if (btnSound) {
      btnSound.onclick = () => this.toggleMute();
    }

    // 5. Nút Mở 9 Mini-Game Random Picker
    const btnRandomPicker = document.getElementById('btn-arena-open-random-picker');
    if (btnRandomPicker) {
      btnRandomPicker.onclick = () => {
        if (window.AppInstance && typeof window.AppInstance.switchTab === 'function') {
          window.AppInstance.switchTab('random-picker');
        }
      };
    }

    // 6. Các nút Chơi Thử Ngay (Solo Practice) trên 4 thẻ Game Mode
    this.container.querySelectorAll('[data-solo-arena-mode]').forEach(btn => {
      btn.onclick = () => {
        if (!this.debounceAction('tim_tran', 500)) return;
        const mode = btn.getAttribute('data-solo-arena-mode') || 'resource_quest';
        const nameInput = document.getElementById('arena-input-name')?.value.trim();
        Storage.saveArenaPlayer({
          pin: savedPlayer.pin || '',
          name: nameInput || savedPlayer.name || '',
          blookId: selectedBlookId
        });
        this.startSoloArenaGame(mode, selectedBlookId, nameInput);
      };
    });

    // 7. Các nút Tạo Phòng theo từng Game Mode trên 4 thẻ
    this.container.querySelectorAll('[data-host-arena-mode]').forEach(btn => {
      btn.onclick = () => {
        const mode = btn.getAttribute('data-host-arena-mode') || 'resource_quest';
        this.openCreateArenaModal(mode);
      };
    });

    // 8. Các nút Vào Nhanh / Mở Host / Xóa Phòng Đấu Trường đang lưu
    this.container.querySelectorAll('[data-quick-join-arena-pin]').forEach(btn => {
      btn.onclick = () => {
        if (!this.debounceAction('tim_tran', 500)) return;
        const rawPin = btn.getAttribute('data-quick-join-arena-pin') || '';
        const pin = String(rawPin).replace(/[\s\-_]/g, '').trim();
        const nameInput = document.getElementById('arena-input-name')?.value.trim();
        const currentUser = typeof Auth !== 'undefined' ? Auth.getCurrentUser() : null;
        const playerName = nameInput || currentUser?.fullName || savedPlayer.name || 'Chiến Binh Tin Học';
        Storage.saveArenaPlayer({ pin, name: playerName, blookId: selectedBlookId });
        this.joinArenaByPin(pin, playerName, selectedBlookId);
      };
    });

    this.container.querySelectorAll('[data-reopen-host-pin]').forEach(btn => {
      btn.onclick = () => {
        const pin = btn.getAttribute('data-reopen-host-pin');
        const room = Storage.getArenaRoom(pin);
        if (room) {
          this.startHostView(room);
        }
      };
    });

    this.container.querySelectorAll('[data-delete-arena-room]').forEach(btn => {
      btn.onclick = async () => {
        const pin = btn.getAttribute('data-delete-arena-room');
        if (await confirmDialog(`Bạn có chắc chắn muốn đóng và xóa phòng đấu trường [PIN: ${pin}] không?`)) {
          Storage.deleteArenaRoom(pin);
          if (typeof CloudSync !== 'undefined' && typeof CloudSync.deleteArenaRoomFromCloud === 'function') {
            CloudSync.deleteArenaRoomFromCloud(pin);
          }
          this.renderMainView();
        }
      };
    });

    // 9. Các nút Xuất Excel / Xóa Lịch Sử Trận Đấu
    this.container.querySelectorAll('[data-export-arena-hist]').forEach(btn => {
      btn.onclick = () => {
        const hid = btn.getAttribute('data-export-arena-hist');
        const item = Storage.getArenaHistory().find(h => (h.id || h.pin) === hid);
        if (item && Array.isArray(item.rankings)) {
          this.exportMatchToExcel({
            title: item.title || 'Trận Đấu Arena',
            gameMode: item.gameMode || 'resource_quest',
            pin: item.pin || 'HIST',
            createdAt: item.finishedAt || item.savedAt || Date.now(),
            totalQuestions: item.totalQuestions || 15
          }, item.rankings);
        }
      };
    });

    this.container.querySelectorAll('[data-delete-arena-hist]').forEach(btn => {
      btn.onclick = async () => {
        if (!this.checkIsTeacher()) {
          alertDialog('Chỉ Giáo viên và Quản trị viên mới có quyền xóa lịch sử trận đấu!');
          return;
        }
        const hid = btn.getAttribute('data-delete-arena-hist');
        if (await confirmDialog('Thầy/Cô có chắc chắn muốn xóa kết quả trận đấu này khỏi lịch sử không?')) {
          if (typeof Storage.deleteArenaHistory === 'function') {
            Storage.deleteArenaHistory(hid);
          }
          this.renderMainView();
        }
      };
    });
  },
};
