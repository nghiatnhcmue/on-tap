/**
 * js/storage/leaderboard.js — phần `LeaderboardStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { computeLeaderboard } from '../core/leaderboard-core.js?v=20261130_323';

export const LeaderboardStore = {
  // --- BẢNG VINH DANH (LEADERBOARD THEO NGÀY / TUẦN / THÁNG / NĂM HỌC) ---
  getLeaderboard({ timeframe = 'today', grade = 'all' } = {}) {
    try {
      const history = this.getExamHistory();
      if (!history || history.length === 0) return [];
      return computeLeaderboard(history, { timeframe, grade });
    } catch (e) {
      console.error('Error generating leaderboard', e);
      return [];
    }
  },
};
