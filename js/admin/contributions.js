/**
 * js/admin/contributions.js — phần `AdminContributions` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261130_322';
import { Auth } from '../auth.js?v=20261130_322';
import { escapeHtml } from '../utils.js?v=20261130_322';
import { CloudSync } from '../cloud-sync.js?v=20261130_322';
import { alertDialog, promptDialog } from '../ui/dialog.js?v=20261130_322';

export const AdminContributions = {
  showContributionPreviewModal(pkg) {
    let modal = document.getElementById('modal-admin-preview-contrib');
    if (modal) modal.remove();

    const questions = pkg.questions || [];
    const mcqCount = questions.filter(q => q.type === 'MCQ').length;
    const dsCount = questions.filter(q => q.type === 'DS').length;
    const tlnCount = questions.filter(q => q.type === 'TLN').length;

    modal = document.createElement('div');
    modal.id = 'modal-admin-preview-contrib';
    modal.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm animate-fade-in';
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
        <div class="p-5 sm:p-6 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between gap-4 bg-slate-50 dark:bg-slate-900/50">
          <div>
            <div class="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold uppercase mb-1">
              <i class="fa-solid fa-file-excel"></i> Chi Tiết Gói Đóng Góp
            </div>
            <h3 class="text-base sm:text-lg font-black text-slate-800 dark:text-white">
              ${escapeHtml(pkg.packageTitle || 'Gói câu hỏi')}
            </h3>
            <p class="text-xs text-slate-400 mt-0.5">
              Người gửi: <b>${escapeHtml(pkg.teacherName || pkg.teacherEmail)}</b> (${escapeHtml(pkg.teacherSchool || 'Chưa rõ trường')}) • 
              Tổng số: <b>${questions.length}</b> câu (${mcqCount} MCQ • ${dsCount} Đúng/Sai • ${tlnCount} Trả lời ngắn)
            </p>
          </div>
          <button id="btn-close-admin-preview" class="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-300 transition">
            <i class="fa-solid fa-xmark text-sm"></i>
          </button>
        </div>

        <div class="p-5 sm:p-6 overflow-y-auto space-y-4 max-h-[60vh]">
          ${questions.map((q, idx) => `
            <div class="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 space-y-2">
              <div class="flex items-center justify-between text-xs">
                <span class="font-bold text-slate-700 dark:text-slate-300">
                  Câu ${idx + 1}: <span class="px-2 py-0.5 rounded text-[10px] bg-indigo-100 text-indigo-700 font-bold">${escapeHtml(q.type || 'MCQ')}</span>
                  ${q.level ? `<span class="px-2 py-0.5 rounded text-[10px] bg-amber-100 text-amber-700 font-bold">Mức ${escapeHtml(q.level)}</span>` : ''}
                </span>
                <span class="text-[11px] text-slate-400">
                  ${escapeHtml(q.subject || 'Tin học')} • Khối ${escapeHtml(q.grade || '12')} • ${escapeHtml(q.topic || '')}
                </span>
              </div>
              <p class="text-xs sm:text-sm font-semibold text-slate-800 dark:text-white leading-relaxed">
                ${escapeHtml(q.question)}
              </p>
              ${q.options && q.options.length ? `
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                  ${q.options.map((opt, oIdx) => {
                    const isCorrect = (oIdx === q.answer) || (String(opt).startsWith(String(q.answer)));
                    return `
                      <div class="p-2 rounded-xl border ${isCorrect ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 text-emerald-800 dark:text-emerald-300 font-bold' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'}">
                        ${String.fromCharCode(65 + oIdx)}. ${escapeHtml(opt)} ${isCorrect ? '✅' : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : ''}
              ${q.type === 'TLN' ? `
                <div class="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-300">
                  <b>Đáp án ngắn:</b> ${escapeHtml(q.correctShortAnswer || q.answer || '')}
                </div>
              ` : ''}
              ${q.explanation ? `
                <div class="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80 p-2 rounded-xl">
                  💡 <b>Giải thích:</b> ${escapeHtml(q.explanation)}
                </div>
              ` : ''}
            </div>
          `).join('')}
        </div>

        <div class="p-4 sm:p-5 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900/50">
          <button id="btn-close-admin-preview-bottom" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 transition">
            Đóng
          </button>
          ${pkg.status === 'pending' ? `
            <div class="flex items-center gap-2">
              <button id="btn-modal-reject-contrib" class="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-xs font-bold transition">
                <i class="fa-solid fa-xmark mr-1"></i> Từ chối
              </button>
              <button id="btn-modal-approve-contrib" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-sm">
                <i class="fa-solid fa-check mr-1"></i> Phê Duyệt Toàn Bộ Câu Hỏi Này
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    modal.querySelector('#btn-close-admin-preview')?.addEventListener('click', closeModal);
    modal.querySelector('#btn-close-admin-preview-bottom')?.addEventListener('click', closeModal);

    modal.querySelector('#btn-modal-approve-contrib')?.addEventListener('click', () => {
      closeModal();
      const user = Auth.getCurrentUser();
      const res = Storage.approveContribution(pkg.id, user?.fullName || 'Admin');
      if (res.success) {
        CloudSync.pushTeacherContributionsToCloud();
        CloudSync.pushQuestionsToCloud();
        alertDialog(res.message);
        this.render();
      } else {
        alertDialog('Lỗi: ' + res.message);
      }
    });

    modal.querySelector('#btn-modal-reject-contrib')?.addEventListener('click', async () => {
      const reason = await promptDialog('Nhập lý do từ chối gói câu hỏi này:');
      if (reason && reason.trim()) {
        closeModal();
        const user = Auth.getCurrentUser();
        const res = Storage.rejectContribution(pkg.id, reason.trim(), user?.fullName || 'Admin');
        if (res.success) {
          CloudSync.pushTeacherContributionsToCloud();
          alertDialog(res.message);
          this.render();
        } else {
          alertDialog('Lỗi: ' + res.message);
        }
      }
    });
  },
};
