/**
 * js/admin/render.js — phần `AdminRender` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261126_311';
import { Auth } from '../auth.js?v=20261126_311';
import { escapeHtml } from '../utils.js?v=20261126_311';
import { CloudSync, DEFAULT_FIREBASE_DB_URL } from '../cloud-sync.js?v=20261126_311';

export const AdminRender = {
  render() {
    if (!this.container) return;

    // Kiểm tra quyền hạn nghiêm ngặt: Chỉ ADMIN
    if (!Auth.isAdmin()) {
      this.container.innerHTML = `
        <div class="text-center py-20 bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-8 shadow-sm">
          <div class="w-16 h-16 rounded-3xl bg-rose-100 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center text-3xl mx-auto mb-4">
            <i class="fa-solid fa-shield-halved"></i>
          </div>
          <h3 class="text-lg font-bold text-slate-800 dark:text-white mb-2">
            Khu Vực Quản Trị Hệ Thống (Admin Only)
          </h3>
          <p class="text-xs text-slate-500 max-w-md mx-auto mb-6 leading-relaxed">
            Giáo viên và Học sinh không được phép can thiệp vào cài đặt cốt lõi của hệ thống. Quyền Quản trị viên được phân quyền bảo mật trực tiếp từ máy chủ.
          </p>
          <button id="btn-admin-verify" class="px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-rose-500/20">
            <i class="fa-solid fa-user-shield mr-1.5"></i> Yêu cầu cấp quyền Quản trị viên
          </button>
        </div>
      `;

      this.container.querySelector('#btn-admin-verify')?.addEventListener('click', () => {
        document.getElementById('modal-upgrade-role')?.classList.remove('hidden');
      });
      return;
    }

    const accounts = Storage.getAccountsList();
    const adminConfig = Storage.getAdminConfig();
    const schoolsData = Storage.getSchoolsData();
    const subjectsList = Storage.getSubjectsList();
    const allAssignments = Storage.getAllTeacherAssignments();
    const teachersList = accounts.filter(a => a.role === 'teacher' || a.role === 'admin');
    const videoConfig = Storage.getVideoConfig();
    const history = Storage.getExamHistory();
    const examRooms = Storage.getExamRooms();
    const customQuestions12 = Storage.getCustomQuestions('12');
    const customQuestions11 = Storage.getCustomQuestions('11');
    const customQuestions10 = Storage.getCustomQuestions('10');
    const totalCustomQs = customQuestions12.length + customQuestions11.length + customQuestions10.length;
    const cloudStatus = CloudSync.getStatus();
    const manifestVideos = this.getManifestVideos();
    const allContributions = Storage.getAllTeacherContributions();
    const pendingContributions = allContributions.filter(c => c.status === 'pending');
    const allTeacherVideos = Storage.getAllTeacherVideos();
    const pendingTeacherVideos = allTeacherVideos.filter(v => v.status === 'pending');
    const totalPending = pendingContributions.length + pendingTeacherVideos.length;

    // Thống kê video đã ghép khớp và đã tải lên
    let matchedCount = 0;
    manifestVideos.forEach(v => {
      if (this.selectedLocalFiles.has(v.video.toLowerCase())) matchedCount++;
    });
    const uploadedRecord = videoConfig.uploadedVideos || {};
    let uploadedCount = 0;
    manifestVideos.forEach(v => {
      const isUp = !!uploadedRecord[v.video] || this.remoteArchiveFiles.has(v.video.toLowerCase());
      if (isUp) uploadedCount++;
    });

    this.container.innerHTML = `
      <div class="space-y-8 animate-fadeIn">
        
        <!-- Header Admin Panel -->
        <div class="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 sm:p-10 shadow-xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold uppercase tracking-wider mb-2">
              <i class="fa-solid fa-shield-halved"></i> Trung Tâm Quản Trị Hệ Thống
            </div>
            <h2 class="text-2xl sm:text-3xl font-black tracking-tight">
              Bảng Điều Khiển Quản Trị Viên (Admin)
            </h2>
            <p class="text-xs sm:text-sm text-slate-400 mt-1">
              Toàn quyền cấu hình máy chủ, đồng bộ đám mây, tải lên video Archive.org, giám sát thi và bảo trì dữ liệu.
            </p>
          </div>

          <div class="flex items-center gap-2 px-4 py-2 rounded-2xl bg-white/10 backdrop-blur-md border border-white/10 text-xs font-bold text-amber-300">
            <i class="fa-solid fa-user-shield"></i>
            <span>Đang đăng nhập: ${escapeHtml(Auth.currentUser?.fullName || (typeof Auth.getCurrentUser === 'function' ? Auth.getCurrentUser()?.fullName : null) || 'Admin')}</span>
          </div>
        </div>

        <!-- KPI Thống Kê Nhanh -->
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-4">
          <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <span class="text-slate-400 text-xs font-medium block">Đóng góp chờ duyệt</span>
            <span class="text-2xl font-black ${totalPending > 0 ? 'text-rose-600 animate-pulse' : 'text-slate-800 dark:text-white'} mt-1 block">
              ${totalPending} <span class="text-xs font-normal text-slate-400">(${pendingContributions.length} câu hỏi • ${pendingTeacherVideos.length} video)</span>
            </span>
          </div>
          <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <span class="text-slate-400 text-xs font-medium block">Tài khoản đã lưu</span>
            <span class="text-2xl font-black text-slate-800 dark:text-white mt-1 block">${accounts.length}</span>
          </div>
          <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <span class="text-slate-400 text-xs font-medium block">Phòng thi / Giao đề</span>
            <span class="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block">${examRooms.length}</span>
          </div>
          <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <span class="text-slate-400 text-xs font-medium block">Bài thi hoàn thành</span>
            <span class="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1 block">${history.length}</span>
          </div>
          <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <span class="text-slate-400 text-xs font-medium block">Video bài giảng</span>
            <span class="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 block">${uploadedCount}/${manifestVideos.length}</span>
          </div>
          <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <span class="text-slate-400 text-xs font-medium block">Trạng thái máy chủ</span>
            <span class="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              Cloudflare Pages OK
            </span>
          </div>
        </div>

        <!-- 1A. DANH SÁCH YÊU CẦU CẤP QUYỀN GIÁO VIÊN / ADMIN CHỜ DUYỆT -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
          <div class="flex items-center justify-between border-b border-slate-100 dark:border-slate-700 pb-4">
            <div>
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 text-xs font-bold uppercase tracking-wider mb-1">
                <i class="fa-solid fa-user-shield"></i> Phê Duyệt Phân Quyền Máy Chủ
              </div>
              <h3 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-clipboard-check text-indigo-600"></i> Danh Sách Yêu Cầu Cấp Quyền Đang Chờ Duyệt (${this.roleRequests ? this.roleRequests.length : 0})
              </h3>
            </div>
            <button type="button" id="btn-admin-refresh-role-requests" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition flex items-center gap-1.5">
              <i class="fa-solid fa-rotate-right"></i> Làm mới yêu cầu
            </button>
          </div>

          ${(!this.roleRequests || this.roleRequests.length === 0) ? `
            <div class="py-6 text-center text-slate-400 text-xs bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-100 dark:border-slate-700">
              <i class="fa-solid fa-circle-check text-emerald-500 text-base mb-1 block"></i>
              Hiện không có yêu cầu nâng cấp quyền nào đang chờ duyệt.
            </div>
          ` : `
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead>
                  <tr class="border-b border-slate-200 dark:border-slate-700 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th class="py-2.5 px-3">Thời gian</th>
                    <th class="py-2.5 px-3">Họ tên & Email</th>
                    <th class="py-2.5 px-3">Vai trò đề xuất</th>
                    <th class="py-2.5 px-3">Trường & Lý do</th>
                    <th class="py-2.5 px-3 text-right">Phê duyệt</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
                  ${this.roleRequests.map(req => `
                    <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition">
                      <td class="py-3 px-3 text-slate-500 font-mono text-[11px]">
                        ${req.requestedAt ? new Date(req.requestedAt).toLocaleString('vi-VN') : '-'}
                      </td>
                      <td class="py-3 px-3">
                        <div class="font-bold text-slate-800 dark:text-white">${escapeHtml(req.fullName || 'Người dùng')}</div>
                        <div class="text-[10px] text-slate-400 font-mono">${escapeHtml(req.email || req.uid || '')}</div>
                      </td>
                      <td class="py-3 px-3">
                        ${req.requestedRole === 'admin'
                          ? '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">Quản trị viên (Admin)</span>'
                          : '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">Giáo viên (Teacher)</span>'
                        }
                      </td>
                      <td class="py-3 px-3 max-w-[220px]">
                        ${req.school ? `<div class="font-semibold text-slate-700 dark:text-slate-300 text-[11px]">${escapeHtml(req.school)}</div>` : ''}
                        ${req.reason ? `<div class="text-[10px] text-slate-400 italic">${escapeHtml(req.reason)}</div>` : '<span class="text-[10px] text-slate-400 italic">Không có ghi chú</span>'}
                      </td>
                      <td class="py-3 px-3 text-right">
                        <div class="inline-flex items-center gap-1.5 justify-end">
                          <button type="button" data-admin-approve-role-req="${escapeHtml(req.uid)}" data-req-role="${escapeHtml(req.requestedRole)}" data-req-email="${escapeHtml(req.email || '')}" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition flex items-center gap-1 shadow-sm">
                            <i class="fa-solid fa-check"></i> Duyệt
                          </button>
                          <button type="button" data-admin-reject-role-req="${escapeHtml(req.uid)}" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold transition flex items-center gap-1">
                            <i class="fa-solid fa-xmark"></i> Từ chối
                          </button>
                        </div>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <!-- 1. QUẢN LÝ THÀNH VIÊN VÀ PHÂN QUYỀN -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700 pb-4">
            <div>
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 text-xs font-bold uppercase tracking-wider mb-1.5">
                <i class="fa-solid fa-users-gear"></i> Tài Khoản & Phân Quyền
              </div>
              <h3 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-users text-blue-600"></i> Quản Lý Tài Khoản Thành Viên & Phân Quyền Hệ Thống
              </h3>
              <p class="text-xs text-slate-400 mt-0.5">
                Admin có toàn quyền Thêm mới, Chỉnh sửa thông tin/mật khẩu, Xóa tài khoản hoặc phân vai trò (Học sinh, Giáo viên, Admin).
              </p>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <button id="btn-admin-add-user" type="button" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-blue-500/20">
                <i class="fa-solid fa-user-plus"></i> Thêm Tài Khoản Mới
              </button>
              <button id="btn-admin-export-users" type="button" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition flex items-center gap-1.5">
                <i class="fa-solid fa-file-excel text-emerald-600"></i> Xuất Danh Sách
              </button>
              <button id="btn-admin-refresh-users" type="button" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition flex items-center gap-1.5">
                <i class="fa-solid fa-rotate-right"></i> Làm mới
              </button>
            </div>
          </div>

          <!-- Thanh tìm kiếm & bộ lọc thành viên -->
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 text-xs">
            <div class="sm:col-span-6 relative">
              <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i>
              <input type="text" id="admin-search-users" value="${escapeHtml(this.userSearchQuery || '')}" placeholder="Tìm theo tên, email, tên tài khoản, lớp..." class="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
            <div class="sm:col-span-3">
              <select id="admin-filter-user-role" class="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                <option value="all" ${this.userRoleFilter === 'all' ? 'selected' : ''}>Tất cả vai trò</option>
                <option value="student" ${this.userRoleFilter === 'student' ? 'selected' : ''}>Chỉ Học sinh</option>
                <option value="teacher" ${this.userRoleFilter === 'teacher' ? 'selected' : ''}>Chỉ Giáo viên</option>
                <option value="admin" ${this.userRoleFilter === 'admin' ? 'selected' : ''}>Chỉ Admin</option>
              </select>
            </div>
            <div class="sm:col-span-3">
              <select id="admin-filter-user-school" class="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                <option value="all">Tất cả các trường</option>
                ${Object.keys(schoolsData).map(k => `
                  <option value="${escapeHtml(schoolsData[k].name)}" ${this.userSchoolFilter === schoolsData[k].name ? 'selected' : ''}>${escapeHtml(schoolsData[k].name)}</option>
                `).join('')}
              </select>
            </div>
          </div>

          <!-- Bảng danh sách thành viên -->
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs">
              <thead>
                <tr class="border-b border-slate-200 dark:border-slate-700 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <th class="py-3 px-3">Thành viên</th>
                  <th class="py-3 px-3">Tài khoản / Email</th>
                  <th class="py-3 px-3">Lớp & Khối</th>
                  <th class="py-3 px-3">Trường học</th>
                  <th class="py-3 px-3">Vai trò</th>
                  <th class="py-3 px-3 text-center">Đổi vai trò</th>
                  <th class="py-3 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
                ${(() => {
                  const uq = (this.userSearchQuery || '').toLowerCase().trim();
                  const filteredUsers = accounts.filter(u => {
                    if (this.userRoleFilter !== 'all' && u.role !== this.userRoleFilter) return false;
                    if (this.userSchoolFilter !== 'all' && (u.school || '') !== this.userSchoolFilter) return false;
                    if (uq) {
                      const text = `${u.fullName || ''} ${u.email || ''} ${u.username || ''} ${u.className || ''} ${u.school || ''}`.toLowerCase();
                      if (!text.includes(uq)) return false;
                    }
                    return true;
                  });

                  if (filteredUsers.length === 0) {
                    return `
                      <tr>
                        <td colspan="7" class="py-8 text-center text-slate-400">
                          <i class="fa-solid fa-user-slash text-2xl mb-2 text-slate-300 dark:text-slate-600 block"></i>
                          Không tìm thấy tài khoản nào phù hợp với bộ lọc hiện tại.
                        </td>
                      </tr>
                    `;
                  }

                  return filteredUsers.map(user => {
                    let badge = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">Học sinh</span>';
                    if (user.role === 'teacher') badge = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">Giáo viên</span>';
                    else if (user.role === 'admin') badge = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">Admin</span>';

                    const userKey = user.email || user.username || user.uid;
                    const initials = (user.fullName || 'User').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

                    return `
                      <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition">
                        <td class="py-3 px-3">
                          <div class="flex items-center gap-2.5">
                            <div class="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-500 to-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-sm">
                              ${initials}
                            </div>
                            <div>
                              <div class="font-bold text-slate-800 dark:text-white">${escapeHtml(user.fullName || 'Chưa đặt tên')}</div>
                              <div class="text-[10px] text-slate-400">UID: <span class="font-mono">${escapeHtml(user.uid || '-')}</span></div>
                            </div>
                          </div>
                        </td>
                        <td class="py-3 px-3 text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                          ${user.email ? escapeHtml(user.email) : (user.username ? `<span class="font-bold text-indigo-600 dark:text-indigo-400">${escapeHtml(user.username)}</span>` : '<span class="italic text-slate-400">Chưa có</span>')}
                        </td>
                        <td class="py-3 px-3">
                          <span class="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-bold">
                            Lớp ${escapeHtml(user.className || 'Tự do')}
                          </span>
                          <span class="text-[10px] text-slate-400 block mt-0.5 font-bold">Khối ${escapeHtml(user.grade || '12')}</span>
                        </td>
                        <td class="py-3 px-3 text-slate-600 dark:text-slate-300 max-w-[150px] truncate" title="${escapeHtml(user.school || '-')}">
                          ${escapeHtml(user.school || '-')}
                        </td>
                        <td class="py-3 px-3">${badge}</td>
                        <td class="py-3 px-3 text-center">
                          <select data-user-role-select="${escapeHtml(userKey)}" class="px-2 py-1 bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg text-xs font-bold text-slate-800 dark:text-white">
                            <option value="student" ${user.role === 'student' ? 'selected' : ''}>Học sinh</option>
                            <option value="teacher" ${user.role === 'teacher' ? 'selected' : ''}>Giáo viên</option>
                            <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Admin</option>
                          </select>
                        </td>
                        <td class="py-3 px-3 text-right">
                          <div class="inline-flex items-center gap-1.5 justify-end">
                            <button type="button" data-admin-edit-user="${escapeHtml(userKey)}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-300 transition" title="Chỉnh sửa thông tin & mật khẩu">
                              <i class="fa-solid fa-pen-to-square"></i> Sửa
                            </button>
                            <button type="button" data-admin-delete-user="${escapeHtml(userKey)}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300 transition" title="Xóa tài khoản vĩnh viễn">
                              <i class="fa-solid fa-trash-can"></i> Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('');
                })()}
              </tbody>
            </table>
          </div>
        </div>

        
        <!-- 1B. QUẢN LÝ CẤU TRÚC TRƯỜNG - LỚP, MÔN HỌC & PHÂN CÔNG GIẢNG DẠY GIÁO VIÊN -->
        <div id="admin-school-management-card" class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-8">
          
          <!-- Header Card -->
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700 pb-4">
            <div>
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 text-xs font-bold uppercase tracking-wider mb-1.5">
                <i class="fa-solid fa-sitemap"></i> Cấu Trúc Đào Tạo & Phân Quyền
              </div>
              <h3 class="text-base sm:text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-school text-indigo-600"></i> Quản Lý Trường - Lớp, Môn Học & Phân Công Giáo Viên
              </h3>
              <p class="text-xs text-slate-400 mt-0.5">
                Admin toàn quyền tạo trường học, thêm/xóa lớp theo từng khối, quản lý danh mục môn học và phân công giáo viên phụ trách các lớp cụ thể.
              </p>
            </div>
          </div>

          <!-- PHẦN 1: DANH MỤC TRƯỜNG HỌC & LỚP THEO KHỐI -->
          <div class="space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
              <div>
                <h4 class="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                  <i class="fa-solid fa-graduation-cap text-indigo-500"></i> 1. Danh Mục Trường Học & Lớp Theo Khối
                </h4>
                <p class="text-xs text-slate-400">
                  Thêm trường mới hoặc thêm/xóa các lớp của Khối 10, Khối 11, Khối 12.
                </p>
              </div>
              <button type="button" id="btn-admin-toggle-add-school" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm shadow-indigo-500/20 self-start sm:self-auto">
                <i class="fa-solid fa-plus"></i> Thêm Trường Mới
              </button>
            </div>

            <!-- Form Thêm Trường Mới (Ẩn mặc định) -->
            <form id="admin-form-add-school" class="hidden p-5 bg-indigo-50/50 dark:bg-indigo-950/30 rounded-2xl border border-indigo-200 dark:border-indigo-800 space-y-4 animate-fadeIn">
              <h5 class="text-xs font-black uppercase text-indigo-700 dark:text-indigo-300 tracking-wider flex items-center gap-1.5">
                <i class="fa-solid fa-plus-circle"></i> Khởi Tạo Trường Học Mới
              </h5>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Mã Trường (Key viết tắt) *</label>
                  <input type="text" id="admin-new-school-key" placeholder="VD: THPT-LeQuyDon" required class="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Tên Trường Đầy Đủ *</label>
                  <input type="text" id="admin-new-school-name" placeholder="VD: Trường THPT Lê Quý Đôn" required class="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div>
                  <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">Tên Gọi Khác / Aliases (cách nhau bởi dấu phẩy)</label>
                  <input type="text" id="admin-new-school-aliases" placeholder="VD: THPT Lê Quý Đôn, Lê Quý Đôn, LQD" class="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500" />
                </div>
              </div>
              <div class="flex items-center gap-2">
                <button type="submit" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition">
                  <i class="fa-solid fa-floppy-disk mr-1"></i> Lưu Trường Học
                </button>
                <button type="button" id="btn-admin-cancel-add-school" class="px-4 py-2 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition">
                  Hủy
                </button>
              </div>
            </form>

            <!-- Danh Sách Các Trường Học -->
            <div class="space-y-4">
              ${Object.entries(schoolsData).map(([sKey, sInfo]) => {
                const k10 = sInfo.classes?.['10'] || [];
                const k11 = sInfo.classes?.['11'] || [];
                const k12 = sInfo.classes?.['12'] || [];
                const totalClasses = k10.length + k11.length + k12.length;
                return `
                  <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-xs space-y-4">
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div>
                        <div class="flex items-center gap-2 flex-wrap">
                          <h5 class="text-sm font-bold text-slate-800 dark:text-white">
                            ${escapeHtml(sInfo.name || sKey)}
                          </h5>
                          <span class="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono text-[11px] font-bold">
                            Mã: ${escapeHtml(sKey)}
                          </span>
                          <span class="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[10px]">
                            ${totalClasses} lớp học
                          </span>
                        </div>
                        ${(sInfo.aliases && sInfo.aliases.length > 0) ? `
                          <p class="text-[11px] text-slate-400 mt-0.5">
                            Aliases: ${escapeHtml(sInfo.aliases.join(', '))}
                          </p>
                        ` : ''}
                      </div>
                      <button type="button" data-admin-del-school="${escapeHtml(sKey)}" class="px-2.5 py-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg text-xs font-bold transition self-start sm:self-auto" title="Xóa toàn bộ trường này">
                        <i class="fa-regular fa-trash-can mr-1"></i> Xóa Trường
                      </button>
                    </div>

                    <!-- 3 Khối Lớp của trường -->
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <!-- Khối 10 -->
                      <div class="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3.5 border border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div class="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                          <span class="flex items-center gap-1.5"><i class="fa-solid fa-cube text-emerald-500"></i> Khối 10 (${k10.length} lớp)</span>
                        </div>
                        <div class="flex flex-wrap gap-1.5 min-h-[32px]">
                          ${k10.length === 0 ? '<span class="text-[11px] text-slate-400 italic">Chưa có lớp</span>' : k10.map(cls => `
                            <span class="inline-flex items-center gap-1.5 px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-slate-800 dark:text-white shadow-2xs">
                              ${escapeHtml(cls)}
                              <button type="button" data-admin-del-class="${escapeHtml(sKey)}|10|${escapeHtml(cls)}" class="text-slate-400 hover:text-rose-500 text-[10px] font-bold" title="Xóa lớp này">&times;</button>
                            </span>
                          `).join('')}
                        </div>
                        <div class="flex items-center gap-1.5 pt-1.5">
                          <input type="text" id="admin-input-add-class-${escapeHtml(sKey)}-10" placeholder="Tên lớp (vd: 10A1)" class="w-full px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs uppercase font-bold text-slate-800 dark:text-white" />
                          <button type="button" data-admin-add-class="${escapeHtml(sKey)}|10" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition shrink-0">
                            + Thêm
                          </button>
                        </div>
                      </div>

                      <!-- Khối 11 -->
                      <div class="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3.5 border border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div class="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                          <span class="flex items-center gap-1.5"><i class="fa-solid fa-cube text-blue-500"></i> Khối 11 (${k11.length} lớp)</span>
                        </div>
                        <div class="flex flex-wrap gap-1.5 min-h-[32px]">
                          ${k11.length === 0 ? '<span class="text-[11px] text-slate-400 italic">Chưa có lớp</span>' : k11.map(cls => `
                            <span class="inline-flex items-center gap-1.5 px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-slate-800 dark:text-white shadow-2xs">
                              ${escapeHtml(cls)}
                              <button type="button" data-admin-del-class="${escapeHtml(sKey)}|11|${escapeHtml(cls)}" class="text-slate-400 hover:text-rose-500 text-[10px] font-bold" title="Xóa lớp này">&times;</button>
                            </span>
                          `).join('')}
                        </div>
                        <div class="flex items-center gap-1.5 pt-1.5">
                          <input type="text" id="admin-input-add-class-${escapeHtml(sKey)}-11" placeholder="Tên lớp (vd: 11A1)" class="w-full px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs uppercase font-bold text-slate-800 dark:text-white" />
                          <button type="button" data-admin-add-class="${escapeHtml(sKey)}|11" class="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition shrink-0">
                            + Thêm
                          </button>
                        </div>
                      </div>

                      <!-- Khối 12 -->
                      <div class="bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3.5 border border-slate-100 dark:border-slate-800 space-y-2.5">
                        <div class="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                          <span class="flex items-center gap-1.5"><i class="fa-solid fa-cube text-indigo-500"></i> Khối 12 (${k12.length} lớp)</span>
                        </div>
                        <div class="flex flex-wrap gap-1.5 min-h-[32px]">
                          ${k12.length === 0 ? '<span class="text-[11px] text-slate-400 italic">Chưa có lớp</span>' : k12.map(cls => `
                            <span class="inline-flex items-center gap-1.5 px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-slate-800 dark:text-white shadow-2xs">
                              ${escapeHtml(cls)}
                              <button type="button" data-admin-del-class="${escapeHtml(sKey)}|12|${escapeHtml(cls)}" class="text-slate-400 hover:text-rose-500 text-[10px] font-bold" title="Xóa lớp này">&times;</button>
                            </span>
                          `).join('')}
                        </div>
                        <div class="flex items-center gap-1.5 pt-1.5">
                          <input type="text" id="admin-input-add-class-${escapeHtml(sKey)}-12" placeholder="Tên lớp (vd: 12A1)" class="w-full px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs uppercase font-bold text-slate-800 dark:text-white" />
                          <button type="button" data-admin-add-class="${escapeHtml(sKey)}|12" class="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition shrink-0">
                            + Thêm
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- PHẦN 2: DANH MỤC MÔN HỌC -->
          <div class="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-700">
            <div class="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
              <h4 class="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-book-bookmark text-amber-500"></i> 2. Quản Lý Danh Mục Môn Học
              </h4>
              <p class="text-xs text-slate-400">
                Môn học được sử dụng khi phân công giảng dạy cho Giáo viên (mặc định: Tin học).
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              ${subjectsList.map(s => `
                <span class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold">
                  <i class="fa-solid fa-book text-[10px]"></i> ${escapeHtml(s)}
                  ${s !== 'Tin học' ? `
                    <button type="button" data-admin-del-subject="${escapeHtml(s)}" class="text-amber-600 hover:text-rose-500 text-xs font-bold" title="Xóa môn này">&times;</button>
                  ` : ''}
                </span>
              `).join('')}
            </div>

            <form id="admin-form-add-subject" class="flex flex-wrap items-center gap-2 max-w-md">
              <input type="text" id="admin-input-new-subject" placeholder="Tên môn mới (vd: Chuyên đề Tin học)..." required class="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-amber-500" />
              <button type="submit" class="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-sm">
                + Thêm Môn
              </button>
            </form>
          </div>

          <!-- PHẦN 3: MA TRẬN PHÂN CÔNG GIẢNG DẠY GIÁO VIÊN -->
          <div class="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-700">
            <div class="bg-indigo-50/60 dark:bg-indigo-950/40 p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/80">
              <h4 class="text-sm font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-2">
                <i class="fa-solid fa-user-check text-indigo-600"></i> 3. Ma Trận Phân Công Giảng Dạy Giáo Viên
              </h4>
              <p class="text-xs text-indigo-800/70 dark:text-indigo-300/70">
                Chọn Giáo viên, chọn Môn dạy, sau đó tích chọn các Lớp học cụ thể mà Giáo viên đó phụ trách. Khi Giáo viên đăng nhập, hệ thống sẽ tự động lọc đề thi, phòng thi và sổ điểm đúng các lớp được phân công.
              </p>
            </div>

            <!-- Điều Khiển Chọn Giáo Viên & Môn Học -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
              <div>
                <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  <i class="fa-solid fa-chalkboard-user text-indigo-500 mr-1"></i> Chọn Giáo Viên Cần Phân Công *
                </label>
                <select id="admin-select-teacher-assign" class="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500">
                  <option value="">-- Bấm vào đây để chọn Giáo viên --</option>
                  ${teachersList.map(t => `
                    <option value="${escapeHtml(t.email)}">
                      ${escapeHtml(t.fullName || t.username)} (${escapeHtml(t.email)}) - ${t.role === 'admin' ? '[Admin]' : '[Giáo Viên]'}
                    </option>
                  `).join('')}
                </select>
              </div>

              <div>
                <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  <i class="fa-solid fa-book text-amber-500 mr-1"></i> Môn Học Phụ Trách
                </label>
                <select id="admin-select-subject-assign" class="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500">
                  ${subjectsList.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}
                </select>
              </div>
            </div>

            <!-- Cây Checkbox Các Lớp Học -->
            <div id="admin-teacher-classes-matrix" class="space-y-4">
              <div class="flex items-center justify-between text-xs font-bold text-slate-500">
                <span><i class="fa-solid fa-list-check mr-1"></i> Tích chọn các lớp Giáo viên này giảng dạy:</span>
                <span id="admin-assigned-counter" class="text-indigo-600 font-black">Chưa chọn giáo viên</span>
              </div>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                ${Object.entries(schoolsData).map(([sKey, sInfo]) => {
                  const k10 = sInfo.classes?.['10'] || [];
                  const k11 = sInfo.classes?.['11'] || [];
                  const k12 = sInfo.classes?.['12'] || [];
                  return `
                    <div class="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 shadow-2xs">
                      <div class="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <span class="text-xs font-black text-slate-800 dark:text-white">
                          🏫 ${escapeHtml(sInfo.name || sKey)}
                        </span>
                        <div class="flex items-center gap-1.5 text-[11px]">
                          <button type="button" data-admin-select-all-school="${escapeHtml(sKey)}" class="text-indigo-600 hover:underline font-bold">Tất cả</button>
                          <span class="text-slate-300">|</span>
                          <button type="button" data-admin-unselect-all-school="${escapeHtml(sKey)}" class="text-slate-400 hover:text-slate-600 font-bold">Bỏ chọn</button>
                        </div>
                      </div>

                      <!-- Lớp K10 -->
                      ${k10.length > 0 ? `
                        <div>
                          <div class="text-[11px] font-bold text-emerald-600 mb-1">Khối 10:</div>
                          <div class="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                            ${k10.map(cls => `
                              <label class="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer hover:text-indigo-600">
                                <input type="checkbox" data-assign-school="${escapeHtml(sKey)}" data-assign-grade="10" data-assign-class="${escapeHtml(cls)}" class="rounded text-indigo-600 focus:ring-indigo-500" />
                                <span>${escapeHtml(cls)}</span>
                              </label>
                            `).join('')}
                          </div>
                        </div>
                      ` : ''}

                      <!-- Lớp K11 -->
                      ${k11.length > 0 ? `
                        <div>
                          <div class="text-[11px] font-bold text-blue-600 mb-1">Khối 11:</div>
                          <div class="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                            ${k11.map(cls => `
                              <label class="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer hover:text-indigo-600">
                                <input type="checkbox" data-assign-school="${escapeHtml(sKey)}" data-assign-grade="11" data-assign-class="${escapeHtml(cls)}" class="rounded text-indigo-600 focus:ring-indigo-500" />
                                <span>${escapeHtml(cls)}</span>
                              </label>
                            `).join('')}
                          </div>
                        </div>
                      ` : ''}

                      <!-- Lớp K12 -->
                      ${k12.length > 0 ? `
                        <div>
                          <div class="text-[11px] font-bold text-indigo-600 mb-1">Khối 12:</div>
                          <div class="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                            ${k12.map(cls => `
                              <label class="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer hover:text-indigo-600">
                                <input type="checkbox" data-assign-school="${escapeHtml(sKey)}" data-assign-grade="12" data-assign-class="${escapeHtml(cls)}" class="rounded text-indigo-600 focus:ring-indigo-500" />
                                <span>${escapeHtml(cls)}</span>
                              </label>
                            `).join('')}
                          </div>
                        </div>
                      ` : ''}
                    </div>
                  `;
                }).join('')}
              </div>

              <!-- Nút Lưu Phân Công -->
              <div class="flex flex-wrap items-center gap-3 pt-2">
                <button type="button" id="btn-admin-save-assignment" class="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-indigo-500/20 flex items-center gap-2">
                  <i class="fa-solid fa-floppy-disk"></i> Lưu Phân Công Giảng Dạy & Đồng Bộ Cloud
                </button>
                <button type="button" id="btn-admin-clear-assignment" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-rose-500 rounded-xl text-xs font-bold transition">
                  <i class="fa-regular fa-trash-can mr-1"></i> Xóa Hết Phân Công Của GV Này
                </button>
              </div>
            </div>

            <!-- BẢNG TỔNG HỢP PHÂN CÔNG HIỆN TẠI -->
            <div class="space-y-2 pt-4">
              <h5 class="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <i class="fa-solid fa-table-list mr-1"></i> Bảng Tổng Hợp Phân Công Toàn Trường
              </h5>
              <div class="overflow-x-auto">
                <table class="w-full text-left text-xs">
                  <thead>
                    <tr class="border-b border-slate-200 dark:border-slate-700 text-slate-400 font-bold">
                      <th class="py-2.5 px-3">Giáo Viên</th>
                      <th class="py-2.5 px-3">Môn Dạy</th>
                      <th class="py-2.5 px-3">Các Lớp Được Phân Công Phụ Trách</th>
                      <th class="py-2.5 px-3 text-right">Thao Tác</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 dark:divide-slate-800">
                    ${Object.keys(allAssignments).length === 0 ? `
                      <tr>
                        <td colspan="4" class="py-6 text-center text-slate-400 italic">
                          Chưa có giáo viên nào được phân công lớp cụ thể (Mọi giáo viên hiện đang có toàn quyền chọn lớp).
                        </td>
                      </tr>
                    ` : Object.entries(allAssignments).map(([email, assigns]) => {
                      const userObj = accounts.find(a => a.email.toLowerCase() === email.toLowerCase());
                      const displayName = userObj ? (userObj.fullName || userObj.username) : email;
                      const subject = (assigns[0] && assigns[0].subject) ? assigns[0].subject : 'Tin học';
                      return `
                        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                          <td class="py-2.5 px-3 font-bold text-slate-800 dark:text-white">
                            <div>${escapeHtml(displayName)}</div>
                            <div class="text-[11px] text-slate-400 font-normal font-mono">${escapeHtml(email)}</div>
                          </td>
                          <td class="py-2.5 px-3 font-medium text-amber-600 dark:text-amber-400">
                            ${escapeHtml(subject)}
                          </td>
                          <td class="py-2.5 px-3">
                            <div class="flex flex-wrap gap-1.5">
                              ${assigns.map(a => `
                                <span class="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] border border-indigo-200 dark:border-indigo-800">
                                  ${escapeHtml(a.school)}: ${escapeHtml(a.className)} (K${escapeHtml(a.grade)})
                                </span>
                              `).join('')}
                            </div>
                          </td>
                          <td class="py-2.5 px-3 text-right">
                            <button type="button" data-admin-edit-assign="${escapeHtml(email)}" class="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 rounded-lg text-xs font-bold transition">
                              <i class="fa-solid fa-pen-to-square mr-1"></i> Sửa
                            </button>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>

          </div>

        </div>



        <!-- 1B. TRUNG TÂM PHÊ DUYỆT ĐÓNG GÓP TỪ GIÁO VIÊN (CÂU HỎI EXCEL & VIDEO BÀI GIẢNG) -->
        <div id="admin-contributions-card" class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700 pb-4">
            <div>
              <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold uppercase tracking-wider mb-2">
                <i class="fa-solid fa-stamp"></i> Phê Duyệt Đóng Góp Từ Giáo Viên
              </div>
              <h3 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-clipboard-check text-emerald-600"></i> Kiểm Duyệt Câu Hỏi Excel & Video Bài Giảng
              </h3>
              <p class="text-xs text-slate-400 mt-0.5">
                Admin xem xét và phê duyệt các gói câu hỏi (nhập từ Excel/soạn tay) hoặc video bài giảng chuyên đề do Giáo viên gửi lên.
              </p>
            </div>

            <div class="flex items-center gap-2">
              <span class="px-3 py-1 rounded-xl text-xs font-bold ${totalPending > 0 ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 animate-pulse' : 'bg-emerald-100 text-emerald-700'}">
                ${totalPending > 0 ? `⚠️ Có ${totalPending} mục đang chờ duyệt` : '✅ Đã duyệt hết'}
              </span>
            </div>
          </div>

          <!-- Bảng 1: Danh Sách Gói Câu Hỏi Đóng Góp (Excel / Soạn tay) -->
          <div class="space-y-3">
            <h4 class="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-file-excel text-emerald-600"></i> Gói Câu Hỏi Đóng Góp Từ Giáo Viên (${allContributions.length} gói)
            </h4>

            ${allContributions.length === 0 ? `
              <div class="py-8 text-center text-slate-400 text-xs bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-100 dark:border-slate-700">
                Chưa có giáo viên nào gửi gói câu hỏi đóng góp.
              </div>
            ` : `
              <div class="overflow-x-auto">
                <table class="w-full text-left text-xs">
                  <thead>
                    <tr class="border-b border-slate-200 dark:border-slate-700 text-slate-400 font-semibold uppercase tracking-wider">
                      <th class="py-2.5 px-3">Gói câu hỏi</th>
                      <th class="py-2.5 px-3">Giáo viên gửi</th>
                      <th class="py-2.5 px-3">Số câu</th>
                      <th class="py-2.5 px-3">Thời gian</th>
                      <th class="py-2.5 px-3">Trạng thái</th>
                      <th class="py-2.5 px-3 text-right">Hành động của Admin</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
                    ${allContributions.map(pkg => {
                      let badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">Bản nháp</span>';
                      if (pkg.status === 'pending') badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 animate-pulse">Chờ duyệt ⏳</span>';
                      else if (pkg.status === 'approved') badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">Đã duyệt ✅</span>';
                      else if (pkg.status === 'rejected') badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">Từ chối ⚠️</span>';

                      return `
                        <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition">
                          <td class="py-3 px-3 font-bold text-slate-800 dark:text-white">
                            ${escapeHtml(pkg.packageTitle || 'Gói câu hỏi')}
                            <span class="block text-[10px] font-normal text-slate-400">Nguồn: ${escapeHtml(pkg.sourceType || 'excel')}</span>
                          </td>
                          <td class="py-3 px-3 text-slate-700 dark:text-slate-300">
                            <strong>${escapeHtml(pkg.teacherName || pkg.teacherEmail)}</strong>
                            ${pkg.teacherSchool ? `<span class="block text-[10px] text-slate-400">${escapeHtml(pkg.teacherSchool)}</span>` : ''}
                          </td>
                          <td class="py-3 px-3 font-bold text-indigo-600">
                            ${pkg.questionsCount || (pkg.questions ? pkg.questions.length : 0)} câu
                          </td>
                          <td class="py-3 px-3 text-slate-400 text-[11px]">
                            ${new Date(pkg.submittedAt || pkg.createdAt).toLocaleDateString('vi-VN')}
                          </td>
                          <td class="py-3 px-3">
                            ${badge}
                            ${pkg.status === 'rejected' && pkg.rejectReason ? `
                              <span class="block text-[10px] text-rose-500 truncate max-w-[150px]" title="${escapeHtml(pkg.rejectReason)}">${escapeHtml(pkg.rejectReason)}</span>
                            ` : ''}
                          </td>
                          <td class="py-3 px-3 text-right">
                            <div class="flex items-center justify-end gap-1.5 flex-wrap">
                              <button data-admin-view-contrib="${pkg.id}" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition">
                                <i class="fa-regular fa-eye"></i> Xem câu hỏi
                              </button>
                              
                              ${pkg.status === 'pending' ? `
                                <button data-admin-approve-contrib="${pkg.id}" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs">
                                  <i class="fa-solid fa-check"></i> Duyệt
                                </button>
                                <button data-admin-reject-contrib="${pkg.id}" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-xs font-bold transition">
                                  <i class="fa-solid fa-xmark"></i> Từ chối
                                </button>
                              ` : pkg.status === 'approved' ? `
                                <span class="text-[10px] text-emerald-600 font-bold"><i class="fa-solid fa-check-double mr-1"></i>Đã vào ngân hàng</span>
                              ` : ''}
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>

          <!-- Bảng 2: Danh Sách Video Bài Giảng Đóng Góp -->
          <div class="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-700">
            <h4 class="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-video text-rose-600"></i> Video Bài Giảng & Chuyên Đề Mở Rộng Từ Giáo Viên (${allTeacherVideos.length} video)
            </h4>

            ${allTeacherVideos.length === 0 ? `
              <div class="py-8 text-center text-slate-400 text-xs bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-100 dark:border-slate-700">
                Chưa có giáo viên nào gửi video bài giảng đóng góp.
              </div>
            ` : `
              <div class="overflow-x-auto">
                <table class="w-full text-left text-xs">
                  <thead>
                    <tr class="border-b border-slate-200 dark:border-slate-700 text-slate-400 font-semibold uppercase tracking-wider">
                      <th class="py-2.5 px-3">Tên video & Môn học</th>
                      <th class="py-2.5 px-3">Giáo viên đóng góp</th>
                      <th class="py-2.5 px-3">Mốc dừng</th>
                      <th class="py-2.5 px-3">Link Video</th>
                      <th class="py-2.5 px-3">Trạng thái</th>
                      <th class="py-2.5 px-3 text-right">Hành động của Admin</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
                    ${allTeacherVideos.map(v => {
                      let badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">Bản nháp</span>';
                      if (v.status === 'pending') badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 animate-pulse">Chờ duyệt ⏳</span>';
                      else if (v.status === 'approved') badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">Đã phát hành ✅</span>';
                      else if (v.status === 'rejected') badge = '<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">Từ chối ⚠️</span>';

                      return `
                        <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition">
                          <td class="py-3 px-3 font-bold text-slate-800 dark:text-white">
                            ${escapeHtml(v.title)}
                            <span class="block text-[10px] font-normal text-indigo-600 dark:text-indigo-400">
                              ${escapeHtml(v.subject)} • Khối ${escapeHtml(v.grade === 'all' ? 'Tất cả' : v.grade)} • ${escapeHtml(v.topic || '')}
                            </span>
                          </td>
                          <td class="py-3 px-3 text-slate-700 dark:text-slate-300">
                            <strong>${escapeHtml(v.teacherName || v.teacherEmail)}</strong>
                            ${v.teacherSchool ? `<span class="block text-[10px] text-slate-400">${escapeHtml(v.teacherSchool)}</span>` : ''}
                          </td>
                          <td class="py-3 px-3 font-bold text-rose-600">
                            ${v.checkpoints ? v.checkpoints.length : 0} mốc
                          </td>
                          <td class="py-3 px-3 text-blue-500 text-[11px] truncate max-w-[140px]">
                            <a href="${escapeHtml(v.videoUrl)}" target="_blank" class="hover:underline flex items-center gap-1">
                              <i class="fa-solid fa-arrow-up-right-from-square text-[10px]"></i> Mở link
                            </a>
                          </td>
                          <td class="py-3 px-3">
                            ${badge}
                            ${v.status === 'rejected' && v.rejectReason ? `
                              <span class="block text-[10px] text-rose-500 truncate max-w-[140px]" title="${escapeHtml(v.rejectReason)}">${escapeHtml(v.rejectReason)}</span>
                            ` : ''}
                          </td>
                          <td class="py-3 px-3 text-right">
                            <div class="flex items-center justify-end gap-1.5 flex-wrap">
                              ${v.status === 'pending' ? `
                                <button data-admin-approve-video="${v.id}" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-xs">
                                  <i class="fa-solid fa-check"></i> Duyệt phát hành
                                </button>
                                <button data-admin-reject-video="${v.id}" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 text-xs font-bold transition">
                                  <i class="fa-solid fa-xmark"></i> Từ chối
                                </button>
                              ` : v.status === 'approved' ? `
                                <span class="text-[10px] text-emerald-600 font-bold"><i class="fa-solid fa-tower-broadcast mr-1"></i>Đang công khai</span>
                              ` : ''}
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        </div>

        <!-- 1C. QUẢN LÝ KẾT QUẢ THI & SỔ ĐIỂM TOÀN HỆ THỐNG -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700 pb-4">
            <div>
              <div class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 text-xs font-bold uppercase tracking-wider mb-1.5">
                <i class="fa-solid fa-award"></i> Quản Trị Kết Quả Thi & Sổ Điểm
              </div>
              <h3 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-file-signature text-amber-500"></i> Quản Lý Toàn Bộ Kết Quả Làm Bài & Phúc Khảo Điểm Số
              </h3>
              <p class="text-xs text-slate-400 mt-0.5">
                Admin và Thầy/Cô có thể tra cứu, sửa điểm số (phúc khảo), điều chỉnh số câu đúng, gỡ bỏ vi phạm hoặc xóa bài thi bị lỗi/gian lận.
              </p>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <button id="btn-admin-export-results-excel" type="button" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-emerald-500/20">
                <i class="fa-solid fa-file-excel"></i> Xuất Bảng Điểm (Excel UTF-8)
              </button>
              <button id="btn-admin-delete-filtered-results" type="button" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold transition flex items-center gap-1.5">
                <i class="fa-solid fa-trash-can"></i> Xóa các bài đang lọc
              </button>
            </div>
          </div>

          <!-- 4 Card thống kê kết quả thi toàn hệ thống -->
          ${(() => {
            const rawH = Storage.getExamHistory();
            const totalCount = rawH.length;
            const avg = totalCount > 0 ? (rawH.reduce((acc, cur) => acc + (Number(cur.score) || 0), 0) / totalCount).toFixed(2) : '0.00';
            const goodCount = rawH.filter(h => Number(h.score) >= 8.0).length;
            const warningCount = rawH.filter(h => (h.violationCount && h.violationCount > 0) || h.isDisqualified).length;

            return `
              <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <div class="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <span class="text-slate-400 text-xs font-medium block">Tổng lượt bài đã nộp</span>
                  <span class="text-xl sm:text-2xl font-black text-slate-800 dark:text-white mt-1 block font-mono">${totalCount}</span>
                </div>
                <div class="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <span class="text-slate-400 text-xs font-medium block">Điểm TB toàn hệ thống</span>
                  <span class="text-xl sm:text-2xl font-black text-blue-600 dark:text-blue-400 mt-1 block font-mono">${avg}đ</span>
                </div>
                <div class="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <span class="text-slate-400 text-xs font-medium block">Bài thi Đạt Giỏi (≥ 8.0đ)</span>
                  <span class="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block font-mono">${goodCount}</span>
                </div>
                <div class="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                  <span class="text-slate-400 text-xs font-medium block">Cảnh báo / Đình chỉ thi</span>
                  <span class="text-xl sm:text-2xl font-black text-rose-600 dark:text-rose-400 mt-1 block font-mono">${warningCount}</span>
                </div>
              </div>
            `;
          })()}

          <!-- Thanh tìm kiếm & bộ lọc kết quả thi -->
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 text-xs">
            <div class="sm:col-span-5 relative">
              <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"></i>
              <input type="text" id="admin-search-results" value="${escapeHtml(this.resultSearchQuery || '')}" placeholder="Tìm theo tên học sinh, đề thi, mã đề, phòng..." class="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500" />
            </div>
            <div class="sm:col-span-2">
              <select id="admin-filter-result-grade" class="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500">
                <option value="all" ${this.resultGradeFilter === 'all' ? 'selected' : ''}>Tất cả khối</option>
                <option value="12" ${this.resultGradeFilter === '12' ? 'selected' : ''}>Khối 12</option>
                <option value="11" ${this.resultGradeFilter === '11' ? 'selected' : ''}>Khối 11</option>
                <option value="10" ${this.resultGradeFilter === '10' ? 'selected' : ''}>Khối 10</option>
              </select>
            </div>
            <div class="sm:col-span-3">
              <select id="admin-filter-result-school" class="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500">
                <option value="all">Tất cả các trường</option>
                ${Object.keys(schoolsData).map(k => `
                  <option value="${escapeHtml(schoolsData[k].name)}" ${this.resultSchoolFilter === schoolsData[k].name ? 'selected' : ''}>${escapeHtml(schoolsData[k].name)}</option>
                `).join('')}
              </select>
            </div>
            <div class="sm:col-span-2">
              <select id="admin-filter-result-status" class="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500">
                <option value="all" ${this.resultStatusFilter === 'all' ? 'selected' : ''}>Tất cả vi phạm</option>
                <option value="clean" ${this.resultStatusFilter === 'clean' ? 'selected' : ''}>0 vi phạm (Chuẩn)</option>
                <option value="warn" ${this.resultStatusFilter === 'warn' ? 'selected' : ''}>Có cảnh báo</option>
                <option value="suspended" ${this.resultStatusFilter === 'suspended' ? 'selected' : ''}>Bị đình chỉ</option>
              </select>
            </div>
          </div>

          <!-- Bảng danh sách kết quả bài thi -->
          <div class="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table class="w-full text-left text-xs">
              <thead class="sticky top-0 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 text-slate-400 font-semibold uppercase tracking-wider text-[11px] z-10">
                <tr>
                  <th class="py-3 px-3">STT</th>
                  <th class="py-3 px-3">Thí sinh</th>
                  <th class="py-3 px-3">Lớp & Khối</th>
                  <th class="py-3 px-3">Trường học</th>
                  <th class="py-3 px-3">Bài thi & Mã đề</th>
                  <th class="py-3 px-3">Phòng thi</th>
                  <th class="py-3 px-3 text-center">Điểm số</th>
                  <th class="py-3 px-3 text-center">Giám sát</th>
                  <th class="py-3 px-3">Thời gian nộp</th>
                  <th class="py-3 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60 font-medium">
                ${(() => {
                  const rq = (this.resultSearchQuery || '').toLowerCase().trim();
                  const filtered = history.filter(item => {
                    if (this.resultGradeFilter !== 'all' && String(item.grade) !== String(this.resultGradeFilter)) return false;
                    if (this.resultSchoolFilter !== 'all' && (item.studentSchool || '') !== this.resultSchoolFilter) return false;
                    if (this.resultStatusFilter === 'clean' && ((item.violationCount && item.violationCount > 0) || item.isDisqualified)) return false;
                    if (this.resultStatusFilter === 'warn' && (!item.violationCount || item.violationCount === 0 || item.isDisqualified)) return false;
                    if (this.resultStatusFilter === 'suspended' && !item.isDisqualified) return false;
                    if (rq) {
                      const text = `${item.studentName || ''} ${item.studentClass || ''} ${item.studentSchool || ''} ${item.title || ''} ${item.examCode || ''} ${item.roomId || ''}`.toLowerCase();
                      if (!text.includes(rq)) return false;
                    }
                    return true;
                  });

                  if (filtered.length === 0) {
                    return `
                      <tr>
                        <td colspan="10" class="py-8 text-center text-slate-400">
                          <i class="fa-solid fa-clipboard-question text-2xl mb-2 text-slate-300 dark:text-slate-600 block"></i>
                          Không tìm thấy kết quả bài thi nào khớp với bộ lọc.
                        </td>
                      </tr>
                    `;
                  }

                  return filtered.map((item, idx) => {
                    const dateStr = item.date ? new Date(item.date).toLocaleString('vi-VN') : '-';
                    const score = Number(item.score) || 0;
                    let scoreBadge = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
                    if (score < 5.0) scoreBadge = 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
                    else if (score < 6.5) scoreBadge = 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
                    else if (score < 8.0) scoreBadge = 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300';

                    let proctorBadge = '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"><i class="fa-solid fa-check text-[9px]"></i> 0 vi phạm</span>';
                    if (item.isDisqualified) {
                      proctorBadge = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"><i class="fa-solid fa-ban text-[9px]"></i> Đình chỉ (${item.violationCount || 0})</span>`;
                    } else if (item.violationCount > 0) {
                      proctorBadge = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"><i class="fa-solid fa-triangle-exclamation text-[9px]"></i> ${item.violationCount} vi phạm</span>`;
                    }

                    return `
                      <tr class="hover:bg-slate-50/80 dark:hover:bg-slate-700/40 transition">
                        <td class="py-3 px-3 text-slate-400 font-mono">${idx + 1}</td>
                        <td class="py-3 px-3 font-bold text-slate-800 dark:text-white">
                          ${escapeHtml(item.studentName || 'Thí sinh')}
                        </td>
                        <td class="py-3 px-3">
                          <span class="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-bold">
                            Lớp ${escapeHtml(item.studentClass || 'Tự do')}
                          </span>
                          <span class="text-[10px] text-slate-400 block mt-0.5 font-bold">Khối ${escapeHtml(item.grade || '12')}</span>
                        </td>
                        <td class="py-3 px-3 text-slate-600 dark:text-slate-300 max-w-[130px] truncate" title="${escapeHtml(item.studentSchool || '-')}">
                          ${escapeHtml(item.studentSchool || '-')}
                        </td>
                        <td class="py-3 px-3 max-w-[180px]">
                          <div class="font-bold text-slate-700 dark:text-slate-300 truncate" title="${escapeHtml(item.title || 'Đề thi')}">${escapeHtml(item.title || 'Đề thi')}</div>
                          <div class="text-[10px] text-amber-600 dark:text-amber-400 font-mono font-bold">Mã đề: ${escapeHtml(item.examCode || '101')} • ${item.correctCount || 0}/${item.totalQuestions || 28} câu đúng</div>
                        </td>
                        <td class="py-3 px-3">
                          ${item.roomId ? `
                            <span class="px-2 py-0.5 rounded font-mono font-bold text-[10px] bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                              ${escapeHtml(item.roomId)}
                            </span>
                          ` : `<span class="text-slate-400 italic">Tự do</span>`}
                        </td>
                        <td class="py-3 px-3 text-center">
                          <span class="px-2.5 py-1 rounded-lg font-black font-mono ${scoreBadge}">
                            ${score.toFixed(1)}đ
                          </span>
                        </td>
                        <td class="py-3 px-3 text-center">${proctorBadge}</td>
                        <td class="py-3 px-3 text-slate-400 text-[11px] whitespace-nowrap">${dateStr}</td>
                        <td class="py-3 px-3 text-right">
                          <div class="inline-flex items-center gap-1.5 justify-end">
                            <button type="button" data-admin-edit-result="${escapeHtml(item.id)}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-600 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 transition" title="Sửa điểm số & thông tin phúc khảo">
                              <i class="fa-solid fa-pen-to-square"></i> Sửa
                            </button>
                            <button type="button" data-admin-delete-result="${escapeHtml(item.id)}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300 transition" title="Xóa kết quả bài thi này">
                              <i class="fa-solid fa-trash-can"></i> Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('');
                })()}
              </tbody>
            </table>
          </div>
        </div>

        
        <!-- 2. KẾT NỐI CƠ SỞ DỮ LIỆU ĐÁM MÂY (CLOUD DATABASE / REALTIME BACKEND) -->
        <div id="admin-cloud-sync-card" class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700 pb-4">
            <div>
              <h3 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-cloud-arrow-up text-blue-600"></i> Cơ Sở Dữ Liệu Đám Mây (Cloud Real-Time Sync)
              </h3>
              <p class="text-xs text-slate-400 mt-0.5">
                Chuyển đổi TinHocHub thành Web Động: Học sinh ở nhà làm bài & nộp điểm sẽ tự động cập nhật về Sổ điểm tức thì.
              </p>
            </div>
            <div>
              ${cloudStatus.isConfigured ? `
                <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  Đã kết nối Đám mây
                </span>
              ` : `
                <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                  <span class="w-2 h-2 rounded-full bg-slate-400"></span>
                  Chưa kết nối (Chế độ Local)
                </span>
              `}
            </div>
          </div>

          <!-- Form Cấu Hình Cloud Database -->
          <form id="form-cloud-config" class="space-y-4">
            <div class="flex items-center justify-between p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700">
              <div>
                <label for="cloud-cfg-enabled" class="text-xs font-bold text-slate-800 dark:text-white block">
                  Kích hoạt Đồng bộ Đám mây (Cloud Sync)
                </label>
                <span class="text-[11px] text-slate-500 dark:text-slate-400">Hệ thống luôn tự động kích hoạt đồng bộ đám mây thời gian thực đa thiết bị.</span>
              </div>
              <input type="checkbox" id="cloud-cfg-enabled" checked disabled class="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 cursor-not-allowed opacity-90" />
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div class="sm:col-span-2">
                <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  URL Cơ Sở Dữ Liệu Đám Mây (Google Firebase Realtime Database) *
                </label>
                <div class="flex gap-2">
                  <input type="url" id="cloud-cfg-url" value="${escapeHtml(cloudStatus.databaseUrl || DEFAULT_FIREBASE_DB_URL)}" placeholder="${DEFAULT_FIREBASE_DB_URL}" class="flex-1 px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500" />
                  <button type="button" id="btn-cloud-test-conn" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition flex items-center gap-1.5 shrink-0">
                    <i class="fa-solid fa-bolt"></i> Kiểm tra kết nối
                  </button>
                </div>
                <span class="text-[11px] text-slate-400 mt-1 block">
                  Đường dẫn Firebase Realtime Database dùng để đồng bộ dữ liệu thời gian thực.
                </span>
              </div>

              <div class="sm:col-span-2">
                <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Firebase Web API Key (Bắt buộc để kích hoạt Google Sign-In)
                </label>
                <input type="text" id="cloud-cfg-api-key" value="${escapeHtml(Storage.getFirebaseAuthConfig ? Storage.getFirebaseAuthConfig().apiKey : '')}" placeholder="Ví dụ: AIzaSyA1B2C3D4E5..." class="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-amber-500" />
                <span class="text-[11px] text-slate-400 mt-1 block">
                  Lấy từ Firebase Console (Project Settings -> General -> Web API Key). Dùng để học sinh đăng nhập Google bằng Firebase.
                </span>
              </div>

              <div>
                <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Tần suất tự động đồng bộ ngầm
                </label>
                <select id="cloud-cfg-interval" class="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white">
                  <option value="0.5" ${CloudSync.config?.intervalMinutes === 0.5 ? 'selected' : ''}>Mỗi 30 giây (Nhanh nhất)</option>
                  <option value="1" ${(!CloudSync.config?.intervalMinutes || CloudSync.config?.intervalMinutes === 1) ? 'selected' : ''}>Mỗi 1 phút (Chuẩn khuyến nghị)</option>
                  <option value="2" ${CloudSync.config?.intervalMinutes === 2 ? 'selected' : ''}>Mỗi 2 phút</option>
                  <option value="5" ${CloudSync.config?.intervalMinutes === 5 ? 'selected' : ''}>Mỗi 5 phút</option>
                </select>
              </div>

              <div>
                <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Thời gian đồng bộ gần nhất
                </label>
                <div class="px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-500 dark:text-slate-400">
                  ${cloudStatus.lastSync ? new Date(cloudStatus.lastSync).toLocaleString('vi-VN') : 'Chưa đồng bộ lần nào'}
                </div>
              </div>
            </div>

            <div class="flex items-center gap-3 pt-2 flex-wrap">
              <button type="submit" class="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-blue-500/20 flex items-center gap-2">
                <i class="fa-solid fa-floppy-disk"></i> Lưu Cấu Hình Cloud
              </button>
              <button type="button" id="btn-cloud-sync-now" class="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-emerald-500/20 flex items-center gap-2">
                <i class="fa-solid fa-arrows-rotate"></i> Đồng bộ ngay
              </button>
              <button type="button" id="btn-cloud-push-all" class="px-4 py-2.5 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5">
                <i class="fa-solid fa-cloud-arrow-up"></i> Đẩy toàn bộ dữ liệu máy này lên Cloud
              </button>
              <button type="button" id="btn-cloud-pull-all" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5">
                <i class="fa-solid fa-cloud-arrow-down"></i> Kéo toàn bộ từ Cloud về máy này
              </button>
            </div>
          </form>
        </div>

        <!-- 3. QUẢN LÝ & TẢI LÊN VIDEO BÀI GIẢNG ARCHIVE.ORG S3 (CHỈ DÀNH CHO ADMIN) -->
        <div id="admin-archive-uploader-card" class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-6">
          <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-700 pb-4">
            <div>
              <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 text-xs font-bold uppercase tracking-wider mb-1">
                <i class="fa-solid fa-film"></i> Lưu Trữ Video Miễn Phí Vĩnh Viễn
              </div>
              <h3 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-cloud-arrow-up text-rose-600"></i> Trình Tải Video Lên Archive.org (Archive.org S3 Uploader)
              </h3>
              <p class="text-xs text-slate-400 mt-0.5">
                Tải trực tiếp 93 video bài giảng MP4 (Khối 10, 11, 12) lên Archive.org ngay trong trình duyệt. Không tốn phí, không giới hạn băng thông.
              </p>
            </div>
            
            <div class="flex items-center gap-2 shrink-0">
              <span class="px-3 py-1 rounded-xl text-xs font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                <i class="fa-solid fa-check-double mr-1"></i> Đã có trên web: ${uploadedCount} / ${manifestVideos.length}
              </span>
            </div>
          </div>

          <!-- A. Form Cấu hình Archive.org S3 Keys -->
          <form id="form-archive-config" class="space-y-4 p-5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <h4 class="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-cloud-arrow-up text-indigo-500"></i> Cấu Hình Lưu Trữ Video Archive.org
              </h4>
            </div>

            <!-- Huy hiệu bảo mật: S3 Keys quản lý trên Cloudflare Worker -->
            <div class="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 text-lg flex-shrink-0">
                <i class="fa-solid fa-shield-check"></i>
              </div>
              <div class="flex-1">
                <div class="font-bold text-xs text-emerald-900 dark:text-emerald-200">Khóa S3 Archive.org được bảo vệ trên Cloudflare Worker Secrets</div>
                <div class="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5 leading-relaxed">
                  Khóa bí mật S3 không còn lưu ở trình duyệt máy khách hay Realtime Database. Mọi hoạt động tải video đều được chuyển tiếp bảo mật qua Cloudflare Worker với quyền Giáo viên / Quản trị viên.
                </div>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Item Identifier (Tên Bucket lưu trữ)
                </label>
                <input type="text" id="archive-cfg-identifier" value="${escapeHtml(videoConfig.archiveIdentifier || 'tinhoc-hub-thpt')}" placeholder="tinhoc-hub-thpt" class="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500" />
                <span class="text-[10px] text-slate-400">Tên định danh gói lưu trữ trên Archive.org (chỉ viết chữ thường, số và dấu gạch nối).</span>
              </div>

              <div>
                <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Direct Stream Base URL (Link phát video cho học sinh - Direct CORS)
                </label>
                <input type="url" id="archive-cfg-base-url" value="${escapeHtml(Storage.getVideoBaseUrl())}" placeholder="https://archive.org/cors/tinhoc-hub-thpt/" class="w-full px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500" />
                <span class="text-[10px] text-slate-400">Học sinh bấm phát video sẽ gọi trực tiếp từ địa chỉ này (dùng /cors/ để chống chặn đường truyền tại VN). Tự động đồng bộ tới mọi máy qua Cloud.</span>
              </div>
            </div>

            <div class="flex items-center gap-3 pt-2 flex-wrap">
              <button type="submit" id="btn-save-archive-s3" class="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-blue-500/20 flex items-center gap-2">
                <i class="fa-solid fa-floppy-disk"></i> Lưu Cấu Hình Video Lên Cloud
              </button>
              <button type="button" id="btn-test-archive-s3" class="px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-amber-500/20 flex items-center gap-2">
                <i class="fa-solid fa-key"></i> Kiểm Tra Kết Nối S3 Worker
              </button>
              <button type="button" id="btn-archive-check-remote" class="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-emerald-500/20 flex items-center gap-2">
                <i class="fa-solid fa-magnifying-glass"></i> Quét File Đã Có Trên Archive.org
              </button>
            </div>
          </form>

          <!-- B. Khu Vực Kéo Thả & Chọn Thư Mục Chứa Video -->
          <div id="archive-dropzone" class="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-3xl p-8 text-center bg-slate-50/60 dark:bg-slate-900/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition cursor-pointer space-y-4">
            <div class="w-16 h-16 rounded-3xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center text-3xl mx-auto shadow-inner">
              <i class="fa-solid fa-photo-film"></i>
            </div>
            <div>
              <h4 class="text-sm font-bold text-slate-800 dark:text-white">
                Kéo thả các tệp video (.mp4) hoặc chọn toàn bộ thư mục video
              </h4>
              <p class="text-xs text-slate-400 mt-1 max-w-lg mx-auto">
                Hệ thống tự động so khớp tên file video với 93 bài học chuẩn (Khối 10: 34 bài, Khối 11: 31 bài, Khối 12: 28 bài).
              </p>
            </div>

            <div class="flex items-center justify-center gap-3 flex-wrap pt-2">
              <button type="button" id="btn-pick-archive-folder" class="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-blue-500/20 flex items-center gap-2">
                <i class="fa-solid fa-folder-open"></i> Chọn Thư Mục Chứa 93 Video
              </button>
              <button type="button" id="btn-pick-archive-files" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-2">
                <i class="fa-solid fa-file-video"></i> Chọn Từng File Video (.mp4)
              </button>
              <input type="file" id="input-archive-folder" webkitdirectory directory multiple accept="video/mp4" class="hidden" />
              <input type="file" id="input-archive-files" multiple accept="video/mp4" class="hidden" />
            </div>

            <div class="inline-flex items-center gap-3 px-4 py-2 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300">
              <span>Đã chọn: <b class="text-blue-600 font-black">${this.selectedLocalFiles.size}</b> file</span>
              <span>•</span>
              <span>Đã khớp chuẩn: <b class="text-emerald-600 font-black">${matchedCount} / ${manifestVideos.length}</b> video</span>
            </div>
          </div>

          <!-- C. Thanh Điều Khiển Tải Hàng Loạt & Thanh Tiến Trình Toàn Cục -->
          <div class="space-y-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700">
              <div class="flex items-center gap-2 flex-wrap">
                <button type="button" id="btn-start-batch-upload" ${this.isUploading ? 'disabled' : ''} class="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition shadow-md shadow-rose-500/20 flex items-center gap-2">
                  <i class="fa-solid fa-rocket"></i> Bắt Đầu Tải Lên Tất Cả (Batch Upload)
                </button>
                ${this.isUploading ? `
                  <button type="button" id="btn-pause-resume-upload" class="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition flex items-center gap-2">
                    <i class="fa-solid ${this.isPaused ? 'fa-play' : 'fa-pause'}"></i> ${this.isPaused ? 'Tiếp tục' : 'Tạm dừng'}
                  </button>
                  <button type="button" id="btn-cancel-upload" class="px-4 py-2.5 bg-slate-600 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-2">
                    <i class="fa-solid fa-stop"></i> Hủy tiến trình
                  </button>
                ` : ''}
              </div>

              <!-- Filter Tabs Khối Lớp -->
              <div class="flex items-center gap-1.5 overflow-x-auto text-xs">
                <button type="button" data-video-filter-grade="all" class="px-3 py-1.5 rounded-lg font-bold transition ${this.videoGradeFilter === 'all' ? 'bg-blue-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}">
                  Tất cả (93)
                </button>
                <button type="button" data-video-filter-grade="10" class="px-3 py-1.5 rounded-lg font-bold transition ${this.videoGradeFilter === '10' ? 'bg-blue-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}">
                  Khối 10 (34)
                </button>
                <button type="button" data-video-filter-grade="11" class="px-3 py-1.5 rounded-lg font-bold transition ${this.videoGradeFilter === '11' ? 'bg-blue-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}">
                  Khối 11 (31)
                </button>
                <button type="button" data-video-filter-grade="12" class="px-3 py-1.5 rounded-lg font-bold transition ${this.videoGradeFilter === '12' ? 'bg-blue-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}">
                  Khối 12 (28)
                </button>
              </div>
            </div>

            <!-- Global Upload Progress Indicator (Hiện khi đang upload) -->
            <div id="archive-global-progress-bar" class="${this.isUploading ? '' : 'hidden'} p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 space-y-2">
              <div class="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-white">
                <span id="archive-global-status-text">
                  <i class="fa-solid fa-spinner fa-spin text-rose-600 mr-1.5"></i> Đang tải lên: ${escapeHtml(this.currentUploadingName || '')}
                </span>
                <span id="archive-global-percent-text" class="font-mono text-rose-600">0%</span>
              </div>
              <div class="w-full h-3 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                <div id="archive-global-progress-fill" class="h-full bg-gradient-to-r from-rose-500 via-indigo-600 to-blue-500 transition-all duration-300" style="width: 0%"></div>
              </div>
              <div class="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                <span id="archive-global-speed-text">Tốc độ: 0 MB/s</span>
                <span id="archive-global-count-text">Hàng đợi: 0 file còn lại</span>
              </div>
            </div>

            <!-- Search box -->
            <div class="relative">
              <i class="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
              <input type="text" id="input-archive-search" value="${escapeHtml(this.videoSearchQuery)}" placeholder="Tìm kiếm theo bài học, tên file (vd: TIN10-BAI1, K12Bai01)..." class="w-full pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white" />
            </div>
          </div>

          <!-- D. Bảng Danh Sách 93 Video Bài Giảng Chi Tiết -->
          <div class="overflow-x-auto max-h-[500px] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700">
            <table class="w-full text-left text-xs">
              <thead class="sticky top-0 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-semibold z-10 shadow-sm">
                <tr>
                  <th class="py-2.5 px-3">#</th>
                  <th class="py-2.5 px-3">Khối</th>
                  <th class="py-2.5 px-3">Bài học & Chủ đề</th>
                  <th class="py-2.5 px-3">Tên file chuẩn</th>
                  <th class="py-2.5 px-3">Điểm dừng</th>
                  <th class="py-2.5 px-3">File trên máy</th>
                  <th class="py-2.5 px-3">Trạng thái</th>
                  <th class="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60 font-medium">
                ${this.renderVideoRowsHtml(manifestVideos, uploadedRecord)}
              </tbody>
            </table>
          </div>
        </div>

        <!-- 4. CÀI ĐẶT BẢO MẬT & MÃ XÁC THỰC -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-6">
          <div class="border-b border-slate-100 dark:border-slate-700 pb-4">
            <h3 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-lock text-amber-500"></i> Cấu Hình Mã Xác Thực Vai Trò & Google OAuth
            </h3>
            <p class="text-xs text-slate-400 mt-0.5">
              Cài đặt mã bí mật để cấp quyền nhanh cho giáo viên bộ môn Tin học hoặc quản trị viên.
            </p>
          </div>

          <form id="form-admin-config" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Mã xác thực Giáo viên (GV)
              </label>
              <input type="text" id="admin-input-teacher-code" value="${escapeHtml(adminConfig.teacherSecretCode || '')}" class="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500" />
              <span class="text-[10px] text-slate-400">Giáo viên nhập mã này để được cấp quyền thêm/sửa/xóa câu hỏi.</span>
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Mã xác thực Quản trị viên (Admin)
              </label>
              <input type="text" id="admin-input-admin-code" value="${escapeHtml(adminConfig.adminSecretCode || '')}" class="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-rose-500" />
              <span class="text-[10px] text-slate-400">Mã bí mật cấp quyền Admin tối cao cho toàn hệ thống.</span>
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Email Quản trị viên chính thức (Auto-Admin)
              </label>
              <input type="email" id="admin-input-admin-email" value="${escapeHtml(adminConfig.adminEmail || '')}" class="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white" />
              <span class="text-[10px] text-slate-400">Email này đăng nhập bằng Google sẽ tự động trở thành Admin.</span>
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Firebase Web API Key (Google Sign-In)
              </label>
              <input type="text" id="admin-input-client-id" value="${escapeHtml(Storage.getFirebaseAuthConfig ? Storage.getFirebaseAuthConfig().apiKey : '')}" placeholder="Ví dụ: AIzaSyA1B2C3..." class="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white" />
              <span class="text-[10px] text-slate-400">Web API Key lấy từ Firebase Console để kích hoạt xác thực Google.</span>
            </div>

            <div class="sm:col-span-2 pt-2">
              <button type="submit" class="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-md shadow-blue-500/20 flex items-center gap-2">
                <i class="fa-solid fa-floppy-disk"></i> Lưu Cấu Hình Hệ Thống
              </button>
            </div>
          </form>
        </div>

        <!-- 5. BẢO TRÌ & DỌN DẸP DỮ LIỆU -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
          <div class="border-b border-slate-100 dark:border-slate-700 pb-4">
            <h3 class="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <i class="fa-solid fa-toolbox text-slate-500"></i> Sao Lưu, Phục Hồi & Bảo Trì Dữ Liệu
            </h3>
            <p class="text-xs text-slate-400 mt-0.5">
              Xuất tệp sao lưu hoặc thiết lập lại hệ thống khi chuyển giao năm học mới.
            </p>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2">
            <button id="btn-admin-export-backup" class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-blue-500 text-left transition group">
              <i class="fa-solid fa-download text-blue-600 text-lg mb-2 block"></i>
              <h4 class="text-xs font-bold text-slate-800 dark:text-white">Xuất File Sao Lưu (Backup)</h4>
              <p class="text-[11px] text-slate-400 mt-1">Tải về toàn bộ bảng điểm, câu hỏi tùy chỉnh và thiết lập.</p>
            </button>

            <button id="btn-admin-import-backup" class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500 text-left transition group">
              <i class="fa-solid fa-upload text-emerald-600 text-lg mb-2 block"></i>
              <h4 class="text-xs font-bold text-slate-800 dark:text-white">Phục Hồi Sao Lưu (Restore)</h4>
              <p class="text-[11px] text-slate-400 mt-1">Khôi phục dữ liệu hệ thống từ tệp JSON sao lưu.</p>
            </button>
            <input type="file" id="input-admin-import-backup" accept=".json,application/json" class="hidden" />

            <button id="btn-admin-clear-history" class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 text-left transition group">
              <i class="fa-solid fa-trash-can text-amber-600 text-lg mb-2 block"></i>
              <h4 class="text-xs font-bold text-slate-800 dark:text-white">Xóa Toàn Bộ Điểm Thi</h4>
              <p class="text-[11px] text-slate-400 mt-1">Dọn sạch lịch sử thi thử và bảng xếp hạng để đón đợt thi mới.</p>
            </button>

            <button id="btn-admin-reset-all" class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-rose-500 text-left transition group">
              <i class="fa-solid fa-triangle-exclamation text-rose-600 text-lg mb-2 block"></i>
              <h4 class="text-xs font-bold text-rose-600">Khôi Phục Gốc (Factory Reset)</h4>
              <p class="text-[11px] text-slate-400 mt-1">Đặt lại ngân hàng đề và hệ thống về trạng thái ban đầu.</p>
            </button>
          </div>
        </div>

      </div>
    `;

    this.bindEvents();
  },
};
