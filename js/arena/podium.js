/**
 * js/arena/podium.js — phần `ArenaPodium` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261226_349';
import { Storage } from '../storage.js?v=20261226_349';
import { escapeHtml } from '../utils.js?v=20261226_349';
import { ICONS, fmt } from './ui-kit.js?v=20261226_349';

export const ArenaPodium = {
  // ==========================================
  // 7. KẾT THÚC TRẬN ĐẤU & BỤC VINH DANH PODIUM (LMS INTEGRATION)
  // ==========================================
  hostFinishGame() {
    this.cleanupRoomListener();
    const room = this.activeRoom;
    if (this._hostFinished) return;
    this._hostFinished = true;
    room.status = 'game_over';
    room.endedAt = Number(room.endedAt) || this.serverNow();   // đã ngừng nghe phòng nên giờ máy chủ ghi không về tới đây
    this.hostPatchRoom({ status: 'game_over', endedAt: { '.sv': 'timestamp' } });

    this.playFanfare();

    // Sắp xếp thứ hạng toàn bộ học sinh qua GameEngine rankPlayers
    const sortedPlayers = defaultGameEngine.rankPlayers(room);

    const top1 = sortedPlayers[0] || null;
    const top2 = sortedPlayers[1] || null;
    const top3 = sortedPlayers[2] || null;

    // Tính toán số liệu phân tích LMS
    const totalAnswers = sortedPlayers.reduce((acc, p) => acc + (p.correctCount || 0), 0);
    const maxPossibleAnswers = sortedPlayers.length * room.totalQuestions;
    const accuracyPct = maxPossibleAnswers > 0 ? Math.round((totalAnswers / maxPossibleAnswers) * 100) : 0;

    // Lưu vào lịch sử đấu trường
    Storage.saveArenaHistory({
      pin: room.pin,
      title: room.title,
      gameMode: room.gameMode,
      totalQuestions: room.totalQuestions,
      playerCount: sortedPlayers.length,
      accuracyPct,
      // Đủ cả lớp để xuất Excel lại từ "Trận gần đây"; chỉ giữ các trường cần dùng
      rankings: sortedPlayers.map(p => ({
        uid: p.uid || p.id || '', name: p.name, blookId: p.blookId, score: p.score || 0,
        correctCount: p.correctCount || 0, metadata: { gold: p.metadata?.gold ?? 0 }
      })),
      finishedAt: Date.now()
    });

    const isGold = this.isGoldMode(room.gameMode);
    const valOf = p => isGold ? `${fmt(p.metadata?.gold ?? 0)} vàng` : `${fmt(p.score)} điểm`;
    const step = (p, place) => {
      if (!p) return `<div class="ag-step ag-step--${place}"><div class="ag-step__block">${place}</div></div>`;
      const blook = this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0];
      return `
        <div class="ag-step ag-step--${place}">
          ${place === 1 ? `<span style="color:#ffc53d;width:44px;height:44px;display:block">${ICONS.crown}</span>` : ''}
          ${this.renderBlookIcon(blook.id, place === 1 ? 'w-20 h-20 rounded-full' : 'w-14 h-14 rounded-full')}
          <span class="ag-step__who">${escapeHtml(p.name)}</span>
          <span class="ag-step__val">${valOf(p)}</span>
          <div class="ag-step__block" aria-hidden="true">${place}</div>
        </div>`;
    };
    const bossWon = this.isBossMode(room.gameMode) && Number(room.metadata?.bossCurrentHp) <= 0;

    this.container.innerHTML = `
      <section class="ag-stage" aria-label="Bục vinh danh">
        <div style="text-align:center;display:grid;gap:8px">
          <h1 class="ag-title">${bossWon ? 'Cả lớp đã hạ Siêu Trùm Bug!' : 'Bục vinh danh'}</h1>
          <p class="ag-sub">${escapeHtml(room.title || '')}</p>
        </div>
        <div class="ag-podium">${step(top2, 2)}${step(top1, 1)}${step(top3, 3)}</div>
        <div class="ag-stats">
          <span class="ag-chip">${sortedPlayers.length} học sinh</span>
          <span class="ag-chip">${room.totalQuestions} câu hỏi</span>
          <span class="ag-chip">Tỉ lệ đúng cả lớp: ${accuracyPct}%</span>
        </div>
        ${sortedPlayers.length > 3 ? `
          <ol class="ag-board" start="4" style="list-style:none;margin:0 auto;padding:0;max-width:760px;width:100%">
            ${sortedPlayers.slice(3, 10).map((p, i) => `<li class="ag-row"><span class="ag-row__rank">${i + 4}</span>${this.renderBlookIcon((this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0]).id, 'w-9 h-9 rounded-full')}<span class="ag-row__name">${escapeHtml(p.name)}</span><span class="ag-row__val">${valOf(p)}</span></li>`).join('')}
          </ol>` : ''}
        <div class="ag-actions">
          <button id="btn-arena-save-gradebook" class="ag-btn ag-btn--light" type="button">Lưu vào sổ điểm</button>
          <button id="btn-arena-export-excel" class="ag-btn" type="button">Xuất Excel</button>
          <button id="btn-arena-play-again" class="ag-btn" type="button">Về trang Đấu trường</button>
        </div>
      </section>
    `;

    const btnSaveGb = document.getElementById('btn-arena-save-gradebook');
    if (btnSaveGb) {
      btnSaveGb.onclick = () => {
        this.saveMatchToLmsGradebook(room, sortedPlayers);
      };
    }

    // Action: Xuất Excel
    const btnExport = document.getElementById('btn-arena-export-excel');
    if (btnExport) {
      btnExport.onclick = () => {
        this.exportMatchToExcel(room, sortedPlayers);
      };
    }

    // Action: Chơi lại
    const btnPlayAgain = document.getElementById('btn-arena-play-again');
    if (btnPlayAgain) {
      btnPlayAgain.onclick = () => {
        this.cleanupRoomListener();
        this.renderMainView();
      };
    }
  },
};
