/**
 * js/admin/bind-events.js — phần `AdminBindEvents` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { apiJson } from '../api.js?v=20261126_311';
import { Storage } from '../storage.js?v=20261126_311';
import { Auth } from '../auth.js?v=20261126_311';
import { genId } from '../utils.js?v=20261126_311';
import { CloudSync, DEFAULT_FIREBASE_DB_URL } from '../cloud-sync.js?v=20261126_311';
import { dbPut } from '../core/db.js?v=20261126_311';
import { alertDialog, confirmDialog, promptDialog } from '../ui/dialog.js?v=20261126_311';

export const AdminBindEvents = {
  bindEvents() {

    // --- BINDING SỰ KIỆN QUẢN LÝ TRƯỜNG - LỚP - MÔN & PHÂN CÔNG GIÁO VIÊN ---
    // Nút Bật/Tắt form Thêm Trường Mới
    const btnToggleAddSchool = this.container.querySelector('#btn-admin-toggle-add-school');
    const formAddSchool = this.container.querySelector('#admin-form-add-school');
    const btnCancelAddSchool = this.container.querySelector('#btn-admin-cancel-add-school');

    if (btnToggleAddSchool && formAddSchool) {
      btnToggleAddSchool.onclick = () => formAddSchool.classList.toggle('hidden');
    }
    if (btnCancelAddSchool && formAddSchool) {
      btnCancelAddSchool.onclick = () => formAddSchool.classList.add('hidden');
    }

    // Submit Thêm Trường Mới
    if (formAddSchool) {
      formAddSchool.onsubmit = (e) => {
        e.preventDefault();
        const key = document.getElementById('admin-new-school-key')?.value.trim();
        const name = document.getElementById('admin-new-school-name')?.value.trim();
        const rawAliases = document.getElementById('admin-new-school-aliases')?.value.trim();
        const aliases = rawAliases ? rawAliases.split(',').map(s => s.trim()).filter(Boolean) : [];

        if (!key || !name) {
          alertDialog('Vui lòng nhập đầy đủ Mã trường và Tên trường!');
          return;
        }

        const res = Storage.addSchool(key, name, aliases);
        alertDialog(res.message);
        if (res.success) {
          CloudSync.pushSchoolsDataToCloud(Storage.getSchoolsData());
          this.render();
        }
      };
    }

    // Xóa Trường Học
    this.container.querySelectorAll('[data-admin-del-school]').forEach(btn => {
      btn.onclick = async () => {
        const sKey = btn.getAttribute('data-admin-del-school');
        if (await confirmDialog(`Bạn có chắc chắn muốn xóa toàn bộ Trường [${sKey}] và tất cả các lớp của trường này không?`)) {
          const res = Storage.deleteSchool(sKey);
          alertDialog(res.message);
          if (res.success) {
            CloudSync.pushSchoolsDataToCloud(Storage.getSchoolsData());
            this.render();
          }
        }
      };
    });

    // Thêm Lớp Vào Trường
    this.container.querySelectorAll('[data-admin-add-class]').forEach(btn => {
      btn.onclick = () => {
        const [sKey, grade] = btn.getAttribute('data-admin-add-class').split('|');
        const input = document.getElementById(`admin-input-add-class-${sKey}-${grade}`);
        const className = input ? input.value.trim().toUpperCase() : '';
        if (!className) {
          alertDialog('Vui lòng nhập tên lớp (ví dụ: 10A1)!');
          return;
        }
        const res = Storage.addClassToSchool(sKey, grade, className);
        alertDialog(res.message);
        if (res.success) {
          CloudSync.pushSchoolsDataToCloud(Storage.getSchoolsData());
          this.render();
        }
      };
    });

    // Xóa Lớp Khỏi Trường
    this.container.querySelectorAll('[data-admin-del-class]').forEach(btn => {
      btn.onclick = async () => {
        const [sKey, grade, cls] = btn.getAttribute('data-admin-del-class').split('|');
        if (await confirmDialog(`Bạn có chắc muốn xóa lớp ${cls} khỏi trường ${sKey} (Khối ${grade})?`)) {
          const res = Storage.deleteClassFromSchool(sKey, grade, cls);
          if (res.success) {
            CloudSync.pushSchoolsDataToCloud(Storage.getSchoolsData());
            this.render();
          }
        }
      };
    });

    // Thêm Môn Học Mới
    const formAddSubject = this.container.querySelector('#admin-form-add-subject');
    if (formAddSubject) {
      formAddSubject.onsubmit = (e) => {
        e.preventDefault();
        const input = document.getElementById('admin-input-new-subject');
        const name = input ? input.value.trim() : '';
        if (!name) return;
        const res = Storage.addSubject(name);
        alertDialog(res.message);
        if (res.success) {
          CloudSync.pushSubjectsToCloud(Storage.getSubjectsList());
          this.render();
        }
      };
    }

    // Xóa Môn Học
    this.container.querySelectorAll('[data-admin-del-subject]').forEach(btn => {
      btn.onclick = async () => {
        const name = btn.getAttribute('data-admin-del-subject');
        if (await confirmDialog(`Bạn có chắc muốn xóa môn học [${name}] không?`)) {
          const res = Storage.deleteSubject(name);
          alertDialog(res.message);
          if (res.success) {
            CloudSync.pushSubjectsToCloud(Storage.getSubjectsList());
            this.render();
          }
        }
      };
    });

    // --- PHÂN CÔNG GIẢNG DẠY GIÁO VIÊN ---
    const selectTeacher = this.container.querySelector('#admin-select-teacher-assign');
    const selectSubject = this.container.querySelector('#admin-select-subject-assign');
    const matrixContainer = this.container.querySelector('#admin-teacher-classes-matrix');
    const counterBadge = this.container.querySelector('#admin-assigned-counter');

    const updateMatrixFromTeacher = () => {
      const email = selectTeacher ? selectTeacher.value.trim() : '';
      if (!matrixContainer) return;
      const checkboxes = matrixContainer.querySelectorAll('input[type="checkbox"]');

      if (!email) {
        checkboxes.forEach(cb => { cb.checked = false; });
        if (counterBadge) counterBadge.textContent = 'Chưa chọn giáo viên';
        return;
      }

      const assigned = Storage.getTeacherAssignments(email);
      let count = 0;
      checkboxes.forEach(cb => {
        const s = cb.getAttribute('data-assign-school');
        const g = cb.getAttribute('data-assign-grade');
        const c = cb.getAttribute('data-assign-class');
        const match = assigned.some(a => a.school === s && String(a.grade) === String(g) && a.className === c);
        cb.checked = match;
        if (match) count++;
      });

      if (assigned.length > 0 && assigned[0].subject && selectSubject) {
        selectSubject.value = assigned[0].subject;
      }

      if (counterBadge) {
        counterBadge.textContent = `Đang phân công ${count} lớp`;
      }
    };

    if (selectTeacher) {
      selectTeacher.onchange = updateMatrixFromTeacher;
    }

    // Chọn tất cả lớp của 1 trường
    this.container.querySelectorAll('[data-admin-select-all-school]').forEach(btn => {
      btn.onclick = () => {
        const sKey = btn.getAttribute('data-admin-select-all-school');
        matrixContainer?.querySelectorAll(`input[data-assign-school="${sKey}"]`).forEach(cb => {
          cb.checked = true;
        });
      };
    });

    // Bỏ chọn tất cả lớp của 1 trường
    this.container.querySelectorAll('[data-admin-unselect-all-school]').forEach(btn => {
      btn.onclick = () => {
        const sKey = btn.getAttribute('data-admin-unselect-all-school');
        matrixContainer?.querySelectorAll(`input[data-assign-school="${sKey}"]`).forEach(cb => {
          cb.checked = false;
        });
      };
    });

    // Lưu Phân Công Giáo Viên
    const btnSaveAssign = this.container.querySelector('#btn-admin-save-assignment');
    if (btnSaveAssign) {
      btnSaveAssign.onclick = async () => {
        const email = selectTeacher ? selectTeacher.value.trim() : '';
        if (!email) {
          alertDialog('Vui lòng chọn Giáo viên trước khi lưu phân công!');
          return;
        }

        const subject = selectSubject ? selectSubject.value.trim() : 'Tin học';
        const checkedBoxes = matrixContainer?.querySelectorAll('input[type="checkbox"]:checked') || [];
        const assignments = [];

        checkedBoxes.forEach(cb => {
          assignments.push({
            school: cb.getAttribute('data-assign-school'),
            grade: cb.getAttribute('data-assign-grade'),
            className: cb.getAttribute('data-assign-class'),
            subject: subject
          });
        });

        Storage.saveTeacherAssignments(email, assignments);
        await CloudSync.pushTeacherAssignmentsToCloud(Storage.getAllTeacherAssignments());
        alertDialog(`✅ Đã lưu phân công giảng dạy cho Giáo viên [${email}] thành công!\nSố lớp phụ trách: ${assignments.length} lớp.`);
        this.render();
      };
    }

    // Xóa hết phân công của GV này
    const btnClearAssign = this.container.querySelector('#btn-admin-clear-assignment');
    if (btnClearAssign) {
      btnClearAssign.onclick = async () => {
        const email = selectTeacher ? selectTeacher.value.trim() : '';
        if (!email) {
          alertDialog('Vui lòng chọn Giáo viên cần xóa phân công!');
          return;
        }
        if (await confirmDialog(`Bạn có chắc muốn xóa TOÀN BỘ phân công lớp của Giáo viên [${email}]?`)) {
          Storage.saveTeacherAssignments(email, []);
          await CloudSync.pushTeacherAssignmentsToCloud(Storage.getAllTeacherAssignments());
          alertDialog(`Đã xóa phân công của [${email}].`);
          this.render();
        }
      };
    }

    // Nút Sửa phân công trên bảng tổng hợp
    this.container.querySelectorAll('[data-admin-edit-assign]').forEach(btn => {
      btn.onclick = () => {
        const email = btn.getAttribute('data-admin-edit-assign');
        if (selectTeacher) {
          selectTeacher.value = email;
          updateMatrixFromTeacher();
          selectTeacher.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      };
    });


    // 1. Cấu hình Cơ sở dữ liệu Đám mây (Cloud Database)
    const formCloud = document.getElementById('form-cloud-config');
    if (formCloud) {
      formCloud.onsubmit = async (e) => {
        e.preventDefault();
        const url = document.getElementById('cloud-cfg-url')?.value.trim() || DEFAULT_FIREBASE_DB_URL;
        const apiKey = document.getElementById('cloud-cfg-api-key')?.value.trim() || '';
        const interval = parseFloat(document.getElementById('cloud-cfg-interval')?.value || '1');

        CloudSync.saveConfig({
          enabled: true,
          databaseUrl: url,
          apiKey: apiKey,
          intervalMinutes: interval
        });

        if (apiKey) {
          const authCfg = Storage.saveFirebaseAuthConfig({ apiKey, databaseURL: url });
          await CloudSync.pushAuthConfigToCloud(authCfg, url);
          if (window.Auth && typeof window.Auth.initFirebaseAuth === 'function') {
            window.Auth.initFirebaseAuth();
          }
        }

        alertDialog(`✅ Đã lưu cấu hình Đám mây thành công!\nCơ sở dữ liệu đang kết nối: ${url}`);
        this.render();

        await CloudSync.syncAll(true);
        this.render();
      };
    }

    // Nút Kiểm tra kết nối Cloud
    const btnTest = document.getElementById('btn-cloud-test-conn');
    if (btnTest) {
      btnTest.onclick = async () => {
        const url = document.getElementById('cloud-cfg-url')?.value.trim() || '';
        if (!url) {
          alertDialog('Vui lòng nhập URL Firebase Database trước khi kiểm tra!');
          return;
        }
        btnTest.disabled = true;
        btnTest.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Đang test...';
        const res = await CloudSync.testConnection(url);
        btnTest.disabled = false;
        btnTest.innerHTML = '<i class="fa-solid fa-bolt mr-1"></i> Kiểm tra kết nối';
        alertDialog(res.message);
      };
    }

    // Nút Đồng bộ ngay
    const btnSyncNow = document.getElementById('btn-cloud-sync-now');
    if (btnSyncNow) {
      btnSyncNow.onclick = async () => {
        btnSyncNow.disabled = true;
        btnSyncNow.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Đang đồng bộ...';
        await CloudSync.syncAll(true);
        btnSyncNow.disabled = false;
        btnSyncNow.innerHTML = '<i class="fa-solid fa-arrows-rotate mr-1"></i> Đồng bộ ngay';
        this.render();
      };
    }

    // Nút Đẩy dữ liệu lên Cloud
    const btnPush = document.getElementById('btn-cloud-push-all');
    if (btnPush) {
      btnPush.onclick = async () => {
        await CloudSync.pushAllLocalToCloud();
        this.render();
      };
    }

    // Nút Kéo dữ liệu từ Cloud về
    const btnPull = document.getElementById('btn-cloud-pull-all');
    if (btnPull) {
      btnPull.onclick = async () => {
        await CloudSync.pullAllCloudToLocal();
        this.render();
      };
    }

    // 2. Cấu hình Archive.org S3
    const formArchive = document.getElementById('form-archive-config');
    if (formArchive) {
      formArchive.onsubmit = async (e) => {
        e.preventDefault();
        const identifier = document.getElementById('archive-cfg-identifier')?.value.trim() || 'tinhoc-hub-thpt';
        let baseUrl = document.getElementById('archive-cfg-base-url')?.value.trim() || `https://archive.org/cors/${identifier}/`;

        if (baseUrl.includes('archive.org/download/')) {
          baseUrl = baseUrl.replace('archive.org/download/', 'archive.org/cors/');
        }
        if (!baseUrl.endsWith('/')) baseUrl += '/';

        const btnSave = document.getElementById('btn-save-archive-s3');
        if (btnSave) {
          btnSave.disabled = true;
          btnSave.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang đồng bộ lên Cloud...';
        }

        const updated = Storage.saveVideoConfig({
          archiveAccessKey: '',
          archiveSecretKey: '',
          archiveIdentifier: identifier,
          videoBaseUrl: baseUrl
        }, false);

        const ok = await CloudSync.pushVideoConfigToCloud(updated);

        if (btnSave) {
          btnSave.disabled = false;
          btnSave.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Lưu Cấu Hình Video Lên Cloud';
        }

        if (ok) {
          alertDialog('✅ Đã lưu cấu hình video lên máy chủ đám mây thành công!\n\nLưu ý: Khóa S3 Archive.org được quản lý tập trung và an toàn trên Cloudflare Worker Secrets.');
        } else {
          alertDialog('⚠️ Đã lưu cục bộ trên máy này nhưng chưa kết nối được tới máy chủ Cloud.');
        }
        this.render();
      };

      // Tự động lưu ngầm cấu hình video khi Admin nhập xong ô Identifier hoặc BaseUrl
      const saveS3InputsSilently = () => {
        const identifier = document.getElementById('archive-cfg-identifier')?.value.trim() || 'tinhoc-hub-thpt';
        let baseUrl = document.getElementById('archive-cfg-base-url')?.value.trim() || `https://archive.org/cors/${identifier}/`;
        if (baseUrl.includes('archive.org/download/')) {
          baseUrl = baseUrl.replace('archive.org/download/', 'archive.org/cors/');
        }
        if (!baseUrl.endsWith('/')) baseUrl += '/';
        const cfg = Storage.saveVideoConfig({
          archiveAccessKey: '',
          archiveSecretKey: '',
          archiveIdentifier: identifier,
          videoBaseUrl: baseUrl
        });
        CloudSync.pushVideoConfigToCloud(cfg);
      };

      ['archive-cfg-identifier', 'archive-cfg-base-url'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener('change', saveS3InputsSilently);
          el.addEventListener('blur', saveS3InputsSilently);
        }
      });
    }

    // Kiểm tra tính hợp lệ của Khóa S3 API Archive.org qua Worker
    const btnTestS3 = document.getElementById('btn-test-archive-s3');
    if (btnTestS3) {
      btnTestS3.onclick = async () => {
        btnTestS3.disabled = true;
        btnTestS3.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Đang kiểm tra Worker...';
        try {
          const res = await apiJson('/api/archive/status');
          const data = res.data;
          if (res.ok && data.configured) {
            alertDialog(`✅ KẾT NỐI S3 WORKER SẴN SÀNG!\n\n• Bucket: ${data.identifier}\n• Trạng thái Worker Secrets: Khóa S3 đã được nạp an toàn trên Cloudflare Worker.`);
          } else if (res.ok && !data.configured) {
            alertDialog(`⚠️ KHÓA S3 CHƯA ĐƯỢC THIẾT LẬP TRÊN WORKER!\n\nWorker chưa nhận diện được ARCHIVE_S3_ACCESS hoặc ARCHIVE_S3_SECRET.\n👉 Quản trị viên vui lòng cấu hình bằng lệnh:\nwrangler secret put ARCHIVE_S3_ACCESS\nwrangler secret put ARCHIVE_S3_SECRET`);
          } else {
            alertDialog(`❌ Không thể kiểm tra: ${data.message || res.statusText}`);
          }
        } catch (err) {
          alertDialog(`❌ Lỗi kết nối tới Worker: ${err.message}`);
        } finally {
          btnTestS3.disabled = false;
          btnTestS3.innerHTML = '<i class="fa-solid fa-key mr-1"></i> Kiểm Tra Kết Nối S3 Worker';
        }
      };
    }

    // Quét file đã có trên Archive.org qua Worker API
    const btnCheckRemote = document.getElementById('btn-archive-check-remote');
    if (btnCheckRemote) {
      btnCheckRemote.onclick = async () => {
        const id = document.getElementById('archive-cfg-identifier')?.value.trim() || 'tinhoc-hub-thpt';
        btnCheckRemote.disabled = true;
        btnCheckRemote.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Đang quét qua Worker...';

        try {
          const res = await apiJson('/api/archive/files');
          if (!res.ok) {
            throw new Error(res.data.message || `Mã lỗi HTTP ${res.status}`);
          }
          const data = res.data;
          const files = Array.isArray(data.files) ? data.files : [];
          this.remoteArchiveFiles.clear();
          let count = 0;
          files.forEach(name => {
            if (name) {
              this.remoteArchiveFiles.add(String(name).toLowerCase());
              count++;
            }
          });

          alertDialog(`✅ Đã quét xong Bucket [${data.identifier || id}] qua Worker!\nTìm thấy ${count} file đã lưu trữ trên Archive.org.`);
        } catch (err) {
          alertDialog(`⚠️ Không thể quét tệp từ Archive.org: ${err.message}\n(Lưu ý: Nếu đây là bucket mới toanh chưa tải file nào thì Archive.org sẽ chưa có metadata, bạn hãy bấm Tải Lên file đầu tiên để tự động khởi tạo bucket).`);
        } finally {
          btnCheckRemote.disabled = false;
          btnCheckRemote.innerHTML = '<i class="fa-solid fa-magnifying-glass mr-1"></i> Quét File Đã Có Trên Archive.org';
          this.render();
        }
      };
    }

    // Xử lý chọn thư mục video
    const btnPickFolder = document.getElementById('btn-pick-archive-folder');
    const inputFolder = document.getElementById('input-archive-folder');
    if (btnPickFolder && inputFolder) {
      btnPickFolder.onclick = () => inputFolder.click();
      inputFolder.onchange = (e) => this.handleLocalFilesSelected(e.target.files);
    }

    // Xử lý chọn file video
    const btnPickFiles = document.getElementById('btn-pick-archive-files');
    const inputFiles = document.getElementById('input-archive-files');
    if (btnPickFiles && inputFiles) {
      btnPickFiles.onclick = () => inputFiles.click();
      inputFiles.onchange = (e) => this.handleLocalFilesSelected(e.target.files);
    }

    // Xử lý Drag & Drop trên dropzone
    const dropzone = document.getElementById('archive-dropzone');
    if (dropzone) {
      ['dragenter', 'dragover'].forEach(name => {
        dropzone.addEventListener(name, (e) => {
          e.preventDefault();
          dropzone.classList.add('border-blue-500', 'bg-blue-50/50', 'dark:bg-blue-950/40');
        });
      });
      ['dragleave', 'drop'].forEach(name => {
        dropzone.addEventListener(name, (e) => {
          e.preventDefault();
          dropzone.classList.remove('border-blue-500', 'bg-blue-50/50', 'dark:bg-blue-950/40');
        });
      });
      dropzone.addEventListener('drop', (e) => {
        const files = e.dataTransfer?.files;
        if (files && files.length > 0) {
          this.handleLocalFilesSelected(files);
        }
      });
    }

    // Filter khối lớp
    this.container.querySelectorAll('[data-video-filter-grade]').forEach(btn => {
      btn.onclick = () => {
        this.videoGradeFilter = btn.getAttribute('data-video-filter-grade');
        this.render();
      };
    });

    // Tìm kiếm video
    const inputSearch = document.getElementById('input-archive-search');
    if (inputSearch) {
      inputSearch.oninput = (e) => {
        this.videoSearchQuery = e.target.value;
        const tbody = this.container.querySelector('tbody');
        if (tbody) {
          const manifestVideos = this.getManifestVideos();
          const uploadedRecord = Storage.getVideoConfig().uploadedVideos || {};
          tbody.innerHTML = this.renderVideoRowsHtml(manifestVideos, uploadedRecord);
          this.bindRowEvents();
        }
      };
    }

    // Bắt đầu Batch Upload
    const btnBatch = document.getElementById('btn-start-batch-upload');
    if (btnBatch) {
      btnBatch.onclick = () => this.startBatchUpload();
    }

    // Tạm dừng / Tiếp tục
    const btnPauseResume = document.getElementById('btn-pause-resume-upload');
    if (btnPauseResume) {
      btnPauseResume.onclick = () => {
        this.isPaused = !this.isPaused;
        this.render();
        if (!this.isPaused && this.isUploading) {
          this.processNextInQueue();
        }
      };
    }

    // Hủy bỏ upload
    const btnCancel = document.getElementById('btn-cancel-upload');
    if (btnCancel) {
      btnCancel.onclick = async () => {
        if (await confirmDialog('Bạn có chắc chắn muốn hủy bỏ tiến trình tải lên?')) {
          if (this.currentXhr) {
            this.currentXhr.abort();
            this.currentXhr = null;
          }
          this.isUploading = false;
          this.isPaused = false;
          this.uploadQueue = [];
          this.render();
        }
      };
    }

    this.bindRowEvents();

    // 3. Cấu hình bảo mật hệ thống
    const formAdmin = document.getElementById('form-admin-config');
    if (formAdmin) {
      formAdmin.onsubmit = (e) => {
        e.preventDefault();
        const teacherCode = document.getElementById('admin-input-teacher-code')?.value || '';
        const adminCode = document.getElementById('admin-input-admin-code')?.value || '';
        const adminEmail = document.getElementById('admin-input-admin-email')?.value || '';
        const clientId = document.getElementById('admin-input-client-id')?.value || '';

        Storage.saveAdminConfig({
          teacherSecretCode: teacherCode.trim(),
          adminSecretCode: adminCode.trim(),
          adminEmail: adminEmail.trim()
        });

        if (clientId.trim()) {
          const val = clientId.trim();
          if (val.startsWith('AIza')) {
            const authCfg = Storage.saveFirebaseAuthConfig({ apiKey: val });
            if (window.CloudSync && typeof window.CloudSync.pushAuthConfigToCloud === 'function') {
              window.CloudSync.pushAuthConfigToCloud(authCfg);
            }
            if (Auth.initFirebaseAuth) Auth.initFirebaseAuth();
          } else if (val.includes('googleusercontent.com')) {
            Storage.saveAdminConfig({ googleClientId: val });
          } else {
            alertDialog('Lưu ý: Mã Firebase Web API Key phải bắt đầu bằng "AIzaSy...". Vui lòng kiểm tra lại!');
          }
        }

        alertDialog('Đã lưu cấu hình hệ thống thành công!');
        this.render();
      };
    }

    // Xử lý làm mới và duyệt/từ chối yêu cầu cấp quyền
    this.container.querySelector('#btn-admin-refresh-role-requests')?.addEventListener('click', async () => {
      await this.loadRoleRequests();
      this.render();
    });

    this.container.querySelectorAll('[data-admin-approve-role-req]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const uid = btn.getAttribute('data-admin-approve-role-req');
        const role = btn.getAttribute('data-req-role') || 'teacher';
        const email = btn.getAttribute('data-req-email') || '';
        await this.approveRoleRequest(uid, role, email);
      });
    });

    this.container.querySelectorAll('[data-admin-reject-role-req]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const uid = btn.getAttribute('data-admin-reject-role-req');
        await this.rejectRoleRequest(uid);
      });
    });

    // Đổi vai trò thành viên từ dropdown
    this.container.querySelectorAll('[data-user-role-select]').forEach(select => {
      select.addEventListener('change', async (e) => {
        const email = select.getAttribute('data-user-role-select');
        const newRole = e.target.value;
        Storage.updateAccountRole(email, newRole);

        // Đồng bộ vai trò lên máy chủ /roles/$uid
        const accounts = Storage.getAccountsList();
        const acc = accounts.find(a => (a.email && a.email === email) || (a.username && a.username === email) || a.uid === email);
        const targetUid = acc?.uid || email;
        if (targetUid) {
          try {
            await dbPut(`roles/${encodeURIComponent(targetUid)}`, {
                role: newRole,
                updatedAt: new Date().toISOString(),
                approvedBy: Auth.currentUser?.uid || 'admin'
              });
          } catch (err) {
            console.warn('Lỗi đồng bộ role lên RTDB:', err);
          }
        }

        alertDialog(`Đã cập nhật vai trò của ${email} thành [${newRole.toUpperCase()}]!`);
        this.render();
      });
    });

    // Làm mới danh sách user
    // Làm mới danh sách user
    this.container.querySelector('#btn-admin-refresh-users')?.addEventListener('click', () => {
      this.render();
    });

    // --- BỘ LỌC TÀI KHOẢN ---
    const searchUserEl = this.container.querySelector('#admin-search-users');
    if (searchUserEl) {
      searchUserEl.addEventListener('input', (e) => {
        this.userSearchQuery = e.target.value;
        this.render();
      });
    }

    const filterRoleEl = this.container.querySelector('#admin-filter-user-role');
    if (filterRoleEl) {
      filterRoleEl.addEventListener('change', (e) => {
        this.userRoleFilter = e.target.value;
        this.render();
      });
    }

    const filterSchoolEl = this.container.querySelector('#admin-filter-user-school');
    if (filterSchoolEl) {
      filterSchoolEl.addEventListener('change', (e) => {
        this.userSchoolFilter = e.target.value;
        this.render();
      });
    }

    // Nút Thêm Tài Khoản Mới
    this.container.querySelector('#btn-admin-add-user')?.addEventListener('click', () => {
      this.openUserEditorModal(null);
    });

    // Nút Sửa Tài Khoản
    this.container.querySelectorAll('[data-admin-edit-user]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-admin-edit-user');
        const accounts = Storage.getAccountsList();
        const user = accounts.find(a => (a.email && a.email === key) || (a.username && a.username === key) || a.uid === key);
        if (user) {
          this.openUserEditorModal(user);
        } else {
          alertDialog('Không tìm thấy tài khoản: ' + key);
        }
      });
    });

    // Nút Xóa Tài Khoản
    this.container.querySelectorAll('[data-admin-delete-user]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const key = btn.getAttribute('data-admin-delete-user');
        const accounts = Storage.getAccountsList();
        const user = accounts.find(a => (a.email && a.email === key) || (a.username && a.username === key) || a.uid === key);
        const currentUser = Auth.getCurrentUser();
        const isSelf = currentUser && ((currentUser.email && currentUser.email === key) || currentUser.uid === key);

        if (isSelf) {
          if (!await confirmDialog('CẢNH BÁO NGUY HIỂM: Thầy/Cô đang chuẩn bị xóa CHÍNH TÀI KHOẢN ADMIN đang đăng nhập hiện tại! Sau khi xóa, Thầy/Cô sẽ bị đăng xuất ngay lập tức. Có chắc chắn muốn xóa không?')) {
            return;
          }
        } else {
          if (!await confirmDialog(`Thầy/Cô có chắc chắn muốn xóa vĩnh viễn tài khoản [${user?.fullName || key}] không?\n\nToàn bộ dữ liệu của tài khoản này trên thiết bị và Cloud Firebase sẽ bị xóa hoàn toàn.`)) {
            return;
          }
        }

        const res = Storage.deleteAccount(key);
        alertDialog(res.message);
        if (res.success) {
          if (isSelf) {
            Auth.logout();
            location.reload();
          } else {
            this.render();
          }
        }
      });
    });

    // Nút Xuất Danh Sách Tài Khoản
    this.container.querySelector('#btn-admin-export-users')?.addEventListener('click', () => {
      const accounts = Storage.getAccountsList();
      this.exportUsersToCsv(accounts);
    });

    // Submit form Sửa / Thêm Tài Khoản
    const formUserEditor = document.getElementById('form-admin-user-editor');
    if (formUserEditor) {
      formUserEditor.onsubmit = (e) => {
        e.preventDefault();
        const origId = document.getElementById('admin-user-edit-orig-id')?.value.trim();
        const fullName = document.getElementById('admin-user-edit-name')?.value.trim();
        const emailOrUser = document.getElementById('admin-user-edit-email')?.value.trim();
        const role = document.getElementById('admin-user-edit-role')?.value || 'student';
        const grade = document.getElementById('admin-user-edit-grade')?.value || '12';
        const schoolSelectVal = document.getElementById('admin-user-edit-school')?.value;
        const customSchoolVal = document.getElementById('admin-user-edit-school-custom')?.value.trim();
        const school = (schoolSelectVal === '__other__' ? customSchoolVal : schoolSelectVal) || '';

        const classSelectVal = document.getElementById('admin-user-edit-class')?.value;
        const customClassVal = document.getElementById('admin-user-edit-class-custom')?.value.trim();
        const className = (classSelectVal === '__other__' ? customClassVal : classSelectVal) || '';

        if (!fullName || !emailOrUser) {
          alertDialog('Vui lòng điền đầy đủ Họ và tên cùng Email/Tên tài khoản!');
          return;
        }

        if (origId) {
          // Cập nhật tài khoản hiện có
          const res = Storage.updateAccount(origId, {
            fullName,
            email: emailOrUser.includes('@') ? emailOrUser : undefined,
            username: !emailOrUser.includes('@') ? emailOrUser : undefined,
            role,
            grade,
            school,
            className,
            isProfileComplete: true
          });
          alertDialog(res.message);
          if (res.success) {
            // Đồng bộ vai trò lên máy chủ /roles/$uid
            const targetUid = res.account?.uid || origId;
            if (targetUid) {
              dbPut(`roles/${encodeURIComponent(targetUid)}`, {
                  role,
                  updatedAt: new Date().toISOString(),
                  approvedBy: Auth.currentUser?.uid || 'admin'
                }).catch(() => {});
            }
            document.getElementById('modal-admin-user-editor')?.classList.add('hidden');
            document.getElementById('modal-admin-user-editor')?.classList.remove('flex');
            this.render();
          }
        } else {
          // Thêm tài khoản mới
          const accounts = Storage.getAccountsList();
          const exists = accounts.some(a => (a.email && a.email.toLowerCase() === emailOrUser.toLowerCase()) || (a.username && a.username.toLowerCase() === emailOrUser.toLowerCase()));
          if (exists) {
            alertDialog(`Email hoặc tên tài khoản [${emailOrUser}] đã tồn tại trong hệ thống! Vui lòng chọn tài khoản khác.`);
            return;
          }

          const newAccount = {
            uid: genId('acc', 4),
            fullName,
            email: emailOrUser.includes('@') ? emailOrUser.toLowerCase() : '',
            username: !emailOrUser.includes('@') ? emailOrUser.toLowerCase() : '',
            role,
            grade,
            school,
            className,
            isProfileComplete: true,
            createdAt: new Date().toISOString()
          };

          Storage.saveAccount(newAccount);
          CloudSync.saveAccountToCloud(newAccount);
          alertDialog(`Đã tạo tài khoản thành công cho [${fullName}] (${role.toUpperCase()})!`);
          document.getElementById('modal-admin-user-editor')?.classList.add('hidden');
          document.getElementById('modal-admin-user-editor')?.classList.remove('flex');
          this.render();
        }
      };
    }

    // --- BỘ LỌC KẾT QUẢ BÀI THI ---
    const searchResEl = this.container.querySelector('#admin-search-results');
    if (searchResEl) {
      searchResEl.addEventListener('input', (e) => {
        this.resultSearchQuery = e.target.value;
        this.render();
      });
    }

    const filterResGradeEl = this.container.querySelector('#admin-filter-result-grade');
    if (filterResGradeEl) {
      filterResGradeEl.addEventListener('change', (e) => {
        this.resultGradeFilter = e.target.value;
        this.render();
      });
    }

    const filterResSchoolEl = this.container.querySelector('#admin-filter-result-school');
    if (filterResSchoolEl) {
      filterResSchoolEl.addEventListener('change', (e) => {
        this.resultSchoolFilter = e.target.value;
        this.render();
      });
    }

    const filterResStatusEl = this.container.querySelector('#admin-filter-result-status');
    if (filterResStatusEl) {
      filterResStatusEl.addEventListener('change', (e) => {
        this.resultStatusFilter = e.target.value;
        this.render();
      });
    }

    // Nút Sửa Kết Quả Bài Thi
    this.container.querySelectorAll('[data-admin-edit-result]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-admin-edit-result');
        this.openResultEditorModal(id);
      });
    });

    // Nút Xóa Kết Quả Bài Thi
    this.container.querySelectorAll('[data-admin-delete-result]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-admin-delete-result');
        const history = Storage.getExamHistory();
        const item = history.find(h => String(h.id) === String(id));
        if (!await confirmDialog(`Thầy/Cô có chắc chắn muốn xóa vĩnh viễn kết quả bài thi này của thí sinh [${item?.studentName || 'Thí sinh'}] (${item?.score || 0} điểm)?`)) {
          return;
        }
        const res = Storage.deleteExamResult(id);
        alertDialog(res.message);
        if (res.success) {
          this.render();
        }
      });
    });

    // Nút Xóa Toàn Bộ Bài Thi Đang Lọc
    this.container.querySelector('#btn-admin-delete-filtered-results')?.addEventListener('click', async () => {
      const history = Storage.getExamHistory();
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
        alertDialog('Không có bài thi nào khớp với bộ lọc hiện tại để xóa!');
        return;
      }

      if (!await confirmDialog(`CẢNH BÁO NGUY HIỂM: Thầy/Cô có chắc chắn muốn xóa vĩnh viễn ${filtered.length} bài thi đang được lọc không?\n\nHành động này sẽ xóa dữ liệu cả trên thiết bị và Firebase Cloud, không thể khôi phục!`)) {
        return;
      }

      const idsToDelete = filtered.map(f => f.id);
      const res = Storage.deleteExamResultsBulk(idsToDelete);
      alertDialog(res.message);
      if (res.success) {
        this.render();
      }
    });

    // Nút Xuất Excel Kết Quả Bài Thi
    this.container.querySelector('#btn-admin-export-results-excel')?.addEventListener('click', () => {
      const history = Storage.getExamHistory();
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
      this.exportResultsToCsv(filtered);
    });

    // Submit form Sửa Kết Quả Bài Thi
    const formResultEditor = document.getElementById('form-admin-result-editor');
    if (formResultEditor) {
      formResultEditor.onsubmit = (e) => {
        e.preventDefault();
        const id = document.getElementById('admin-result-edit-id')?.value;
        const studentName = document.getElementById('admin-result-edit-name')?.value.trim();
        const schoolSelectVal = document.getElementById('admin-result-edit-school')?.value;
        const customSchoolVal = document.getElementById('admin-result-edit-school-custom')?.value.trim();
        const studentSchool = (schoolSelectVal === '__other__' ? customSchoolVal : schoolSelectVal) || '';

        const classSelectVal = document.getElementById('admin-result-edit-class')?.value;
        const customClassVal = document.getElementById('admin-result-edit-class-custom')?.value.trim();
        const studentClass = (classSelectVal === '__other__' ? customClassVal : classSelectVal) || '';
        const grade = document.getElementById('admin-result-edit-grade')?.value;
        const score = parseFloat(document.getElementById('admin-result-edit-score')?.value);
        const correctCount = parseInt(document.getElementById('admin-result-edit-correct')?.value, 10);
        const totalQuestions = parseInt(document.getElementById('admin-result-edit-total')?.value, 10);
        const violationCount = parseInt(document.getElementById('admin-result-edit-violations')?.value, 10) || 0;
        const isDisqualified = document.getElementById('admin-result-edit-disqualified')?.checked || false;
        const teacherNote = document.getElementById('admin-result-edit-note')?.value.trim();

        if (isNaN(score) || score < 0 || score > 10) {
          alertDialog('Điểm số phải nằm trong khoảng từ 0.0 đến 10.0!');
          return;
        }

        const res = Storage.updateExamResult(id, {
          studentName,
          studentClass,
          studentSchool,
          grade,
          score,
          correctCount: isNaN(correctCount) ? undefined : correctCount,
          totalQuestions: isNaN(totalQuestions) ? undefined : totalQuestions,
          violationCount,
          isDisqualified,
          teacherNote
        });

        alertDialog(res.message);
        if (res.success) {
          document.getElementById('modal-admin-result-editor')?.classList.add('hidden');
          document.getElementById('modal-admin-result-editor')?.classList.remove('flex');
          this.render();
        }
      };
    }


    // Xuất backup
    this.container.querySelector('#btn-admin-export-backup')?.addEventListener('click', () => {
      const backupData = Storage.exportBackup();
      const blob = new Blob([backupData], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `TinHocHub_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    });

    // Nhập backup
    const importBtn = this.container.querySelector('#btn-admin-import-backup');
    const importFileInput = this.container.querySelector('#input-admin-import-backup');
    if (importBtn && importFileInput) {
      importBtn.addEventListener('click', () => importFileInput.click());
      importFileInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          const ok = Storage.importBackup(ev.target.result);
          if (ok) {
            alertDialog('Đã phục hồi toàn bộ dữ liệu sao lưu thành công!');
            this.render();
          } else {
            alertDialog('Tệp sao lưu không hợp lệ! Vui lòng chọn đúng tệp JSON sao lưu của TinHocHub.');
          }
        };
        reader.readAsText(file);
      });
    }

    // Xóa lịch sử thi
    this.container.querySelector('#btn-admin-clear-history')?.addEventListener('click', async () => {
      if (await confirmDialog('CẢNH BÁO: Thầy/Cô có chắc chắn muốn xóa TOÀN BỘ lịch sử bài thi và bảng xếp hạng? Hành động này không thể hoàn tác.')) {
        Storage.clearExamHistory();
        alertDialog('Đã xóa sạch lịch sử thi thử!');
        this.render();
      }
    });

    // Khôi phục gốc
    this.container.querySelector('#btn-admin-reset-all')?.addEventListener('click', async () => {
      if (await confirmDialog('NGUY HIỂM: Thầy/Cô có chắc chắn muốn khôi phục toàn bộ hệ thống về mặc định ban đầu? Mọi câu hỏi thêm/sửa và bảng điểm sẽ được đặt lại.')) {
        Storage.resetQuestionsToDefault();
        Storage.clearExamHistory();
        alertDialog('Đã đặt lại toàn bộ hệ thống về dữ liệu gốc ban đầu!');
        this.render();
      }
    });

    // --- SỰ KIỆN DUYỆT ĐÓNG GÓP TỪ GIÁO VIÊN (CÂU HỎI EXCEL & VIDEO BÀI GIẢNG) ---
    // 1. Xem chi tiết gói câu hỏi
    this.container.querySelectorAll('[data-admin-view-contrib]').forEach(btn => {
      btn.onclick = () => {
        const pkgId = btn.getAttribute('data-admin-view-contrib');
        const allPkgs = Storage.getAllTeacherContributions();
        const pkg = allPkgs.find(p => p.id === pkgId);
        if (pkg) {
          this.showContributionPreviewModal(pkg);
        } else {
          alertDialog('Không tìm thấy gói câu hỏi này!');
        }
      };
    });

    // 2. Phê duyệt gói câu hỏi
    this.container.querySelectorAll('[data-admin-approve-contrib]').forEach(btn => {
      btn.onclick = async () => {
        const pkgId = btn.getAttribute('data-admin-approve-contrib');
        if (await confirmDialog('Thầy/Cô có chắc chắn muốn phê duyệt gói câu hỏi này và đưa toàn bộ câu hỏi vào ngân hàng chung?')) {
          const user = Auth.getCurrentUser();
          const res = Storage.approveContribution(pkgId, user?.fullName || 'Admin');
          if (res.success) {
            CloudSync.pushTeacherContributionsToCloud();
            CloudSync.pushQuestionsToCloud();
            alertDialog(res.message);
            this.render();
          } else {
            alertDialog('Lỗi: ' + res.message);
          }
        }
      };
    });

    // 3. Từ chối gói câu hỏi
    this.container.querySelectorAll('[data-admin-reject-contrib]').forEach(btn => {
      btn.onclick = async () => {
        const pkgId = btn.getAttribute('data-admin-reject-contrib');
        const reason = await promptDialog('Nhập lý do từ chối gói câu hỏi này để gửi phản hồi cho Giáo viên:');
        if (reason && reason.trim()) {
          const user = Auth.getCurrentUser();
          const res = Storage.rejectContribution(pkgId, reason.trim(), user?.fullName || 'Admin');
          if (res.success) {
            CloudSync.pushTeacherContributionsToCloud();
            alertDialog(res.message);
            this.render();
          } else {
            alertDialog('Lỗi: ' + res.message);
          }
        }
      };
    });

    // 4. Phê duyệt video bài giảng
    this.container.querySelectorAll('[data-admin-approve-video]').forEach(btn => {
      btn.onclick = async () => {
        const vidId = btn.getAttribute('data-admin-approve-video');
        if (await confirmDialog('Thầy/Cô có chắc chắn muốn phê duyệt và phát hành video bài giảng này cho học sinh và giáo viên toàn trường cùng xem?')) {
          const user = Auth.getCurrentUser();
          const res = Storage.approveVideo(vidId, user?.fullName || 'Admin');
          if (res.success) {
            CloudSync.pushTeacherVideosToCloud();
            alertDialog(res.message);
            this.render();
          } else {
            alertDialog('Lỗi: ' + res.message);
          }
        }
      };
    });

    // 5. Từ chối video bài giảng
    this.container.querySelectorAll('[data-admin-reject-video]').forEach(btn => {
      btn.onclick = async () => {
        const vidId = btn.getAttribute('data-admin-reject-video');
        const reason = await promptDialog('Nhập lý do từ chối phát hành video này để gửi phản hồi cho Giáo viên:');
        if (reason && reason.trim()) {
          const user = Auth.getCurrentUser();
          const res = Storage.rejectVideo(vidId, reason.trim(), user?.fullName || 'Admin');
          if (res.success) {
            CloudSync.pushTeacherVideosToCloud();
            alertDialog(res.message);
            this.render();
          } else {
            alertDialog('Lỗi: ' + res.message);
          }
        }
      };
    });
  },
};
