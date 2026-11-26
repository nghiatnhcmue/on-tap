/**
 * js/admin/init.js — phần `AdminInit` của AdminManager (ghép tại js/admin-manager.js).
 * Phương thức dùng `this` = AdminManager, gọi chéo được sang các phần khác.
 */
import { Storage } from '../storage.js?v=20261126_311';
import { CloudSync } from '../cloud-sync.js?v=20261126_311';
import { loadManifest } from '../core/grade-data.js?v=20261126_311';
import { AdminManager } from './self.js?v=20261126_311';

export const AdminInit = {
  container: null,
  manifest: null,
  _manifestVideos: null,
  selectedLocalFiles: new Map(), // standardLowerFilename -> File
  uploadQueue: [],
  isUploading: false,
  isPaused: false,
  currentXhr: null,
  currentUploadingName: null,
  remoteArchiveFiles: new Set(),
  videoGradeFilter: 'all',
  videoSearchQuery: '',
  roleRequests: [],
  uploadProgressStats: { totalBytes: 0, loadedBytes: 0, startTime: 0 },
  userSearchQuery: '',
  userRoleFilter: 'all',
  userSchoolFilter: 'all',
  resultSearchQuery: '',
  resultGradeFilter: 'all',
  resultSchoolFilter: 'all',
  resultStatusFilter: 'all',

  async init(containerEl, manifest = null) {
    this.container = containerEl;
    if (manifest) {
      this.manifest = manifest;
    } else if (!this.manifest) {
      try {
        this.manifest = await loadManifest();
      } catch (e) {
        console.warn('AdminManager: Không thể tải manifest.json', e);
      }
    }
    // Đồng bộ tức thì Khóa S3 từ Cloud TRƯỚC KHI render để máy mới luôn nhận khóa ngay lập tức
    if (CloudSync && typeof CloudSync.syncVideoConfig === 'function') {
      try {
        await CloudSync.syncVideoConfig();
      } catch (e) {}
    }
    if (CloudSync && typeof CloudSync.syncTeacherContributions === 'function') {
      try {
        await Promise.all([
          CloudSync.syncTeacherContributions(),
          CloudSync.syncTeacherVideos()
        ]);
      } catch (e) {}
    }
    await this.loadRoleRequests();
    this.render();
    this.syncS3InputsFromStorage();
  },

  syncS3InputsFromStorage() {
    const cfg = Storage.getVideoConfig();
    if (!cfg) return;
    const elId = document.getElementById('archive-cfg-identifier');
    if (elId && document.activeElement !== elId && cfg.archiveIdentifier) {
      elId.value = cfg.archiveIdentifier;
    }
    const elBase = document.getElementById('archive-cfg-base-url');
    if (elBase && document.activeElement !== elBase && cfg.videoBaseUrl) {
      elBase.value = cfg.videoBaseUrl;
    }
  },

  getManifestVideos() {
    if (this._manifestVideos && this._manifestVideos.length > 0) {
      return this._manifestVideos;
    }
    const list = [];
    const manifest = this.manifest;
    if (manifest && manifest.grades) {
      ['10', '11', '12'].forEach(grade => {
        const vids = manifest.grades[grade]?.interactive_videos || {};
        Object.keys(vids).forEach(vname => {
          const v = vids[vname];
          list.push({
            grade,
            video: v.video || vname,
            lesson: v.lesson || '',
            topic: v.topic || '',
            checkpoints: Array.isArray(v.checkpoints) ? v.checkpoints : []
          });
        });
      });
    }
    this._manifestVideos = list;
    return list;
  },
};
