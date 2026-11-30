/**
 * js/arena/state.js — phần `ArenaState` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261130_319';
import { AVATARS, renderAvatar } from '../avatars.js?v=20261130_319';
import { Arena } from './self.js?v=20261130_319';

export const ArenaState = {
  engine: defaultGameEngine,
  container: null,
  manifest: null,
  loadGradeFn: null,
  activeRoom: null,
  activeRole: null, // 'host' | 'player'
  currentQuestionIndex: -1,
  gameTimer: null,
  eventSource: null,
  pollingInterval: null,
  isMuted: false,
  soundCtx: null,
  selectedAvatarCat: 'all',
  _actionLocks: {},

  // Khóa debounce 500ms chống spam click tràn hàng đợi Firebase RTDB
  debounceAction(actionName = 'action', lockMs = 500) {
    const now = Date.now();
    const lastTime = this._actionLocks[actionName] || 0;
    if (now - lastTime < lockMs) {
      console.warn(`[Arena] Thao tác "${actionName}" bị debounce (${lockMs}ms lock) chống spam!`);
      return false; // Bị chặn
    }
    this._actionLocks[actionName] = now;
    return true; // Được phép thực hiện
  },

  // Danh mục 44 Linh thú Blooks vẽ tay bằng SVG đa lớp sắc nét
  BLOOKS: AVATARS.map(a => ({
    ...a,
    category: a.cat || a.category || 'animal',
    icon: a.icon || 'fa-paw',
    gradient: a.gradient || 'from-purple-500 to-indigo-600',
    color: (a.bg && a.bg[0]) || '#8b5cf6'
  })),

  renderBlookIcon(blookId, sizeCls = 'w-8 h-8 rounded-lg', opts = {}) {
    return renderAvatar(blookId || 'bot', sizeCls, opts);
  },
};
