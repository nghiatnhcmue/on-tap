/**
 * js/admin/upload-progress.js — phần `AdminUploadProgress` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { escapeHtml } from '../utils.js?v=20261126_312';

export const AdminUploadProgress = {
  updateRowStatus(videoName, status, extra = '') {
    const vLower = (videoName || '').toLowerCase().replace(/[^a-z0-9]/g, '_');
    const cell = document.getElementById(`status-cell-${vLower}`);
    if (cell) {
      if (status === 'success') {
        cell.innerHTML = '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">🟢 Đã tải lên Archive</span>';
      } else if (status === 'error') {
        cell.innerHTML = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300" title="${escapeHtml(extra)}">🔴 Lỗi: ${escapeHtml(extra.slice(0, 35))}</span>`;
      } else if (status === 'uploading') {
        const pctStr = extra ? ` (${extra})` : '';
        cell.innerHTML = `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 animate-pulse">🔵 Đang tải lên...${pctStr}</span>`;
      }
    }
  },

  updateGlobalProgress(percent, videoName, speedMb = '0', loaded = 0, total = 0) {
    const textStatus = document.getElementById('archive-global-status-text');
    const textPercent = document.getElementById('archive-global-percent-text');
    const fillBar = document.getElementById('archive-global-progress-fill');
    const textSpeed = document.getElementById('archive-global-speed-text');
    const textCount = document.getElementById('archive-global-count-text');

    if (textStatus) {
      textStatus.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-rose-600 mr-1.5"></i> Đang tải lên: <b>${escapeHtml(videoName)}</b> (${(loaded / (1024*1024)).toFixed(1)} / ${(total / (1024*1024)).toFixed(1)} MB)`;
    }
    if (textPercent) textPercent.textContent = `${percent}%`;
    if (fillBar) fillBar.style.width = `${percent}%`;
    if (textSpeed) textSpeed.textContent = `Tốc độ: ${speedMb} MB/s`;
    if (textCount) {
      const remaining = this.uploadQueue.length;
      textCount.textContent = `Còn ${remaining} video trong hàng đợi`;
    }
  },
};
