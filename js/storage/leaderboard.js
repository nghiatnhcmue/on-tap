/**
 * js/storage/leaderboard.js — phần `LeaderboardStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */

export const LeaderboardStore = {
  // --- BẢNG VINH DANH (LEADERBOARD THEO NGÀY / TUẦN / THÁNG / NĂM HỌC) ---
  getLeaderboard({ timeframe = 'today', grade = 'all' } = {}) {
    try {
      const history = this.getExamHistory();
      if (!history || history.length === 0) return [];

      const now = new Date();
      let startTime;

      if (timeframe === 'today') {
        // Từ 00:00:00 hôm nay
        startTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
      } else if (timeframe === 'week') {
        // Đầu tuần (Thứ Hai)
        const dayOfWeek = now.getDay() === 0 ? 6 : now.getDay() - 1; // 0 là Thứ 2, 6 là CN
        startTime = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek, 0, 0, 0);
      } else if (timeframe === 'month') {
        // Đầu tháng
        startTime = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0);
      } else if (timeframe === 'year') {
        // Năm học: Bắt đầu từ 01/08 của năm học hiện tại
        const currentMonth = now.getMonth(); // 0 - 11
        const schoolStartYear = (currentMonth >= 7) ? now.getFullYear() : (now.getFullYear() - 1);
        startTime = new Date(schoolStartYear, 7, 1, 0, 0, 0); // 01/08
      } else {
        startTime = new Date(0); // Tất cả
      }

      // Lọc theo mốc thời gian và khối (loại bỏ bài thi bị đình chỉ gian lận hoặc bài thi cài đặt bảo mật ẩn điểm)
      const filtered = history.filter(item => {
        if (item.isDisqualified) return false;
        if (item.resultDisplayMode === 'hidden') return false;
        const itemDate = new Date(item.date);
        if (itemDate < startTime) return false;
        if (grade !== 'all' && String(item.grade) !== String(grade)) return false;
        return true;
      });

      // Gom theo học sinh: Mỗi học sinh chỉ lấy thành tích tốt nhất trong kỳ
      const studentBestMap = new Map();

      filtered.forEach(item => {
        const key = (item.studentEmail && item.studentEmail.trim()) 
          ? item.studentEmail.trim().toLowerCase() 
          : `${item.studentName}_${item.studentClass}_${item.studentSchool}`.toLowerCase();

        const existing = studentBestMap.get(key);
        if (!existing) {
          studentBestMap.set(key, item);
        } else {
          // So sánh thành tích: điểm cao hơn, hoặc bằng điểm thì thời gian ít hơn
          const isBetterScore = item.score > existing.score;
          const isSameScoreFaster = (item.score === existing.score && item.timeSpentSeconds < existing.timeSpentSeconds);
          if (isBetterScore || isSameScoreFaster) {
            studentBestMap.set(key, item);
          }
        }
      });

      // Sắp xếp bảng xếp hạng
      const leaderboard = Array.from(studentBestMap.values()).sort((a, b) => {
        if (b.score !== a.score) {
          return b.score - a.score; // Điểm cao hơn xếp trước
        }
        if (a.timeSpentSeconds !== b.timeSpentSeconds) {
          return a.timeSpentSeconds - b.timeSpentSeconds; // Nhanh hơn xếp trước
        }
        return new Date(b.date) - new Date(a.date); // Nộp sớm hơn
      });

      // Gắn thứ hạng
      return leaderboard.map((item, idx) => ({
        ...item,
        rank: idx + 1
      }));
    } catch (e) {
      console.error('Error generating leaderboard', e);
      return [];
    }
  },
};
