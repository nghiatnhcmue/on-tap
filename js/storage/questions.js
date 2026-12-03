/**
 * js/storage/questions.js — phần `QuestionsStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261203_336';
import { genId } from '../utils.js?v=20261203_336';
import { normalizeQuestionForGrading } from '../core/grading-core.js?v=20261203_336';

export const QuestionsStore = {
  // --- QUẢN LÝ NGÂN HÀNG CÂU HỎI TÙY CHỈNH (CRUD GV & ADMIN) ---
  getCustomQuestions(grade) {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CUSTOM_QUESTIONS);
      const all = data ? JSON.parse(data) : { '10': [], '11': [], '12': [] };
      return grade ? (all[grade] || []) : all;
    } catch (e) {
      return grade ? [] : { '10': [], '11': [], '12': [] };
    }
  },

  getModifiedQuestions() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.MODIFIED_QUESTIONS);
      return data ? JSON.parse(data) : {};
    } catch (e) {
      return {};
    }
  },

  getDeletedQuestionIds() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.DELETED_QUESTIONS);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      return [];
    }
  },

  saveQuestion(questionData) {
    try {
      const grade = String(questionData.grade || '12');
      const modifiedMap = this.getModifiedQuestions();
      const customAll = this.getCustomQuestions();
      if (!customAll[grade]) customAll[grade] = [];

      if (!questionData.id) {
        // Tạo câu hỏi mới
        const newId = genId(`custom_${grade}`, 4);
        const newQ = {
          ...questionData,
          id: newId,
          isCustom: true,
          createdAt: new Date().toISOString()
        };
        customAll[grade].unshift(newQ);
        localStorage.setItem(STORAGE_KEYS.CUSTOM_QUESTIONS, JSON.stringify(customAll));
        const cs = this.getCloudSync();
        if (cs && typeof cs.pushCustomQuestionsToCloud === 'function') {
          cs.pushCustomQuestionsToCloud().catch(() => {});
        }
        return newQ;
      } else {
        // Cập nhật câu hỏi hiện có
        const id = questionData.id;
        let resQuestion = null;
        // Kiểm tra xem có phải câu hỏi tự tạo trong customAll không
        const customIdx = customAll[grade].findIndex(q => q.id === id);
        if (customIdx >= 0) {
          customAll[grade][customIdx] = {
            ...customAll[grade][customIdx],
            ...questionData,
            updatedAt: new Date().toISOString()
          };
          localStorage.setItem(STORAGE_KEYS.CUSTOM_QUESTIONS, JSON.stringify(customAll));
          resQuestion = customAll[grade][customIdx];
        } else {
          // Là câu hỏi gốc trong file JSON được sửa
          modifiedMap[id] = {
            ...questionData,
            isModified: true,
            updatedAt: new Date().toISOString()
          };
          localStorage.setItem(STORAGE_KEYS.MODIFIED_QUESTIONS, JSON.stringify(modifiedMap));
          resQuestion = modifiedMap[id];
        }
        const cs = this.getCloudSync();
        if (cs && typeof cs.pushCustomQuestionsToCloud === 'function') {
          cs.pushCustomQuestionsToCloud().catch(() => {});
        }
        return resQuestion;
      }
    } catch (e) {
      console.error('Error saving question', e);
      return null;
    }
  },

  deleteQuestion(questionId, grade) {
    try {
      grade = String(grade);
      const customAll = this.getCustomQuestions();
      if (customAll[grade]) {
        const customIdx = customAll[grade].findIndex(q => q.id === questionId);
        if (customIdx >= 0) {
          customAll[grade].splice(customIdx, 1);
          localStorage.setItem(STORAGE_KEYS.CUSTOM_QUESTIONS, JSON.stringify(customAll));
          const cs = this.getCloudSync();
          if (cs && typeof cs.pushCustomQuestionsToCloud === 'function') {
            cs.pushCustomQuestionsToCloud().catch(() => {});
          }
          return true;
        }
      }

      // Nếu là câu hỏi gốc, thêm vào danh sách deleted
      let deletedIds = this.getDeletedQuestionIds();
      if (!deletedIds.includes(questionId)) {
        deletedIds.push(questionId);
        localStorage.setItem(STORAGE_KEYS.DELETED_QUESTIONS, JSON.stringify(deletedIds));
      }

      // Xóa khỏi modified nếu có
      const modifiedMap = this.getModifiedQuestions();
      if (modifiedMap[questionId]) {
        delete modifiedMap[questionId];
        localStorage.setItem(STORAGE_KEYS.MODIFIED_QUESTIONS, JSON.stringify(modifiedMap));
      }
      const cs = this.getCloudSync();
      if (cs && typeof cs.pushCustomQuestionsToCloud === 'function') {
        cs.pushCustomQuestionsToCloud().catch(() => {});
      }
      return true;
    } catch (e) {
      console.error('Error deleting question', e);
      return false;
    }
  },

  resetQuestionsToDefault(grade = null) {
    try {
      if (grade) {
        grade = String(grade);
        const customAll = this.getCustomQuestions();
        customAll[grade] = [];
        localStorage.setItem(STORAGE_KEYS.CUSTOM_QUESTIONS, JSON.stringify(customAll));
      } else {
        localStorage.removeItem(STORAGE_KEYS.CUSTOM_QUESTIONS);
        localStorage.removeItem(STORAGE_KEYS.MODIFIED_QUESTIONS);
        localStorage.removeItem(STORAGE_KEYS.DELETED_QUESTIONS);
      }
      const cs = this.getCloudSync();
      if (cs && typeof cs.pushCustomQuestionsToCloud === 'function') {
        cs.pushCustomQuestionsToCloud().catch(() => {});
      }
      return true;
    } catch (e) {
      console.error('Error resetting questions', e);
      return false;
    }
  },

  applyCustomizations(grade, originalQuestions = []) {
    try {
      grade = String(grade);
      const deletedIds = new Set(this.getDeletedQuestionIds());
      const modifiedMap = this.getModifiedQuestions();
      const customQuestions = this.getCustomQuestions(grade);

      // 1. Lọc bỏ các câu đã bị xóa
      let result = originalQuestions.filter(q => !deletedIds.has(q.id));

      // 2. Thay thế các câu đã bị sửa
      result = result.map(q => {
        if (modifiedMap[q.id]) {
          return normalizeQuestionForGrading({ ...q, ...modifiedMap[q.id] });
        }
        return q;
      });

      // 3. Ghép các câu hỏi tự thêm mới lên đầu hoặc cùng khối.
      //    Câu Đúng/Sai giáo viên soạn (subItems) được chuẩn hóa để làm & chấm được.
      result = [...customQuestions.map(q => normalizeQuestionForGrading(q)), ...result];
      return result;
    } catch (e) {
      console.error('Error applying customizations', e);
      return originalQuestions;
    }
  },
};
