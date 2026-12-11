/**
 * js/arena/host-gameplay.js — phần `ArenaHostGameplay` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import { escapeHtml } from '../utils.js?v=20261212_345';
import defaultGameEngine, { getQuestionTimeLimitSec } from '../game-engine.js?v=20261212_345';

export const ArenaHostGameplay = {
  // ==========================================
  // 5. MÀN HÌNH CÂU HỎI & GAMEPLAY HOST
  // ==========================================
  hostStartNextQuestion() {
    const room = this.activeRoom;
    const isFirst = room.status === 'lobby' || this.currentQuestionIndex < 0;
    this.currentQuestionIndex++;
    if (this.currentQuestionIndex >= room.totalQuestions) {
      this.hostFinishGame();
      return;
    }

    const q = this.hostQuestionAt(this.currentQuestionIndex);
    const fields = {
      status: 'playing',
      currentQuestionIndex: this.currentQuestionIndex,
      questionStartedAt: { '.sv': 'timestamp' },
      updatedAt: { '.sv': 'timestamp' }
    };
    // Bắt đầu trận: chốt máu boss theo sĩ số thực tế
    if (isFirst) {
      defaultGameEngine.prepareStart(room);
      if (this.isBossMode(room.gameMode)) fields.metadata = room.metadata;
      fields.startedAt = { '.sv': 'timestamp' };
    }
    // Ước lượng hạn chót theo giờ máy chủ tới khi nhận questionStartedAt thật qua SSE
    this._localQuestionStart = this.serverNow();
    room.questionStartedAt = null;
    this.hostPatchRoom(fields);
    this.renderHostQuestionView(q);
  },

  renderHostQuestionView(q) {
    const room = this.activeRoom;
    const limitMs = getQuestionTimeLimitSec(room) * 1000;
    const myIdx = this.currentQuestionIndex;
    const deadline = () => (this.activeRoom?.currentQuestionIndex === myIdx && this.questionDeadline(this.activeRoom)) || (this._localQuestionStart + limitMs);
    let timeLeft = Math.round(limitMs / 1000);
    const qIdx = this.currentQuestionIndex + 1;
    const totalQ = room.totalQuestions;

    this.initAudio();
    this.playTone(440, 0.1, 'sine');

    this.container.innerHTML = `
      <div class="space-y-6 animate-fadeIn pb-12">
        <!-- Top bar Gameplay -->
        <div class="flex items-center justify-between bg-white dark:bg-slate-800 p-4 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <div class="flex items-center gap-3">
            <span class="px-3 py-1 rounded-xl bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 text-xs font-black">
              Câu ${qIdx} / ${totalQ}
            </span>
            <span class="text-xs font-bold text-slate-500">${this.getModeTitle(room.gameMode)}</span>
          </div>

          <div class="flex items-center gap-3">
            <!-- Đồng hồ đếm ngược to rõ -->
            <div id="host-timer-badge" class="px-4 py-1.5 rounded-2xl bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 font-mono text-lg font-black flex items-center gap-2">
              <i class="fa-regular fa-clock"></i> <span id="host-timer-text">${timeLeft}s</span>
            </div>

            <button id="btn-host-skip-q" class="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition">
              Bỏ Qua ➔
            </button>
          </div>
        </div>

        <!-- Gameplay Visual Theo Chế Độ (Gold / Boss / Speed) -->
        ${this.isBossMode(room.gameMode) ? `
          <!-- Thanh Máu Siêu Trùm Boss -->
          <div class="p-6 rounded-3xl bg-slate-900 border-2 border-rose-500/50 shadow-2xl text-white space-y-3 relative overflow-hidden">
            <div class="flex items-center justify-between">
              <div class="flex items-center gap-3">
                <div class="w-12 h-12 rounded-2xl bg-rose-600 flex items-center justify-center text-2xl shadow-lg shadow-rose-500/40 animate-pulse">
                  👾
                </div>
                <div>
                  <h4 class="text-base font-black text-rose-300">Siêu Trùm Bug Quái Khổng Lồ</h4>
                  <p class="text-xs text-slate-400">Mỗi câu trả lời đúng của học sinh sẽ bắn một chưởng sát thương vào Boss!</p>
                </div>
              </div>
              <div class="text-right">
                <span id="host-boss-hp-text" class="text-xl font-black text-rose-400 font-mono">${room.metadata?.bossCurrentHp ?? room.bossCurrentHp ?? 1000} / ${room.metadata?.bossMaxHp ?? room.bossMaxHp ?? 1000} HP</span>
              </div>
            </div>

            <!-- Health Bar -->
            <div class="w-full h-4 bg-slate-800 rounded-full overflow-hidden border border-rose-500/30">
              <div id="host-boss-hp-fill" class="h-full bg-gradient-to-r from-rose-500 to-amber-500 transition-all duration-300" style="width: ${((room.metadata?.bossCurrentHp ?? room.bossCurrentHp ?? 1000) / (room.metadata?.bossMaxHp ?? room.bossMaxHp ?? 1000)) * 100}%"></div>
            </div>
          </div>
        ` : ''}

        <!-- Nội Dung Câu Hỏi (Màn hình máy chiếu) -->
        <div class="bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 text-white rounded-3xl p-8 sm:p-12 shadow-2xl border border-white/10 text-center min-h-[220px] flex items-center justify-center">
          <h2 class="text-xl sm:text-3xl font-black leading-relaxed max-w-4xl mx-auto">
            ${escapeHtml(q.question)}
          </h2>
        </div>

        <!-- 4 Phương Án A, B, C, D (Màu sắc chuẩn Wayground / Blooket) -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          ${(q.options || ['A', 'B', 'C', 'D']).slice(0, 4).map((opt, idx) => {
            const colors = [
              { bg: 'bg-rose-600', ring: 'ring-rose-400', icon: 'fa-diamond', label: 'A' },
              { bg: 'bg-blue-600', ring: 'ring-blue-400', icon: 'fa-circle', label: 'B' },
              { bg: 'bg-amber-500', ring: 'ring-amber-300', icon: 'fa-square', label: 'C' },
              { bg: 'bg-emerald-600', ring: 'ring-emerald-400', icon: 'fa-play rotate-90', label: 'D' }
            ];
            const c = colors[idx] || colors[0];
            return `
              <div class="${c.bg} text-white p-5 rounded-3xl shadow-lg flex items-center gap-4 text-left transition transform hover:scale-[1.01]">
                <div class="w-10 h-10 rounded-2xl bg-black/20 flex items-center justify-center text-lg font-black shrink-0">
                  ${c.label}
                </div>
                <span class="text-sm sm:text-base font-bold flex-1 leading-snug">${escapeHtml(opt)}</span>
              </div>
            `;
          }).join('')}
        </div>

        <!-- Ticker Tin Tức Trực Tiếp & Số Lượng Nộp Bài -->
        <div class="flex items-center justify-between p-4 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
          <div id="host-live-ticker" class="text-slate-500 dark:text-slate-400 truncate max-w-lg">
            <i class="fa-solid fa-bullhorn text-amber-500 mr-1.5"></i> Trận đấu đang diễn ra! Học sinh đang bấm chọn đáp án trên điện thoại...
          </div>
          <div class="font-bold text-slate-800 dark:text-white shrink-0">
            Đã nộp: <span id="host-answered-count" class="text-purple-600 font-mono text-sm">0</span> / ${Object.keys(room.players || {}).length}
          </div>
        </div>
      </div>
    `;

    // Countdown Timer Loop
    if (this.gameTimer) clearInterval(this.gameTimer);
    this.gameTimer = setInterval(() => {
      const next = Math.max(0, Math.ceil((deadline() - this.serverNow()) / 1000));
      if (next === timeLeft && next > 0) return;
      timeLeft = next;
      const textEl = document.getElementById('host-timer-text');
      if (textEl) textEl.textContent = `${timeLeft}s`;

      if (timeLeft <= 5 && timeLeft > 0) {
        this.playTick();
        const badge = document.getElementById('host-timer-badge');
        if (badge) badge.className = 'px-4 py-1.5 rounded-2xl bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 font-mono text-lg font-black flex items-center gap-2 animate-pulse';
      }

      if (timeLeft <= 0) {
        clearInterval(this.gameTimer);
        this.hostRevealQuestionResults();
      }
    }, 250);

    const btnSkip = document.getElementById('btn-host-skip-q');
    if (btnSkip) {
      btnSkip.onclick = () => {
        clearInterval(this.gameTimer);
        this.hostRevealQuestionResults();
      };
    }
  },
};
