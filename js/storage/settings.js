/**
 * js/storage/settings.js — phần `SettingsStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261226_350';

export const SettingsStore = {
  // --- CÀI ĐẶT ---
  getSettings() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      return data ? {
        theme: 'light', // 'light' | 'dark' | 'system'
        shuffleQuestions: true, // Mặc định bật xáo trộn thứ tự câu hỏi
        shuffleOptions: true,   // Mặc định bật xáo trộn phương án A, B, C, D
        autoNext: false,
        soundEnabled: true,
        ...JSON.parse(data)
      } : {
        theme: 'light',
        shuffleQuestions: true,
        shuffleOptions: true,
        autoNext: false,
        soundEnabled: true
      };
    } catch (e) {
      console.error('Error loading settings', e);
      return { theme: 'light', shuffleQuestions: true, shuffleOptions: true, autoNext: false, soundEnabled: true };
    }
  },

  saveSettings(settings) {
    try {
      const current = this.getSettings();
      const updated = { ...current, ...settings };
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.error('Error saving settings', e);
    }
  },

  // --- CÂU HỎI ĐÃ LƯU (BOOKMARKS) ---
  getBookmarks() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.BOOKMARKS);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.error('Error loading bookmarks', e);
      return [];
    }
  },

  isBookmarked(questionId) {
    const list = this.getBookmarks();
    return list.some(item => item.id === questionId);
  },

  toggleBookmark(question) {
    try {
      let list = this.getBookmarks();
      const index = list.findIndex(item => item.id === question.id);
      let isAdded = false;

      if (index >= 0) {
        list.splice(index, 1);
        isAdded = false;
      } else {
        list.unshift({
          id: question.id,
          grade: question.grade,
          topic: question.topic,
          lesson: question.lesson,
          level: question.level,
          question: question.question,
          options: question.options,
          answer: question.answer,
          savedAt: new Date().toISOString()
        });
        isAdded = true;
      }

      localStorage.setItem(STORAGE_KEYS.BOOKMARKS, JSON.stringify(list));
      this.notifyUserProgressChanged();
      return isAdded;
    } catch (e) {
      console.error('Error toggling bookmark', e);
      return false;
    }
  },

  removeBookmark(questionId) {
    let list = this.getBookmarks();
    list = list.filter(item => item.id !== questionId);
    localStorage.setItem(STORAGE_KEYS.BOOKMARKS, JSON.stringify(list));
    this.notifyUserProgressChanged();
  },

  // --- ĐỒNG BỘ TIẾN TRÌNH HỌC TẬP CÁ NHÂN THEO TỪNG TÀI KHOẢN ---
  getUserProgressSnapshot() {
    return {
      practiceStats: this.getPracticeStats(),
      bookmarks: this.getBookmarks(),
      wrongQuestions: this.getWrongQuestions(),
      masteredQuestions: this.getAllMasteredQuestions(),
      studyStreak: this.getStudyStreak(),
      userNotes: this.getAllQuestionNotes(),
      videoProgress: this.getAllVideoProgress(),
      arena3d: this.getArena3D(),
      studyPlan: this.getStudyPlan(),
      updatedAt: new Date().toISOString()
    };
  },

  applyUserProgressSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    try {
      if (snap.practiceStats) localStorage.setItem(STORAGE_KEYS.PRACTICE_STATS, JSON.stringify(snap.practiceStats));
      if (Array.isArray(snap.bookmarks)) localStorage.setItem(STORAGE_KEYS.BOOKMARKS, JSON.stringify(snap.bookmarks));
      if (Array.isArray(snap.wrongQuestions)) localStorage.setItem(STORAGE_KEYS.WRONG_QUESTIONS, JSON.stringify(snap.wrongQuestions));
      if (snap.masteredQuestions) localStorage.setItem(STORAGE_KEYS.MASTERED_QUESTIONS, JSON.stringify(snap.masteredQuestions));
      if (snap.studyStreak) localStorage.setItem(STORAGE_KEYS.STUDY_STREAK, JSON.stringify(snap.studyStreak));
      if (snap.userNotes) localStorage.setItem(STORAGE_KEYS.USER_NOTES, JSON.stringify(snap.userNotes));
      if (snap.videoProgress) localStorage.setItem(STORAGE_KEYS.VIDEO_PROGRESS, JSON.stringify(snap.videoProgress));
      if (snap.arena3d) localStorage.setItem(STORAGE_KEYS.ARENA3D, JSON.stringify(snap.arena3d));
      if (snap.studyPlan) localStorage.setItem(STORAGE_KEYS.STUDY_PLAN, JSON.stringify(snap.studyPlan));
    } catch (e) {
      console.warn('Error applying user progress snapshot:', e);
    }
  },

  /** Tiến trình học trên máy thuộc tài khoản nào và có thay đổi chưa đẩy lên Cloud không. */
  getProgressSyncState() {
    try {
      return { owner: '', dirtyAt: 0, ...JSON.parse(localStorage.getItem(STORAGE_KEYS.PROGRESS_SYNC) || '{}') };
    } catch (e) {
      return { owner: '', dirtyAt: 0 };
    }
  },

  setProgressSyncState(patch) {
    try {
      localStorage.setItem(STORAGE_KEYS.PROGRESS_SYNC, JSON.stringify({ ...this.getProgressSyncState(), ...patch }));
    } catch (e) {}
  },

  notifyUserProgressChanged() {
    this.setProgressSyncState({ dirtyAt: Date.now() });
    try {
      const cs = this.getCloudSync();
      if (cs && typeof cs.pushUserProgressToCloud === 'function') {
        cs.pushUserProgressToCloud().catch(() => {});
      }
    } catch (e) {}
  },
};
