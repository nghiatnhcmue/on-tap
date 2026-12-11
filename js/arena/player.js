/**
 * js/arena/player.js — phần `ArenaPlayer` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261212_344';
import { Storage } from '../storage.js?v=20261212_344';
import { dbGet, dbPut, dbPatch, dbDelete } from '../core/db.js?v=20261212_344';
import { getFirebaseUser, apiJson } from '../api.js?v=20261212_344';
import { Auth } from '../auth.js?v=20261212_344';
import { escapeHtml, shuffle } from '../utils.js?v=20261212_344';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261212_344';
import { AVATAR_CATEGORIES, RARITY, randomAvatarId } from '../avatars.js?v=20261212_344';

export const ArenaPlayer = {
  // ==========================================
  // 9. MÀN HÌNH HỌC SINH (PLAYER CONTROLLER - MOBILE/PC)
  // ==========================================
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

    // Lấy thông tin phòng từ Firebase hoặc Storage
    let room = null;
    try {
      const fetched = await dbGet(`arena_rooms/${cleanPin}`);
      if (fetched !== undefined) room = fetched;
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

    if (!room) {
      alertDialog(`Không tìm thấy phòng đấu trường có mã PIN [${cleanPin}]!\nEm vui lòng kiểm tra lại mã PIN hiển thị trên màn hình máy chiếu của Thầy/Cô nhé.`);
      return;
    }

    if (room.state === 'finished' || room.state === 'closed' || room.status === 'ended') {
      alertDialog(`Trận đấu trường [${cleanPin}] hiện đã kết thúc!\nEm hãy đợi Thầy/Cô mở lượt chơi mới nhé.`);
      return;
    }

    // Đảm bảo cấu trúc phòng hợp lệ
    room.players = room.players || {};
    room.pin = room.pin || cleanPin;

    // Khóa người chơi trên Cloud = Firebase uid (Rules chỉ cho mỗi em ghi vào players/<uid của mình>)
    const fbUser = getFirebaseUser();
    if (!fbUser) {
      alertDialog('Em cần đăng nhập tài khoản để tham gia đấu trường cùng lớp nhé!');
      if (typeof window !== 'undefined' && typeof window.openLoginModal === 'function') window.openLoginModal('login');
      return;
    }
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

    this.playerInfo = playerState;
    this.activeRoom = room;
    this.activeRole = 'player';

    // Cập nhật người chơi vào room và lưu vào Storage
    room.players = room.players || {};
    room.players[uid] = this.playerInfo;
    if (typeof Storage !== 'undefined' && typeof Storage.saveArenaRoom === 'function') {
      Storage.saveArenaRoom(room);
    }

    // Đăng ký người chơi: chỉ ghi tên/nhân vật (điểm, vàng... do máy chủ chấm & ghi)
    try {
      await dbPatch(`arena_rooms/${room.pin}/players/${uid}`, {
        name: String(finalName).slice(0, 60),
        blookId: String(blookId || 'bot').slice(0, 40),
        isReady: false,
        joinedAt: { '.sv': 'timestamp' }
      });
    } catch {}

    // Lắng nghe cập nhật phòng
    this.listenToRoomUpdates(room.pin);
    this.renderPlayerLobby();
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
      btnReady.className = `w-full sm:w-auto px-5 py-2.5 rounded-xl ${this.playerInfo.isReady ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-purple-600 hover:bg-purple-700 text-white'} text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm`;
    }
    if (txtReady) {
      txtReady.textContent = this.playerInfo.isReady ? 'Đã Sẵn Sàng!' : 'Sẵn Sàng';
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
    const rarInfo = RARITY[blook.rarity] || RARITY.common;
    const playersList = Object.values(room.players || {});

    this.container.innerHTML = `
      <div class="max-w-3xl mx-auto space-y-6 py-4 animate-fadeIn">
        <div class="p-6 sm:p-8 rounded-3xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl space-y-6">
          
          <!-- Header Trạng thái kết nối hàng đợi -->
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700 pb-4">
            <div class="flex items-center gap-2.5">
              <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 text-xs font-black uppercase tracking-wider">
                <span class="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span> Đang Ở Hàng Đợi Phòng Chờ
              </span>
              <span class="px-2.5 py-1 rounded-lg bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-mono text-xs font-black">
                PIN: ${escapeHtml(room.pin)}
              </span>
            </div>
            <div class="text-xs font-bold text-slate-500 dark:text-slate-400">
              👥 Hàng đợi: <strong id="lobby-player-queue-count" class="text-purple-600 dark:text-purple-400 font-black">${playersList.length}</strong> người chơi
            </div>
          </div>

          <!-- Thông tin người chơi & Linh thú đại diện hiện tại -->
          <div class="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-purple-50 via-indigo-50 to-pink-50 dark:from-slate-900 dark:via-purple-950/30 dark:to-slate-900 border border-purple-200/80 dark:border-purple-800/50 flex flex-col sm:flex-row items-center gap-4">
            <div id="lobby-selected-blook-avatar" class="shrink-0 animate-bounce">
              ${this.renderBlookIcon(blook.id, 'w-20 h-20 rounded-3xl', { badge: true })}
            </div>
            <div class="min-w-0 flex-1 text-center sm:text-left space-y-1">
              <div class="text-[11px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                Chiến Binh: <span class="text-slate-800 dark:text-white font-black">${escapeHtml(this.playerInfo.name)}</span>
              </div>
              <div class="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                <h3 id="lobby-selected-blook-name" class="text-lg sm:text-xl font-black text-slate-800 dark:text-white">${escapeHtml(blook.name)}</h3>
                <span id="lobby-selected-blook-rarity" class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-gradient-to-r ${rarInfo.badge} text-white shadow-xs">
                  ${escapeHtml(rarInfo.label)}
                </span>
              </div>
              <p id="lobby-selected-blook-desc" class="text-xs text-slate-600 dark:text-slate-400 font-medium">
                ✨ Tuyệt kỹ: ${escapeHtml(blook.desc)}
              </p>
            </div>
            <div class="p-3 rounded-2xl bg-white/80 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700 text-center sm:text-right shrink-0">
              <span class="text-[10px] text-slate-400 font-bold uppercase block">Đấu Trường</span>
              <strong class="text-xs text-slate-800 dark:text-white block max-w-[180px] truncate">${escapeHtml(room.title)}</strong>
              <span class="text-[11px] text-amber-600 dark:text-amber-400 font-black block mt-0.5">${this.getModeTitle(room.gameMode)}</span>
            </div>
          </div>

          <!-- BỘ CHỌN / ĐỔI LINH THÚ BLOOK TRỰC TIẾP TRONG HÀNG ĐỢI PHÒNG CHỜ -->
          <div class="space-y-3 text-left">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="text-xs sm:text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-wand-magic-sparkles text-purple-600"></i>
                <span>Đổi Nhân Vật Linh Thú Blook Trong Lúc Chờ (${this.BLOOKS.length} Nhân Vật)</span>
              </label>
              <button type="button" id="btn-arena-random-blook" class="px-3 py-1.5 rounded-xl bg-purple-100 hover:bg-purple-200 dark:bg-purple-950/70 dark:hover:bg-purple-900 text-purple-700 dark:text-purple-300 text-xs font-black transition flex items-center gap-1.5 cursor-pointer shadow-xs">
                <i class="fa-solid fa-shuffle"></i> Chọn Ngẫu Nhiên
              </button>
            </div>

            <!-- Bộ Lọc Chủ Đề Linh Thú -->
            <div id="arena-blook-cat-tabs" class="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              ${AVATAR_CATEGORIES.map(c => `
                <button type="button" data-blook-cat="${escapeHtml(c.id)}" class="blook-cat-btn px-3 py-1.5 rounded-xl text-[11px] font-black whitespace-nowrap transition cursor-pointer ${c.id === 'all' ? 'bg-purple-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-200'}">
                  ${c.icon} ${escapeHtml(c.name)}
                </button>
              `).join('')}
            </div>

            <!-- Lưới 44 Linh Thú Vector SVG -->
            <div id="arena-blook-grid" class="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2 p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 max-h-72 overflow-y-auto">
              ${this.BLOOKS.map(b => {
                const isSelected = b.id === blook.id;
                const rar = RARITY[b.rarity] || RARITY.common;
                return `
                  <button type="button" data-blook-id="${escapeHtml(b.id)}" data-blook-cat="${b.category || 'animals'}" class="blook-select-btn p-2 rounded-2xl flex flex-col items-center gap-1 transition cursor-pointer ${isSelected ? 'bg-purple-100 dark:bg-purple-900/70 ring-2 ring-purple-500 scale-[1.04]' : 'hover:bg-slate-200/70 dark:hover:bg-slate-800'}" title="${escapeHtml(b.name)} (${rar.label}) - ${escapeHtml(b.desc)}">
                    <div class="pointer-events-none">
                      ${this.renderBlookIcon(b.id, 'w-12 h-12 rounded-xl')}
                    </div>
                    <span class="text-[10px] font-bold text-slate-700 dark:text-slate-300 truncate w-full text-center leading-tight pointer-events-none">${escapeHtml(b.name)}</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Danh sách bạn học đang cùng ở trong hàng đợi -->
          <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700 text-left space-y-2">
            <span class="text-[11px] font-black uppercase text-slate-400 block">Các chiến binh đang ở phòng chờ</span>
            <div id="lobby-players-list" class="flex flex-wrap gap-2">
              ${playersList.map(p => {
                const pb = this.BLOOKS.find(x => x.id === p.blookId) || this.BLOOKS[0];
                const isMe = (p.id || p.uid) === this.playerInfo.uid;
                return `
                  <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl ${isMe ? 'bg-purple-100 dark:bg-purple-950/80 border border-purple-300 dark:border-purple-700' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'} text-xs">
                    ${this.renderBlookIcon(pb.id, 'w-5 h-5 rounded-md')}
                    <span class="font-bold text-slate-700 dark:text-slate-200">${escapeHtml(p.name)}</span>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Footer hành động ở phòng chờ -->
          <div class="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
            ${room.isSoloPractice ? `
              <button type="button" id="btn-solo-start-from-lobby" class="w-full sm:flex-1 py-3.5 px-6 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-white font-black text-sm shadow-lg transition flex items-center justify-center gap-2 cursor-pointer">
                <i class="fa-solid fa-play"></i> BẮT ĐẦU VÀO TRẬN ĐẤU NGAY
              </button>
            ` : `
              <div class="flex flex-wrap items-center gap-2.5">
                <button type="button" id="btn-player-toggle-ready" class="w-full sm:w-auto px-5 py-2.5 rounded-xl ${this.playerInfo.isReady ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-purple-600 hover:bg-purple-700 text-white'} text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm">
                  <i class="fa-solid ${this.playerInfo.isReady ? 'fa-circle-check' : 'fa-hand'}"></i>
                  <span id="btn-player-ready-text">${this.playerInfo.isReady ? 'Đã Sẵn Sàng!' : 'Sẵn Sàng'}</span>
                </button>
                <div class="py-2 text-xs font-bold text-purple-600 dark:text-purple-400 flex items-center gap-2">
                  <i class="fa-solid fa-spinner fa-spin text-base"></i> Đang đợi Thầy/Cô bấm Bắt đầu trên máy chiếu...
                </div>
              </div>
            `}
            <button type="button" id="btn-player-leave-room" class="w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 text-xs font-bold transition cursor-pointer">
              Rời Phòng Chờ
            </button>
          </div>
        </div>
      </div>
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
        b.classList.toggle('bg-purple-100', match);
        b.classList.toggle('dark:bg-purple-900/70', match);
        b.classList.toggle('ring-2', match);
        b.classList.toggle('ring-purple-500', match);
        b.classList.toggle('scale-[1.04]', match);
      });

      const rar = RARITY[found.rarity] || RARITY.common;
      const avatarEl = document.getElementById('lobby-selected-blook-avatar');
      const nameEl = document.getElementById('lobby-selected-blook-name');
      const rarityEl = document.getElementById('lobby-selected-blook-rarity');
      const descEl = document.getElementById('lobby-selected-blook-desc');

      if (avatarEl) avatarEl.innerHTML = this.renderBlookIcon(found.id, 'w-20 h-20 rounded-3xl', { badge: true });
      if (nameEl) nameEl.textContent = found.name;
      if (rarityEl) {
        rarityEl.className = `px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-gradient-to-r ${rar.badge} text-white shadow-xs`;
        rarityEl.textContent = rar.label;
      }
      if (descEl) descEl.textContent = `✨ Tuyệt kỹ: ${found.desc}`;

      // Cập nhật danh sách hàng đợi nhỏ
      const listEl = document.getElementById('lobby-players-list');
      if (listEl) {
        listEl.innerHTML = Object.values(room.players || {}).map(p => {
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
          b.className = `blook-cat-btn px-3 py-1.5 rounded-xl text-[11px] font-black whitespace-nowrap transition cursor-pointer ${active ? 'bg-purple-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:bg-slate-200'}`;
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

  renderPlayerQuestionView(q) {
    const room = this.activeRoom;
    const blook = this.BLOOKS.find(b => b.id === this.playerInfo.blookId) || this.BLOOKS[0];
    const qIdx = (room.currentQuestionIndex || 0) + 1;
    this.questionStartTime = Date.now();

    const isGoldMode = room.gameMode === 'resource_quest' || room.gameMode === 'gold_quest';
    const currentGold = this.playerInfo.metadata?.gold ?? this.playerInfo.gold ?? 0;
    const currentShields = this.playerInfo.metadata?.shields ?? 0;
    const currentScore = this.playerInfo.score || 0;
    const currentMultiplier = this.playerInfo.metadata?.multiplier || 1;

    this.container.innerHTML = `
      <div class="max-w-lg mx-auto space-y-4 py-4 animate-fadeIn">
        
        <!-- INJECTED MODE HUD: Tách biệt hoàn toàn trên question renderer -->
        <div class="p-3.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm flex items-center justify-between">
          <div class="flex items-center gap-2">
            ${this.renderBlookIcon(blook.id, 'w-8 h-8 rounded-lg')}
            <span class="text-xs font-black text-slate-800 dark:text-white truncate max-w-[120px]">${escapeHtml(this.playerInfo.name)}</span>
          </div>

          <div class="flex items-center gap-2 font-mono font-bold text-xs">
            ${isGoldMode ? `
              <span class="text-amber-500 font-black"><i class="fa-solid fa-coins mr-1"></i>${currentGold}</span>
              ${currentShields > 0 ? `<span class="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[10px] font-black"><i class="fa-solid fa-shield-halved mr-1"></i>${currentShields}</span>` : ''}
            ` : `
              <span class="text-purple-600 font-black"><i class="fa-solid fa-bolt mr-1"></i>${currentScore} đ</span>
              ${currentMultiplier > 1 ? `<span class="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[10px] font-black">x${currentMultiplier}</span>` : ''}
            `}
            <span class="px-2 py-0.5 rounded-md bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300 text-[10px] font-bold">Câu ${qIdx}/${room.totalQuestions || (room.questions || []).length || 15}</span>
            <button type="button" id="btn-player-quit-match" class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-rose-100 text-slate-500 hover:text-rose-600 text-[10px] font-bold transition cursor-pointer" title="Rời trận đấu">
              <i class="fa-solid fa-right-from-bracket"></i>
            </button>
          </div>
        </div>

        <!-- NỘI DUNG CÂU HỎI TIÊU CHUẨN (AGNOSTIC QUESTION RENDERER) -->
        <div class="p-5 rounded-3xl bg-slate-900 text-white text-center shadow-lg border border-white/10 min-h-[90px] flex items-center justify-center">
          <p class="text-sm sm:text-base font-bold leading-relaxed">${escapeHtml(q.question)}</p>
        </div>

        <!-- 4 NÚT BẤM LỰA CHỌN PHƯƠNG ÁN (A, B, C, D) -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          ${(q.options || ['A', 'B', 'C', 'D']).slice(0, 4).map((opt, idx) => {
            const colors = [
              { bg: 'bg-rose-600 active:bg-rose-700', label: 'A' },
              { bg: 'bg-blue-600 active:bg-blue-700', label: 'B' },
              { bg: 'bg-amber-500 active:bg-amber-600', label: 'C' },
              { bg: 'bg-emerald-600 active:bg-emerald-700', label: 'D' }
            ];
            const c = colors[idx] || colors[0];
            return `
              <button type="button" data-player-ans="${idx}" class="${c.bg} text-white p-4 sm:p-5 rounded-3xl shadow-lg font-bold text-left flex items-center gap-3 transition transform active:scale-95 touch-manipulation">
                <span class="w-8 h-8 rounded-xl bg-black/25 flex items-center justify-center text-sm font-black shrink-0">
                  ${c.label}
                </span>
                <span class="text-xs sm:text-sm leading-snug flex-1">${escapeHtml(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    // Click chọn đáp án: Khóa ngay lập tức tất cả các lựa chọn (Anti-Double-Answer / Spam Lock)
    const optionBtns = this.container.querySelectorAll('[data-player-ans]');
    optionBtns.forEach(btn => {
      btn.onclick = (e) => {
        if (this.playerInfo.answeredInCurrentQ) {
          if (e) { e.preventDefault(); e.stopImmediatePropagation(); }
          return;
        }
        // Vô hiệu hóa ngay lập tức toàn bộ các lựa chọn khi học sinh click
        optionBtns.forEach(b => {
          b.disabled = true;
          b.classList.add('opacity-60', 'cursor-not-allowed', 'pointer-events-none');
        });
        btn.classList.remove('opacity-60');
        btn.classList.add('ring-4', 'ring-white', 'scale-[0.98]');

        const ansIdx = parseInt(btn.getAttribute('data-player-ans'), 10);
        this.playerSubmitAnswer(ansIdx, q);
      };
    });

    const btnQuit = document.getElementById('btn-player-quit-match');
    if (btnQuit) {
      btnQuit.onclick = () => this.leaveRoom(true);
    }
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
          this.renderPlayerFeedback(false, '❄️ Em đang bị đóng băng! Chờ vài giây rồi chọn lại nhé.');
          setTimeout(() => {
            const cur = this.activeRoom;
            if (cur && cur.status === 'playing' && Number(cur.currentQuestionIndex) === qIndex && !this.playerInfo.answeredInCurrentQ) {
              this.renderPlayerQuestionView(cur.questions[qIndex]);
            }
          }, 4000);
          return;
        }
        if (code === 'ALREADY_ANSWERED') {
          this.renderPlayerFeedback(true, 'Đáp án của em đã được ghi nhận. Chờ Thầy/Cô công bố kết quả nhé!');
          return;
        }
        this.renderPlayerFeedback(false, res.data?.message || 'Không gửi được đáp án. Em kiểm tra kết nối mạng nhé.');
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
          const extra = r.damageDealt ? ` Gây ${r.damageDealt} sát thương lên Boss!` : (r.scoreDelta ? ` +${r.scoreDelta} điểm.` : '');
          const pu = (r.rewardOptions || []).find(o => o.type === 'powerup');
          this.renderPlayerFeedback(true, `Chính xác!${extra}${pu ? ` Nhận thẻ: ${pu.label}.` : ''}`);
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
    this.container.innerHTML = `
      <div class="max-w-md mx-auto text-center space-y-6 py-6 animate-fadeIn">
        <div class="p-6 sm:p-8 rounded-3xl bg-gradient-to-br from-amber-500 via-orange-600 to-yellow-600 text-white shadow-2xl space-y-4">
          <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/20 text-xs font-bold uppercase tracking-wider">
            🎉 Trả Lời Đúng!
          </div>
          <h3 class="text-xl font-black">CHỌN 1 TRONG 3 RƯƠNG BÁU</h3>
          <p class="text-xs text-white/90">Mở rương để nhận Vàng, Nhân đôi số vàng, Khiên thần hoặc Cướp vàng của bạn khác!</p>

          <!-- 3 Rương Báu -->
          <div class="grid grid-cols-3 gap-3 pt-4">
            ${[0, 1, 2].map(n => `
              <button type="button" data-pick-chest="${n}" class="p-4 rounded-2xl bg-white/20 hover:bg-white/30 backdrop-blur-md border border-white/30 flex flex-col items-center gap-2 transition transform hover:scale-105 active:scale-95 shadow-lg">
                <span class="text-4xl animate-bounce">📦</span>
                <span class="text-xs font-black uppercase">Rương ${n + 1}</span>
              </button>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    const chestBtns = this.container.querySelectorAll('[data-pick-chest]');
    chestBtns.forEach(btn => {
      btn.onclick = () => {
        if (btn.disabled) return;
        chestBtns.forEach(b => {
          b.disabled = true;
          b.classList.add('opacity-60', 'cursor-not-allowed', 'pointer-events-none');
        });
        const chestIdx = parseInt(btn.getAttribute('data-pick-chest'), 10);
        this.playerOpenChestReward(chestIdx);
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
    const otherPlayers = Object.values(room.players || {}).filter(p => (p.id || p.uid) !== this.playerInfo.uid);

    this.playSteal();

    this.container.innerHTML = `
      <div class="max-w-md mx-auto text-center space-y-5 py-6 animate-fadeIn">
        <div class="p-6 sm:p-8 rounded-3xl bg-slate-900 text-white shadow-2xl border border-white/10 space-y-4">
          <span class="text-3xl animate-pulse">⚡</span>
          <h3 class="text-lg font-black text-amber-300">CHỌN NGƯỜI CHƠI ĐỂ CƯỚP VÀNG</h3>
          <p class="text-xs text-slate-300">Em sẽ cướp được 20% số vàng của bạn đó (nếu bạn chưa kích hoạt khiên bảo vệ)!</p>

          <div class="space-y-2 max-h-52 overflow-y-auto pt-2">
            ${otherPlayers.length === 0 ? `
              <p class="text-xs text-slate-400 py-4">Chưa có người chơi khác trong phòng để cướp.</p>
            ` : otherPlayers.map(p => {
              const gold = p.metadata?.gold ?? p.gold ?? 0;
              const hasShield = (p.metadata?.shields ?? 0) > 0;
              return `
                <button type="button" data-steal-target="${escapeHtml(p.id || p.uid)}" class="w-full p-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-between transition text-xs">
                  <div class="flex items-center gap-2">
                    <span class="font-bold">${escapeHtml(p.name)}</span>
                    ${hasShield ? '<span class="text-[10px] text-blue-400">🛡️ Có Khiên</span>' : ''}
                  </div>
                  <span class="font-mono text-amber-400 font-bold">${gold} 🪙</span>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;

    this.container.querySelectorAll('[data-steal-target]').forEach(btn => {
      btn.onclick = async () => {
        const targetId = btn.getAttribute('data-steal-target');
        this.container.querySelectorAll('[data-steal-target]').forEach(b => { b.disabled = true; });
        if (this.isCloudRoom(room)) {
          const res = await this.arenaApi('/api/arena/action', { pin: room.pin, type: 'STEAL_EXECUTE', targetPlayerId: targetId });
          if (res.ok && res.data.player) this.playerInfo = { ...this.playerInfo, ...res.data.player, uid: this.playerInfo.uid };
          this.renderPlayerFeedback(true, res.data?.message || (res.ok ? 'Đã hoàn tất hành động!' : 'Không cướp được lúc này.'));
          return;
        }
        // Tự luyện: giao dịch trên máy
        const delta = defaultGameEngine.triggerAction(room, {
          type: 'STEAL_EXECUTE',
          playerId: this.playerInfo.uid,
          targetPlayerId: targetId
        });
        if (room.players[this.playerInfo.uid]) {
          this.playerInfo = { ...room.players[this.playerInfo.uid], uid: this.playerInfo.uid };
        }
        this.renderPlayerFeedback(true, delta.broadcastMessage || 'Đã hoàn tất hành động!');
      };
    });
  },

  renderPlayerFeedback(isCorrect, message) {
    const room = this.activeRoom;
    const isSolo = Boolean(room && room.isSoloPractice);
    if (isSolo) {
      this.simulateSoloAiTurn(room);
    }

    const qIdx = (room?.currentQuestionIndex || 0) + 1;
    const totalQ = room?.totalQuestions || (room?.questions || []).length || 15;
    const isLastQ = qIdx >= totalQ;
    const isBoss = room && this.isBossMode(room.gameMode);
    const bossHp = room?.metadata?.bossCurrentHp ?? room?.bossCurrentHp ?? 0;
    const bossMax = room?.metadata?.bossMaxHp ?? room?.bossMaxHp ?? 1000;
    const bossPct = bossMax > 0 ? Math.max(0, Math.min(100, Math.round((bossHp / bossMax) * 100))) : 0;

    let soloHudHtml = '';
    if (isSolo && room) {
      const sorted = defaultGameEngine.rankPlayers(room);
      const isGold = this.isGoldMode(room.gameMode);
      soloHudHtml = `
        <div class="p-4 rounded-2xl bg-black/25 text-left space-y-3 mt-3">
          ${isBoss ? `
            <div class="space-y-1">
              <div class="flex items-center justify-between text-[11px] font-black">
                <span>👾 Máu Siêu Trùm Bug</span>
                <span>${bossHp} / ${bossMax} HP (${bossPct}%)</span>
              </div>
              <div class="w-full h-3 rounded-full bg-black/40 overflow-hidden">
                <div class="h-full bg-gradient-to-r from-amber-400 to-rose-500 transition-all duration-500" style="width:${bossPct}%"></div>
              </div>
            </div>
          ` : ''}
          <div class="text-[11px] font-black uppercase text-white/80 flex items-center justify-between">
            <span>Bảng Xếp Hạng Tạm Thời (Câu ${qIdx}/${totalQ})</span>
            <span>${isGold ? '🪙 Vàng' : '⚡ Điểm'}</span>
          </div>
          <div class="space-y-1.5">
            ${sorted.slice(0, 4).map((p, idx) => {
              const val = isGold ? `${p.metadata?.gold ?? p.gold ?? 0} 🪙` : `${p.score || 0} đ`;
              const isMe = (p.id || p.uid) === this.playerInfo?.uid;
              return `
                <div class="px-3 py-1.5 rounded-xl ${isMe ? 'bg-white/25 font-black' : 'bg-white/10'} flex items-center justify-between text-xs">
                  <span>#${idx + 1} ${escapeHtml(p.name)}</span>
                  <span class="font-mono font-black">${val}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    this.container.innerHTML = `
      <div class="max-w-md mx-auto text-center space-y-6 py-8 animate-fadeIn">
        <div class="p-6 sm:p-8 rounded-3xl ${isCorrect ? 'bg-emerald-600' : 'bg-rose-600'} text-white shadow-2xl space-y-4">
          <div class="text-5xl animate-bounce">
            ${isCorrect ? '🎉' : '❌'}
          </div>
          <h3 class="text-xl font-black">${isCorrect ? 'CHÍNH XÁC!' : 'CHƯA ĐÚNG!'}</h3>
          <p class="text-xs text-white/90 leading-relaxed">${escapeHtml(message)}</p>

          ${soloHudHtml}

          ${isSolo ? `
            <div class="pt-4 border-t border-white/20 flex flex-col sm:flex-row items-center justify-center gap-2.5">
              ${(!isLastQ && (!isBoss || bossHp > 0)) ? `
                <button type="button" id="btn-solo-next-q" class="w-full sm:flex-1 py-3 px-4 rounded-2xl bg-white text-slate-900 hover:bg-amber-100 font-black text-xs transition shadow-lg flex items-center justify-center gap-2 cursor-pointer">
                  Câu Tiếp Theo (${qIdx + 1}/${totalQ}) <i class="fa-solid fa-arrow-right"></i>
                </button>
              ` : ''}
              <button type="button" id="btn-solo-finish-game" class="w-full sm:w-auto py-3 px-4 rounded-2xl bg-black/30 hover:bg-black/45 text-white font-black text-xs transition flex items-center justify-center gap-1.5 cursor-pointer">
                <i class="fa-solid fa-flag-checkered"></i> ${isLastQ || (isBoss && bossHp <= 0) ? 'Xem Bảng Vinh Danh Chung Cuộc' : 'Kết Thúc Sớm'}
              </button>
            </div>
          ` : `
            <div class="pt-4 border-t border-white/20 text-xs font-bold flex items-center justify-center gap-2">
              <i class="fa-solid fa-spinner fa-spin"></i> Đang chờ câu tiếp theo từ Thầy/Cô...
            </div>
          `}
        </div>
      </div>
    `;

    if (isSolo && room) {
      const btnNext = document.getElementById('btn-solo-next-q');
      if (btnNext) {
        btnNext.onclick = () => {
          room.currentQuestionIndex = (room.currentQuestionIndex || 0) + 1;
          this.playerInfo.answeredInCurrentQ = false;
          this.playerInfo.currentAnswer = null;
          const nextQ = room.questions[room.currentQuestionIndex];
          if (nextQ) {
            this.renderPlayerQuestionView(nextQ);
          } else {
            room.status = 'game_over';
            this.renderPlayerGameOver();
          }
        };
      }
      const btnFinish = document.getElementById('btn-solo-finish-game');
      if (btnFinish) {
        btnFinish.onclick = () => {
          room.status = 'game_over';
          this.renderPlayerGameOver();
        };
      }
    }
  },
};
