/**
 * js/storage/video.js — phần `VideoStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261129_316';
import { normalizeVideoBaseUrl } from '../core/video-url.js?v=20261129_316';

export const VideoStore = {
  // --- CẤU HÌNH KHO VIDEO BÀI GIẢNG (CLOUDFLARE R2 QUA WORKER) ---
  getVideoConfig() {
    let parsed = {};
    try {
      parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.VIDEO_CONFIG) || '{}') || {};
    } catch (e) {
      parsed = {};
    }
    // Bỏ các trường của kho Archive.org cũ (khóa S3 không bao giờ lưu ở client)
    const { archiveAccessKey, archiveSecretKey, archiveIdentifier, ...rest } = parsed;
    return {
      uploadedVideos: {},
      ...rest,
      videoBaseUrl: normalizeVideoBaseUrl(rest.videoBaseUrl)
    };
  },

  saveVideoConfig(config, pushToCloud = true) {
    try {
      const { archiveAccessKey, archiveSecretKey, archiveIdentifier, ...incoming } = config || {};
      const updated = {
        ...this.getVideoConfig(),
        ...incoming
      };
      updated.videoBaseUrl = normalizeVideoBaseUrl(updated.videoBaseUrl);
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
    return normalizeVideoBaseUrl(this.getVideoConfig().videoBaseUrl);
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

  /** Ghi cả bảng URL video riêng (dùng khi nhận từ Cloud — KHÔNG đẩy ngược lên Cloud). */
  setCustomVideoUrls(all) {
    try {
      localStorage.setItem(STORAGE_KEYS.CUSTOM_VIDEO_URLS, JSON.stringify(all && typeof all === 'object' ? all : {}));
    } catch (e) {
      console.error('Error saving custom video urls', e);
    }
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
