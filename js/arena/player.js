/**
 * js/arena/player.js — phần `ArenaPlayer` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261226_349';
import { Storage } from '../storage.js?v=20261226_349';
import { dbGet, dbPut, dbPatch, dbDelete } from '../core/db.js?v=20261226_349';
import { waitForFirebaseUser, apiJson } from '../api.js?v=20261226_349';
import { Auth } from '../auth.js?v=20261226_349';
import { escapeHtml, shuffle } from '../utils.js?v=20261226_349';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261226_349';
import { AVATAR_CATEGORIES, randomAvatarId } from '../avatars.js?v=20261226_349';
import { ICONS, answerTile, fmt } from './ui-kit.js?v=20261226_349';
import { getQuestionTimeLimitSec } from '../core/arena-engine.js?v=20261226_349';

export const ArenaPlayer = {
  // ==========================================
  // 9. MÀN HÌNH HỌC SINH (PLAYER CONTROLLER - MOBILE/PC)
  // ==========================================
  // Khóa chống bấm nhanh chỉ đặt ở đây: nút gọi hàm này mà giữ cùng khóa thì tự chặn chính nó.
  async joinArenaByPin(pin, studentName = null, blookId = 'bot') {
    if (!this.debounceAction('tim_tran', 500)) {
      return;
    }
    if (!pin) {
      alertDialog('Em vui lòng nhập mã PIN trận đấu do Thầy/Cô cung cấp nhé!');
      return;
    }
    const cleanPin = String(pin).replace(/[\s\-_#]/g, '').trim().toUpperCase();
    if (!cleanPin) {
      alertDialog('Mã PIN không hợp lệ! Em vui lòng kiểm tra lại.');
      return;
    }

    // Kiểm tra đăng nhập TRƯỚC khi tìm phòng: Rules chỉ cho người đã đăng nhập đọc phòng.
    // Khóa người chơi trên Cloud = Firebase uid (Rules chỉ cho mỗi em ghi vào players/<uid của mình>)
    const fbUser = await waitForFirebaseUser();
    if (!fbUser) {
      await alertDialog('Em cần đăng nhập tài khoản để tham gia đấu trường cùng lớp nhé!');
      if (typeof window !== 'undefined' && typeof window.openLoginModal === 'function') window.openLoginModal('login');
      return;
    }

    // Lấy thông tin phòng từ Firebase hoặc Storage
    let room = null;
    let reached = false;
    try {
      const fetched = await dbGet(`arena_rooms/${cleanPin}`);
      reached = fetched !== undefined;
      if (reached) room = fetched;
    } catch (e) {
      console.warn('Lỗi kết nối máy chủ Firebase khi tìm phòng đấu trường:', e);
    }

    if (!room) room = Storage.getArenaRoom(cleanPin);

    // Fallback: nếu chưa tìm thấy, quét danh sách phòng cục bộ theo mã số tương thích
    if (!room) {
      const allRooms = Storage.getArenaRooms();
      for (const k of Object.keys(allRooms)) {
        const r = allRooms[k];
        if (r && (String(r.pin || k).replace(/[\s\-_#]/g, '').toUpperCase() === cleanPin)) {
          room = r;
          break;
        }
      }
    }

    if (!room && !reached) {
      alertDialog('Chưa kết nối được máy chủ để tìm phòng.\nEm kiểm tra mạng rồi bấm vào phòng lại nhé!');
      return;
    }
    if (!room) {
      alertDialog(`Không tìm thấy phòng đấu trường có mã PIN [${cleanPin}]!\nEm vui lòng kiểm tra lại mã PIN hiển thị trên màn hình máy chiếu của Thầy/Cô nhé.`);
      return;
    }

    if (room.status === 'game_over' || room.status === 'ended' || room.state === 'finished' || room.state === 'closed') {
      alertDialog(`Trận đấu trường [${cleanPin}] hiện đã kết thúc!\nEm hãy đợi Thầy/Cô mở lượt chơi mới nhé.`);
      return;
    }

    // Đảm bảo cấu trúc phòng hợp lệ
    room.players = room.players || {};
    room.pin = room.pin || cleanPin;

    const currentUser = typeof Auth !== 'undefined' ? Auth.getCurrentUser() : null;
    const finalName = studentName || currentUser?.fullName || 'Học sinh ẩn danh';
    const uid = fbUser.uid;

    // Khởi tạo PlayerState thông qua GameEngine (Universal + Extensible Metadata)
    const playerState = defaultGameEngine.joinPlayer(room, {
      id: uid,
      uid,
      name: finalName,
      blookId
    });
    playerState.uid = uid;

    // Đăng ký người chơi trước khi vào phòng chờ: chỉ ghi tên/nhân vật (điểm, vàng... do máy chủ chấm & ghi)
    let joined = false;
    try {
      const res = await dbPatch(`arena_rooms/${room.pin}/players/${uid}`, {
        name: String(finalName).slice(0, 60),
        blookId: String(blookId || 'bot').slice(0, 40),
        isReady: false,
        joinedAt: { '.sv': 'timestamp' }
      });
      joined = res.ok;
    } catch (e) {
      console.warn('Không đăng ký được vào phòng đấu trường:', e);
    }
    if (!joined) {
      alertDialog(`Chưa vào được phòng [${room.pin}].\nPhòng có thể đã đóng hoặc mạng đang chập chờn. Em kiểm tra lại mã PIN rồi thử lại nhé!`);
      return;
    }

    this.playerInfo = playerState;
    this.activeRoom = room;
    this.activeRole = 'player';

    // Cập nhật người chơi vào room và lưu vào Storage
    room.players = room.players || {};
    room.players[uid] = this.playerInfo;
    if (typeof Storage !== 'undefined' && typeof Storage.saveArenaRoom === 'function') {
      Storage.saveArenaRoom(room);
    }

    // Lắng nghe cập nhật phòng
    this.listenToRoomUpdates(room.pin);
    this.renderPlayerLobby();
  },

  /** Giáo viên đã đóng (xóa) phòng: báo cho em và đưa về trang Đấu trường. */
  handleRoomClosed() {
    if (this.activeRole !== 'player' || !this.isCloudRoom(this.activeRoom)) return;
    const finished = this.activeRoom.status === 'game_over';
    this.cleanupRoomListener();
    if (this.gameTimer) { clearInterval(this.gameTimer); this.gameTimer = null; }
    if (finished) return;   // đang xem bảng xếp hạng cuối trận thì cứ để em xem
    this.activeRoom = null;
    this.playerInfo = null;
    this.activeRole = null;
    this.renderMainView();
    alertDialog('Thầy/Cô đã đóng phòng đấu trường này. Em chờ mã PIN mới nhé!');
  },

  /** Phòng có đồng bộ lên Cloud không (chế độ tự luyện solo chỉ chạy trên máy). */
  isCloudRoom(room) {
    return Boolean(room && room.pin && !room.isSoloPractice);
  },

  async leaveRoom(confirmRequired = true) {
    if (!this.debounceAction('roi_phong', 500)) {
      return;
    }
    if (confirmRequired && !await confirmDialog('Em có chắc chắn muốn rời phòng đấu trường không?')) {
      return;
    }
    const room = this.activeRoom;
    const uid = this.playerInfo?.uid;

    this.cleanupRoomListener();

    if (room && !room.isSoloPractice && room.pin && uid) {
      try {
        await dbDelete(`arena_rooms/${room.pin}/players/${uid}`);
      } catch (e) {
        console.warn('Lỗi khi xóa người chơi khỏi RTDB khi rời phòng:', e);
      }
    }

    this.activeRoom = null;
    this.playerInfo = null;
    this.activeRole = null;
    this.renderMainView();
  },

  async togglePlayerReady() {
    if (!this.debounceAction('san_sang', 500)) {
      return;
    }
    if (!this.playerInfo) return;
    this.playerInfo.isReady = !this.playerInfo.isReady;

    const btnReady = document.getElementById('btn-player-toggle-ready');
    const txtReady = document.getElementById('btn-player-ready-text');
    if (btnReady) {
      btnReady.className = `ag-btn ${this.playerInfo.isReady ? 'ag-btn--go' : 'ag-btn--light'}`;
      btnReady.setAttribute('aria-pressed', String(this.playerInfo.isReady));
    }
    if (txtReady) {
      txtReady.textContent = this.playerInfo.isReady ? 'Đã sẵn sàng' : 'Em sẵn sàng';
    }

    this.playTone(this.playerInfo.isReady ? 659 : 440, 0.08, 'sine');

    const room = this.activeRoom;
    if (room && !room.isSoloPractice && room.pin && this.playerInfo.uid) {
      try {
        await dbPatch(`arena_rooms/${room.pin}/players/${this.playerInfo.uid}`, { isReady: this.playerInfo.isReady });
      } catch (e) {}
    }
  },

  renderPlayerLobby() {
    const room = this.activeRoom;
    const blook = this.BLOOKS.find(b => b.id === this.playerInfo.blookId) || this.BLOOKS[0];
    const playersList = Object.values(room.players || {});

    this.container.innerHTML = `
      <section class="ag-stage ag-waiting" aria-label="Phòng chờ">
        <div class="ag-top">
          <div class="ag-hud">
            ${room.isSoloPractice ? '' : `<span class="ag-chip">PIN ${escapeHtml(room.pin)}</span>`}
            <span class="ag-chip">${escapeHtml(this.getModeTitle(room.gameMode))}</span>
          </div>
          <button type="button" id="btn-player-leave-room" class="ag-btn ag-btn--sm">${ICONS.exit}<span>Rời phòng</span></button>
        </div>

        <div class="ag-hero">
          <div id="lobby-selected-blook-avatar">${this.renderBlookIcon(blook.id, 'w-24 h-24 rounded-full')}</div>
          <div class="ag-hero__txt">
            <h2 class="ag-title">${escapeHtml(this.playerInfo.name)}</h2>
            <p class="ag-sub">Nhân vật: <b id="lobby-selected-blook-name">${escapeHtml(blook.name)}</b></p>
          </div>
        </div>

        ${room.isSoloPractice
          ? `<button type="button" id="btn-solo-start-from-lobby" class="ag-btn ag-btn--go">${ICONS.play}<span>Bắt đầu chơi</span></button>`
          : `<div class="ag-ready">
              <button type="button" id="btn-player-toggle-ready" class="ag-btn ${this.playerInfo.isReady ? 'ag-btn--go' : 'ag-btn--light'}" aria-pressed="${this.playerInfo.isReady ? 'true' : 'false'}">${ICONS.check}<span id="btn-player-ready-text">${this.playerInfo.isReady ? 'Đã sẵn sàng' : 'Em sẵn sàng'}</span></button>
              <p class="ag-sub">Chờ Thầy/Cô bấm Bắt đầu trên màn chiếu.</p>
            </div>`}

        <div class="ag-panel">
          <div class="ag-top">
            <h3 class="ag-h">Đổi nhân vật</h3>
            <button type="button" id="btn-arena-random-blook" class="ag-btn ag-btn--sm">${ICONS.dice}<span>Chọn ngẫu nhiên</span></button>
          </div>
          <div id="arena-blook-cat-tabs" class="ag-tabs">
            ${AVATAR_CATEGORIES.map(c => `<button type="button" data-blook-cat="${escapeHtml(c.id)}" class="blook-cat-btn ag-tab${c.id === 'all' ? ' is-on' : ''}" aria-pressed="${c.id === 'all'}">${escapeHtml(c.name)}</button>`).join('')}
          </div>
          <div id="arena-blook-grid" class="ag-blooks">
            ${this.BLOOKS.map(b => `
              <button type="button" data-blook-id="${escapeHtml(b.id)}" data-blook-cat="${escapeHtml(b.category || 'animals')}" class="blook-select-btn ag-blook${b.id === blook.id ? ' is-on' : ''}" aria-pressed="${b.id === blook.id}">
                ${this.renderBlookIcon(b.id, 'w-12 h-12 rounded-full')}<span>${escapeHtml(b.name)}</span>
              </button>`).join('')}
          </div>
        </div>

        <div>
          <h3 class="ag-h" style="margin-bottom:12px">${ICONS.users}<span><span id="lobby-player-queue-count">${playersList.length}</span> bạn trong phòng</span></h3>
          <div id="lobby-players-list" class="ag-crowd">${this.renderLobbyKids(playersList, this.playerInfo.uid)}</div>
        </div>
      </section>
    `;

    // Hàm cập nhật Linh Thú Blook của học sinh ngay trong phòng chờ & đồng bộ lên Firebase
    const selectLobbyBlook = async (newBlookId, playSound = true) => {
      const found = this.BLOOKS.find(x => x.id === newBlookId) || this.BLOOKS[0];
      this.playerInfo.blookId = found.id;
      if (room.players && room.players[this.playerInfo.uid]) {
        room.players[this.playerInfo.uid].blookId = found.id;
      }

      // Lưu vào LocalStorage
      Storage.saveArenaPlayer({
        pin: room.pin,
        name: this.playerInfo.name,
        blookId: found.id
      });
      if (typeof Storage.saveArenaRoom === 'function') {
        Storage.saveArenaRoom(room);
      }

      // Cập nhật giao diện thẻ preview & lưới
      this.container.querySelectorAll('.blook-select-btn').forEach(b => {
        const match = b.getAttribute('data-blook-id') === found.id;
        b.classList.toggle('is-on', match);
        b.setAttribute('aria-pressed', String(match));
      });

      const avatarEl = document.getElementById('lobby-selected-blook-avatar');
      const nameEl = document.getElementById('lobby-selected-blook-name');

      if (avatarEl) avatarEl.innerHTML = this.renderBlookIcon(found.id, 'w-24 h-24 rounded-full');
      if (nameEl) nameEl.textContent = found.name;

      // Cập nhật danh sách hàng đợi nhỏ
      const listEl = document.getElementById('lobby-players-list');
      if (listEl) {
        listEl.innerHTML = this.renderLobbyKids(Object.values(room.players || {}), this.playerInfo.uid);
      }

      if (playSound) this.playTone(620, 0.08, 'sine');

      // Đồng bộ tức thì lên Firebase để màn hình Máy chiếu của Giáo viên đổi nhân vật theo thời gian thực
      if (!room.isSoloPractice) {
        try {
          await dbPatch(`arena_rooms/${room.pin}/players/${this.playerInfo.uid}`, { blookId: found.id });
        } catch {}
      }
    };

    // Gắn sự kiện click cho từng nút nhân vật
    this.container.querySelectorAll('.blook-select-btn').forEach(btn => {
      btn.onclick = (e) => {
        e.preventDefault();
        const id = btn.getAttribute('data-blook-id');
        if (id) selectLobbyBlook(id, true);
      };
    });

    // Gắn sự kiện lọc danh mục nhân vật
    this.container.querySelectorAll('.blook-cat-btn').forEach(catBtn => {
      catBtn.onclick = (e) => {
        e.preventDefault();
        const cat = catBtn.getAttribute('data-blook-cat') || 'all';
        this.container.querySelectorAll('.blook-cat-btn').forEach(b => {
          const active = b.getAttribute('data-blook-cat') === cat;
          b.classList.toggle('is-on', active);
          b.setAttribute('aria-pressed', String(active));
        });
        this.container.querySelectorAll('.blook-select-btn').forEach(item => {
          const itemCat = item.getAttribute('data-blook-cat');
          item.style.display = (cat === 'all' || itemCat === cat) ? '' : 'none';
        });
        this.playTone(500, 0.05, 'triangle');
      };
    });

    // Nút Chọn Ngẫu Nhiên
    const btnRandomBlook = document.getElementById('btn-arena-random-blook');
    if (btnRandomBlook) {
      btnRandomBlook.onclick = (e) => {
        e.preventDefault();
        const rId = randomAvatarId();
        selectLobbyBlook(rId, true);
        const targetBtn = this.container.querySelector(`.blook-select-btn[data-blook-id="${rId}"]`);
        if (targetBtn && targetBtn.style.display !== 'none') {
          targetBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      };
    }

    // Nút Bắt đầu ngay (nếu đang ở chế độ Tự Luyện Solo)
    const btnSoloStart = document.getElementById('btn-solo-start-from-lobby');
    if (btnSoloStart) {
      btnSoloStart.onclick = () => {
        if (!this.debounceAction('san_sang', 500)) return;
        room.status = 'playing';
        room.currentQuestionIndex = 0;
        this.playFanfare();
        this.renderPlayerQuestionView(room.questions[0]);
      };
    }

    // Nút Sẵn sàng ở phòng chờ (multiplayer)
    const btnToggleReady = document.getElementById('btn-player-toggle-ready');
    if (btnToggleReady) {
      btnToggleReady.onclick = () => this.togglePlayerReady();
    }

    // Nút Rời phòng chờ (có debounce 500ms chống flood)
    const btnLeave = document.getElementById('btn-player-leave-room');
    if (btnLeave) {
      btnLeave.onclick = () => this.leaveRoom(true);
    }
  },

  /** Thanh thông tin trên cùng màn hình học sinh. */
  renderPlayerHud(room) {
    const me = this.playerInfo || {};
    const blook = this.BLOOKS.find(b => b.id === me.blookId) || this.BLOOKS[0];
    const isGold = this.isGoldMode(room.gameMode);
    const shields = Number(me.metadata?.shields) || 0;
    const streak = Number(me.streak) || 0;
    const total = room.totalQuestions || (room.questions || []).length || 0;
    return `
      <div class="ag-top">
        <div class="ag-me">${this.renderBlookIcon(blook.id, 'w-9 h-9 rounded-full')}<span>${escapeHtml(me.name || '')}</span></div>
        <div class="ag-hud">
          ${isGold
            ? `<span class="ag-chip ag-chip--gold" aria-label="Vàng">${ICONS.coin.replace('<svg', '<svg width="18" height="18"')}${fmt(me.metadata?.gold ?? 0)}</span>${shields ? `<span class="ag-chip" aria-label="Khiên">${ICONS.shield.replace('<svg', '<svg width="16" height="16"')}${shields}</span>` : ''}`
            : `<span class="ag-chip" aria-label="Điểm">${fmt(me.score)} điểm</span>`}
          ${streak >= 2 ? `<span class="ag-chip ag-chip--hot" aria-label="Chuỗi đúng">${ICONS.bolt.replace('<svg', '<svg width="16" height="16"')}${streak}</span>` : ''}
          <span class="ag-chip">${(Number(room.currentQuestionIndex) || 0) + 1}/${total}</span>
          <button type="button" id="btn-player-quit-match" class="ag-btn ag-btn--sm" aria-label="Rời trận đấu">${ICONS.exit.replace('<svg', '<svg width="18" height="18"')}</button>
        </div>
      </div>`;
  },

  renderPlayerQuestionView(q) {
    const room = this.activeRoom;
    if (!q) return;
    const qIndex = Number(room.currentQuestionIndex) || 0;
    this.questionStartTime = Date.now();
    const limitMs = getQuestionTimeLimitSec(room) * 1000;
    const localStart = this.serverNow ? this.serverNow() : Date.now();
    const isSolo = !this.isCloudRoom(room);
    const inv = Array.isArray(this.playerInfo.inventory) ? this.playerInfo.inventory.filter(Boolean) : [];
    const canPower = this.isSpeedMode(room.gameMode) && inv.length > 0;
    const doubled = Number(this.playerInfo.metadata?.multiplier) >= 2;

    this.container.innerHTML = `
      <section class="ag-stage ag-stage--full" aria-label="Câu hỏi ${qIndex + 1}">
        ${this.renderPlayerHud(room)}
        ${isSolo ? '' : '<div class="ag-timebar" id="player-timebar"><i id="player-timebar-fill"></i></div>'}
        <div class="ag-question ag-question--sm">${escapeHtml(q.question)}</div>
        ${canPower || doubled ? `
          <div class="ag-powerups" aria-label="Thẻ trợ giúp">
            ${doubled ? `<span class="ag-chip ag-chip--hot">${ICONS.times2.replace('<svg', '<svg width="20" height="20"')}Câu này nhân đôi điểm</span>` : ''}
            ${inv.map(item => `<button type="button" class="ag-btn ag-btn--sm" data-powerup="${escapeHtml(item.type)}">${item.type === 'freeze' ? ICONS.snow.replace('<svg', '<svg width="18" height="18"') : ICONS.times2.replace('<svg', '<svg width="20" height="20"')}<span>${escapeHtml(item.name || (item.type === 'freeze' ? 'Đóng băng' : 'Nhân đôi'))}</span></button>`).join('')}
          </div>` : ''}
        <div class="ag-answers ag-answers--grow">
          ${(q.options || []).slice(0, 4).map((opt, idx) => answerTile(idx, escapeHtml(opt), { button: true, tile: true, attrs: `data-player-ans="${idx}"` })).join('')}
        </div>
      </section>
    `;

    const optionBtns = this.container.querySelectorAll('[data-player-ans]');
    optionBtns.forEach(btn => {
      btn.onclick = (e) => {
        if (this.playerInfo.answeredInCurrentQ) {
          if (e) { e.preventDefault(); e.stopImmediatePropagation(); }
          return;
        }
        optionBtns.forEach(b => {
          b.disabled = true;
          if (b !== btn) b.classList.add('is-dim');
        });
        btn.classList.add('is-picked');
        const ansIdx = parseInt(btn.getAttribute('data-player-ans'), 10);
        this.playerSubmitAnswer(ansIdx, q);
      };
    });

    this.container.querySelectorAll('[data-powerup]').forEach(btn => {
      btn.onclick = () => {
        const type = btn.getAttribute('data-powerup');
        if (type === 'freeze') this.renderPlayerFreezeTargetPicker(q);
        else this.playerUsePowerup(type).then(r => {
          if (r && r.ok && !this.playerInfo.answeredInCurrentQ) this.renderPlayerQuestionView(q);
        });
      };
    });

    const btnQuit = document.getElementById('btn-player-quit-match');
    if (btnQuit) btnQuit.onclick = () => this.leaveRoom(true);

    // Đồng hồ theo giờ máy chủ (phòng lớp)
    if (this.gameTimer) { clearInterval(this.gameTimer); this.gameTimer = null; }
    if (!isSolo) {
      const fill = document.getElementById('player-timebar-fill');
      const bar = document.getElementById('player-timebar');
      const tick = () => {
        const cur = this.activeRoom;
        if (!cur || Number(cur.currentQuestionIndex) !== qIndex || cur.status !== 'playing') { clearInterval(this.gameTimer); return; }
        const end = this.questionDeadline(cur) || (localStart + limitMs);
        const remain = Math.max(0, end - this.serverNow());
        if (fill) fill.style.transform = `scaleX(${Math.min(1, remain / limitMs)})`;
        if (bar && remain <= 5000) bar.classList.add('is-low');
        if (remain <= 0) {
          clearInterval(this.gameTimer);
          if (!this.playerInfo.answeredInCurrentQ) {
            optionBtns.forEach(b => { b.disabled = true; b.classList.add('is-dim'); });
          }
        }
      };
      this.gameTimer = setInterval(tick, 250);
      tick();
    }
  },

  /** Chọn bạn để đóng băng (thẻ Đóng băng — Đua tốc độ). */
  renderPlayerFreezeTargetPicker(q) {
    const room = this.activeRoom;
    const others = Object.entries(room.players || {}).filter(([id]) => id !== this.playerInfo.uid);
    this.container.innerHTML = `
      <section class="ag-stage ag-stage--full is-wait" aria-label="Chọn bạn để đóng băng">
        <h2 class="ag-title" style="font-size:30px">Đóng băng ai?</h2>
        <p class="ag-sub">Bạn đó sẽ không bấm được đáp án trong 4 giây.</p>
        <div class="ag-targets">
          ${others.length ? others.map(([id, p]) => `<button type="button" class="ag-target" data-freeze-target="${escapeHtml(id)}">${this.renderBlookIcon((this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0]).id, 'w-9 h-9 rounded-full')}<span>${escapeHtml(p.name)}</span>${ICONS.snow.replace('<svg', '<svg width="22" height="22"')}</button>`).join('') : '<p class="ag-empty">Chưa có bạn nào khác trong phòng.</p>'}
        </div>
        <button type="button" id="btn-freeze-cancel" class="ag-btn">Quay lại câu hỏi</button>
      </section>`;
    const back = () => { if (!this.playerInfo.answeredInCurrentQ) this.renderPlayerQuestionView(q); };
    document.getElementById('btn-freeze-cancel')?.addEventListener('click', back);
    this.container.querySelectorAll('[data-freeze-target]').forEach(btn => {
      btn.onclick = async () => {
        this.container.querySelectorAll('[data-freeze-target]').forEach(b => { b.disabled = true; });
        await this.playerUsePowerup('freeze', btn.getAttribute('data-freeze-target'));
        back();
      };
    });
  },

  async playerSubmitAnswer(ansIdx, q) {
    if (this.playerInfo.answeredInCurrentQ) return;
    this.playerInfo.answeredInCurrentQ = true;
    this.playerInfo.currentAnswer = ansIdx;

    // Đảm bảo toàn bộ lựa chọn trên DOM đều bị vô hiệu hóa
    if (this.container) {
      this.container.querySelectorAll('[data-player-ans]').forEach(b => {
        b.disabled = true;
        b.classList.add('opacity-60', 'cursor-not-allowed', 'pointer-events-none');
      });
    }

    if (navigator.vibrate) navigator.vibrate([40]);

    const room = this.activeRoom;

    // Phòng lớp: MÁY CHỦ chấm (đáp án không có trên máy học sinh)
    if (this.isCloudRoom(room)) {
      const qIndex = Number(room.currentQuestionIndex) || 0;
      const res = await this.arenaApi('/api/arena/answer', { pin: room.pin, qIndex, answerIndex: ansIdx });
      if (!res.ok) {
        const code = res.data?.error;
        if (code === 'FROZEN') {
          this.playerInfo.answeredInCurrentQ = false;
          this.renderPlayerFeedback('wait', 'Em đang bị đóng băng! Chờ vài giây rồi chọn lại nhé.');
          setTimeout(() => {
            const cur = this.activeRoom;
            if (cur && cur.status === 'playing' && Number(cur.currentQuestionIndex) === qIndex && !this.playerInfo.answeredInCurrentQ) {
              this.renderPlayerQuestionView(cur.questions[qIndex]);
            }
          }, 4000);
          return;
        }
        if (code === 'ALREADY_ANSWERED') {
          this.renderPlayerFeedback('wait', 'Đáp án của em đã được ghi nhận. Chờ Thầy/Cô công bố kết quả nhé!');
          return;
        }
        this.renderPlayerFeedback('wait', res.data?.message || 'Không gửi được đáp án. Em kiểm tra kết nối mạng nhé.');
        return;
      }
      const r = res.data;
      this.playerInfo = { ...this.playerInfo, ...(r.player || {}), uid: this.playerInfo.uid };
      if (room.players?.[this.playerInfo.uid]) Object.assign(room.players[this.playerInfo.uid], r.player || {});
      if (this.isBossMode(room.gameMode) && Number.isFinite(r.bossCurrentHp)) {
        room.metadata = { ...(room.metadata || {}), bossCurrentHp: r.bossCurrentHp };
      }
      if (r.isCorrect) {
        this.playChime();
        const chests = (r.rewardOptions || []).filter(o => o.type !== 'powerup');
        if (chests.length > 0 && this.isGoldMode(room.gameMode)) {
          this.renderPlayerChestChoice(chests);
        } else {
          const pu = (r.rewardOptions || []).find(o => o.type === 'powerup');
          const delta = r.damageDealt ? `−${fmt(r.damageDealt)} HP Boss` : (r.scoreDelta ? `+${fmt(r.scoreDelta)}` : null);
          const streakMsg = (Number(this.playerInfo.streak) || 0) >= 2 ? `Chuỗi ${this.playerInfo.streak} câu đúng liên tiếp!` : 'Tuyệt vời!';
          this.renderPlayerFeedback(true, `${streakMsg}${pu ? ` Em nhận được thẻ “${pu.label}”.` : ''}`, { delta });
        }
      } else {
        this.playWrong();
        this.renderPlayerFeedback(false, 'Chưa chính xác rồi! Cố gắng ở câu tiếp theo nhé.');
      }
      return;
    }

    // Tự luyện (một mình trên máy): chấm cục bộ bằng cùng bộ luật
    const responseTime = Date.now() - (this.questionStartTime || Date.now());
    let evalResult;
    try {
      evalResult = defaultGameEngine.submitAnswer(room, this.playerInfo.uid, ansIdx, responseTime);
    } catch (e) {
      console.warn('GameEngine evaluate answer fallback:', e);
      evalResult = { isCorrect: false, rewardPayload: { rewardOptions: [] } };
    }
    if (room.players[this.playerInfo.uid]) {
      this.playerInfo = { ...room.players[this.playerInfo.uid], uid: this.playerInfo.uid };
    }
    if (evalResult.isCorrect) {
      this.playChime();
      const chests = (evalResult.rewardPayload?.rewardOptions || []).filter(o => o.type !== 'powerup');
      if (chests.length > 0 && this.isGoldMode(room.gameMode)) {
        this.renderPlayerChestChoice(chests);
      } else {
        this.renderPlayerFeedback(true, 'Chính xác! Xuất sắc lắm!');
      }
    } else {
      this.playWrong();
      this.renderPlayerFeedback(false, 'Chưa chính xác rồi! Cố gắng ở câu tiếp theo nhé.');
    }
  },

  /** Gọi API Đấu trường của máy chủ; cập nhật độ lệch giờ máy chủ. */
  async arenaApi(path, body) {
    try {
      const res = await apiJson(path, { method: 'POST', body, timeoutMs: 8000 });
      if (res.data && Number.isFinite(res.data.serverNow)) this.serverOffsetMs = res.data.serverNow - Date.now();
      return res;
    } catch (e) {
      return { ok: false, status: 0, data: { message: 'Mất kết nối máy chủ. Em kiểm tra mạng rồi thử lại nhé.' } };
    }
  },

  /** Dùng thẻ trợ giúp (Đua tốc độ): 'freeze' (cần mục tiêu) hoặc 'double_points'. */
  async playerUsePowerup(powerupType, targetPlayerId = null) {
    const room = this.activeRoom;
    if (!room || !this.playerInfo) return null;
    if (!this.isCloudRoom(room)) {
      const delta = defaultGameEngine.triggerAction(room, { type: 'USE_POWERUP', playerId: this.playerInfo.uid, targetPlayerId, payload: { powerupType } });
      if (room.players[this.playerInfo.uid]) this.playerInfo = { ...room.players[this.playerInfo.uid], uid: this.playerInfo.uid };
      return { ok: !/FAILED$/.test(delta.type || ''), message: delta.broadcastMessage };
    }
    const res = await this.arenaApi('/api/arena/action', { pin: room.pin, type: 'USE_POWERUP', powerupType, targetPlayerId });
    if (res.ok && res.data.player) this.playerInfo = { ...this.playerInfo, ...res.data.player, uid: this.playerInfo.uid };
    return { ok: res.ok, message: res.data?.message };
  },

  renderPlayerChestChoice(rewardOptions = []) {
    this.playChest();
    const room = this.activeRoom;
    this.container.innerHTML = `
      <section class="ag-stage ag-stage--full is-ok" aria-label="Chọn rương">
        ${this.renderPlayerHud(room)}
        <div class="ag-verdict" style="flex:0;padding-bottom:0">
          <h2>Chính xác!</h2>
          <p>Chọn một rương. Bên trong có thể là vàng, nhân đôi, khiên… hoặc quyền cướp vàng.</p>
        </div>
        <div class="ag-chests">
          ${[0, 1, 2].map(n => `<button type="button" class="ag-chest" data-pick-chest="${n}" aria-label="Mở rương ${n + 1}">${ICONS.chest}<span>Rương ${n + 1}</span></button>`).join('')}
        </div>
      </section>
    `;
    document.getElementById('btn-player-quit-match')?.addEventListener('click', () => this.leaveRoom(true));
    const chestBtns = this.container.querySelectorAll('[data-pick-chest]');
    chestBtns.forEach(btn => {
      btn.onclick = () => {
        if (btn.disabled) return;
        chestBtns.forEach(b => { b.disabled = true; });
        this.playerOpenChestReward(parseInt(btn.getAttribute('data-pick-chest'), 10));
      };
    });
  },

  async playerOpenChestReward(chestIndex = 0) {
    const room = this.activeRoom;
    let reward = null;
    let message = '';

    if (this.isCloudRoom(room)) {
      const res = await this.arenaApi('/api/arena/action', { pin: room.pin, type: 'CHEST_PICK', chestIndex });
      if (!res.ok) {
        this.renderPlayerFeedback(true, res.data?.message || 'Không mở được rương lúc này.');
        return;
      }
      reward = res.data.reward;
      message = res.data.message;
      this.playerInfo = { ...this.playerInfo, ...(res.data.player || {}), uid: this.playerInfo.uid };
      if (room.players?.[this.playerInfo.uid]) Object.assign(room.players[this.playerInfo.uid], res.data.player || {});
    } else {
      const delta = defaultGameEngine.triggerAction(room, { type: 'CHEST_PICK', playerId: this.playerInfo.uid, payload: { chestIndex } });
      if (room.players[this.playerInfo.uid]) this.playerInfo = { ...room.players[this.playerInfo.uid], uid: this.playerInfo.uid };
      reward = delta.reward;
      message = delta.broadcastMessage;
    }

    if (reward?.type === 'steal') {
      this.renderPlayerStealTargetPicker();
    } else {
      this.renderPlayerFeedback(true, message || 'Đã mở rương thành công!');
    }
  },

  renderPlayerStealTargetPicker() {
    const room = this.activeRoom;
    const others = Object.entries(room.players || {}).filter(([id]) => id !== this.playerInfo.uid);
    this.playSteal();
    this.container.innerHTML = `
      <section class="ag-stage ag-stage--full is-wait" aria-label="Chọn bạn để cướp vàng">
        <h2 class="ag-title" style="font-size:32px">Cướp vàng của ai?</h2>
        <p class="ag-sub">Lấy 20% số vàng của bạn đó. Bạn có khiên sẽ chặn được một lần.</p>
        <div class="ag-targets">
          ${others.length ? others.map(([id, p]) => {
            const shields = Number(p.metadata?.shields) || 0;
            return `<button type="button" class="ag-target" data-steal-target="${escapeHtml(id)}">
              ${this.renderBlookIcon((this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0]).id, 'w-10 h-10 rounded-full')}
              <span>${escapeHtml(p.name)}${shields ? '<small>Đang có khiên</small>' : ''}</span>
              <b style="display:inline-flex;align-items:center;gap:6px;color:#b07800">${ICONS.coin.replace('<svg', '<svg width="20" height="20"')}${fmt(p.metadata?.gold ?? 0)}</b>
            </button>`;
          }).join('') : '<p class="ag-empty">Chưa có bạn nào khác trong phòng.</p>'}
        </div>
      </section>
    `;

    this.container.querySelectorAll('[data-steal-target]').forEach(btn => {
      btn.onclick = async () => {
        const targetId = btn.getAttribute('data-steal-target');
        this.container.querySelectorAll('[data-steal-target]').forEach(b => { b.disabled = true; });
        if (this.isCloudRoom(room)) {
          const res = await this.arenaApi('/api/arena/action', { pin: room.pin, type: 'STEAL_EXECUTE', targetPlayerId: targetId });
          if (res.ok && res.data.player) this.playerInfo = { ...this.playerInfo, ...res.data.player, uid: this.playerInfo.uid };
          this.renderPlayerFeedback(true, res.data?.message || (res.ok ? 'Đã hoàn tất!' : 'Không cướp được lúc này.'));
          return;
        }
        const delta = defaultGameEngine.triggerAction(room, { type: 'STEAL_EXECUTE', playerId: this.playerInfo.uid, targetPlayerId: targetId });
        if (room.players[this.playerInfo.uid]) this.playerInfo = { ...room.players[this.playerInfo.uid], uid: this.playerInfo.uid };
        this.renderPlayerFeedback(true, delta.broadcastMessage || 'Đã hoàn tất!');
      };
    });
  },

  /**
   * Màn phản hồi sau khi trả lời. `state`: true (đúng) | false (sai) | 'wait' (chờ/hết giờ).
   */
  renderPlayerFeedback(isCorrect, message, { delta = null } = {}) {
    const room = this.activeRoom;
    const isSolo = Boolean(room && room.isSoloPractice);
    if (isSolo) this.simulateSoloAiTurn(room);
    if (this.gameTimer && !isSolo) { clearInterval(this.gameTimer); this.gameTimer = null; }

    const tone = isCorrect === 'wait' ? 'is-wait' : (isCorrect ? 'is-ok' : 'is-bad');
    const title = isCorrect === 'wait' ? 'Đã ghi nhận' : (isCorrect ? 'Chính xác!' : 'Chưa đúng');
    const icon = isCorrect === 'wait'
      ? ICONS.clock.replace('<svg', '<svg style="color:#4b3aa8"')
      : (isCorrect ? ICONS.check.replace('<svg', '<svg style="color:#17804b"') : ICONS.cross.replace('<svg', '<svg style="color:#b52f37"'));

    const qIdx = (room?.currentQuestionIndex || 0) + 1;
    const totalQ = room?.totalQuestions || (room?.questions || []).length || 0;
    const isLastQ = qIdx >= totalQ;
    const isBoss = room && this.isBossMode(room.gameMode);
    const bossHp = Number(room?.metadata?.bossCurrentHp ?? 0);
    const isGold = room && this.isGoldMode(room.gameMode);

    let soloBoard = '';
    if (isSolo && room) {
      const sorted = defaultGameEngine.rankPlayers(room).slice(0, 4);
      soloBoard = `
        ${isBoss ? this.renderBossBar(room) : ''}
        <ol class="ag-board" style="list-style:none;margin:0;padding:0">
          ${sorted.map((p, idx) => `<li class="ag-row${(p.id || p.uid) === this.playerInfo?.uid ? ' ag-row--me' : ''}"><span class="ag-row__rank">${idx + 1}</span>${this.renderBlookIcon((this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0]).id, 'w-8 h-8 rounded-full')}<span class="ag-row__name">${escapeHtml(p.name)}</span><span class="ag-row__val">${isGold ? `${fmt(p.metadata?.gold ?? 0)} vàng` : `${fmt(p.score)}`}</span></li>`).join('')}
        </ol>`;
    }

    this.container.innerHTML = `
      <section class="ag-stage ag-stage--full ${tone}" aria-live="polite">
        ${room ? this.renderPlayerHud(room) : ''}
        <div class="ag-verdict">
          <div class="ag-verdict__icon">${icon}</div>
          <h2>${title}</h2>
          ${delta ? `<span class="ag-delta">${escapeHtml(delta)}</span>` : ''}
          <p>${escapeHtml(message || '')}</p>
        </div>
        ${soloBoard}
        ${isSolo ? `
          <div class="ag-actions">
            ${(!isLastQ && (!isBoss || bossHp > 0)) ? `<button type="button" id="btn-solo-next-q" class="ag-btn ag-btn--light">Câu tiếp theo (${qIdx + 1}/${totalQ}) ${ICONS.next.replace('<svg', '<svg width="20" height="20"')}</button>` : ''}
            <button type="button" id="btn-solo-finish-game" class="ag-btn">${isLastQ || (isBoss && bossHp <= 0) ? 'Xem kết quả chung cuộc' : 'Kết thúc sớm'}</button>
          </div>
        ` : '<p class="ag-sub" style="text-align:center">Nhìn lên màn chiếu — chờ Thầy/Cô chuyển câu…</p>'}
      </section>
    `;
    document.getElementById('btn-player-quit-match')?.addEventListener('click', () => this.leaveRoom(true));

    if (isSolo && room) {
      const btnNext = document.getElementById('btn-solo-next-q');
      if (btnNext) {
        btnNext.onclick = () => {
          room.currentQuestionIndex = (room.currentQuestionIndex || 0) + 1;
          this.playerInfo.answeredInCurrentQ = false;
          this.playerInfo.currentAnswer = null;
          const nextQ = room.questions[room.currentQuestionIndex];
          if (nextQ) this.renderPlayerQuestionView(nextQ);
          else { room.status = 'game_over'; this.renderPlayerGameOver(); }
        };
      }
      const btnFinish = document.getElementById('btn-solo-finish-game');
      if (btnFinish) btnFinish.onclick = () => { room.status = 'game_over'; this.renderPlayerGameOver(); };
    }
  },
};
