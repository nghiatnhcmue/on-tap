/**
 * js/storage/questions.js — phần `QuestionsStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS } from './constants.js?v=20261226_349';
import { genId } from '../utils.js?v=20261226_349';
import { normalizeQuestionForGrading } from '../core/grading-core.js?v=20261226_349';
import { isBaseQuestionId, normalizeQuestionBank, questionKey } from '../core/question-bank.js?v=20261226_349';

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

  /** Toàn bộ phần tùy biến của ngân hàng trên máy, dạng dùng cho mergeQuestionBanks(). */
  getQuestionBank() {
    let log = {};
    try {
      log = JSON.parse(localStorage.getItem(STORAGE_KEYS.QUESTION_LOG) || '{}') || {};
    } catch (e) { /* nhật ký hỏng: coi như chưa có */ }
    return normalizeQuestionBank({
      custom: this.getCustomQuestions(),
      modified: this.getModifiedQuestions(),
      deleted: this.getDeletedQuestionIds(),
      log
    });
  },

  setQuestionBank(bank) {
    localStorage.setItem(STORAGE_KEYS.CUSTOM_QUESTIONS, JSON.stringify(bank.custom));
    localStorage.setItem(STORAGE_KEYS.MODIFIED_QUESTIONS, JSON.stringify(bank.modified));
    localStorage.setItem(STORAGE_KEYS.DELETED_QUESTIONS, JSON.stringify(bank.deleted));
    localStorage.setItem(STORAGE_KEYS.QUESTION_LOG, JSON.stringify(bank.log));
  },

  /** Sửa ngân hàng trên máy rồi đẩy các câu vừa đổi lên Cloud. */
  _updateQuestionBank(change) {
    const bank = this.getQuestionBank();
    const result = change(bank, (id) => { bank.log[questionKey(id)] = Date.now(); });
    this.setQuestionBank(bank);
    this.getCloudSync()?.pushCustomQuestionsToCloud?.()?.catch?.(() => {});
    return result;
  },

  saveQuestion(questionData) {
    return this.saveQuestions([questionData])[0] || null;
  },

  /** Lưu nhiều câu trong một lượt: câu gốc (q_12_345) ghi thành bản sửa, còn lại là câu tự thêm. */
  saveQuestions(list) {
    try {
      const now = new Date().toISOString();
      return this._updateQuestionBank((bank, touch) => list.map(data => {
        const grade = ['10', '11', '12'].includes(String(data.grade)) ? String(data.grade) : '12';
        const id = data.id || genId(`custom_${grade}`, 4);
        touch(id);
        if (isBaseQuestionId(id)) {
          bank.deleted = bank.deleted.filter(d => d !== id);
          return (bank.modified[id] = { ...data, id, isModified: true, updatedAt: now });
        }
        const old = Object.values(bank.custom).flat().find(q => q.id === id);
        Object.keys(bank.custom).forEach(g => { bank.custom[g] = bank.custom[g].filter(q => q.id !== id); });
        const saved = { ...old, ...data, id, grade, isCustom: true, createdAt: old?.createdAt || data.createdAt || now, updatedAt: now };
        bank.custom[grade].unshift(saved);
        return saved;
      }));
    } catch (e) {
      console.error('Error saving question', e);
      return [];
    }
  },

  deleteQuestion(questionId) {
    try {
      return this._updateQuestionBank((bank, touch) => {
        touch(questionId);
        Object.keys(bank.custom).forEach(g => { bank.custom[g] = bank.custom[g].filter(q => q.id !== questionId); });
        delete bank.modified[questionId];
        if (isBaseQuestionId(questionId) && !bank.deleted.includes(questionId)) bank.deleted.push(questionId);
        return true;
      });
    } catch (e) {
      console.error('Error deleting question', e);
      return false;
    }
  },

  /** Đưa phần tùy biến trong tệp sao lưu trở lại. Câu không có trong tệp (soạn sau khi sao lưu) giữ nguyên. */
  restoreQuestionBank(saved) {
    const old = normalizeQuestionBank(saved);
    const updatedAt = new Date().toISOString();
    return this._updateQuestionBank((bank, touch) => {
      const inCustom = (id) => Object.values(bank.custom).flat().find(q => q.id === id);
      const changed = (now, before) => JSON.stringify(now) !== JSON.stringify(before);
      const remove = (id) => {
        Object.keys(bank.custom).forEach(g => { bank.custom[g] = bank.custom[g].filter(q => q.id !== id); });
        delete bank.modified[id];
        bank.deleted = bank.deleted.filter(d => d !== id);
        touch(id);
      };
      Object.entries(old.custom).forEach(([grade, list]) => list.filter(q => changed(inCustom(q.id), q)).forEach(q => {
        remove(q.id);
        bank.custom[grade].push({ ...q, updatedAt });
      }));
      Object.entries(old.modified).filter(([id, q]) => changed(bank.modified[id], q)).forEach(([id, q]) => {
        remove(id);
        bank.modified[id] = { ...q, updatedAt };
      });
      old.deleted.filter(id => !bank.deleted.includes(id)).forEach(id => {
        remove(id);
        bank.deleted.push(id);
      });
    });
  },

  /** Số câu tùy biến của một khối, để báo trước khi khôi phục mặc định. */
  countCustomizations(grade) {
    const bank = this.getQuestionBank();
    const inGrade = (id) => id.startsWith(`q_${grade}_`);
    return {
      custom: bank.custom[grade]?.length || 0,
      changed: Object.keys(bank.modified).filter(inGrade).length + bank.deleted.filter(inGrade).length
    };
  },

  /** Bỏ mọi câu tự thêm, đã sửa, đã xóa của một khối (hoặc cả ba khối) để về ngân hàng gốc. */
  resetQuestionsToDefault(grade = null) {
    try {
      return this._updateQuestionBank((bank, touch) => {
        const inScope = (id) => !grade || id.startsWith(`q_${grade}_`);
        (grade ? [String(grade)] : ['10', '11', '12']).forEach(g => {
          bank.custom[g].forEach(q => touch(q.id));
          bank.custom[g] = [];
        });
        Object.keys(bank.modified).filter(inScope).forEach(id => { touch(id); delete bank.modified[id]; });
        bank.deleted.filter(inScope).forEach(touch);
        bank.deleted = bank.deleted.filter(id => !inScope(id));
        return true;
      });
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
