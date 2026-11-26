/**
 * js/storage/video.js — phần `VideoStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS, DEFAULT_ARCHIVE_ACCESS_KEY, DEFAULT_ARCHIVE_SECRET_KEY } from './constants.js?v=20261126_311';

export const VideoStore = {
  // --- CẤU HÌNH VIDEO BÀI GIẢNG & ARCHIVE.ORG S3 ---
  getVideoConfig() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.VIDEO_CONFIG);
      let parsed = data ? JSON.parse(data) : {
        archiveAccessKey: DEFAULT_ARCHIVE_ACCESS_KEY,
        archiveSecretKey: DEFAULT_ARCHIVE_SECRET_KEY,
        archiveIdentifier: 'tinhoc-hub-thpt',
        videoBaseUrl: 'https://archive.org/cors/tinhoc-hub-thpt/',
        uploadedVideos: {}
      };
      parsed.archiveAccessKey = '';
      parsed.archiveSecretKey = '';
      // Tự động chuyển đổi download/ sang cors/ để chống lỗi ERR_CONNECTION_RESET tại Việt Nam
      if (parsed.videoBaseUrl && parsed.videoBaseUrl.includes('archive.org/download/')) {
        parsed.videoBaseUrl = parsed.videoBaseUrl.replace('archive.org/download/', 'archive.org/cors/');
      }
      return parsed;
    } catch (e) {
      return {
        archiveAccessKey: DEFAULT_ARCHIVE_ACCESS_KEY,
        archiveSecretKey: DEFAULT_ARCHIVE_SECRET_KEY,
        archiveIdentifier: 'tinhoc-hub-thpt',
        videoBaseUrl: 'https://archive.org/cors/tinhoc-hub-thpt/',
        uploadedVideos: {}
      };
    }
  },

  saveVideoConfig(config, pushToCloud = true) {
    try {
      const current = this.getVideoConfig();
      const updated = {
        ...current,
        ...config,
        archiveAccessKey: '',
        archiveSecretKey: ''
      };
      // Chuẩn hóa videoBaseUrl kết thúc bằng dấu gạch chéo & dùng cors/
      if (updated.videoBaseUrl) {
        updated.videoBaseUrl = updated.videoBaseUrl.trim();
        if (updated.videoBaseUrl.includes('archive.org/download/')) {
          updated.videoBaseUrl = updated.videoBaseUrl.replace('archive.org/download/', 'archive.org/cors/');
        }
        if (!updated.videoBaseUrl.endsWith('/')) {
          updated.videoBaseUrl += '/';
        }
      }
      localStorage.setItem(STORAGE_KEYS.VIDEO_CONFIG, JSON.stringify(updated));
      if (pushToCloud) {
        const cs = this.cloudSync || (typeof window !== 'undefined' ? window.CloudSync : null);
        if (cs && typeof cs.pushVideoConfigToCloud === 'function') {
          cs.pushVideoConfigToCloud(updated).catch(() => {});
        }
      }
      return updated;
    } catch (e) {
      console.error('Error saving video config', e);
    }
  },

  getVideoBaseUrl() {
    const cfg = this.getVideoConfig();
    let url = '';
    if (cfg && cfg.videoBaseUrl && cfg.videoBaseUrl.trim()) {
      url = cfg.videoBaseUrl.trim();
    } else {
      const id = (cfg && cfg.archiveIdentifier) ? cfg.archiveIdentifier.trim() : 'tinhoc-hub-thpt';
      url = `https://archive.org/cors/${id}/`;
    }
    if (url.includes('archive.org/download/')) {
      url = url.replace('archive.org/download/', 'archive.org/cors/');
    }
    return url.endsWith('/') ? url : url + '/';
  },

  // --- TIẾN TRÌNH HỌC TẬP VIDEO TƯƠNG TÁC ---
  getVideoProgress(videoFile) {
    if (!videoFile) return null;
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_KEYS.VIDEO_PROGRESS) || '{}');
      return all[videoFile] || null;
    } catch (e) {
      return null;
    }
  },

  getAllVideoProgress() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.VIDEO_PROGRESS) || '{}');
    } catch (e) {
      return {};
    }
  },

  recordVideoProgress(videoFile, score, totalQuestions, details = []) {
    if (!videoFile) return;
    try {
      const all = this.getAllVideoProgress();
      const current = all[videoFile] || { attempts: 0, highestScore: 0, completed: false };
      const numScore = Number(score) || 0;
      const isComplete = numScore >= 5.0 || (totalQuestions > 0 && numScore > 0);
      
      all[videoFile] = {
        videoFile,
        attempts: (current.attempts || 0) + 1,
        highestScore: Math.max(current.highestScore || 0, numScore),
        lastScore: numScore,
        totalQuestions: totalQuestions || current.totalQuestions || 0,
        completed: current.completed || isComplete,
        lastAttemptDate: new Date().toISOString()
      };

      localStorage.setItem(STORAGE_KEYS.VIDEO_PROGRESS, JSON.stringify(all));
      this.notifyUserProgressChanged();
    } catch (e) {
      console.error('Error recording video progress:', e);
    }
  },

  // --- TÙY CHỈNH URL VIDEO TỪNG BÀI HỌC ---
  getCustomVideoUrls() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOM_VIDEO_URLS) || '{}');
    } catch (e) {
      return {};
    }
  },

  getCustomVideoUrl(videoFile) {
    if (!videoFile) return null;
    const all = this.getCustomVideoUrls();
    return all[videoFile] || null;
  },

  saveCustomVideoUrl(videoFile, url) {
    if (!videoFile) return;
    try {
      const all = this.getCustomVideoUrls();
      if (url && url.trim()) {
        all[videoFile] = url.trim();
      } else {
        delete all[videoFile];
      }
      localStorage.setItem(STORAGE_KEYS.CUSTOM_VIDEO_URLS, JSON.stringify(all));
      if (this.cloudSync && typeof this.cloudSync.pushCustomVideoUrlToCloud === 'function') {
        this.cloudSync.pushCustomVideoUrlToCloud(videoFile, url).catch(() => {});
      }
      return all;
    } catch (e) {
      console.error('Error saving custom video url', e);
    }
  },

  // --- CÂU HỎI & MỐC DỪNG TÙY BIẾN CHO VIDEO BÀI GIẢNG ---
  getAllCustomVideoQuestions() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOM_VIDEO_QUESTIONS) || '{}');
    } catch (e) {
      return {};
    }
  },

  getCustomVideoQuestions(grade, videoFile) {
    if (!videoFile) return null;
    try {
      grade = String(grade || '12');
      const all = this.getAllCustomVideoQuestions();
      const list = all?.[grade]?.[videoFile];
      return Array.isArray(list) ? list : null;
    } catch (e) {
      return null;
    }
  },

  saveCustomVideoQuestions(grade, videoFile, questionsList) {
    if (!videoFile) return false;
    try {
      grade = String(grade || '12');
      const all = this.getAllCustomVideoQuestions();
      if (!all[grade]) all[grade] = {};
      all[grade][videoFile] = questionsList || [];
      localStorage.setItem(STORAGE_KEYS.CUSTOM_VIDEO_QUESTIONS, JSON.stringify(all));

      if (this.cloudSync && typeof this.cloudSync.pushCustomVideoQuestionsToCloud === 'function') {
        this.cloudSync.pushCustomVideoQuestionsToCloud(grade, videoFile, questionsList).catch(() => {});
      }
      return true;
    } catch (e) {
      console.error('Error saving custom video questions', e);
      return false;
    }
  },

  resetCustomVideoQuestions(grade, videoFile) {
    if (!videoFile) return false;
    try {
      grade = String(grade || '12');
      const all = this.getAllCustomVideoQuestions();
      if (all[grade] && all[grade][videoFile]) {
        delete all[grade][videoFile];
        localStorage.setItem(STORAGE_KEYS.CUSTOM_VIDEO_QUESTIONS, JSON.stringify(all));
      }
      if (this.cloudSync && typeof this.cloudSync.deleteCustomVideoQuestionsFromCloud === 'function') {
        this.cloudSync.deleteCustomVideoQuestionsFromCloud(grade, videoFile).catch(() => {});
      }
      return true;
    } catch (e) {
      console.error('Error resetting custom video questions', e);
      return false;
    }
  },
};
