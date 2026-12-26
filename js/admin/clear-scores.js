/**
 * js/admin/clear-scores.js — Xóa toàn bộ điểm thi của mọi lớp (chỉ Admin), luôn tải tệp sao lưu về trước.
 */
import { Storage } from '../storage.js?v=20261226_348';
import { CloudSync } from '../cloud-sync.js?v=20261226_348';
import { alertDialog, promptDialog } from '../ui/dialog.js?v=20261226_348';
import { localDay } from '../utils.js?v=20261226_348';

const CONFIRM_WORD = 'XOA';

export function downloadBackup() {
  const url = URL.createObjectURL(new Blob([Storage.exportBackup()], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `TinHocHub_Backup_${localDay()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Hỏi xác nhận rồi xóa. `resetQuestions`: đặt lại cả ngân hàng câu hỏi dùng chung.
 * Trả về true nếu có dữ liệu đã thay đổi.
 */
export async function clearAllScores({ resetQuestions = false } = {}) {
  // Tệp sao lưu chỉ có ích khi máy này đã có đủ dữ liệu trên Cloud
  if (!await CloudSync.syncHistory() || (resetQuestions && !await CloudSync.syncCustomQuestions())) {
    await alertDialog('Chưa kết nối được với Cloud nên chưa xóa gì. Thầy/Cô kiểm tra mạng, đăng nhập lại rồi thử lại nhé.');
    return false;
  }
  // Chỉ xóa các bài có trong tệp sao lưu; bài nộp trong lúc đang xác nhận được giữ lại
  const saved = new Set(Storage.getExamHistory().map(item => CloudSync.getResultUniqueKey(item)));
  if (!saved.size && !resetQuestions) {
    await alertDialog('Chưa có bài thi nào để xóa.');
    return false;
  }
  downloadBackup();

  const what = `${saved.size} bài thi của TẤT CẢ các lớp${resetQuestions ? ' và mọi câu hỏi Thầy/Cô đã thêm, sửa' : ''}`;
  const typed = await promptDialog(
    `Sắp xóa ${what}, trên cả Cloud và mọi máy.\n\n` +
    'Tệp sao lưu vừa được tải về máy. Hãy giữ tệp này: đó là cách duy nhất để phục hồi.\n' +
    'Phòng thi còn mở thì học sinh sẽ làm lại được.\n\n' +
    `Gõ ${CONFIRM_WORD} để xác nhận:`,
    '', { okText: 'Xóa' }
  );
  if (String(typed ?? '').trim().toUpperCase() !== CONFIRM_WORD) {
    if (typed !== null) await alertDialog(`Chưa xóa gì, vì chữ xác nhận không phải ${CONFIRM_WORD}.`);
    return false;
  }

  const res = await Storage.deleteExamResultsBulk(item => saved.has(CloudSync.getResultUniqueKey(item)));
  if (resetQuestions && res.success) {
    Storage.resetQuestionsToDefault();
    await alertDialog(`${res.message}\nNgân hàng câu hỏi đã trở về ban đầu.`);
  } else {
    await alertDialog(resetQuestions ? `${res.message}\nNgân hàng câu hỏi chưa thay đổi.` : res.message);
  }
  return res.count > 0 || res.success;
}
