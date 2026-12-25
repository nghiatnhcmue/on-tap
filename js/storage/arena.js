/**
 * js/storage/arena.js — phần `ArenaStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261212_347';
import { getDbBaseUrl } from '../core/db.js?v=20261212_347';
import { mergeArena3D } from '../core/arena3d-progress.js?v=20261212_347';

export const ArenaStore = {
  // ==========================================
  // ĐẤU TRƯỜNG GAME TRÍ TUỆ (BLOOKET & WAYGROUND ARENA)
  // ==========================================
  getArenaRooms() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.ARENA_ROOMS) || '{}');
    } catch {
      return {};
    }
  },

  getArenaRoom(pin) {
    if (!pin) return null;
    const rooms = this.getArenaRooms();
    return rooms[pin] || null;
  },

  saveArenaRoom(room) {
    if (!room || !room.pin) return false;
    const rooms = this.getArenaRooms();
    rooms[room.pin] = {
      ...room,
      updatedAt: Date.now()
    };
    try {
      localStorage.setItem(STORAGE_KEYS.ARENA_ROOMS, JSON.stringify(rooms));
      return true;
    } catch (e) {
      console.error('Storage: Lỗi lưu phòng đấu trường arena:', e);
      return false;
    }
  },

  deleteArenaRoom(pin) {
    if (!pin) return false;
    const rooms = this.getArenaRooms();
    if (rooms[pin]) {
      delete rooms[pin];
      localStorage.setItem(STORAGE_KEYS.ARENA_ROOMS, JSON.stringify(rooms));
      return true;
    }
    return false;
  },

  // --- ĐẤU TRƯỜNG 3D ---
  getArena3D() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.ARENA3D) || '{}') || {};
    } catch {
      return {};
    }
  },

  /** Lưu trên máy và đánh dấu chờ đẩy. Gộp với bản đang có, phòng khi vừa đồng bộ về kỷ lục từ máy khác. */
  saveArena3D(progress) {
    try {
      localStorage.setItem(STORAGE_KEYS.ARENA3D, JSON.stringify(mergeArena3D(progress, this.getArena3D())));
      this.setProgressSyncState({ dirtyAt: Date.now() });
    } catch (e) {
      console.warn('Không lưu được tiến trình Đấu trường 3D:', e);
    }
  },

  getArena3DMuted() {
    return localStorage.getItem(STORAGE_KEYS.ARENA3D_MUTED) === '1';
  },

  setArena3DMuted(muted) {
    try { localStorage.setItem(STORAGE_KEYS.ARENA3D_MUTED, muted ? '1' : '0'); } catch (e) {}
  },

  getArenaHistory() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.ARENA_HISTORY) || '[]');
    } catch {
      return [];
    }
  },

  saveArenaHistory(historyItem) {
    if (!historyItem) return false;
    const history = this.getArenaHistory();
    history.unshift({
      id: historyItem.id || `arena_hist_${Date.now()}`,
      savedAt: Date.now(),
      ...historyItem
    });
    // Giữ tối đa 50 trận đấu gần nhất
    const trimmed = history.slice(0, 50);
    try {
      localStorage.setItem(STORAGE_KEYS.ARENA_HISTORY, JSON.stringify(trimmed));
      return true;
    } catch (e) {
      console.error('Storage: Lỗi lưu lịch sử arena:', e);
      return false;
    }
  },

  getArenaPlayer() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.ARENA_PLAYER) || 'null');
    } catch {
      return null;
    }
  },

  getArenaPlayerInfo() {
    return this.getArenaPlayer();
  },

  saveArenaPlayer(playerData) {
    if (!playerData) return;
    try {
      localStorage.setItem(STORAGE_KEYS.ARENA_PLAYER, JSON.stringify(playerData));
    } catch {}
  },

  deleteArenaHistory(id) {
    if (!id) return false;
    const authObj = (typeof window !== 'undefined' && window.Auth) ? window.Auth : (typeof Auth !== 'undefined' ? Auth : null);
    const isAllowed = authObj && (
      (typeof authObj.isAdmin === 'function' && authObj.isAdmin()) ||
      (typeof authObj.isTeacher === 'function' && authObj.isTeacher())
    );
    if (!isAllowed) {
      console.warn('Học sinh không có quyền xóa lịch sử đấu trường.');
      return false;
    }
    const history = this.getArenaHistory().filter(h => h.id !== id && h.pin !== id);
    try {
      localStorage.setItem(STORAGE_KEYS.ARENA_HISTORY, JSON.stringify(history));
      return true;
    } catch {
      return false;
    }
  },

  getFirebaseDbUrl() {
    return getDbBaseUrl();
  },
};
