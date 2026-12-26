/**
 * js/storage/learning.js — phần `LearningStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261226_350';
import { localDay } from '../utils.js?v=20261226_350';
import { nextReview } from '../core/study-core.js?v=20261226_350';

export const LearningStore = {
  // --- NGÂN HÀNG CÂU HỎI HAY SAI (SMART MISTAKE BANK) ---
  getWrongQuestions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.WRONG_QUESTIONS);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  },

  recordWrongQuestion(question) {
    if (!question || !question.id) return;
    try {
      let list = this.getWrongQuestions();
      const idx = list.findIndex(item => item.id === question.id);
      if (idx >= 0) {
        list[idx].wrongCount = (list[idx].wrongCount || 1) + 1;
        list[idx].lastWrongAt = new Date().toISOString();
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
          wrongCount: 1,
          lastWrongAt: new Date().toISOString()
        });
      }
      if (list.length > 200) list = list.slice(0, 200);
      localStorage.setItem(STORAGE_KEYS.WRONG_QUESTIONS, JSON.stringify(list));
    } catch (e) {
      console.error('Error recording wrong question', e);
    }
  },

  markWrongQuestionResolved(questionId) {
    if (!questionId) return;
    try {
      let list = this.getWrongQuestions();
      const filtered = list.filter(item => item.id !== questionId);
      if (filtered.length !== list.length) {
        localStorage.setItem(STORAGE_KEYS.WRONG_QUESTIONS, JSON.stringify(filtered));
      }
    } catch (e) {}
  },

  clearWrongQuestions() {
    localStorage.removeItem(STORAGE_KEYS.WRONG_QUESTIONS);
    this.notifyUserProgressChanged();
  },

  // --- QUẢN LÝ CÂU HỎI ĐÃ THÀNH THẠO / ĐÃ LÀM ĐÚNG (SMART LEARNING / MASTERY) ---
  getAllMasteredQuestions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.MASTERED_QUESTIONS);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  },

  /** Như getMasteredQuestionIds() nhưng không bao giờ ném lỗi (dữ liệu localStorage hỏng -> Set rỗng). */
  getMasteredIdsSafe(grade = null, topic = null, lesson = null) {
    try {
      const ids = this.getMasteredQuestionIds(grade, topic, lesson);
      return (ids instanceof Set) ? ids : new Set(Array.isArray(ids) ? ids : []);
    } catch {
      return new Set();
    }
  },

  getMasteredQuestionIds(grade = null, topic = null, lesson = null) {
    const all = this.getAllMasteredQuestions();
    const ids = new Set();
    for (const [id, meta] of Object.entries(all)) {
      if (grade && meta.grade && String(meta.grade) !== String(grade)) continue;
      if (topic && meta.topic && meta.topic !== topic) continue;
      if (lesson && meta.lesson && meta.lesson !== lesson) continue;
      ids.add(id);
    }
    return ids;
  },

  recordMasteredAndWrongBatch(correctList = [], wrongList = []) {
    try {
      const allMastered = this.getAllMasteredQuestions();
      let wrongItems = this.getWrongQuestions();
      const wrongBefore = new Set(wrongItems.map(item => item.id));
      const resolvedIds = new Set();

      correctList.forEach(q => {
        if (!q || !q.id) return;
        allMastered[q.id] = {
          ...nextReview(allMastered[q.id], { today: localDay(), wasWrong: wrongBefore.has(q.id) }),
          masteredAt: new Date().toISOString(),
          grade: q.grade || null,
          topic: q.topic || null,
          lesson: q.lesson || null
        };
        resolvedIds.add(q.id);
      });

      if (resolvedIds.size > 0) {
        wrongItems = wrongItems.filter(item => !resolvedIds.has(item.id));
      }

      wrongList.forEach(q => {
        if (!q || !q.id) return;
        delete allMastered[q.id];
        const idx = wrongItems.findIndex(item => item.id === q.id);
        if (idx >= 0) {
          wrongItems[idx].wrongCount = (wrongItems[idx].wrongCount || 1) + 1;
          wrongItems[idx].lastWrongAt = new Date().toISOString();
        } else {
          wrongItems.unshift({
            id: q.id,
            grade: q.grade,
            topic: q.topic,
            lesson: q.lesson,
            level: q.level,
            question: q.question,
            options: q.options,
            answer: q.answer,
            wrongCount: 1,
            lastWrongAt: new Date().toISOString()
          });
        }
      });

      if (wrongItems.length > 200) wrongItems = wrongItems.slice(0, 200);

      localStorage.setItem(STORAGE_KEYS.MASTERED_QUESTIONS, JSON.stringify(allMastered));
      localStorage.setItem(STORAGE_KEYS.WRONG_QUESTIONS, JSON.stringify(wrongItems));
      this.notifyUserProgressChanged();
    } catch (e) {
      console.warn('Error in recordMasteredAndWrongBatch:', e);
    }
  },

  recordMasteredQuestion(questionId, grade = null, topic = null, lesson = null, { push = true } = {}) {
    if (!questionId) return;
    try {
      const all = this.getAllMasteredQuestions();
      const wasWrong = this.getWrongQuestions().some(item => item.id === questionId);
      all[questionId] = {
        ...nextReview(all[questionId], { today: localDay(), wasWrong }),
        masteredAt: new Date().toISOString(),
        grade: grade || null,
        topic: topic || null,
        lesson: lesson || null
      };
      localStorage.setItem(STORAGE_KEYS.MASTERED_QUESTIONS, JSON.stringify(all));
      this.markWrongQuestionResolved(questionId);
      if (push) this.notifyUserProgressChanged();
    } catch (e) {
      console.warn('Error recording mastered question:', e);
    }
  },

  removeMasteredQuestion(questionId, { push = true } = {}) {
    if (!questionId) return;
    try {
      const all = this.getAllMasteredQuestions();
      if (all[questionId]) {
        delete all[questionId];
        localStorage.setItem(STORAGE_KEYS.MASTERED_QUESTIONS, JSON.stringify(all));
        if (push) this.notifyUserProgressChanged();
      }
    } catch (e) {}
  },

  clearMasteredQuestions(grade = null, topic = null, lesson = null) {
    try {
      if (!grade && !topic && !lesson) {
        localStorage.removeItem(STORAGE_KEYS.MASTERED_QUESTIONS);
      } else {
        const all = this.getAllMasteredQuestions();
        for (const [id, meta] of Object.entries(all)) {
          let match = true;
          if (grade && meta.grade && String(meta.grade) !== String(grade)) match = false;
          if (topic && meta.topic && meta.topic !== topic) match = false;
          if (lesson && meta.lesson && meta.lesson !== lesson) match = false;
          if (match) {
            delete all[id];
          }
        }
        localStorage.setItem(STORAGE_KEYS.MASTERED_QUESTIONS, JSON.stringify(all));
      }
      this.notifyUserProgressChanged();
    } catch (e) {}
  },

  // --- GHI CHÚ CÁ NHÂN CHO TỪNG CÂU HỎI (PERSONAL NOTES) ---
  getAllQuestionNotes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.USER_NOTES);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  },

  getQuestionNote(questionId) {
    if (!questionId) return '';
    const notes = this.getAllQuestionNotes();
    return notes[questionId] || '';
  },

  saveQuestionNote(questionId, noteText) {
    if (!questionId) return;
    try {
      const notes = this.getAllQuestionNotes();
      const clean = (noteText || '').trim();
      if (clean) {
        notes[questionId] = clean;
      } else {
        delete notes[questionId];
      }
      localStorage.setItem(STORAGE_KEYS.USER_NOTES, JSON.stringify(notes));
      this.notifyUserProgressChanged();
    } catch (e) {
      console.error('Error saving question note', e);
    }
  },

  // --- CHUỖI NGÀY HỌC LIÊN TIẾP (DAILY STUDY STREAK) ---
  getStudyStreak() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STUDY_STREAK);
      if (!raw) return { streak: 0, lastDate: null, todayCount: 0 };
      const data = JSON.parse(raw);
      const todayStr = localDay();
      const yesterdayStr = localDay(-1);
      if (data.lastDate !== todayStr && data.lastDate !== yesterdayStr) {
        return { streak: 0, lastDate: data.lastDate, todayCount: 0 };
      }
      return {
        streak: data.streak || 0,
        lastDate: data.lastDate,
        todayCount: data.lastDate === todayStr ? (data.todayCount || 0) : 0
      };
    } catch (e) {
      return { streak: 0, lastDate: null, todayCount: 0 };
    }
  },

  recordDailyActivity() {
    try {
      const todayStr = localDay();
      const yesterdayStr = localDay(-1);
      const raw = localStorage.getItem(STORAGE_KEYS.STUDY_STREAK);
      let data = raw ? JSON.parse(raw) : { streak: 0, lastDate: null, todayCount: 0 };

      if (data.lastDate === todayStr) {
        data.todayCount = (data.todayCount || 0) + 1;
      } else if (data.lastDate === yesterdayStr) {
        data.streak = (data.streak || 0) + 1;
        data.lastDate = todayStr;
        data.todayCount = 1;
      } else {
        data.streak = 1;
        data.lastDate = todayStr;
        data.todayCount = 1;
      }
      localStorage.setItem(STORAGE_KEYS.STUDY_STREAK, JSON.stringify(data));
      return data;
    } catch (e) {
      return { streak: 1, lastDate: null, todayCount: 1 };
    }
  },

  // --- THỐNG KÊ LUYỆN TẬP ---
  getPracticeStats() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PRACTICE_STATS);
      return data ? JSON.parse(data) : { total: 0, correct: 0, wrong: 0 };
    } catch (e) {
      return { total: 0, correct: 0, wrong: 0 };
    }
  },

  /** `push: false`: chỉ lưu trên máy và đánh dấu chờ đẩy, nơi gọi tự đẩy sau (Đấu trường 3D trả lời rất nhanh). */
  recordPracticeResult(isCorrect, question = null, { push = true } = {}) {
    try {
      const stats = this.getPracticeStats();
      stats.total += 1;
      if (isCorrect) {
        stats.correct += 1;
        if (question?.id) {
          this.recordMasteredQuestion(question.id, question.grade, question.topic, question.lesson, { push: false });
        }
      } else {
        stats.wrong += 1;
        if (question?.id) {
          this.removeMasteredQuestion(question.id, { push: false });
          this.recordWrongQuestion(question);
        }
      }
      localStorage.setItem(STORAGE_KEYS.PRACTICE_STATS, JSON.stringify(stats));
      this.recordDailyActivity();
      if (push) this.notifyUserProgressChanged();
      else this.setProgressSyncState({ dirtyAt: Date.now() });
      return stats;
    } catch (e) {
      console.error('Error recording practice result', e);
    }
  },
};
