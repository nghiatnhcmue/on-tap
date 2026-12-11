/**
 * js/arena/host.js — phần `ArenaHost` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import { escapeHtml } from '../utils.js?v=20261212_344';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261212_344';

export const ArenaHost = {
  // ==========================================
  // 4. MÀN HÌNH HOST (GIÁO VIÊN / MÁY CHIẾU LỚP HỌC)
  // ==========================================
  startHostView(room) {
    // Bản câu hỏi đầy đủ (có đáp án) chỉ giữ trên máy giáo viên để công bố khi hết giờ
    this.hostQuestions = Array.isArray(room.questions) ? room.questions.map(q => ({ ...q })) : [];
    this.currentQuestionIndex = -1;
    this._hostRevealedQ = null;
    this._hostFinished = false;
    this.activeRoom = room;
    this.activeRole = 'host';
    this.listenToRoomUpdates(room.pin);
    this.renderHostLobby();
  },

  renderHostLobby() {
    const room = this.activeRoom;
    const players = Object.values(room.players || {});
    const joinUrl = `${window.location.origin}/?game=${room.pin}`;
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(joinUrl)}`;

    this.container.innerHTML = `
      <div class="space-y-6 animate-fadeIn pb-12">
        <!-- Top bar Host -->
        <div class="flex items-center justify-between bg-white dark:bg-slate-800 p-4 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <div class="flex items-center gap-3">
            <button id="btn-host-exit-room" class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs transition flex items-center gap-1.5">
              <i class="fa-solid fa-arrow-left"></i> Thoát Đấu Trường
            </button>
            <div>
              <h3 class="text-sm font-black text-slate-800 dark:text-white">${escapeHtml(room.title)}</h3>
              <span class="text-[11px] text-slate-400">Chế độ: <b>${this.getModeTitle(room.gameMode)}</b> • ${room.totalQuestions} câu hỏi</span>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button id="arena-btn-toggle-sound" class="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition text-sm">
              ${this.isMuted ? '<i class="fa-solid fa-volume-xmark text-rose-500"></i>' : '<i class="fa-solid fa-volume-high text-emerald-500"></i>'}
            </button>
            <button id="btn-host-fullscreen" class="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-bold text-xs transition flex items-center gap-1">
              <i class="fa-solid fa-expand"></i> Toàn Màn Hình
            </button>
          </div>
        </div>

        <!-- Khung Máy Chiếu Lớp Học: Mã PIN & QR Code To Rõ Nét -->
        <div class="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          
          <!-- Cột Trái: Mã PIN khổng lồ & Link -->
          <div class="md:col-span-8 bg-gradient-to-br from-indigo-900 via-purple-950 to-slate-900 text-white rounded-3xl p-8 sm:p-12 shadow-2xl border border-white/10 relative overflow-hidden flex flex-col justify-between min-h-[360px]">
            <div class="space-y-2">
              <span class="text-xs font-bold uppercase tracking-[0.2em] text-pink-300 flex items-center gap-2">
                <i class="fa-solid fa-tower-broadcast animate-pulse"></i> Phòng Đang Chờ Người Chơi
              </span>
              <p class="text-sm text-slate-300">
                Các em học sinh truy cập trang web hoặc quét mã QR bên cạnh và nhập mã PIN:
              </p>
            </div>

            <div class="my-6">
              <div class="text-[11px] font-bold uppercase tracking-wider text-amber-300 mb-1">MÃ PIN ĐẤU TRƯỜNG</div>
              <div class="text-5xl sm:text-7xl font-black tracking-[0.25em] text-amber-400 select-all font-mono drop-shadow-[0_10px_20px_rgba(245,158,11,0.3)]">
                ${room.pin}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-3">
              <button id="btn-copy-join-link" class="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 backdrop-blur-md text-xs font-bold transition flex items-center gap-2 border border-white/20">
                <i class="fa-regular fa-copy"></i> Copy Link Trực Tiếp (?game=${escapeHtml(room.pin)})
              </button>
              
              <button id="btn-host-start-game" class="px-8 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-teal-500 hover:from-emerald-300 hover:to-teal-400 text-slate-950 font-black text-sm tracking-wide transition shadow-xl shadow-emerald-500/30 flex items-center gap-2 hover:scale-[1.03] active:scale-[0.98]">
                <i class="fa-solid fa-play"></i> BẮT ĐẦU TRẬN ĐẤU NGAY (${players.length} HS)
              </button>
            </div>
          </div>

          <!-- Cột Phải: QR Code quét vào phòng tức thì -->
          <div class="md:col-span-4 bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-xl flex flex-col items-center justify-center text-center space-y-4">
            <span class="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <i class="fa-solid fa-qrcode text-purple-600"></i> Quét Mã Bằng Điện Thoại
            </span>
            <div class="p-3 bg-white rounded-2xl shadow-inner border border-slate-200">
              <img src="${qrUrl}" alt="QR Code" class="w-44 h-44 object-contain" />
            </div>
            <p class="text-[11px] text-slate-400">Bật Camera điện thoại quét để vào đấu trường ngay lập tức</p>
          </div>
        </div>

        <!-- Danh Sách Blooks Học Sinh Đang Ở Phòng Chờ -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
          <div class="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-3">
            <h4 class="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-users text-purple-600"></i> Học Sinh Đã Tham Gia (<span id="host-lobby-count">${players.length}</span>)
            </h4>
            <span class="text-xs text-slate-400">Tự động đồng bộ thời gian thực...</span>
          </div>

          <div id="host-lobby-players-grid" class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
            ${players.length === 0 ? `
              <div class="col-span-full py-12 text-center text-slate-400 text-xs">
                <i class="fa-solid fa-hourglass-start text-3xl mb-2 text-purple-400 animate-spin"></i>
                <p>Đang chờ các em học sinh nhập mã PIN vào phòng đấu trường...</p>
              </div>
            ` : players.map(p => {
              const blook = this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0];
              return `
                <div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex flex-col items-center gap-2 animate-scaleUp">
                  <div class="animate-bounce">
                    ${this.renderBlookIcon(blook.id, 'w-12 h-12 rounded-xl', { badge: true })}
                  </div>
                  <span class="text-xs font-bold text-slate-800 dark:text-white truncate w-full text-center">${escapeHtml(p.name)}</span>
                  <span class="text-[9px] text-purple-600 dark:text-purple-400 font-bold truncate w-full text-center">${escapeHtml(blook.name)}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;

    // Event listeners
    const btnExit = document.getElementById('btn-host-exit-room');
    if (btnExit) {
      btnExit.onclick = async () => {
        if (await confirmDialog('Thầy/Cô có chắc chắn muốn đóng phòng đấu trường này không?')) {
          this.cleanupRoomListener();
          this.renderMainView();
        }
      };
    }

    const btnCopy = document.getElementById('btn-copy-join-link');
    if (btnCopy) {
      btnCopy.onclick = () => {
        navigator.clipboard.writeText(joinUrl);
        alertDialog(`Đã copy link đấu trường: ${joinUrl}`);
      };
    }

    const btnStart = document.getElementById('btn-host-start-game');
    if (btnStart) {
      btnStart.onclick = () => {
        this.hostStartNextQuestion();
      };
    }

    const btnFullscreen = document.getElementById('btn-host-fullscreen');
    if (btnFullscreen) {
      btnFullscreen.onclick = () => {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else {
          document.exitFullscreen().catch(() => {});
        }
      };
    }

    const btnSound = document.getElementById('arena-btn-toggle-sound');
    if (btnSound) btnSound.onclick = () => this.toggleMute();
  },
};
