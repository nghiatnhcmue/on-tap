/**
 * js/arena/host-gameplay.js — phần `ArenaHostGameplay` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import { escapeHtml } from '../utils.js?v=20261226_348';
import { ICONS, answerTile, fmt } from './ui-kit.js?v=20261226_348';
import defaultGameEngine, { getQuestionTimeLimitSec } from '../game-engine.js?v=20261226_348';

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

  /** Thanh máu boss (màn chiếu). */
  renderBossBar(room) {
    const cur = Number(room.metadata?.bossCurrentHp ?? 0);
    const max = Math.max(1, Number(room.metadata?.bossMaxHp ?? 1000));
    const pct = Math.max(0, Math.min(100, (cur / max) * 100));
    return `
      <div class="ag-boss" role="group" aria-label="Máu Siêu Trùm Bug">
        <div class="ag-boss__face">${ICONS.boss}</div>
        <div class="ag-hp" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${cur}"><i id="host-boss-hp-fill" style="width:${pct}%"></i></div>
        <span id="host-boss-hp-text" class="ag-boss__num">${fmt(cur)} / ${fmt(max)} HP</span>
      </div>`;
  },

  renderHostQuestionView(q) {
    const room = this.activeRoom;
    const limitMs = getQuestionTimeLimitSec(room) * 1000;
    const myIdx = this.currentQuestionIndex;
    const deadline = () => (this.activeRoom?.currentQuestionIndex === myIdx && this.questionDeadline(this.activeRoom)) || (this._localQuestionStart + limitMs);
    let timeLeft = Math.round(limitMs / 1000);
    const total = Object.keys(room.players || {}).length;

    this.initAudio();
    this.playTone(440, 0.1, 'sine');

    this.container.innerHTML = `
      <section class="ag-stage" aria-label="Câu hỏi ${myIdx + 1}">
        <div class="ag-top">
          <div class="ag-hud">
            <span class="ag-chip">Câu ${myIdx + 1} / ${room.totalQuestions}</span>
            <span class="ag-chip">${escapeHtml(this.getModeTitle(room.gameMode))}</span>
          </div>
          <div class="ag-hud">
            <span class="ag-chip" aria-live="polite">${ICONS.users.replace('<svg', '<svg width="18" height="18"')}<span><b id="host-answered-count">0</b> / ${total} đã trả lời</span></span>
            <button id="btn-host-skip-q" class="ag-btn ag-btn--sm" type="button">Công bố đáp án ${ICONS.next.replace('<svg', '<svg width="18" height="18"')}</button>
          </div>
        </div>
        <div class="ag-timebar" id="host-timebar"><i id="host-timebar-fill"></i></div>
        ${this.isBossMode(room.gameMode) ? this.renderBossBar(room) : ''}
        <div style="display:flex;gap:18px;align-items:stretch">
          <div class="ag-question" style="flex:1">${escapeHtml(q.question)}</div>
          <div id="host-timer-badge" class="ag-clock" style="display:grid;place-items:center" aria-label="Thời gian còn lại"><span id="host-timer-text">${timeLeft}</span></div>
        </div>
        <div class="ag-answers ag-answers--grow">
          ${(q.options || []).slice(0, 4).map((opt, idx) => answerTile(idx, escapeHtml(opt))).join('')}
        </div>
      </section>
    `;

    if (this.gameTimer) clearInterval(this.gameTimer);
    const fill = document.getElementById('host-timebar-fill');
    const tick = () => {
      const remain = Math.max(0, deadline() - this.serverNow());
      if (fill) fill.style.transform = `scaleX(${Math.min(1, remain / limitMs)})`;
      const next = Math.ceil(remain / 1000);
      if (next === timeLeft && next > 0) return;
      timeLeft = next;
      const textEl = document.getElementById('host-timer-text');
      if (textEl) textEl.textContent = String(timeLeft);
      if (timeLeft <= 5 && timeLeft > 0) {
        this.playTick();
        document.getElementById('host-timer-badge')?.classList.add('is-low');
        document.getElementById('host-timebar')?.classList.add('is-low');
      }
      if (timeLeft <= 0) {
        clearInterval(this.gameTimer);
        this.hostRevealQuestionResults();
      }
    };
    this.gameTimer = setInterval(tick, 250);
    tick();

    const btnSkip = document.getElementById('btn-host-skip-q');
    if (btnSkip) {
      btnSkip.onclick = () => {
        clearInterval(this.gameTimer);
        this.hostRevealQuestionResults();
      };
    }
  },
};
