/**
 * js/arena/main-view.js — phần `ArenaMainView` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261212_347';
import { getDbBaseUrl } from '../core/db.js?v=20261212_347';
import { Auth } from '../auth.js?v=20261212_347';
import { CloudSync } from '../cloud-sync.js?v=20261212_347';
import { escapeHtml } from '../utils.js?v=20261212_347';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261212_347';
import { Arena } from './self.js?v=20261212_347';
import { ICONS, MODES, ANSWER_COLORS } from './ui-kit.js?v=20261212_347';
import { openArena3D } from './arena3d.js?v=20261212_347';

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
      <section class="ag-stage ag-home" aria-label="Đấu trường">
        <div class="ag-top">
          <h2 class="ag-title">Đấu trường Tin học</h2>
          <div class="ag-hud">
            <button type="button" id="arena-btn-toggle-sound" class="ag-btn ag-btn--sm" aria-label="${this.isMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}">${this.isMuted ? ICONS.mute : ICONS.sound}</button>
            <button type="button" id="btn-open-create-arena" data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}ag-btn ag-btn--light">${ICONS.plus}<span>Tạo phòng cho lớp</span></button>
          </div>
        </div>

        <div class="ag-3d">
          <img src="assets/arena3d/portraits/cooltiger.jpg" alt="" width="96" height="96" loading="lazy" />
          <div class="ag-3d__txt">
            <h3>Đấu trường 3D</h3>
            <p>Luyện câu hỏi bằng trận đấu đối kháng: 10 chế độ, 80 nhân vật, mỗi bài học là một ải. Chơi một mình hoặc hai người một máy.</p>
          </div>
          <button type="button" id="btn-open-arena3d" class="ag-btn ag-btn--go">${ICONS.play}<span>Vào đấu</span></button>
        </div>

        <div class="ag-home__cols">
          <form id="form-join-arena" class="ag-join">
            <h3 class="ag-join__h">Vào phòng</h3>
            <div>
              <label for="arena-input-pin">Mã PIN trên màn chiếu</label>
              <input type="text" id="arena-input-pin" class="ag-input ag-input--pin" required maxlength="8" inputmode="numeric" autocomplete="off" placeholder="000000" />
            </div>
            <div>
              <label for="arena-input-name">Tên của em</label>
              <input type="text" id="arena-input-name" class="ag-input" required maxlength="40" autocomplete="name" value="${escapeHtml(currentUser?.fullName || savedPlayer.name || '')}" placeholder="Nguyễn Minh Khôi" />
            </div>
            <button type="submit" id="btn-submit-join-arena" class="ag-btn ag-btn--go">${ICONS.play}<span>Vào phòng chờ</span></button>
            <div class="ag-join__note">${this.renderBlookIcon(savedPlayer.blookId || this.BLOOKS[0].id, 'w-10 h-10 rounded-full')}<span>Em chọn nhân vật trong phòng chờ, có ${this.BLOOKS.length} linh thú.</span></div>
          </form>

          <div class="ag-modes">
            ${MODES.map(m => `
              <article class="ag-mode">
                <div class="ag-mode__icon" style="background:${ANSWER_COLORS[m.k]};color:${m.k === 2 ? '#2b1b00' : '#fff'}">${ICONS[m.icon]}</div>
                <div class="ag-mode__txt"><h3>${m.name}</h3><p>${m.desc}</p></div>
                <div class="ag-mode__act">
                  <button type="button" data-solo-arena-mode="${m.id}" class="ag-btn ag-btn--sm" aria-label="Chơi thử ${m.name}"><span>Chơi thử</span></button>
                  <button type="button" data-host-arena-mode="${m.id}" data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}ag-btn ag-btn--sm ag-btn--light" aria-label="Tạo phòng ${m.name}"><span>Tạo phòng</span></button>
                </div>
              </article>`).join('')}
          </div>
        </div>

        ${this.renderSavedRoomsAndHistoryHtml(isTeacher)}

        <div data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}ag-strip">
          <p><b>Gọi tên, chia nhóm ngẫu nhiên.</b> 9 trò chơi nhỏ: đua vịt, vòng quay, gắp thú, rút thẻ…</p>
          <button type="button" id="btn-arena-open-random-picker" class="ag-btn ag-btn--sm">${ICONS.dice}<span>Mở trò chơi gọi tên</span></button>
        </div>
      </section>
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

    const meta = (...parts) => parts.filter(Boolean).join(' · ');
    return `
      <div class="ag-home__lists">
        ${activeRooms.length > 0 ? `
          <section class="ag-panel">
            <h3 class="ag-h">Phòng đang mở</h3>
            <ul class="ag-list">
              ${activeRooms.map(r => `
                <li>
                  <div class="ag-list__txt">
                    <b>${escapeHtml(r.title || 'Đấu trường')}</b>
                    <span>${meta(`PIN ${escapeHtml(r.pin)}`, escapeHtml(this.getModeTitle(r.gameMode)), `${Number(r.totalQuestions) || (r.questions || []).length || 0} câu`, `${Object.keys(r.players || {}).length} người chơi`)}</span>
                  </div>
                  <div class="ag-list__act">
                    <button type="button" data-quick-join-arena-pin="${escapeHtml(r.pin)}" class="ag-btn ag-btn--sm ag-btn--light"><span>Vào chơi</span></button>
                    <span data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}ag-hud">
                      <button type="button" data-reopen-host-pin="${escapeHtml(r.pin)}" class="ag-btn ag-btn--sm">${ICONS.screen}<span>Màn chiếu</span></button>
                      <button type="button" data-delete-arena-room="${escapeHtml(r.pin)}" class="ag-btn ag-btn--sm" aria-label="Đóng và xóa phòng ${escapeHtml(r.pin)}">${ICONS.trash}</button>
                    </span>
                  </div>
                </li>`).join('')}
            </ul>
          </section>` : ''}
        ${historyList.length > 0 ? `
          <section class="ag-panel">
            <h3 class="ag-h">Trận gần đây</h3>
            <ul class="ag-list">
              ${historyList.slice(0, 10).map(h => {
                const hid = h.id || h.pin;
                const ranked = Array.isArray(h.rankings) && h.rankings.length > 0;
                return `
                <li>
                  <div class="ag-list__txt">
                    <b>${escapeHtml(h.title || 'Trận đấu')}</b>
                    <span>${meta(escapeHtml(this.getModeTitle(h.gameMode)), `${Number(h.playerCount) || (h.rankings || []).length || 0} học sinh`, ranked ? `Hạng nhất: ${escapeHtml(h.rankings[0].name)}` : '', h.finishedAt ? new Date(h.finishedAt).toLocaleDateString('vi-VN') : '')}</span>
                  </div>
                  <div class="ag-list__act">
                    ${ranked ? `<button type="button" data-export-arena-hist="${escapeHtml(hid)}" class="ag-btn ag-btn--sm">${ICONS.sheet}<span>Excel</span></button>` : ''}
                    <span data-role-req="teacher" class="${isTeacher ? '' : 'hidden '}ag-hud">
                      <button type="button" data-delete-arena-hist="${escapeHtml(hid)}" class="ag-btn ag-btn--sm" aria-label="Xóa trận này khỏi lịch sử">${ICONS.trash}</button>
                    </span>
                  </div>
                </li>`;
              }).join('')}
            </ul>
          </section>` : ''}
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

    const btn3D = document.getElementById('btn-open-arena3d');
    if (btn3D) {
      btn3D.onclick = async () => {
        const label = btn3D.querySelector('span');
        btn3D.setAttribute('aria-busy', 'true');
        label.textContent = 'Đang tải…';
        await openArena3D({ loadGradeFn: this.loadGradeFn || undefined });
        btn3D.removeAttribute('aria-busy');
        label.textContent = 'Vào đấu';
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
