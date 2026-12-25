/**
 * worker/grading.js — Chấm điểm phía máy chủ (Server-Authoritative Grading) cho TinHocHub.
 *
 * Lõi chấm nằm ở js/core/grading-core.js (dùng chung với bộ chấm dự phòng của client nên
 * hai nơi luôn cho cùng một điểm). File này chỉ gắn kho đáp án máy chủ làm nguồn mặc định.
 * Barem: MCQ/TLN 0.25 điểm/câu (đề bgd_2025), Đúng/Sai [0, 0.1, 0.25, 0.5, 1.0]; quy về thang 10.
 */

import { answerStore } from './data/answer_store.js';
import {
  gradeSubmission as gradeWithSources,
  normalizeShortAnswer,
  normalizeQuestionForGrading,
  checkShortAnswer,
  TIME_UP_REASON
} from '../js/core/grading-core.js';

export { normalizeShortAnswer, normalizeQuestionForGrading, checkShortAnswer, TIME_UP_REASON };

/**
 * @param {object} submissionData bài nộp của thí sinh
 * @param {{answerStore?: object, customAnswersMap?: object, expected?: object}} options nguồn đáp án (mặc định: kho máy chủ)
 */
export function gradeSubmission(submissionData, options = {}) {
  return gradeWithSources(submissionData, {
    answerStore: options.answerStore || answerStore,
    customAnswersMap: options.customAnswersMap || {},
    expected: options.expected || null
  });
}
