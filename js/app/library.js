/**
 * js/app/library.js — nhóm phương thức `AppLibrary` của class App (mixin vào App.prototype tại js/app.js).
 */
import { Storage } from '../storage.js?v=20261126_315';
import { Practice } from '../practice.js?v=20261126_315';
import { Exam } from '../exam.js?v=20261126_315';
import { Search } from '../search.js?v=20261126_315';
import { PrintManager } from '../print.js?v=20261126_315';
import { Auth } from '../auth.js?v=20261126_315';
import { escapeHtml, shuffle } from '../utils.js?v=20261126_315';
import { Gradebook } from '../gradebook.js?v=20261126_315';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261126_315';

export const AppLibrary = {
  async initSearchView() {
    // Nạp tất cả câu hỏi của 3 khối nếu chưa nạp
    this.showGlobalLoading(true);
    for (const g of ['10', '11', '12']) {
      if (!this.gradeCache[g]) {
        await this.loadGradeData(g);
      }
    }
    this.showGlobalLoading(false);

    const allQ = [
      ...(this.gradeCache['10'] || []),
      ...(this.gradeCache['11'] || []),
      ...(this.gradeCache['12'] || [])
    ];

    const container = document.getElementById('search-results-area');
    Search.init(container, allQ);
    Search.render();
  },

  // --- BOOKMARKS VIEW ---
  renderBookmarks() {
    const bookmarks = Storage.getBookmarks();
    const container = document.getElementById('bookmarks-list-area');
    if (!container) return;

    if (bookmarks.length === 0) {
      container.innerHTML = `
        <div class="text-center py-16 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-8">
          <i class="fa-regular fa-bookmark text-4xl text-slate-300 dark:text-slate-600 mb-3"></i>
          <h3 class="text-base font-bold text-slate-700 dark:text-slate-300">Chưa có câu hỏi nào được lưu</h3>
          <p class="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            Trong quá trình ôn tập hoặc thi thử, bấm vào biểu tượng Bookmark trên câu hỏi để lưu vào đây xem lại.
          </p>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="flex items-center justify-between mb-6">
        <h3 class="text-base font-bold text-slate-800 dark:text-white">
          Danh sách câu hỏi đã lưu (${bookmarks.length} câu)
        </h3>
        <button id="btn-practice-bookmarks" class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm">
          <i class="fa-solid fa-play"></i> Luyện tập ngay các câu này
        </button>
      </div>

      <div class="space-y-4">
        ${bookmarks.map((q, idx) => `
          <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-5">
            <div class="flex items-center justify-between gap-3 mb-2">
              <div class="flex items-center gap-2">
                <span class="w-6 h-6 rounded-md bg-amber-100 text-amber-700 text-xs font-bold flex items-center justify-center">
                  ${idx + 1}
                </span>
                <span class="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-medium">
                  Khối ${escapeHtml(q.grade)}
                </span>
                <span class="text-xs text-slate-400">${escapeHtml(q.lesson || '')}</span>
              </div>

              <button data-remove-bm="${escapeHtml(q.id)}" class="text-xs text-rose-500 hover:text-rose-700 font-bold p-1">
                <i class="fa-solid fa-trash-can mr-1"></i>Xóa
              </button>
            </div>

            <h4 class="text-sm font-bold text-slate-800 dark:text-white mb-3">
              ${escapeHtml(q.question)}
            </h4>

            ${['1', '2', '3', '4'].includes(q.level) && q.options ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                ${q.options.map((opt, oIdx) => {
                  const letter = ['A', 'B', 'C', 'D'][oIdx];
                  const isCorrect = (letter === q.answer);
                  return `
                    <div class="p-2 rounded-lg border ${isCorrect ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 font-bold' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}">
                      ${letter}. ${escapeHtml(opt)}
                    </div>
                  `;
                }).join('')}
              </div>
            ` : (q.level === 'DS' && q.options ? `
              <div class="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                ${q.options.map((opt, oIdx) => {
                  const subL = ['a', 'b', 'c', 'd'][oIdx];
                  const ansVal = (q.answer && q.answer.split(',')[oIdx]) || '';
                  return `
                    <div class="p-2 rounded-lg bg-slate-50 dark:bg-slate-750 flex items-center justify-between">
                      <span><strong>${subL})</strong> ${escapeHtml(opt)}</span>
                      <span class="px-2 py-0.5 rounded font-bold text-[11px] ${ansVal === 'Đ' ? 'bg-blue-100 text-blue-700' : 'bg-rose-100 text-rose-700'}">${ansVal === 'Đ' ? 'Đúng' : 'Sai'}</span>
                    </div>
                  `;
                }).join('')}
              </div>
            ` : `
              <div class="text-xs text-emerald-600 font-bold">Đáp án: ${escapeHtml(q.answer)}</div>
            `)}
          </div>
        `).join('')}
      </div>
    `;

    // Remove buttons
    container.querySelectorAll('[data-remove-bm]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-remove-bm');
        Storage.removeBookmark(id);
        this.renderBookmarks();
      });
    });

    // Practice bookmarks
    const practiceBmBtn = container.querySelector('#btn-practice-bookmarks');
    if (practiceBmBtn) {
      practiceBmBtn.addEventListener('click', async () => {
        await this.switchTab('practice');
        const practiceArea = document.getElementById('practice-question-area');
        Practice.init(practiceArea, bookmarks, this.manifest);
        Practice.setQuestions(bookmarks);
      });
    }
  },

  // --- HISTORY VIEW ---
  renderHistory() {
    const history = Auth.isStudent() ? Storage.getUserExamHistory(Auth.getCurrentUser()) : Storage.getExamHistory();
    const container = document.getElementById('history-list-area');
    if (!container) return;

    if (history.length === 0) {
      container.innerHTML = `
        <div class="text-center py-16 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-8">
          <i class="fa-regular fa-clock text-4xl text-slate-300 dark:text-slate-600 mb-3"></i>
          <h3 class="text-base font-bold text-slate-700 dark:text-slate-300">Chưa có lịch sử thi thử nào</h3>
          <p class="text-xs text-slate-400 mt-1">
            Sau khi hoàn thành bài thi thử, kết quả và phân tích chi tiết sẽ được lưu tự động tại đây.
          </p>
        </div>
      `;
      return;
    }

    const isStudentUser = Auth.isStudent();
    const isPrivilegedUser = Auth.isTeacher() || Auth.isAdmin();
    const validHistory = history.filter(h => !h.isDisqualified);
    const visibleScoresHistory = isStudentUser ? validHistory.filter(h => h.resultDisplayMode !== 'hidden') : validHistory;
    const validScores = visibleScoresHistory.map(h => Number(h.score) || 0);
    const maxScore = validScores.length > 0 ? Math.max(...validScores).toFixed(1) : '0.0';
    const avgScore = validScores.length > 0 ? (validScores.reduce((a, b) => a + b, 0) / validScores.length).toFixed(2) : '0.00';
    const latestScore = validScores[0] ?? 0;
    const prevScore = validScores.length > 1 ? validScores[1] : null;
    const scoreDiff = prevScore !== null ? Math.round((latestScore - prevScore) * 100) / 100 : 0;

    let trendBadge = 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-300 border-slate-300';
    let trendLabel = 'Mới bắt đầu 🔄';
    let trendMsg = 'Bạn đã hoàn thành bài thi đầu tiên. Hãy làm thêm các đề thi để hệ thống đo lường tiến trình nhé!';

    if (validHistory.length >= 2) {
      if (scoreDiff >= 0.5 || (latestScore >= Number(avgScore) + 0.3 && latestScore >= 6.0)) {
        trendBadge = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300';
        trendLabel = `Đang tiến bộ rất tốt 🚀 (+${scoreDiff > 0 ? scoreDiff : 0.5}đ)`;
        trendMsg = 'Xuất sắc! Điểm số bài thi gần nhất của bạn đã có bước nhảy vọt so với bài trước. Hãy tiếp tục giữ vững đà tiến bộ này!';
      } else if (Number(avgScore) >= 8.5 && latestScore >= 8.0) {
        trendBadge = 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-300';
        trendLabel = 'Phong độ Xuất sắc 🏆';
        trendMsg = 'Tuyệt vời! Bạn đang duy trì kết quả trên 8.5 điểm một cách liên tục và chắc chắn.';
      } else if (latestScore < 5.0 || Number(avgScore) < 5.0 || scoreDiff <= -1.0) {
        trendBadge = 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-300';
        trendLabel = `Cần nỗ lực cố gắng thêm ⚠️ ${scoreDiff < 0 ? `(${scoreDiff}đ)` : ''}`;
        trendMsg = 'Kết quả bài thi gần đây đang ở mức cần cố gắng. Hãy vào mục "Luyện Câu Hay Sai" và làm các đề 15 phút theo bài học để củng cố lại lý thuyết nhé!';
      } else if (Number(avgScore) >= 6.5) {
        trendBadge = 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-300';
        trendLabel = 'Khá & Ổn định ⚡';
        trendMsg = 'Bạn đang giữ phong độ khá ổn định. Cố gắng thêm một chút ở phần Đúng/Sai để nâng điểm lên mốc 8.5+!';
      } else {
        trendBadge = 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300';
        trendLabel = 'Trung bình 📊';
        trendMsg = 'Cần luyện tập đều đặn mỗi ngày để bứt phá lên nhóm khá giỏi.';
      }
    } else {
      if (latestScore >= 8.5) {
        trendBadge = 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-300';
        trendLabel = 'Khởi đầu Xuất sắc 🏆';
      } else if (latestScore < 5.0) {
        trendBadge = 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-300';
        trendLabel = 'Cần cố gắng ⚠️';
      }
    }

    // Lấy tối đa 8 bài gần nhất để vẽ mini chart
    const recentScores = [...validHistory].slice(0, 8).reverse();

    container.innerHTML = `
      <div class="space-y-6">
        <!-- Bảng Tổng Hợp Tiến Trình Cá Nhân Của Bạn -->
        <div class="bg-gradient-to-br from-slate-900 via-indigo-950 to-blue-950 text-white rounded-3xl p-6 sm:p-8 shadow-xl border border-indigo-800/60 space-y-6 relative overflow-hidden">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
            <div>
              <div class="flex items-center gap-2 flex-wrap mb-1">
                <span class="px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-white/20 text-white">
                  Học bạ cá nhân
                </span>
                <span class="px-2.5 py-0.5 rounded-lg text-[10px] font-black border ${trendBadge}">
                  ${trendLabel}
                </span>
              </div>
              <h3 class="text-xl font-black text-white">
                Tiến Trình & Năng Lực Học Tập Của Bạn
              </h3>
              <p class="text-xs text-blue-200 mt-1">
                ${escapeHtml(trendMsg)}
              </p>
            </div>

            ${Auth.isAdmin() ? `
              <button id="btn-clear-history" class="text-xs text-rose-300 hover:text-white font-bold px-3 py-1.5 bg-rose-950/50 hover:bg-rose-900/60 border border-rose-700/60 rounded-xl transition self-start sm:self-auto shrink-0 flex items-center gap-1.5" title="Quyền Quản trị viên: Xóa dữ liệu lịch sử thi">
                <i class="fa-solid fa-trash-can text-[11px]"></i> Xóa lịch sử (Admin)
              </button>
            ` : ''}
          </div>

          <!-- 4 KPI cá nhân -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div class="p-4 rounded-2xl bg-white/10 backdrop-blur-md border border-white/10 text-center">
              <span class="text-blue-200 block text-[11px] font-bold mb-1">Điểm Cao Nhất (Max)</span>
              <span class="text-2xl font-black text-amber-400 font-mono">${maxScore} đ</span>
              <span class="text-[10px] text-blue-300 block mt-0.5">Kỷ lục của bạn</span>
            </div>
            <div class="p-4 rounded-2xl bg-white/10 backdrop-blur-md border border-white/10 text-center">
              <span class="text-blue-200 block text-[11px] font-bold mb-1">Điểm Trung Bình</span>
              <span class="text-2xl font-black text-emerald-400 font-mono">${avgScore} đ</span>
              <span class="text-[10px] text-blue-300 block mt-0.5">Qua ${history.length} bài thi</span>
            </div>
            <div class="p-4 rounded-2xl bg-white/10 backdrop-blur-md border border-white/10 text-center">
              <span class="text-blue-200 block text-[11px] font-bold mb-1">Bài Thi Gần Nhất</span>
              <span class="text-2xl font-black text-white font-mono">${latestScore} đ</span>
              <span class="text-[10px] ${scoreDiff > 0 ? 'text-emerald-400 font-bold' : (scoreDiff < 0 ? 'text-rose-400 font-bold' : 'text-blue-300')} block mt-0.5">
                ${scoreDiff > 0 ? `Tăng +${scoreDiff}đ` : (scoreDiff < 0 ? `Giảm ${scoreDiff}đ` : 'Không đổi')}
              </span>
            </div>
            <div class="p-4 rounded-2xl bg-white/10 backdrop-blur-md border border-white/10 text-center">
              <span class="text-blue-200 block text-[11px] font-bold mb-1">Tổng Số Đề Đã Thi</span>
              <span class="text-2xl font-black text-indigo-300 font-mono">${history.length} đề</span>
              <span class="text-[10px] text-blue-300 block mt-0.5">Đã lưu kết quả</span>
            </div>
          </div>

          <!-- Mini Biểu Đồ Cột Tiến Trình Các Bài Thi Gần Nhất -->
          ${recentScores.length > 1 ? `
            <div class="pt-2">
              <span class="text-[11px] font-bold text-blue-200 block mb-2 flex items-center gap-1.5">
                <i class="fa-solid fa-chart-column text-emerald-400"></i> Xu hướng điểm qua các bài thi gần đây:
              </span>
              <div class="flex items-end gap-2.5 h-24 bg-black/25 p-3 rounded-2xl border border-white/10 overflow-x-auto">
                ${recentScores.map((h, i) => {
                  const s = Number(h.score) || 0;
                  const pct = Math.max(15, Math.round((s / 10) * 100));
                  let c = 'bg-blue-500';
                  if (s >= 8.5) c = 'bg-emerald-400';
                  else if (s < 5.0) c = 'bg-rose-400';
                  else if (s >= 6.5) c = 'bg-teal-400';
                  return `
                    <div class="flex-1 flex flex-col items-center justify-end h-full min-w-[28px] group relative">
                      <span class="text-[9px] font-bold text-blue-200 font-mono mb-0.5">${s}</span>
                      <div style="height: ${pct}%" class="w-full rounded-t-md ${c} shadow-sm group-hover:brightness-125 transition"></div>
                      <span class="text-[8px] text-blue-300 mt-1 font-mono">#${i+1}</span>
                      <div class="hidden group-hover:block absolute -top-8 bg-slate-900 text-white text-[10px] py-0.5 px-2 rounded whitespace-nowrap z-30 shadow-md">
                        ${escapeHtml(h.title)}: ${s}đ
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        </div>

        <!-- Danh Sách Toàn Bộ Lịch Sử Thi Thử -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
          <h3 class="text-sm font-bold text-slate-800 dark:text-white flex items-center justify-between">
            <span>Chi Tiết Từng Lần Thi Thử (${history.length} bài)</span>
            <span class="text-xs text-slate-400 font-normal">Bấm "Xem chi tiết" để đối chiếu đáp án</span>
          </h3>

          <div class="space-y-3">
            ${history.map(item => {
              const date = new Date(item.date).toLocaleString('vi-VN');
              const mins = Math.floor(item.timeSpentSeconds / 60);
              const secs = item.timeSpentSeconds % 60;
              const isItemHidden = !isPrivilegedUser && item.resultDisplayMode === 'hidden';
              const isItemScoreOnly = !isPrivilegedUser && item.resultDisplayMode === 'score_only';

              return `
                <div class="bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-blue-400 dark:hover:border-blue-500 transition">
                  <div>
                    <span class="text-xs text-slate-400 block mb-1">${date} • Khối ${escapeHtml(item.grade)}</span>
                    <h4 class="text-sm font-bold text-slate-800 dark:text-white">
                      ${escapeHtml(item.title)}
                    </h4>
                    <div class="flex items-center gap-2.5 text-xs text-slate-500 mt-2 flex-wrap">
                      ${item.examCode ? `<span class="px-2 py-0.5 rounded font-mono font-bold text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">Mã đề: ${escapeHtml(item.examCode)}</span>` : ''}
                      ${item.roomId ? `<span class="px-2 py-0.5 rounded font-mono font-bold text-[10px] bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">Phòng: ${escapeHtml(item.roomId)}</span>` : ''}
                      <span><i class="fa-regular fa-clock mr-1"></i>${mins}p ${secs}s</span>
                      ${isItemHidden ? `
                        <span><i class="fa-solid fa-lock text-purple-500 mr-1"></i>Điểm số bảo mật theo quy định</span>
                      ` : `
                        <span><i class="fa-solid fa-check mr-1 text-emerald-500"></i>${item.correctCount}/${item.totalQuestions} câu đúng</span>
                      `}
                      ${item.isDisqualified ? `
                        <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          <i class="fa-solid fa-ban mr-1"></i>Đình chỉ (${item.violationCount || 0} lần vi phạm)
                        </span>
                      ` : (item.violationCount > 0 ? `
                        <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                          <i class="fa-solid fa-triangle-exclamation mr-1"></i>${item.violationCount} lần cảnh báo
                        </span>
                      ` : '')}
                    </div>
                  </div>

                  <div class="flex items-center gap-4 self-end sm:self-center">
                    ${item.details && item.details.length > 0 ? `
                      <button data-review-history="${escapeHtml(item.id)}" class="px-3.5 py-2 ${isItemHidden ? 'bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/40 dark:hover:bg-purple-900/60 text-purple-600 dark:text-purple-400' : 'bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-400'} rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm">
                        ${isItemHidden ? `
                          <i class="fa-solid fa-receipt"></i> Xem biên nhận
                        ` : (isItemScoreOnly ? `
                          <i class="fa-solid fa-chart-simple"></i> Xem điểm số
                        ` : `
                          <i class="fa-solid fa-eye"></i> Xem bài làm
                        `)}
                      </button>
                    ` : ''}
                    <div class="text-right shrink-0">
                      ${isItemHidden ? `
                        <span class="text-xs font-bold font-mono px-2.5 py-1 rounded-lg bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 block"><i class="fa-solid fa-lock mr-1"></i>ĐÃ NỘP</span>
                        <span class="text-[10px] text-slate-400 block font-bold uppercase mt-1">Trạng thái</span>
                      ` : `
                        <span class="text-2xl font-black ${item.score >= 8 ? 'text-emerald-600 dark:text-emerald-400' : (item.score < 5 ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400')} font-mono">${item.score}</span>
                        <span class="text-[10px] text-slate-400 block font-bold uppercase">Điểm số</span>
                      `}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-review-history]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-review-history');
        const target = history.find(h => h.id === id);
        if (!target) return;
        const grade = target.grade || this.currentGrade;
        await this.loadGradeData(grade);
        let questions = [...(this.gradeCache[grade] || [])];
        if (grade === '11') {
          await this.loadGradeData('12');
          const ds12 = (this.gradeCache['12'] || []).filter(q => q.level === 'DS');
          questions = [...questions, ...ds12];
        }
        await this.switchTab('exam-room');
        const roomEl = document.getElementById('view-exam-room');
        Exam.init(roomEl, questions, this.manifest);
        Exam.viewSavedResult(target);
      });
    });

    const clearBtn = container.querySelector('#btn-clear-history');
    if (clearBtn) {
      clearBtn.addEventListener('click', async () => {
        if (!Auth.isAdmin() && !Auth.isTeacher()) {
          alertDialog('Học sinh không có quyền xóa lịch sử thi!');
          return;
        }
        if (await confirmDialog('Thầy/Cô có chắc chắn muốn xóa toàn bộ lịch sử thi thử không?')) {
          Storage.clearExamHistory();
          this.renderHistory();
        }
      });
    }
  },

  // --- PRINT EXAM SETUP VIEW ---
  renderPrintSetup() {
    const gradeSelect = document.getElementById('print-cfg-grade');
    if (gradeSelect) gradeSelect.value = this.currentGrade;

    const countSelect = document.getElementById('print-cfg-count');
    const durationInput = document.getElementById('print-cfg-duration');
    if (countSelect && durationInput) {
      countSelect.onchange = () => {
        if (countSelect.value === '28') durationInput.value = '50';
        else if (countSelect.value === '40') durationInput.value = '60';
        else if (countSelect.value === '30') durationInput.value = '45';
        else if (countSelect.value === '20') durationInput.value = '30';
        else if (countSelect.value === '50') durationInput.value = '90';
      };
    }

    const btnGeneratePrint = document.getElementById('btn-generate-print');
    if (btnGeneratePrint) {
      btnGeneratePrint.onclick = async () => {
        const grade = gradeSelect ? gradeSelect.value : this.currentGrade;
        const count = parseInt(document.getElementById('print-cfg-count')?.value || '30', 10);
        const title = document.getElementById('print-cfg-title')?.value || 'ĐỀ THI THỬ MÔN TIN HỌC';
        const school = document.getElementById('print-cfg-school')?.value || (Auth.currentUser?.school || 'TRƯỜNG THPT................................');
        const duration = document.getElementById('print-cfg-duration')?.value || '45';
        const includeKey = document.getElementById('print-cfg-include-key')?.checked ?? true;
        const shuffleQuestions = document.getElementById('print-cfg-shuffle-questions')?.checked ?? true;
        const shuffleOptions = document.getElementById('print-cfg-shuffle-options')?.checked ?? true;

        await this.loadGradeData(grade);
        const pool = this.gradeCache[grade] || [];
        const sample = shuffleQuestions
          ? shuffle(pool).slice(0, count)
          : [...pool].slice(0, count);

        PrintManager.generatePrintView({
          title,
          school,
          grade,
          duration,
          studentName: Auth.currentUser?.fullName || '',
          studentClass: Auth.currentUser?.className || '',
          questions: sample,
          includeAnswerKey: includeKey,
          shuffleOptions
        });
      };
    }
  },

  // --- QUẢN LÝ BẢNG ĐIỂM HỌC SINH & TIẾN TRÌNH (GRADEBOOK) ---
  renderGradebook() {
    const container = document.getElementById('gradebook-list-area');
    if (!container) return;
    Gradebook.init(container);
  },

  // --- MODAL XEM BIÊN BẢN VI PHẠM (AUDIT LOGS) ---
  openViolationAuditModal(item) {
    const modal = document.getElementById('modal-violation-audit');
    if (!modal) return;

    const subtitleEl = document.getElementById('audit-student-subtitle');
    const infoEl = document.getElementById('audit-student-info');
    const listEl = document.getElementById('audit-violations-list');

    if (subtitleEl) {
      subtitleEl.textContent = `Bài thi: ${item.title || 'Đề thi'} • Thời điểm nộp: ${new Date(item.date).toLocaleString('vi-VN')}`;
    }

    if (infoEl) {
      infoEl.innerHTML = `
        <div class="grid grid-cols-2 gap-2 text-slate-700 dark:text-slate-300">
          <div><span class="text-slate-400">Thí sinh:</span> <b>${escapeHtml(item.studentName || '')}</b></div>
          <div><span class="text-slate-400">Email:</span> <b>${escapeHtml(item.studentEmail || 'Chưa có')}</b></div>
          <div><span class="text-slate-400">Lớp:</span> <b>${escapeHtml(item.studentClass || '-')}</b></div>
          <div><span class="text-slate-400">Trường:</span> <b>${escapeHtml(item.studentSchool || '-')}</b></div>
          <div><span class="text-slate-400">Phòng thi:</span> <b class="font-mono text-blue-600">${escapeHtml(item.roomId || 'Tự do')}</b></div>
          <div><span class="text-slate-400">Điểm số:</span> <b class="text-base ${item.isDisqualified ? 'text-rose-600' : 'text-emerald-600'}">${item.score}/10</b></div>
        </div>
        <div class="pt-2 border-t border-slate-200 dark:border-slate-700 font-bold ${item.isDisqualified ? 'text-rose-600' : 'text-amber-600'}">
          Trạng thái: ${item.isDisqualified ? `⛔ BỊ ĐÌNH CHỈ THI (${escapeHtml(item.disqualifiedReason || 'Vi phạm quá số lần cho phép')})` : `⚠️ Hoàn thành với ${item.violationCount} lần cảnh báo`}
        </div>
      `;
    }

    if (listEl) {
      const logs = item.violationLogs || [];
      if (logs.length === 0) {
        listEl.innerHTML = `<p class="text-slate-400 italic text-center py-4">Không có nhật ký vi phạm nào.</p>`;
      } else {
        listEl.innerHTML = logs.map((log, i) => `
          <div class="p-3 bg-rose-50/80 dark:bg-rose-950/40 rounded-xl border border-rose-200 dark:border-rose-900/60 flex items-center justify-between text-xs font-mono">
            <span class="text-rose-700 dark:text-rose-300 font-bold">
              <i class="fa-solid fa-triangle-exclamation mr-1 text-rose-500"></i> Lần ${i + 1}: ${escapeHtml(log.reason)}
            </span>
            <span class="text-slate-500 dark:text-slate-400 font-semibold shrink-0 ml-2">
              ${escapeHtml(log.time)}
            </span>
          </div>
        `).join('');
      }
    }

    modal.classList.remove('hidden');

    modal.querySelectorAll('[data-close-modal="modal-violation-audit"]').forEach(btn => {
      btn.onclick = () => modal.classList.add('hidden');
    });
  },
};
