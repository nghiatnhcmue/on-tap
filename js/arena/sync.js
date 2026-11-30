/**
 * js/arena/sync.js — phần `ArenaSync` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261130_323';
import { Storage } from '../storage.js?v=20261130_323';
import { dbGet, dbPut } from '../core/db.js?v=20261130_323';
import { escapeHtml, toNum } from '../utils.js?v=20261130_323';

/**
 * Phòng Arena trên Cloud ai đăng nhập cũng ghi được (Rules: auth != null) -> các trường số
 * (điểm, vàng, số câu...) có thể là chuỗi chứa HTML. Ép về số trước khi render.
 */
function sanitizeArenaRoom(room) {
  if (!room || typeof room !== 'object') return room;
  room.totalQuestions = toNum(room.totalQuestions, Array.isArray(room.questions) ? room.questions.length : 0);
  room.currentQuestionIndex = toNum(room.currentQuestionIndex, 0);
  if (room.pin !== undefined) room.pin = String(room.pin).replace(/[^0-9A-Za-z]/g, '');
  if (room.players && typeof room.players === 'object') {
    Object.values(room.players).forEach(p => {
      if (!p || typeof p !== 'object') return;
      ['score', 'correctCount', 'streak', 'responseTime'].forEach(k => { if (p[k] !== undefined) p[k] = toNum(p[k], 0); });
      if (p.metadata && typeof p.metadata === 'object') {
        ['gold', 'shields', 'damage', 'distance'].forEach(k => { if (p.metadata[k] !== undefined) p.metadata[k] = toNum(p.metadata[k], 0); });
      }
    });
  }
  return room;
}

export const ArenaSync = {
  // ==========================================
  // 10. REALTIME SYNC LISTENER (FIREBASE RTDB / POLLING)
  // ==========================================
  listenToRoomUpdates(pin) {
    this.cleanupRoomListener();
    const roomPath = `arena_rooms/${pin}`;

    // Polling định kỳ mỗi 1.2s đảm bảo cập nhật mượt mà
    this.pollingInterval = setInterval(async () => {
      try {
        let remote = null;
        try {
          const fetched = await dbGet(roomPath);
          if (fetched !== undefined) remote = fetched;
        } catch {}

        if (!remote && typeof Storage !== 'undefined' && typeof Storage.getArenaRoom === 'function') {
          remote = Storage.getArenaRoom(pin);
        }

        if (remote) {
          this.handleRemoteRoomUpdate(remote);
        }
      } catch {}
    }, 1200);
  },

  handleRemoteRoomUpdate(remoteRoom) {
    if (!remoteRoom) return;
    sanitizeArenaRoom(remoteRoom);
    const oldStatus = this.activeRoom ? this.activeRoom.status : null;
    const oldQIndex = this.activeRoom ? this.activeRoom.currentQuestionIndex : -1;
    this.activeRoom = remoteRoom;

    // Đảm bảo playerInfo và blookId vừa chọn ở hàng đợi không bị ghi đè khi nhận remoteRoom
    if (this.activeRole === 'player' && this.playerInfo) {
      remoteRoom.players = remoteRoom.players || {};
      const currentChosenBlook = this.playerInfo.blookId;
      if (!remoteRoom.players[this.playerInfo.uid]) {
        remoteRoom.players[this.playerInfo.uid] = this.playerInfo;
      } else {
        this.playerInfo = {
          ...remoteRoom.players[this.playerInfo.uid],
          uid: this.playerInfo.uid,
          blookId: currentChosenBlook || remoteRoom.players[this.playerInfo.uid].blookId
        };
        remoteRoom.players[this.playerInfo.uid].blookId = this.playerInfo.blookId;
      }

      if (remoteRoom.status === 'lobby') {
        const playersArr = Object.values(remoteRoom.players || {});
        const qCountEl = document.getElementById('lobby-player-queue-count');
        if (qCountEl) qCountEl.textContent = playersArr.length;
        const listEl = document.getElementById('lobby-players-list');
        if (listEl) {
          listEl.innerHTML = playersArr.map(p => {
            const pb = this.BLOOKS.find(x => x.id === p.blookId) || this.BLOOKS[0];
            const isMe = (p.id || p.uid) === this.playerInfo.uid;
            return `
              <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl ${isMe ? 'bg-purple-100 dark:bg-purple-950/80 border border-purple-300 dark:border-purple-700' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'} text-xs">
                ${this.renderBlookIcon(pb.id, 'w-5 h-5 rounded-md')}
                <span class="font-bold text-slate-700 dark:text-slate-200">${escapeHtml(p.name)}</span>
              </div>
            `;
          }).join('');
        }
      }
    }

    // Cập nhật số lượng người chơi trong Lobby nếu Host đang ở màn hình chờ
    if (this.activeRole === 'host' && remoteRoom.status === 'lobby') {
      const pGrid = document.getElementById('host-lobby-players-grid');
      const countEl = document.getElementById('host-lobby-count');
      const startBtn = document.getElementById('btn-host-start-game');
      const players = Object.values(remoteRoom.players || {});
      if (countEl) countEl.textContent = players.length;
      if (startBtn) startBtn.innerHTML = `<i class="fa-solid fa-play"></i> BẮT ĐẦU TRẬN ĐẤU NGAY (${players.length} HS)`;

      if (pGrid) {
        pGrid.innerHTML = players.map(p => {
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
        }).join('');
      }
    }

    // Cập nhật số lượng nộp bài trên màn hình Host khi đang làm bài
    if (this.activeRole === 'host' && remoteRoom.status === 'playing') {
      const answeredCount = Object.values(remoteRoom.players || {}).filter(p => p.currentAnswer !== null && p.currentAnswer !== undefined).length;
      const countEl = document.getElementById('host-answered-count');
      if (countEl) countEl.textContent = answeredCount;

      // Cập nhật máu Boss nếu là Boss Raid
      if (this.isBossMode(remoteRoom.gameMode)) {
        const hpText = document.getElementById('host-boss-hp-text');
        const hpFill = document.getElementById('host-boss-hp-fill');
        const currentHp = remoteRoom.metadata?.bossCurrentHp ?? remoteRoom.bossCurrentHp ?? 0;
        const maxHp = remoteRoom.metadata?.bossMaxHp ?? remoteRoom.bossMaxHp ?? 1000;
        if (hpText) hpText.textContent = `${currentHp} / ${maxHp} HP`;
        if (hpFill && maxHp > 0) hpFill.style.width = `${Math.max(0, Math.min(100, (currentHp / maxHp) * 100))}%`;
      }
    }

    // Xử lý chuyển cảnh phía Học Sinh khi Host thay đổi trạng thái
    if (this.activeRole === 'player') {
      if (remoteRoom.status === 'playing' && (oldStatus !== 'playing' || oldQIndex !== remoteRoom.currentQuestionIndex)) {
        this.playerInfo.answeredInCurrentQ = false;
        this.playerInfo.currentAnswer = null;
        const q = remoteRoom.questions[remoteRoom.currentQuestionIndex];
        if (q) this.renderPlayerQuestionView(q);
      } else if (remoteRoom.status === 'question_result' && oldStatus !== 'question_result') {
        if (!this.playerInfo.answeredInCurrentQ) {
          this.renderPlayerFeedback(false, 'Hết thời gian trả lời câu hỏi này! Hãy chuẩn bị cho câu tiếp theo.');
        }
      } else if (remoteRoom.status === 'game_over' && oldStatus !== 'game_over') {
        this.renderPlayerGameOver();
      }
    }
  },

  renderPlayerGameOver() {
    const room = this.activeRoom;
    const sorted = defaultGameEngine.rankPlayers(room);

    if (room.isSoloPractice && typeof Storage !== 'undefined' && typeof Storage.saveArenaHistory === 'function') {
      Storage.saveArenaHistory({
        pin: room.pin,
        title: room.title,
        gameMode: room.gameMode,
        totalQuestions: room.totalQuestions,
        playerCount: sorted.length,
        rankings: sorted,
        finishedAt: Date.now()
      });
    }

    const myRank = sorted.findIndex(p => (p.id || p.uid) === this.playerInfo.uid) + 1;
    this.playFanfare();

    const isGold = this.isGoldMode(room.gameMode);
    const totalVal = isGold
      ? `${this.playerInfo.metadata?.gold ?? this.playerInfo.gold ?? 0} 🪙`
      : `${this.playerInfo.score || 0} đ`;

    this.container.innerHTML = `
      <div class="max-w-md mx-auto text-center space-y-6 py-8 animate-fadeIn">
        <div class="p-8 rounded-3xl bg-slate-900 text-white shadow-2xl border border-white/10 space-y-5">
          <span class="text-5xl animate-bounce">🏆</span>
          <h2 class="text-2xl font-black">TRẬN ĐẤU KẾT THÚC!</h2>
          
          <div class="p-5 rounded-2xl bg-white/10 backdrop-blur-md space-y-2">
            <span class="text-xs text-amber-300 font-bold uppercase block">Thứ Hạng Chung Cuộc</span>
            <span class="text-4xl font-black text-white font-mono block">#${myRank > 0 ? myRank : 1}</span>
            <span class="text-xs text-slate-300 block">trên tổng số ${sorted.length} dũng sĩ</span>
          </div>

          <div class="grid grid-cols-2 gap-3 text-xs">
            <div class="p-3 rounded-xl bg-slate-800">
              <span class="text-slate-400 block">Số câu đúng</span>
              <span class="text-base font-bold text-emerald-400 font-mono mt-1 block">${this.playerInfo.correctCount || 0} / ${room.totalQuestions}</span>
            </div>
            <div class="p-3 rounded-xl bg-slate-800">
              <span class="text-slate-400 block">${isGold ? 'Tổng Vàng' : 'Tổng Điểm'}</span>
              <span class="text-base font-bold text-amber-400 font-mono mt-1 block">${totalVal}</span>
            </div>
          </div>

          <div class="flex flex-col sm:flex-row gap-2.5">
            ${room.isSoloPractice ? `
              <button id="btn-player-replay-solo" class="flex-1 py-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition cursor-pointer">
                🔄 Chơi Lại
              </button>
            ` : ''}
            <button id="btn-player-finish-back" class="flex-1 py-3 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 font-black text-xs transition cursor-pointer">
              Về Trang Chủ Đấu Trường
            </button>
          </div>
        </div>
      </div>
    `;

    const btnReplay = document.getElementById('btn-player-replay-solo');
    if (btnReplay) {
      btnReplay.onclick = () => {
        this.cleanupRoomListener();
        this.startSoloArenaGame(room.gameMode, this.playerInfo?.blookId, this.playerInfo?.name);
      };
    }

    const btnBack = document.getElementById('btn-player-finish-back');
    if (btnBack) {
      btnBack.onclick = () => {
        this.cleanupRoomListener();
        this.renderMainView();
      };
    }
  },

  cleanupRoomListener() {
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
    }
    if (this.gameTimer) {
      clearInterval(this.gameTimer);
      this.gameTimer = null;
    }
  },

  syncRoomToCloud(room) {
    if (!room || !room.pin) return;
    Storage.saveArenaRoom(room);
    if (room.isSoloPractice) return; // tự luyện: chỉ lưu trên máy
    dbPut(`arena_rooms/${room.pin}`, room).catch(() => {});
  },

  isGoldMode(mode) {
    return mode === 'resource_quest' || mode === 'gold_quest';
  },

  isBossMode(mode) {
    return mode === 'boss_hunt' || mode === 'boss_raid';
  },

  isSpeedMode(mode) {
    return mode === 'speed_race' || mode === 'speed_racer';
  },

  isClassicMode(mode) {
    return mode === 'classic' || mode === 'classic_kahoot';
  },

  getModeTitle(mode) {
    switch (mode) {
      case 'resource_quest':
      case 'gold_quest':
        return '🪙 Đào Vàng & Rương Báu (Resource Quest)';
      case 'speed_race':
      case 'speed_racer':
        return '🏎️ Đua Top Tốc Độ (Speed Race)';
      case 'boss_hunt':
      case 'boss_raid':
        return '👾 Săn Boss Diệt Bug (Boss Raid)';
      case 'classic':
      case 'classic_kahoot':
        return '⚡ Tốc Độ Cổ Điển (Classic Kahoot)';
      default:
        return 'Đấu Trường Trí Tuệ';
    }
  }
};
