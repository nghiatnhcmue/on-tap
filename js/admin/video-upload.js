/**
 * js/admin/video-upload.js — phần `AdminVideoUpload` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { getIdToken, apiJson } from '../api.js?v=20261130_320';
import { Storage } from '../storage.js?v=20261130_320';
import { alertDialog, confirmDialog } from '../ui/dialog.js?v=20261130_320';

export const AdminVideoUpload = {
  /** Lấy danh sách video trong kho R2 và đánh dấu vào remoteVideoFiles (tên viết thường). */
  async refreshRemoteVideoFiles() {
    const res = await apiJson('/api/media/files');
    if (!res.ok) {
      throw new Error(res.data.message || `Mã lỗi HTTP ${res.status}`);
    }
    const files = Array.isArray(res.data.files) ? res.data.files : [];
    this.remoteVideoFiles.clear();
    files.forEach(name => { if (name) this.remoteVideoFiles.add(String(name).toLowerCase()); });
    return { bucket: res.data.bucket || 'video-on-tap', count: res.data.objectCount ?? files.length, totalBytes: res.data.totalBytes || 0 };
  },

  bindRowEvents() {
    // Nút tải lên từng file riêng lẻ
    this.container.querySelectorAll('[data-single-upload-video]').forEach(btn => {
      btn.onclick = () => {
        const videoName = btn.getAttribute('data-single-upload-video');
        const file = this.selectedLocalFiles.get(videoName.toLowerCase());
        if (file) {
          this.uploadSingleFile(videoName, file);
        } else {
          alertDialog(`Chưa chọn file ${videoName} từ máy tính! Vui lòng chọn file trước.`);
        }
      };
    });
  },

  handleLocalFilesSelected(fileList) {
    if (!fileList || fileList.length === 0) return;
    const manifestVideos = this.getManifestVideos();
    const manifestMap = new Map();
    manifestVideos.forEach(v => {
      const vLower = v.video.toLowerCase();
      manifestMap.set(vLower, vLower);
      // Hỗ trợ Bai01.mp4 <-> K12Bai01.mp4
      if (vLower.startsWith('k12bai')) {
        manifestMap.set(vLower.replace('k12bai', 'bai'), vLower);
      }
      // Hỗ trợ TIN10-BAI01.mp4 <-> TIN10-BAI1.mp4
      manifestMap.set(vLower.replace(/bai(\d+)/, (m, d) => `bai${d.padStart(2, '0')}`), vLower);
      manifestMap.set(vLower.replace(/bai0+(\d+)/, 'bai$1'), vLower);
    });

    let matched = 0;
    Array.from(fileList).forEach(file => {
      if (file.name.toLowerCase().endsWith('.mp4')) {
        const fNameLower = file.name.toLowerCase();
        const targetVideoName = manifestMap.get(fNameLower);
        if (targetVideoName) {
          this.selectedLocalFiles.set(targetVideoName, file);
          matched++;
        }
      }
    });



    alertDialog(`📁 Đã duyệt ${fileList.length} tệp tin.\n✅ Đã ghép khớp thành công: ${matched} / ${manifestVideos.length} video bài giảng chuẩn!`);
    this.render();
  },

  async startBatchUpload() {
    const config = Storage.getVideoConfig();
    const manifestVideos = this.getManifestVideos();
    const queue = [];

    manifestVideos.forEach(v => {
      const vLower = v.video.toLowerCase();
      const file = this.selectedLocalFiles.get(vLower);
      const isAlreadyUp = !!config.uploadedVideos?.[v.video] || this.remoteVideoFiles.has(vLower);
      if (file && !isAlreadyUp) {
        queue.push({ videoName: v.video, file, lesson: v.lesson });
      }
    });

    if (queue.length === 0) {
      alertDialog('Không có video nào cần tải lên (hoặc các video đã có trong kho rồi)!');
      return;
    }

    const confirmMsg = `Chuẩn bị tải ${queue.length} video bài giảng lên kho video R2 qua Worker.
Bạn có muốn bắt đầu ngay?`;
    if (!await confirmDialog(confirmMsg)) return;

    this.uploadQueue = queue;
    this.isUploading = true;
    this.isPaused = false;
    this.uploadProgressStats = {
      totalCount: queue.length,
      currentIdx: 0,
      successCount: 0,
      failedCount: 0,
      failures: [],
      startTime: Date.now()
    };

    this.render();
    this.processNextInQueue();
  },

  async processNextInQueue() {
    if (!this.isUploading || this.isPaused) return;

    if (this.uploadQueue.length === 0) {
      this.isUploading = false;
      this.currentUploadingName = null;
      const stats = this.uploadProgressStats;
      this.render();

      if (stats.successCount === 0) {
        const firstErr = stats.failures[0] || 'Lỗi mạng hoặc Worker từ chối xác thực';
        alertDialog(`❌ TẢI LÊN THẤT BẠI!\n\nKhông có video nào được lưu vào kho (${stats.failedCount} video lỗi).\nNguyên nhân: ${firstErr}\n\n👉 Vui lòng bấm nút "Kiểm Tra Kết Nối S3 Worker" để xác thực cấu hình máy chủ.`);
      } else if (stats.failedCount > 0) {
        alertDialog(`⚠️ Đã tải lên thành công ${stats.successCount} / ${stats.totalCount} video.\nCó ${stats.failedCount} video bị lỗi (xem chi tiết ở cột Trạng thái bên dưới).`);
      } else {
        alertDialog(`🎉 Chúc mừng! Đã tải lên thành công trọn vẹn ${stats.successCount} video bài giảng lên kho video R2!\nHọc sinh trên mọi thiết bị có thể bấm xem ngay bây giờ.`);
      }
      return;
    }

    const item = this.uploadQueue.shift();
    this.currentUploadingName = item.videoName;
    this.uploadProgressStats.currentIdx++;

    const fileSize = item.file ? item.file.size : 0;
    this.updateGlobalProgress(0, item.videoName, '0', 0, fileSize);
    this.updateRowStatus(item.videoName, 'uploading', '0%');

    try {
      await this.performS3Upload(item.videoName, item.file, item.lesson);
      // Ghi nhận thành công
      const cfg = Storage.getVideoConfig();
      if (!cfg.uploadedVideos) cfg.uploadedVideos = {};
      cfg.uploadedVideos[item.videoName] = {
        uploadedAt: new Date().toISOString(),
        size: fileSize
      };
      Storage.saveVideoConfig(cfg);
      this.remoteVideoFiles.add(item.videoName.toLowerCase());
      this.uploadProgressStats.successCount++;
      this.updateRowStatus(item.videoName, 'success');
    } catch (err) {
      console.error(`Lỗi tải lên ${item.videoName}:`, err);
      this.uploadProgressStats.failedCount++;
      this.uploadProgressStats.failures.push(err.message);
      this.updateRowStatus(item.videoName, 'error', err.message);

      // Lỗi quyền (401/403) hoặc kho chưa gắn (503): dừng cả hàng đợi
      const errStr = (err.message || '').toLowerCase();
      if (errStr.includes('403') || errStr.includes('401') || errStr.includes('503') || errStr.includes('chưa được gắn')) {
        this.isUploading = false;
        this.currentUploadingName = null;
        this.uploadQueue = [];
        this.render();
        alertDialog(`❌ KHÔNG TẢI ĐƯỢC LÊN KHO VIDEO!

Chi tiết: ${err.message}

Kiểm tra: tài khoản đang đăng nhập có vai trò Giáo viên/Quản trị viên trong /roles, và Worker đã gắn bucket R2 (VIDEO_BUCKET).`);
        return;
      }
    }

    if (this.isUploading && !this.isPaused) {
      // Nghỉ 1.5 giây giữa các file để đường truyền ổn định
      setTimeout(() => this.processNextInQueue(), 1500);
    }
  },

  async uploadSingleFile(videoName, file) {
    if (!file) return;
    const confirmMsg = `Chuẩn bị tải lên video "${videoName}" lên kho video R2.\nBạn có muốn tiếp tục?`;
    if (!await confirmDialog(confirmMsg)) return;

    this.isUploading = true;
    this.currentUploadingName = videoName;
    this.updateRowStatus(videoName, 'uploading', '0%');
    this.render();

    try {
      await this.performS3Upload(videoName, file);
      const cfg = Storage.getVideoConfig();
      if (!cfg.uploadedVideos) cfg.uploadedVideos = {};
      cfg.uploadedVideos[videoName] = {
        uploadedAt: new Date().toISOString(),
        size: file.size
      };
      Storage.saveVideoConfig(cfg);
      this.remoteVideoFiles.add(videoName.toLowerCase());
      this.updateRowStatus(videoName, 'success');
      alertDialog(`✅ Tải lên thành công video "${videoName}" vào kho video!`);
    } catch (err) {
      console.error(`Lỗi tải lên ${videoName}:`, err);
      this.updateRowStatus(videoName, 'error', err.message);
      alertDialog(`❌ Tải lên thất bại: ${err.message}`);
    } finally {
      this.isUploading = false;
      this.currentUploadingName = null;
      this.render();
    }
  },

  performS3Upload(videoName, file, lessonName = '') {
    return new Promise(async (resolve, reject) => {
      try {
        const url = `/api/media/upload/${encodeURIComponent(videoName)}`;
        const idToken = await getIdToken();

        if (!idToken) {
          return reject(new Error('Người dùng chưa đăng nhập hoặc phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.'));
        }

        const xhr = new XMLHttpRequest();
        this.currentXhr = xhr;

        xhr.open('PUT', url, true);
        xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
        xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            const percent = Math.round((evt.loaded / evt.total) * 100);
            this.updateGlobalProgress(percent, videoName, `${percent}%`, evt.loaded, evt.total);
            this.updateRowStatus(videoName, 'uploading', `${percent}%`);
          }
        };

        xhr.onload = () => {
          this.currentXhr = null;
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const resData = JSON.parse(xhr.responseText);
              resolve(resData);
            } catch (e) {
              resolve({ success: true, filename: videoName });
            }
          } else {
            let errMsg = `Mã lỗi HTTP ${xhr.status}`;
            try {
              const resData = JSON.parse(xhr.responseText);
              if (resData.message) errMsg = resData.message;
            } catch (e) {}
            reject(new Error(errMsg));
          }
        };

        xhr.onerror = () => {
          this.currentXhr = null;
          reject(new Error('Lỗi kết nối mạng khi tải lên máy chủ Cloudflare Worker'));
        };

        xhr.onabort = () => {
          this.currentXhr = null;
          reject(new Error('Đã hủy tải lên'));
        };

        xhr.send(file);
      } catch (err) {
        this.currentXhr = null;
        reject(err);
      }
    });
  },
};
