/**
 * js/storage/leaderboard.js — phần `LeaderboardStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { computeLeaderboard, enrichHistoryWithAccounts } from '../core/leaderboard-core.js?v=20261203_337';

export const LeaderboardStore = {
  // --- BẢNG VINH DANH (LEADERBOARD THEO NGÀY / TUẦN / THÁNG / NĂM HỌC) ---
  getLeaderboard({ timeframe = 'today', grade = 'all' } = {}) {
    try {
      const history = this.getExamHistory();
      if (!history || history.length === 0) return [];
      const accounts = typeof this.getAccountsList === 'function' ? this.getAccountsList() : [];
      let currentUser = null;
      try {
        const raw = localStorage.getItem('tinhoc_user');
        if (raw) currentUser = JSON.parse(raw);
      } catch (e) {}
      const enriched = enrichHistoryWithAccounts(history, accounts, currentUser);
      return computeLeaderboard(enriched, { timeframe, grade });
    } catch (e) {
      console.error('Error generating leaderboard', e);
      return [];
    }
  },
};
