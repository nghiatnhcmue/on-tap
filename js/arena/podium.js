/**
 * js/arena/podium.js — phần `ArenaPodium` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261130_322';
import { Storage } from '../storage.js?v=20261130_322';
import { escapeHtml } from '../utils.js?v=20261130_322';

export const ArenaPodium = {
  // ==========================================
  // 7. KẾT THÚC TRẬN ĐẤU & BỤC VINH DANH PODIUM (LMS INTEGRATION)
  // ==========================================
  hostFinishGame() {
    this.cleanupRoomListener();
    const room = this.activeRoom;
    // Đồng bộ toàn bộ điểm và dữ liệu người chơi cuối cùng từ Storage
    if (typeof Storage !== 'undefined' && typeof Storage.getArenaRoom === 'function') {
      const savedRoom = Storage.getArenaRoom(room.pin);
      if (savedRoom && savedRoom.players) {
        room.players = { ...(room.players || {}), ...savedRoom.players };
      }
    }
    room.status = 'game_over';
    room.updatedAt = Date.now();
    this.syncRoomToCloud(room);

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
      playersCount: sortedPlayers.length,
      accuracyPct,
      topPlayers: sortedPlayers.slice(0, 10)
    });

    this.container.innerHTML = `
      <div class="space-y-8 animate-fadeIn pb-16">
        
        <!-- Bục Vinh Danh Podium 3D (Gold, Silver, Bronze) -->
        <div class="relative overflow-hidden rounded-3xl bg-gradient-to-b from-slate-900 via-indigo-950 to-purple-950 text-white p-8 sm:p-12 shadow-2xl border border-white/10 text-center">
          <div class="space-y-2 mb-8">
            <span class="text-xs font-bold uppercase tracking-[0.25em] text-amber-300">
              🏆 BẢNG VINH DANH NHÀ VÔ ĐỊCH
            </span>
            <h2 class="text-2xl sm:text-4xl font-black">${escapeHtml(room.title)}</h2>
            <p class="text-xs text-slate-300">Chúc mừng tất cả các dũng sĩ Blooks đã hoàn thành xuất sắc trận đấu!</p>
          </div>

          <!-- Podium Grid -->
          <div class="flex items-end justify-center gap-3 sm:gap-6 max-w-xl mx-auto pt-8 pb-4">
            
            <!-- Top 2: Bạc -->
            ${top2 ? `
              <div class="flex flex-col items-center flex-1 animate-scaleUp">
                <div class="relative mb-2">
                  ${this.renderBlookIcon(top2.blookId, 'w-14 h-14 rounded-2xl', { badge: true })}
                  <span class="absolute -top-2 -left-2 text-lg">🥈</span>
                </div>
                <span class="text-xs font-bold truncate max-w-[100px]">${escapeHtml(top2.name)}</span>
                <span class="text-[10px] text-slate-400 font-mono mb-2">${this.isGoldMode(room.gameMode) ? `${top2.metadata?.gold ?? top2.gold ?? 0} 🪙` : `${top2.score || 0} đ`}</span>
                <div class="w-full h-28 bg-gradient-to-t from-slate-700 to-slate-600 rounded-t-2xl flex items-center justify-center font-black text-xl text-slate-300 border-t-2 border-slate-400 shadow-md">
                  #2
                </div>
              </div>
            ` : '<div class="flex-1"></div>'}

            <!-- Top 1: Vàng (Cao nhất) -->
            ${top1 ? `
              <div class="flex flex-col items-center flex-1 animate-scaleUp">
                <div class="relative mb-2 animate-bounce">
                  ${this.renderBlookIcon(top1.blookId, 'w-20 h-20 rounded-3xl', { badge: true })}
                  <span class="absolute -top-3 -left-2 text-2xl">👑</span>
                </div>
                <span class="text-sm font-black truncate max-w-[120px] text-amber-300">${escapeHtml(top1.name)}</span>
                <span class="text-xs text-amber-400 font-mono font-bold mb-2">${this.isGoldMode(room.gameMode) ? `${top1.metadata?.gold ?? top1.gold ?? 0} 🪙` : `${top1.score || 0} đ`}</span>
                <div class="w-full h-40 bg-gradient-to-t from-amber-600 to-yellow-500 rounded-t-2xl flex items-center justify-center font-black text-3xl text-slate-950 border-t-4 border-amber-200 shadow-2xl">
                  #1
                </div>
              </div>
            ` : ''}

            <!-- Top 3: Đồng -->
            ${top3 ? `
              <div class="flex flex-col items-center flex-1 animate-scaleUp">
                <div class="relative mb-2">
                  ${this.renderBlookIcon(top3.blookId, 'w-12 h-12 rounded-2xl', { badge: true })}
                  <span class="absolute -top-2 -left-2 text-base">🥉</span>
                </div>
                <span class="text-xs font-bold truncate max-w-[90px]">${escapeHtml(top3.name)}</span>
                <span class="text-[10px] text-slate-400 font-mono mb-2">${this.isGoldMode(room.gameMode) ? `${top3.metadata?.gold ?? top3.gold ?? 0} 🪙` : `${top3.score || 0} đ`}</span>
                <div class="w-full h-20 bg-gradient-to-t from-amber-900 to-amber-800 rounded-t-2xl flex items-center justify-center font-black text-lg text-amber-300 border-t-2 border-amber-600 shadow-md">
                  #3
                </div>
              </div>
            ` : '<div class="flex-1"></div>'}
          </div>
        </div>

        <!-- LMS Báo Cáo Sư Phạm & Hành Động Của Giáo Viên -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-xl space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-700 pb-4">
            <div>
              <span class="text-[11px] font-bold uppercase text-emerald-600 flex items-center gap-1.5">
                <i class="fa-solid fa-graduation-cap"></i> Phân Tích Sư Phạm & Sổ Điểm LMS
              </span>
              <h3 class="text-base font-black text-slate-800 dark:text-white mt-0.5">Báo Cáo Kết Quả Thi Đấu Của Lớp</h3>
            </div>

            <!-- Cụm Action Button LMS -->
            <div class="flex items-center gap-2.5 flex-wrap">
              <button id="btn-arena-save-gradebook" class="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs transition shadow-sm flex items-center gap-2">
                <i class="fa-solid fa-floppy-disk"></i> Lưu Vào Sổ Điểm Lớp
              </button>
              
              <button id="btn-arena-export-excel" class="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition flex items-center gap-2">
                <i class="fa-solid fa-file-excel text-emerald-600"></i> Xuất Báo Cáo Excel
              </button>

              <button id="btn-arena-play-again" class="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 transition">
                Về Trang Chủ Đấu Trường
              </button>
            </div>
          </div>

          <!-- Thống Kê Nhanh (KPI Cards) -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <span class="text-[11px] text-slate-400 font-bold block">Tổng Người Chơi</span>
              <span class="text-2xl font-black text-slate-800 dark:text-white mt-0.5 block">${sortedPlayers.length} HS</span>
            </div>
            <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <span class="text-[11px] text-slate-400 font-bold block">Độ Chính Xác Lớp</span>
              <span class="text-2xl font-black text-emerald-600 mt-0.5 block">${accuracyPct}%</span>
            </div>
            <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <span class="text-[11px] text-slate-400 font-bold block">Tổng Số Câu Hỏi</span>
              <span class="text-2xl font-black text-blue-600 mt-0.5 block">${room.totalQuestions} câu</span>
            </div>
            <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <span class="text-[11px] text-slate-400 font-bold block">Chế Độ Chơi</span>
              <span class="text-sm font-black text-purple-600 mt-2 block truncate">${this.getModeTitle(room.gameMode)}</span>
            </div>
          </div>

          <!-- Bảng Chi Tiết Điểm Từng Học Sinh -->
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead>
                <tr class="border-b border-slate-200 dark:border-slate-700 text-slate-400 font-bold uppercase tracking-wider">
                  <th class="py-2.5 px-3">Hạng</th>
                  <th class="py-2.5 px-3">Linh Thú Blook</th>
                  <th class="py-2.5 px-3">Họ và Tên Học Sinh</th>
                  <th class="py-2.5 px-3">Số Câu Đúng</th>
                  <th class="py-2.5 px-3">Độ Chính Xác</th>
                  <th class="py-2.5 px-3 text-right">Tổng Vàng / Điểm</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
                ${sortedPlayers.map((p, idx) => {
                  const blook = this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0];
                  const cCount = p.correctCount || 0;
                  const pPct = Math.round((cCount / room.totalQuestions) * 100);
                  const val = this.isGoldMode(room.gameMode) ? `${p.metadata?.gold ?? p.gold ?? 0} 🪙` : `${p.score || 0} đ`;
                  return `
                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-700/40 transition">
                      <td class="py-3 px-3 font-black text-slate-700 dark:text-slate-300">#${idx + 1}</td>
                      <td class="py-3 px-3">
                        <div class="flex items-center gap-2">
                          ${this.renderBlookIcon(blook.id, 'w-8 h-8 rounded-lg')}
                          <span class="text-[10px] font-bold text-slate-500 hidden sm:inline">${escapeHtml(blook.name)}</span>
                        </div>
                      </td>
                      <td class="py-3 px-3 font-bold text-slate-800 dark:text-white">
                        ${escapeHtml(p.name)}
                      </td>
                      <td class="py-3 px-3 font-bold text-indigo-600">
                        ${cCount} / ${room.totalQuestions}
                      </td>
                      <td class="py-3 px-3">
                        <span class="px-2 py-0.5 rounded text-[10px] font-bold ${pPct >= 80 ? 'bg-emerald-100 text-emerald-800' : pPct >= 50 ? 'bg-blue-100 text-blue-800' : 'bg-rose-100 text-rose-800'}">
                          ${pPct}%
                        </span>
                      </td>
                      <td class="py-3 px-3 text-right font-black font-mono text-purple-600 dark:text-purple-400">
                        ${val}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    // Action: Lưu vào Sổ Điểm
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
