/**
 * js/arena/host-results.js — phần `ArenaHostResults` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261212_346';
import { escapeHtml } from '../utils.js?v=20261212_346';
import { ICONS, SHAPES, LETTERS, ANSWER_COLORS, answerTile, fmt } from './ui-kit.js?v=20261212_346';
import { dbGet } from '../core/db.js?v=20261212_346';
import { answerToIndex } from '../core/question.js?v=20261212_346';

export const ArenaHostResults = {
  // ==========================================
  // 6. CÔNG BỐ ĐÁP ÁN & BẢNG ĐIỂM SAU CÂU HỎI
  // ==========================================
  async hostRevealQuestionResults() {
    const room = this.activeRoom;
    const qi = this.currentQuestionIndex;
    if (this._hostRevealedQ === qi) return;
    this._hostRevealedQ = qi;
    if (this.gameTimer) { clearInterval(this.gameTimer); this.gameTimer = null; }
    const q = this.hostQuestionAt(qi) || {};
    const correctIdxReveal = answerToIndex(q.answer);
    room.status = 'question_result';
    this.hostPatchRoom({
      status: 'question_result',
      [`revealed/${qi}`]: { answer: correctIdxReveal, explanation: String(q.explanation || '') },
      updatedAt: { '.sv': 'timestamp' }
    });

    // Phân bổ A/B/C/D từ bản ghi máy chủ (chỉ GV/Admin đọc được)
    const counts = { 0: 0, 1: 0, 2: 0, 3: 0 };
    const players = Object.values(room.players || {});
    let responses = {};
    if (!room.isSoloPractice) {
      try { responses = (await dbGet(`arena_room_secrets/${room.pin}/responses/${qi}`)) || {}; } catch {}
    }
    if (this.activeRoom !== room || this._hostRevealedQ !== qi) return;
    Object.values(responses).forEach(rec => {
      const a = Number(rec?.a);
      if (a >= 0 && a <= 3) counts[a] = (counts[a] || 0) + 1;
    });

    // Xác định đáp án đúng
    const correctIdx = answerToIndex(q.answer);

    const topPlayers = defaultGameEngine.rankPlayers(room).slice(0, 5);
    const isGoldMode = this.isGoldMode(room.gameMode);
    const opts = (q.options || []).slice(0, 4);
    const maxCount = Math.max(1, ...opts.map((_, i) => counts[i] || 0));
    const answeredTotal = opts.reduce((acc, _, i) => acc + (counts[i] || 0), 0);
    const correctCount = counts[correctIdx] || 0;
    const isLast = qi + 1 >= room.totalQuestions;

    this.playTone(800, 0.25, 'triangle');

    this.container.innerHTML = `
      <section class="ag-stage" aria-label="Kết quả câu ${qi + 1}">
        <div class="ag-top">
          <div class="ag-hud">
            <span class="ag-chip">Kết quả câu ${qi + 1} / ${room.totalQuestions}</span>
            <span class="ag-chip">${correctCount} / ${players.length} học sinh trả lời đúng</span>
          </div>
          <button id="btn-host-next-q" class="ag-btn ag-btn--go" type="button">${isLast ? 'Xem bục vinh danh' : 'Câu tiếp theo'} ${ICONS.next.replace('<svg', '<svg width="22" height="22"')}</button>
        </div>
        ${this.isBossMode(room.gameMode) ? this.renderBossBar(room) : ''}
        <div class="ag-question">${escapeHtml(q.question || '')}</div>
        <div class="ag-split">
          <div class="ag-panel">
            <div class="ag-bars" role="img" aria-label="Số học sinh chọn mỗi phương án: ${opts.map((_, i) => `${LETTERS[i]} ${counts[i] || 0}`).join(', ')}. Đáp án đúng ${LETTERS[correctIdx] || ''}.">
              ${opts.map((opt, i) => `
                <div class="ag-bar ${i === correctIdx ? '' : 'is-dim'}">
                  <span class="ag-bar__n">${counts[i] || 0}</span>
                  <div class="ag-bar__col" style="height:${Math.round(((counts[i] || 0) / maxCount) * 100)}%;background:${ANSWER_COLORS[i]};animation-delay:${i * 0.08}s"></div>
                  <div class="ag-bar__lbl" style="background:${ANSWER_COLORS[i]};color:${i === 2 ? '#2b1b00' : '#fff'}">${SHAPES[i]}${i === correctIdx ? ICONS.check.replace('<svg', '<svg width="26" height="26"') : ''}</div>
                </div>`).join('')}
            </div>
            <div class="ag-answers">
              ${opts.map((opt, i) => answerTile(i, escapeHtml(opt), { extraClass: i === correctIdx ? 'is-correct' : 'is-dim' })).join('')}
            </div>
            ${q.explanation ? `<div class="ag-explain"><b>Giải thích:</b> ${escapeHtml(q.explanation)}</div>` : ''}
            ${answeredTotal === 0 ? '<p class="ag-sub">Chưa có học sinh nào trả lời câu này.</p>' : ''}
          </div>
          <div class="ag-panel">
            <h2 class="ag-h">Bảng xếp hạng</h2>
            <ol class="ag-board" style="list-style:none;margin:0;padding:0">
              ${topPlayers.length ? topPlayers.map((p, idx) => {
                const blook = this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0];
                const val = isGoldMode ? `${fmt(p.metadata?.gold ?? 0)} vàng` : `${fmt(p.score)} điểm`;
                return `<li class="ag-row"><span class="ag-row__rank">${idx + 1}</span>${this.renderBlookIcon(blook.id, 'w-9 h-9 rounded-full')}<span class="ag-row__name">${escapeHtml(p.name)}</span><span class="ag-row__val">${val}</span></li>`;
              }).join('') : '<li class="ag-empty">Chưa có người chơi.</li>'}
            </ol>
          </div>
        </div>
      </section>
    `;

    const btnNext = document.getElementById('btn-host-next-q');
    if (btnNext) {
      btnNext.onclick = () => {
        this.hostStartNextQuestion();
      };
    }
  },
};
