/**
 * js/arena/host.js — phần `ArenaHost` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import { escapeHtml } from '../utils.js?v=20261226_350';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261226_350';
import { ICONS } from './ui-kit.js?v=20261226_350';
import { Storage } from '../storage.js?v=20261226_350';
import { CloudSync } from '../cloud-sync.js?v=20261226_350';
import { getQuestionTimeLimitSec } from '../core/arena-engine.js?v=20261226_350';

export const ArenaHost = {
  /** Danh sách học sinh trong phòng chờ (dùng chung cho vẽ lần đầu & cập nhật realtime). */
  renderLobbyKids(players, meId = null) {
    if (!players.length) return '<p class="ag-empty">Đang chờ học sinh nhập mã PIN…</p>';
    return players.map(p => {
      const blook = this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0];
      return `<div class="ag-kid${p.isReady ? ' is-ready' : ''}${meId && (p.id || p.uid) === meId ? ' is-me' : ''}">${this.renderBlookIcon(blook.id, 'w-9 h-9 rounded-full')}<span>${escapeHtml(p.name)}</span></div>`;
    }).join('');
  },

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
      <section class="ag-stage" aria-label="Phòng chờ Đấu trường">
        <div class="ag-top">
          <div class="ag-hud">
            <button id="btn-host-exit-room" class="ag-btn ag-btn--sm" type="button">${ICONS.exit}<span>Đóng phòng</span></button>
            <span class="ag-chip">${escapeHtml(this.getModeTitle(room.gameMode))}</span>
            <span class="ag-chip">${room.totalQuestions} câu • ${getQuestionTimeLimitSec(room)} giây/câu</span>
          </div>
          <div class="ag-hud">
            <button id="arena-btn-toggle-sound" class="ag-btn ag-btn--sm" type="button" aria-label="${this.isMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}">${this.isMuted ? ICONS.mute : ICONS.sound}</button>
            <button id="btn-host-fullscreen" class="ag-btn ag-btn--sm" type="button">${ICONS.expand}<span>Toàn màn hình</span></button>
          </div>
        </div>

        <h1 class="ag-title">${escapeHtml(room.title || 'Đấu trường Tin học')}</h1>

        <div class="ag-lobby">
          <div class="ag-pinbox">
            <p class="ag-pinbox__how">Vào <b>${escapeHtml(window.location.host)}</b> → Đấu trường → nhập mã:</p>
            <div class="ag-pin" aria-label="Mã PIN ${escapeHtml(room.pin)}">${escapeHtml(room.pin)}</div>
            <div class="ag-actions" style="justify-content:flex-start">
              <button id="btn-host-start-game" class="ag-btn ag-btn--go" type="button" ${players.length === 0 ? 'disabled' : ''}>${ICONS.play}<span>Bắt đầu (${players.length} học sinh)</span></button>
              <button id="btn-copy-join-link" class="ag-btn ag-btn--sm" type="button" style="background:#ece8ff;color:#1d1450">${ICONS.copy}<span>Sao chép đường dẫn</span></button>
            </div>
          </div>
          <div class="ag-qr">
            <img src="${qrUrl}" alt="Mã QR vào phòng ${escapeHtml(room.pin)}" width="230" height="230" />
            <span>Quét bằng camera điện thoại</span>
          </div>
        </div>

        <div class="ag-top">
          <h2 class="ag-h">${ICONS.users}<span id="host-lobby-count">${players.length}</span> học sinh đã vào</h2>
        </div>
        <div id="host-lobby-players-grid" class="ag-crowd" aria-live="polite">${this.renderLobbyKids(players)}</div>
      </section>
    `;

    // Event listeners
    const btnExit = document.getElementById('btn-host-exit-room');
    if (btnExit) {
      btnExit.onclick = async () => {
        if (await confirmDialog('Thầy/Cô có chắc chắn muốn đóng phòng đấu trường này không?')) {
          const pin = room.pin;
          this.cleanupRoomListener();
          Storage.deleteArenaRoom(pin);
          const closed = await CloudSync.deleteArenaRoomFromCloud(pin);   // máy học sinh thấy phòng mất thì tự báo và thoát
          this.activeRoom = null;
          this.activeRole = null;
          this.renderMainView();
          if (!closed) alertDialog('Chưa đóng được phòng trên hệ thống do lỗi kết nối. Thầy/Cô kiểm tra mạng rồi xóa phòng trong danh sách ở trang Đấu trường nhé.');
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
