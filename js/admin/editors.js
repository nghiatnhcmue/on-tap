/**
 * js/admin/editors.js — phần `AdminEditors` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261203_336';
import { Auth } from '../auth.js?v=20261203_336';
import { escapeHtml } from '../utils.js?v=20261203_336';
import { alertDialog } from '../ui/dialog.js?v=20261203_336';

export const AdminEditors = {
  renderVideoRowsHtml(manifestVideos, uploadedRecord) {
    const q = (this.videoSearchQuery || '').toLowerCase().trim();
    const filtered = manifestVideos.filter(v => {
      if (this.videoGradeFilter !== 'all' && v.grade !== this.videoGradeFilter) return false;
      if (q) {
        const text = `${v.grade} ${v.video} ${v.lesson} ${v.topic}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      return `
        <tr>
          <td colspan="8" class="py-6 text-center text-slate-400 text-xs">
            Không tìm thấy video bài giảng nào khớp với điều kiện tìm kiếm.
          </td>
        </tr>
      `;
    }

    const baseUrl = Storage.getVideoBaseUrl();

    return filtered.map((v, idx) => {
      const vLower = v.video.toLowerCase();
      const localFile = this.selectedLocalFiles.get(vLower);
      const isUploaded = !!uploadedRecord[v.video] || this.remoteVideoFiles.has(vLower);
      const isCurrentUploading = this.isUploading && this.currentUploadingName === v.video;

      let statusBadge = '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-400">⚪ Chưa chọn file</span>';
      if (isUploaded) {
        statusBadge = '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">🟢 Đã tải lên Archive</span>';
      } else if (isCurrentUploading) {
        statusBadge = '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 animate-pulse">🔵 Đang tải lên...</span>';
      } else if (localFile) {
        const sizeMb = (localFile.size / (1024 * 1024)).toFixed(1);
        statusBadge = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">🟡 Sẵn sàng (${sizeMb} MB)</span>`;
      }

      const directUrl = escapeHtml(`${baseUrl}${encodeURIComponent(v.video)}`);

      return `
        <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition">
          <td class="py-2.5 px-3 font-mono text-slate-400 text-[11px]">${idx + 1}</td>
          <td class="py-2.5 px-3">
            <span class="px-2 py-0.5 rounded font-black text-[10px] ${v.grade === '12' ? 'bg-rose-100 text-rose-700' : v.grade === '11' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}">
              K${v.grade}
            </span>
          </td>
          <td class="py-2.5 px-3">
            <span class="font-bold text-slate-800 dark:text-white block truncate max-w-[220px]" title="${escapeHtml(v.lesson)}">
              ${escapeHtml(v.lesson)}
            </span>
            <span class="text-[10px] text-slate-400 block truncate max-w-[220px]" title="${escapeHtml(v.topic)}">
              ${escapeHtml(v.topic)}
            </span>
          </td>
          <td class="py-2.5 px-3 font-mono text-xs text-blue-600 dark:text-blue-400 font-bold">
            ${escapeHtml(v.video)}
          </td>
          <td class="py-2.5 px-3">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
              <i class="fa-solid fa-stopwatch text-[9px]"></i> ${v.checkpoints.length} mốc
            </span>
          </td>
          <td class="py-2.5 px-3 text-[11px] text-slate-500 font-mono">
            ${localFile ? `${(localFile.size / (1024 * 1024)).toFixed(1)} MB` : '-'}
          </td>
          <td class="py-2.5 px-3" id="status-cell-${vLower.replace(/[^a-z0-9]/g, '_')}">
            ${statusBadge}
          </td>
          <td class="py-2.5 px-3 text-right">
            <div class="flex items-center justify-end gap-1.5">
              ${localFile && !isUploaded ? `
                <button type="button" data-single-upload-video="${escapeHtml(v.video)}" class="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] transition shadow-sm">
                  <i class="fa-solid fa-arrow-up-from-bracket mr-1"></i> Tải
                </button>
              ` : ''}
              ${isUploaded ? `
                <a href="${directUrl}" target="_blank" class="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold transition flex items-center gap-1" title="Mở video trong kho">
                  <i class="fa-solid fa-external-link"></i> Link
                </a>
              ` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  },

  
  // --- HELPER: MỞ MODAL SỬA HOẶC THÊM TÀI KHOẢN ---
  openUserEditorModal(user = null) {
    const modal = document.getElementById('modal-admin-user-editor');
    if (!modal) return;

    const titleEl = document.getElementById('admin-user-editor-title');
    const origIdEl = document.getElementById('admin-user-edit-orig-id');
    const nameEl = document.getElementById('admin-user-edit-name');
    const emailEl = document.getElementById('admin-user-edit-email');
    const roleEl = document.getElementById('admin-user-edit-role');

    const curSchool = user ? (user.school || '') : '';
    const curGrade = user ? (user.grade || '12') : '12';
    const curClass = user ? (user.className || '') : '';

    if (user) {
      if (titleEl) titleEl.textContent = `Chỉnh Sửa Tài Khoản: ${user.fullName || user.email}`;
      if (origIdEl) origIdEl.value = user.email || user.username || user.uid || '';
      if (nameEl) nameEl.value = user.fullName || '';
      if (emailEl) {
        emailEl.value = user.email || user.username || '';
        emailEl.placeholder = 'an.nguyen@emasi.edu.vn';
      }
      if (roleEl) roleEl.value = user.role || 'student';
    } else {
      if (titleEl) titleEl.textContent = 'Thêm Tài Khoản Mới';
      if (origIdEl) origIdEl.value = '';
      if (nameEl) nameEl.value = '';
      if (emailEl) emailEl.value = '';
      if (roleEl) roleEl.value = 'student';
    }

    // Thiết lập dropdown chọn Trường - Khối - Lớp chuẩn hóa
    if (Auth && typeof Auth.setupSchoolClassSync === 'function') {
      Auth.setupSchoolClassSync({
        schoolSelectId: 'admin-user-edit-school',
        customSchoolInputId: 'admin-user-edit-school-custom',
        gradeSelectId: 'admin-user-edit-grade',
        classSelectId: 'admin-user-edit-class',
        customClassInputId: 'admin-user-edit-class-custom',
        initialSchool: curSchool,
        initialGrade: curGrade,
        initialClass: curClass
      });
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
  },

  // --- HELPER: MỞ MODAL SỬA KẾT QUẢ BÀI THI ---
  openResultEditorModal(resultId) {
    const modal = document.getElementById('modal-admin-result-editor');
    if (!modal) return;

    const history = Storage.getExamHistory();
    const item = history.find(h => String(h.id) === String(resultId));
    if (!item) {
      alertDialog('Không tìm thấy kết quả bài thi này!');
      return;
    }

    const idEl = document.getElementById('admin-result-edit-id');
    const metaTitleEl = document.getElementById('admin-result-meta-title');
    const metaSubEl = document.getElementById('admin-result-meta-sub');
    const nameEl = document.getElementById('admin-result-edit-name');
    const classEl = document.getElementById('admin-result-edit-class');
    const schoolEl = document.getElementById('admin-result-edit-school');
    const gradeEl = document.getElementById('admin-result-edit-grade');
    const scoreEl = document.getElementById('admin-result-edit-score');
    const correctEl = document.getElementById('admin-result-edit-correct');
    const totalEl = document.getElementById('admin-result-edit-total');
    const violEl = document.getElementById('admin-result-edit-violations');
    const disqEl = document.getElementById('admin-result-edit-disqualified');
    const noteEl = document.getElementById('admin-result-edit-note');

    if (idEl) idEl.value = item.id;
    if (metaTitleEl) metaTitleEl.textContent = item.title || 'Đề thi';
    if (metaSubEl) {
      const dateStr = item.date ? new Date(item.date).toLocaleString('vi-VN') : '-';
      metaSubEl.textContent = `Nộp lúc: ${dateStr} • Mã đề: ${item.examCode || '101'} • Phòng: ${item.roomId || 'Tự do'}`;
    }
    if (nameEl) nameEl.value = item.studentName || '';
    if (scoreEl) scoreEl.value = Number(item.score) || 0;
    if (correctEl) correctEl.value = item.correctCount || 0;
    if (totalEl) totalEl.value = item.totalQuestions || 28;
    if (violEl) violEl.value = item.violationCount || 0;
    if (disqEl) disqEl.checked = !!item.isDisqualified;
    if (noteEl) noteEl.value = item.teacherNote || '';

    modal.classList.remove('hidden');
    const curSchool = item.studentSchool || '';
    const curGrade = item.grade || '12';
    const curClass = item.studentClass || '';

    // Thiết lập dropdown chọn Trường - Khối - Lớp chuẩn hóa cho kết quả bài thi
    if (Auth && typeof Auth.setupSchoolClassSync === 'function') {
      Auth.setupSchoolClassSync({
        schoolSelectId: 'admin-result-edit-school',
        customSchoolInputId: 'admin-result-edit-school-custom',
        gradeSelectId: 'admin-result-edit-grade',
        classSelectId: 'admin-result-edit-class',
        customClassInputId: 'admin-result-edit-class-custom',
        initialSchool: curSchool,
        initialGrade: curGrade,
        initialClass: curClass
      });
    }

    modal.classList.remove('hidden');
    modal.classList.add('flex');
  },

  // --- HELPER: XUẤT DANH SÁCH TÀI KHOẢN CSV (BOM UTF-8) ---
  exportUsersToCsv(users) {
    if (!users || users.length === 0) {
      alertDialog('Không có tài khoản nào để xuất!');
      return;
    }
    let csv = '\uFEFF';
    csv += 'STT,Họ và tên,Tài khoản / Email,Vai trò,Khối,Lớp,Trường học,UID\n';
    users.forEach((u, i) => {
      const row = [
        i + 1,
        `"${(u.fullName || '').replace(/"/g, '""')}"`,
        `"${(u.email || u.username || '').replace(/"/g, '""')}"`,
        u.role || 'student',
        u.grade || '12',
        `"${(u.className || '').replace(/"/g, '""')}"`,
        `"${(u.school || '').replace(/"/g, '""')}"`,
        `"${(u.uid || '').replace(/"/g, '""')}"`
      ];
      csv += row.join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Danh_Sach_Tai_Khoan_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },

  // --- HELPER: XUẤT KẾT QUẢ THI CSV (BOM UTF-8) ---
  exportResultsToCsv(results) {
    if (!results || results.length === 0) {
      alertDialog('Không có kết quả bài thi nào để xuất!');
      return;
    }
    let csv = '\uFEFF';
    csv += 'STT,Thí sinh,Lớp,Khối,Trường học,Đề thi,Mã đề,Phòng thi,Điểm số,Số câu đúng,Tổng câu,Số lần vi phạm,Đình chỉ,Thời gian làm bài,Thời điểm nộp\n';
    results.forEach((item, i) => {
      const dateStr = item.date ? new Date(item.date).toLocaleString('vi-VN') : '-';
      const mins = Math.floor((item.timeSpentSeconds || 0) / 60);
      const secs = (item.timeSpentSeconds || 0) % 60;
      const row = [
        i + 1,
        `"${(item.studentName || '').replace(/"/g, '""')}"`,
        `"${(item.studentClass || '').replace(/"/g, '""')}"`,
        item.grade || '12',
        `"${(item.studentSchool || '').replace(/"/g, '""')}"`,
        `"${(item.title || '').replace(/"/g, '""')}"`,
        `"${(item.examCode || '101').replace(/"/g, '""')}"`,
        `"${(item.roomId || 'Tự do').replace(/"/g, '""')}"`,
        Number(item.score) || 0,
        item.correctCount || 0,
        item.totalQuestions || 28,
        item.violationCount || 0,
        item.isDisqualified ? 'Có' : 'Không',
        `"${mins}p ${secs}s"`,
        `"${dateStr}"`
      ];
      csv += row.join(',') + '\n';
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Ket_Qua_Bai_Thi_Admin_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
};
