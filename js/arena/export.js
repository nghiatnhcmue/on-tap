/**
 * js/arena/export.js — phần `ArenaExport` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261212_347';
import { CloudSync } from '../cloud-sync.js?v=20261212_347';
import { alertDialog } from '../ui/dialog.js?v=20261212_347';
import { csvLine } from '../utils.js?v=20261212_347';

export const ArenaExport = {
  // ==========================================
  // 8. LMS GRADEBOOK & EXCEL EXPORT HELPERS
  // ==========================================
  saveMatchToLmsGradebook(room, sortedPlayers) {
    if (!sortedPlayers || sortedPlayers.length === 0) {
      alertDialog('Không có học sinh nào trong trận đấu để lưu sổ điểm!');
      return;
    }

    // Phân tích targetClass (ví dụ: 'EMASI|10E')
    let school = 'TinHocHub';
    let className = 'Toàn Trường';
    const targetCls = room.targetClass || room.settings?.targetClass || '';
    if (targetCls && targetCls.includes('|')) {
      const parts = targetCls.split('|');
      school = parts[0];
      className = parts[1];
    }

    const total = Number(room.totalQuestions) || 0;
    const seconds = room.startedAt && room.endedAt ? Math.round((room.endedAt - room.startedAt) / 1000) : 0;
    let savedCount = 0;
    sortedPlayers.forEach(p => {
      const score10 = total > 0 ? Number((((p.correctCount || 0) / total) * 10).toFixed(2)) : 0;
      const account = Storage.getAccountByUid(p.uid);
      const examResult = {
        id: `arena_${room.pin}_${p.uid || p.name}`,
        uid: p.uid || null,
        examTitle: `[Đấu Trường ${this.getModeTitle(room.gameMode)}] ${room.title}`,
        grade: String(room.grade || (/^grade_(10|11|12)$/.test(String(room.quizId || '')) ? String(room.quizId).slice(6) : '12')),
        score: score10,
        maxScore: 10.0,
        correctCount: p.correctCount || 0,
        totalQuestions: room.totalQuestions,
        completedAt: new Date().toISOString(),
        date: new Date().toISOString(),
        timeSpentSeconds: seconds,
        studentName: account?.fullName || p.name,
        studentEmail: account?.email || p.email || '',
        school: account?.school || p.school || school,
        className: account?.className || p.className || className,
        isArenaGame: true,
        gameMode: room.gameMode,
        arenaPin: room.pin,
        blookName: (this.BLOOKS.find(b => b.id === p.blookId) || {}).name || 'Blook'
      };

      // saveExamResult đã chuẩn hóa (ngày, lớp, trường) và tự đẩy lên Cloud — không đẩy bản thô lần 2
      Storage.saveExamResult(examResult);
      savedCount++;
    });

    alertDialog(`🎉 ĐÃ LƯU THÀNH CÔNG VÀO SỔ ĐIỂM!
Đã ghi nhận điểm số của ${savedCount} học sinh vào hệ thống LMS Sổ Điểm Lớp.`);
  },

  exportMatchToExcel(room, sortedPlayers) {
    const rows = [
      ['BÁO CÁO KẾT QUẢ ĐẤU TRƯỜNG GAME TRÍ TUỆ - TINHOCHUB ARENA'],
      ['Tên trận đấu:', room.title],
      ['Chế độ game:', this.getModeTitle(room.gameMode)],
      ['Mã PIN:', room.pin],
      ['Ngày thi đấu:', new Date(room.createdAt).toLocaleString('vi-VN')],
      ['Tổng số câu hỏi:', room.totalQuestions],
      ['Tổng số học sinh:', sortedPlayers.length],
      [],
      ['Hạng', 'Họ và Tên Học Sinh', 'Linh Thú Blook', 'Số Câu Đúng', 'Tổng Số Câu', 'Độ Chính Xác (%)', 'Điểm Hệ Số 10', 'Tổng Vàng / Điểm Game']
    ];

    sortedPlayers.forEach((p, idx) => {
      const blook = this.BLOOKS.find(b => b.id === p.blookId) || this.BLOOKS[0];
      const cCount = p.correctCount || 0;
      const pct = Math.round((cCount / room.totalQuestions) * 100);
      const score10 = ((cCount / room.totalQuestions) * 10).toFixed(2);
      const val = this.isGoldMode(room.gameMode) ? (p.metadata?.gold ?? p.gold ?? 0) : (p.score || 0);

      rows.push([
        idx + 1,
        p.name,
        blook.name,
        cCount,
        room.totalQuestions,
        `${pct}%`,
        score10,
        val
      ]);
    });

    const csvContent = '\uFEFF' + rows.map(csvLine).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Bao_Cao_Dau_Truong_${room.pin}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  },
};
