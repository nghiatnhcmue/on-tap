/**
 * js/arena/host-results.js — phần `ArenaHostResults` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261212_345';
import { escapeHtml } from '../utils.js?v=20261212_345';
import { dbGet } from '../core/db.js?v=20261212_345';
import { answerToIndex } from '../core/question.js?v=20261212_345';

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

    // Leaderboard Top 5 hiện tại qua GameEngine rankPlayers
    const topPlayers = defaultGameEngine.rankPlayers(room).slice(0, 5);
    const isGoldMode = room.gameMode === 'resource_quest' || room.gameMode === 'gold_quest';

    this.playTone(800, 0.25, 'triangle');

    this.container.innerHTML = `
      <div class="space-y-6 animate-fadeIn pb-12">
        <div class="flex items-center justify-between bg-white dark:bg-slate-800 p-4 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <span class="text-xs font-bold text-emerald-600 flex items-center gap-1.5">
            <i class="fa-solid fa-check-circle"></i> Kết Quả Câu ${this.currentQuestionIndex + 1} / ${room.totalQuestions}
          </span>

          <button id="btn-host-next-q" class="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-black text-xs transition shadow-md flex items-center gap-2">
            ${this.currentQuestionIndex + 1 >= room.totalQuestions ? 'Xem Bục Vinh Danh Podium ➔' : 'Câu Tiếp Theo ➔'}
          </button>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <!-- Cột Trái (lg:col-span-7): Thống kê câu trả lời của lớp -->
          <div class="lg:col-span-7 bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-5">
            <div>
              <span class="text-[11px] font-bold uppercase text-slate-400">Đáp Án Chính Xác</span>
              <h3 class="text-lg font-black text-slate-800 dark:text-white mt-0.5">${escapeHtml(q.question)}</h3>
            </div>

            <!-- Biểu đồ phân bổ 4 phương án -->
            <div class="space-y-2.5">
              ${(q.options || ['A', 'B', 'C', 'D']).slice(0, 4).map((opt, idx) => {
                const isCorrect = idx === correctIdx;
                const count = counts[idx] || 0;
                const pct = players.length > 0 ? Math.round((count / players.length) * 100) : 0;
                return `
                  <div class="p-3 rounded-2xl border-2 ${isCorrect ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200' : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'} flex items-center justify-between gap-3">
                    <div class="flex items-center gap-3">
                      <span class="w-7 h-7 rounded-lg ${isCorrect ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700'} flex items-center justify-center font-black text-xs">
                        ${String.fromCharCode(65 + idx)}
                      </span>
                      <span class="text-xs font-bold">${escapeHtml(opt)} ${isCorrect ? '✅' : ''}</span>
                    </div>
                    <div class="text-right shrink-0">
                      <span class="text-xs font-black">${count} HS (${pct}%)</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>

            ${q.explanation ? `
              <div class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                💡 <b>Giải thích chi tiết:</b> ${escapeHtml(q.explanation)}
              </div>
            ` : ''}
          </div>

          <!-- Cột Phải (lg:col-span-5): Leaderboard Top 5 -->
          <div class="lg:col-span-5 bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
            <div class="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-3">
              <h4 class="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-trophy text-amber-500"></i> Bảng Xếp Hạng Top 5
              </h4>
              <span class="text-[11px] text-slate-400">${isGoldMode ? 'Vàng 🪙' : 'Điểm ⚡'}</span>
            </div>

            <div class="space-y-2">
              ${topPlayers.map((p, idx) => {
                const blook = this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0];
                const gold = p.metadata?.gold ?? p.gold ?? 0;
                const val = isGoldMode ? `${gold} 🪙` : `${p.score || 0} đ`;
                return `
                  <div class="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700 flex items-center justify-between gap-3">
                    <div class="flex items-center gap-2.5">
                      <span class="w-6 h-6 rounded-full ${idx === 0 ? 'bg-amber-400 text-slate-900 font-black' : idx === 1 ? 'bg-slate-300 text-slate-800' : idx === 2 ? 'bg-amber-700 text-white' : 'bg-slate-100 dark:bg-slate-700'} text-xs flex items-center justify-center font-bold">
                        ${idx + 1}
                      </span>
                      ${this.renderBlookIcon(blook.id, 'w-8 h-8 rounded-lg')}
                      <span class="text-xs font-bold text-slate-800 dark:text-white">${escapeHtml(p.name)}</span>
                    </div>
                    <span class="text-xs font-black text-purple-600 dark:text-purple-400 font-mono">${val}</span>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      </div>
    `;

    const btnNext = document.getElementById('btn-host-next-q');
    if (btnNext) {
      btnNext.onclick = () => {
        this.hostStartNextQuestion();
      };
    }
  },
};
