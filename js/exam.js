/**
 * tinhoc-hub: Exam Controller (Thi thử trực tuyến)
 * Hỗ trợ đề chuẩn Bộ GD&ĐT 2025, kiểm tra định kỳ 15p, 45p và tùy biến đề thi
 */

import { Storage } from './storage.js?v=20261226_349';
import { Auth } from './auth.js?v=20261226_349';
import { escapeHtml, genId, shuffle, formatMMSS, safeJsonParse } from './utils.js?v=20261226_349';
import { fireConfetti } from './lazy-libs.js?v=20261226_349';
import { Proctor } from './proctor.js?v=20261226_349';
import { apiJson } from './api.js?v=20261226_349';
import { renderMath, hasMathDelimiters, normalizeQuestionForGrading, filterIndependentQuestions } from './core/question.js?v=20261226_349';
import { gradeSubmission } from './core/grading-core.js?v=20261226_349';
import { alertDialog, confirmDialog } from './ui/dialog.js?v=20261226_349';
import { clipButtonHtml, bindClipButtons } from './ui/video-clip.js?v=20261226_349';

// renderMath / hasMathDelimiters dời sang js/core/question.js (re-export để giữ API cũ)
export { renderMath, hasMathDelimiters };
if (typeof window !== 'undefined') {
  window.renderMath = renderMath;
  window.hasMathDelimiters = hasMathDelimiters;
}

// Helpers an toàn: chống văng lỗi khi localStorage hoặc JSON bị hỏng
const safeGetMasteredIds = () => Storage.getMasteredIdsSafe();

export const Exam = {
  questions: [],
  examQuestions: [], // Danh sách câu đã chọn cho đề thi
  userAnswers: {},   // key: question id -> answer object
  flaggedQuestions: new Set(),
  currentIndex: 0,
  timerInterval: null,
  totalSeconds: 0,
  remainingSeconds: 0,
  examConfig: null,
  examState: 'idle', // 'idle' | 'taking' | 'submitted'
  examResult: null,
  isProctored: false,
  isDisqualified: false,
  disqualifiedReason: '',
  isSubmitting: false,
  hasSubmitted: false,
  _saveTimer: null,
  _lastNavTime: 0,

  init(containerEl, allQuestions, manifest) {
    this.container = containerEl;
    this.allQuestions = filterIndependentQuestions(allQuestions);
    this.manifest = manifest;
    if (!this._beforeUnloadHandler) {
      this._beforeUnloadHandler = () => {
        if (this.examState === 'taking') {
          this.saveCurrentSession(true);
        }
      };
      window.addEventListener('beforeunload', this._beforeUnloadHandler);
    }
    this.resetState();
  },

  resetState() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    document.body.classList.remove('in-exam');
    try {
      Proctor.stop();
    } catch {}
    if (this._onExamKeyDown) {
      window.removeEventListener('keydown', this._onExamKeyDown);
      this._onExamKeyDown = null;
    }
    this.closeSubmitConfirmationModal();
    this.examQuestions = [];
    this.userAnswers = {};
    this.flaggedQuestions = new Set();
    this.currentIndex = 0;
    this.totalSeconds = 0;
    this.remainingSeconds = 0;
    this.isUnlimitedTime = false;
    this.elapsedSeconds = 0;
    this.deadlineAt = 0;
    this.isLocked = false;
    this.closePendingSubmitPanel();
    this.examConfig = null;
    this.examState = 'idle';
    this.examResult = null;
    this.isProctored = false;
    this.isDisqualified = false;
    this.disqualifiedReason = '';
    this.isSubmitting = false;
    this.hasSubmitted = false;
    this._lastNavTime = 0;
  },

  // --- TẠO ĐỀ THI ---
  generateExam(config) {
    this.resetState();
    this.examConfig = config;
    const grade = config.grade || '12';
    const gradePool = this.allQuestions.filter(q => q.grade === grade);

    let settings = {};
    try {
      settings = Storage.getSettings() || {};
    } catch {
      settings = {};
    }
    const shouldShuffleQuestions = (config.shuffleQuestions !== undefined) ? !!config.shuffleQuestions : (settings.shuffleQuestions ?? true);
    const shouldShuffleOptions = (config.shuffleOptions !== undefined) ? !!config.shuffleOptions : (settings.shuffleOptions ?? true);

    // Cấp Mã đề thi ngẫu nhiên (3 chữ số) hoặc dùng mã cấu hình
    const examCode = config.examCode || String(Math.floor(100 + Math.random() * 900));
    this.examCode = examCode;

    const antiCheatCfg = config.antiCheat || config.room?.antiCheat || { enabled: false };
    this.isProctored = !!antiCheatCfg.enabled;
    this.maxViolations = antiCheatCfg.maxViolations || 3;
    this.isDisqualified = false;
    this.disqualifiedReason = '';

    this.examConfig = {
      ...config,
      examCode,
      shuffleQuestions: shouldShuffleQuestions,
      shuffleOptions: shouldShuffleOptions,
      antiCheat: antiCheatCfg
    };

    const hasFixedQuestions = Array.isArray(config.fixedQuestions) && config.fixedQuestions.length > 0;
    if (gradePool.length === 0 && !hasFixedQuestions) {
      this.resetState();
      alertDialog('Không có dữ liệu câu hỏi cho khối lớp này!');
      return false;
    }

    let selectedQuestions = [];

    if (hasFixedQuestions) {
      // 📝 CHẾ ĐỘ ĐỀ THI CỐ ĐỊNH (Đề GV chọn / Bộ đề thi thử EMASI)
      const cloned = config.fixedQuestions.map(q => ({ ...q }));
      if (config.preservePartOrder || config.type === 'bgd_2025') {
        const mcqs = cloned.filter(q => ['1', '2', '3', '4'].includes(String(q.level)));
        const dss = cloned.filter(q => String(q.level).toUpperCase() === 'DS');
        const others = cloned.filter(q => !['1', '2', '3', '4'].includes(String(q.level)) && String(q.level).toUpperCase() !== 'DS');
        selectedQuestions = [
          ...(shouldShuffleQuestions ? shuffle(mcqs) : mcqs),
          ...(shouldShuffleQuestions ? shuffle(dss) : dss),
          ...(shouldShuffleQuestions ? shuffle(others) : others)
        ];
      } else {
        selectedQuestions = shouldShuffleQuestions ? shuffle(cloned) : cloned;
      }
      if (config.duration === 0) {
        this.totalSeconds = 0;
        this.isUnlimitedTime = true;
        this.elapsedSeconds = 0;
        this.remainingSeconds = 0;
      } else {
        this.totalSeconds = (config.duration || 45) * 60;
        this.isUnlimitedTime = false;
      }
    } else if (config.selectedLessons && Array.isArray(config.selectedLessons) && config.selectedLessons.length > 0) {
      // 🎯 CHẾ ĐỘ MA TRẬN BÀI HỌC & TỈ LỆ ĐƯỢC THIẾT LẬP CỦA PHÒNG THI / GIÁO VIÊN
      const selectedLessons = config.selectedLessons;
      const targetTotal = config.count || (config.type === 'bgd_2025' ? 28 : 30);

      if (config.type === 'bgd_2025') {
        // Đề chuẩn Bộ GD&ĐT: Đúng 24 câu MCQ (6.0đ) + 4 câu Đúng/Sai (4.0đ) = 28 câu (10.0đ)
        const totalMatrixCount = selectedLessons.reduce((sum, item) => sum + (item.count || 1), 0) || 1;

        // Phân bổ 24 câu MCQ theo tỉ lệ các bài học đã chọn
        let mcqAllocations = selectedLessons.map(item => ({
          ...item,
          allocatedMcq: Math.max(1, Math.round(((item.count || 1) / totalMatrixCount) * 24))
        }));

        let allocatedSum = mcqAllocations.reduce((sum, item) => sum + item.allocatedMcq, 0);
        while (allocatedSum > 24) {
          const maxItem = mcqAllocations.reduce((prev, cur) => cur.allocatedMcq > prev.allocatedMcq ? cur : prev);
          if (maxItem.allocatedMcq > 1) {
            maxItem.allocatedMcq--;
            allocatedSum--;
          } else break;
        }
        while (allocatedSum < 24) {
          const minItem = mcqAllocations.reduce((prev, cur) => cur.allocatedMcq < prev.allocatedMcq ? cur : prev);
          minItem.allocatedMcq++;
          allocatedSum++;
        }

        let mcqSelected = [];
        const usedIds = new Set();

        mcqAllocations.forEach(item => {
          const lessonMcqPool = gradePool.filter(q => 
            q.topic === item.topic && 
            q.lesson === item.lesson && 
            ['1', '2', '3', '4'].includes(q.level) &&
            !usedIds.has(q.id)
          );
          const sampled = this.sampleQuestions(lessonMcqPool, Math.min(item.allocatedMcq, lessonMcqPool.length), shouldShuffleQuestions);
          sampled.forEach(q => {
            usedIds.add(q.id);
            mcqSelected.push(q);
          });
        });

        // Bù nếu các bài học được chọn không đủ 24 câu MCQ (lấy từ các bài khác trong cùng các chủ đề đã chọn)
        if (mcqSelected.length < 24) {
          const fallbackMcqPool = gradePool.filter(q => 
            selectedLessons.some(l => l.topic === q.topic) && 
            ['1', '2', '3', '4'].includes(q.level) && 
            !usedIds.has(q.id)
          );
          const needed = 24 - mcqSelected.length;
          const extra = this.sampleQuestions(fallbackMcqPool, Math.min(needed, fallbackMcqPool.length), shouldShuffleQuestions);
          extra.forEach(q => {
            usedIds.add(q.id);
            mcqSelected.push(q);
          });
        }

        // Bù từ toàn khối nếu vẫn chưa đủ 24 câu
        if (mcqSelected.length < 24) {
          const allGradeMcq = gradePool.filter(q => ['1', '2', '3', '4'].includes(q.level) && !usedIds.has(q.id));
          const needed = 24 - mcqSelected.length;
          const extra = this.sampleQuestions(allGradeMcq, Math.min(needed, allGradeMcq.length), shouldShuffleQuestions);
          extra.forEach(q => {
            usedIds.add(q.id);
            mcqSelected.push(q);
          });
        }

        // Lấy 4 câu Đúng/Sai (ưu tiên từ các bài đã chọn)
        let dsPool = gradePool.filter(q => 
          selectedLessons.some(l => l.topic === q.topic && l.lesson === q.lesson) && 
          q.level === 'DS' && 
          !usedIds.has(q.id)
        );
        if (dsPool.length < 4) {
          const allGradeDs = gradePool.filter(q => q.level === 'DS' && !usedIds.has(q.id));
          dsPool = [...dsPool, ...allGradeDs.filter(q => !dsPool.some(d => d.id === q.id))];
        }
        if (dsPool.length < 4) {
          const allDs = this.allQuestions.filter(q => q.level === 'DS' && !usedIds.has(q.id));
          dsPool = [...dsPool, ...allDs.filter(q => !dsPool.some(d => d.id === q.id))];
        }

        const dsSelected = this.sampleQuestions(dsPool, Math.min(4, dsPool.length), shouldShuffleQuestions);
        selectedQuestions = [...mcqSelected, ...dsSelected];
        this.totalSeconds = (config.duration || 50) * 60;
      } else {
        // Dạng đề tùy chọn theo bài học & tỉ lệ phân bổ số câu
        let chosenList = [];
        const usedIds = new Set();

        selectedLessons.forEach(item => {
          let pool = gradePool.filter(q => 
            q.topic === item.topic && 
            q.lesson === item.lesson && 
            !usedIds.has(q.id)
          );
          if (config.level && config.level !== 'all') {
            const levelFiltered = pool.filter(q => q.level === config.level);
            if (levelFiltered.length > 0) pool = levelFiltered;
          }
          const countToTake = item.count || 1;
          const sampled = this.sampleQuestions(pool, Math.min(countToTake, pool.length), shouldShuffleQuestions);
          sampled.forEach(q => {
            usedIds.add(q.id);
            chosenList.push(q);
          });
        });

        // Bù nếu thiếu so với targetTotal
        if (chosenList.length < targetTotal) {
          const remainingPool = gradePool.filter(q => 
            selectedLessons.some(l => l.topic === q.topic && l.lesson === q.lesson) && 
            !usedIds.has(q.id)
          );
          const needed = targetTotal - chosenList.length;
          const extra = this.sampleQuestions(remainingPool, Math.min(needed, remainingPool.length), shouldShuffleQuestions);
          extra.forEach(q => {
            usedIds.add(q.id);
            chosenList.push(q);
          });
        }

        // Bù từ toàn khối nếu vẫn thiếu
        if (chosenList.length < targetTotal) {
          const gradeRemaining = gradePool.filter(q => !usedIds.has(q.id));
          const needed = targetTotal - chosenList.length;
          const extra = this.sampleQuestions(gradeRemaining, Math.min(needed, gradeRemaining.length), shouldShuffleQuestions);
          extra.forEach(q => {
            usedIds.add(q.id);
            chosenList.push(q);
          });
        }

        if (shouldShuffleQuestions) {
          chosenList = shuffle(chosenList);
        }

        selectedQuestions = chosenList.slice(0, targetTotal);
        this.totalSeconds = (config.duration || 45) * 60;
      }
    } else if (config.type === 'bgd_2025') {
      // Đề chuẩn Bộ GD&ĐT môn Tin học (Kỳ thi Tốt nghiệp THPT):
      // Gồm ĐÚNG 2 phần, tổng cộng 28 câu = 10 điểm (Thời gian: 50 phút)
      // - Phần I: 24 câu trắc nghiệm nhiều lựa chọn = 6.0 điểm (mỗi câu 0.25đ)
      // - Phần II: 4 câu hỏi trắc nghiệm Đúng/Sai = 4.0 điểm (mỗi câu tối đa 1.0đ)
      const mcqPool = gradePool.filter(q => ['1', '2', '3', '4'].includes(q.level));
      let dsPool = gradePool.filter(q => q.level === 'DS');

      // Nếu khối đang chọn thiếu câu Đúng/Sai (ví dụ K11), lấy thêm từ ngân hàng DS của khối 12/10 để đảm bảo đủ 4 câu
      if (dsPool.length < 4) {
        const extraDs = this.allQuestions.filter(q => q.level === 'DS' && !dsPool.includes(q));
        dsPool = [...dsPool, ...extraDs];
      }

      // Lấy chính xác 24 câu MCQ (có hoặc không xáo trộn ngẫu nhiên)
      const mcqSelected = this.sampleQuestions(mcqPool, Math.min(24, mcqPool.length), shouldShuffleQuestions);
      // Lấy chính xác 4 câu Đúng/Sai
      const dsSelected = this.sampleQuestions(dsPool, Math.min(4, dsPool.length), shouldShuffleQuestions);

      selectedQuestions = [...mcqSelected, ...dsSelected];
      this.totalSeconds = (config.duration || 50) * 60;
    } else if (config.type === 'by_topic') {
      // Trộn đề theo Chủ đề cụ thể
      let pool = gradePool;
      if (config.topic && config.topic !== 'all') {
        pool = pool.filter(q => q.topic === config.topic);
      }
      if (config.excludeMastered) {
        const masteredIds = safeGetMasteredIds();
        const unmastered = pool.filter(q => !masteredIds.has(q.id));
        if (unmastered.length > 0) pool = unmastered;
      }
      const count = (config.count === 'all' || !config.count || config.count >= pool.length) ? pool.length : Math.min(config.count, pool.length);
      selectedQuestions = this.sampleQuestions(pool, count, shouldShuffleQuestions);
      if (config.duration === 0) {
        this.totalSeconds = 0;
        this.isUnlimitedTime = true;
        this.elapsedSeconds = 0;
        this.remainingSeconds = 0;
      } else {
        this.totalSeconds = (config.duration || 30) * 60;
        this.isUnlimitedTime = false;
        this.remainingSeconds = this.totalSeconds;
      }
    } else if (config.type === 'by_lesson') {
      // Trộn đề theo Bài học (1 bài hoặc kết hợp nhiều bài)
      let pool = gradePool;
      if (config.topic && config.topic !== 'all') {
        pool = pool.filter(q => q.topic === config.topic);
      }

      // Hỗ trợ chọn NHIỀU BÀI HỌC (multi-lessons)
      if (config.selectedLessons && Array.isArray(config.selectedLessons) && config.selectedLessons.length > 0) {
        pool = pool.filter(q => config.selectedLessons.some(l => (typeof l === 'string' ? l === q.lesson : l.lesson === q.lesson)));
      } else if (config.lesson && config.lesson !== 'all') {
        pool = pool.filter(q => q.lesson === config.lesson);
      }

      // Hỗ trợ CHẾ ĐỘ HỌC THÔNG MINH: Bỏ qua câu đã trả lời đúng (excludeMastered)
      if (config.excludeMastered) {
        const masteredIds = safeGetMasteredIds();
        const unmastered = pool.filter(q => !masteredIds.has(q.id));
        if (unmastered.length > 0) {
          pool = unmastered;
        }
      }

      // Hỗ trợ ÔN TOÀN BỘ CÂU HỎI (count === 'all' hoặc count >= pool.length)
      const count = (config.count === 'all' || !config.count || config.count >= pool.length) ? pool.length : Math.min(config.count, pool.length);
      selectedQuestions = this.sampleQuestions(pool, count, shouldShuffleQuestions);

      // Hỗ trợ KHÔNG GIỚI HẠN THỜI GIAN (duration === 0)
      if (config.duration === 0) {
        this.totalSeconds = 0;
        this.isUnlimitedTime = true;
        this.elapsedSeconds = 0;
        this.remainingSeconds = 0;
      } else {
        this.totalSeconds = (config.duration || 15) * 60;
        this.isUnlimitedTime = false;
        this.remainingSeconds = this.totalSeconds;
      }
    } else {
      // Đề kiểm tra định kỳ hoặc ma trận tự chọn (custom)
      let pool = gradePool;
      if (config.topic && config.topic !== 'all') {
        pool = pool.filter(q => q.topic === config.topic);
      }
      if (config.level && config.level !== 'all') {
        pool = pool.filter(q => q.level === config.level);
      }
      const count = Math.min(config.count || 30, pool.length);
      selectedQuestions = this.sampleQuestions(pool, count, shouldShuffleQuestions);
      this.totalSeconds = (config.duration || 45) * 60;
    }

    if (selectedQuestions.length === 0) {
      this.resetState();
      alertDialog('Không tìm thấy câu hỏi phù hợp với tiêu chí trộn đề đã chọn! Vui lòng chọn lại chủ đề hoặc bài học khác.');
      return false;
    }

    // Chỉ bật giám sát chống gian lận khi đề đã tạo thành công (tránh đếm vi phạm khi không có đề)
    this.examState = 'taking';
    if (this.isProctored) {
      Proctor.init(antiCheatCfg,
        (record, remaining, total) => {
          const badgeEl = document.getElementById('proctor-violation-badge');
          if (badgeEl) {
            badgeEl.innerHTML = `Vi phạm: <strong class="text-white">${Number(total) || 0}</strong>/${Number(this.maxViolations) || 0}`;
            badgeEl.className = 'text-[11px] font-mono px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold animate-pulse';
          }
          this.saveCurrentSession();
        },
        (logs) => {
          this.terminateExamDueToCheating(logs);
        }
      );
      Proctor.start();
    }

    // Chuẩn bị dữ liệu câu hỏi & xử lý xáo trộn phương án.
    // normalizeQuestionForGrading: câu Đúng/Sai giáo viên soạn (subItems) -> options + đáp án 'Đ,S,…'
    this.examQuestions = selectedQuestions.map((q, index) => {
      const item = { ...normalizeQuestionForGrading(q), examIndex: index + 1 };
      
      // Xáo trộn đáp án cho MCQ nếu tùy chọn bật (hỗ trợ cả đề phòng thi đã được máy chủ gỡ đáp án)
      if (shouldShuffleOptions && ['1', '2', '3', '4'].includes(item.level) && item.options && item.options.length === 4) {
        const indices = shuffle([0, 1, 2, 3]);
        const shuffledOptions = indices.map(i => item.options[i]);
        item.displayOptions = shuffledOptions;

        if (item.answer) {
          const correctLetter = String(item.answer).trim().toUpperCase();
          const correctIdx = ['A', 'B', 'C', 'D'].indexOf(correctLetter);
          const correctText = correctIdx !== -1 ? item.options[correctIdx] : undefined;
          const newCorrectIdx = correctText !== undefined ? shuffledOptions.indexOf(correctText) : -1;
          item.displayAnswer = newCorrectIdx !== -1 ? ['A', 'B', 'C', 'D'][newCorrectIdx] : '';
        } else {
          item.displayAnswer = '';
        }
      } else {
        item.displayOptions = item.options || [];
        item.displayAnswer = item.answer || '';
      }

      return item;
    });

    this.remainingSeconds = this.totalSeconds;
    this.examState = 'taking';
    document.body.classList.add('in-exam');
    this.saveCurrentSession(true);
    this.startTimer();
    this.renderExamInterface();
    return true;
  },

  resumeSavedSession(savedSession) {
    try {
      if (!savedSession) return false;
      if (typeof savedSession === 'string') {
        savedSession = safeJsonParse(savedSession, null);
      }
      if (!savedSession || typeof savedSession !== 'object') return false;

      const rawQuestions = Array.isArray(savedSession.examQuestions) ? savedSession.examQuestions : [];
      const validQuestions = rawQuestions.filter(q => q && typeof q === 'object' && q.id);
      if (validQuestions.length === 0) return false;

      this.resetState();
      this.examConfig = (savedSession.examConfig && typeof savedSession.examConfig === 'object')
        ? savedSession.examConfig
        : { type: 'bgd_2025', title: 'Đề thi thử Tin học', grade: '12', duration: 50 };
      this.examCode = String(savedSession.examCode || savedSession.examConfig?.examCode || '101');
      this.examQuestions = validQuestions;
      this.userAnswers = (savedSession.userAnswers && typeof savedSession.userAnswers === 'object' && !Array.isArray(savedSession.userAnswers))
        ? savedSession.userAnswers
        : {};

      let flaggedArr = [];
      if (Array.isArray(savedSession.flaggedQuestions)) {
        flaggedArr = savedSession.flaggedQuestions;
      } else if (savedSession.flaggedQuestions instanceof Set) {
        flaggedArr = [...savedSession.flaggedQuestions];
      }
      this.flaggedQuestions = new Set(flaggedArr.filter(id => id !== undefined && id !== null));

      const total = validQuestions.length;
      const rawIndex = parseInt(savedSession.currentIndex, 10);
      this.currentIndex = (Number.isFinite(rawIndex) && rawIndex >= 0 && rawIndex < total) ? rawIndex : 0;

      // Phiên "không giới hạn thời gian": bản lưu cũ không có cờ -> nhận theo duration === 0
      this.isUnlimitedTime = Boolean(savedSession.isUnlimitedTime) || this.examConfig.duration === 0;
      if (this.isUnlimitedTime) {
        const rawElapsed = parseInt(savedSession.elapsedSeconds ?? savedSession.remainingSeconds, 10);
        this.elapsedSeconds = (Number.isFinite(rawElapsed) && rawElapsed > 0) ? rawElapsed : 0;
        this.totalSeconds = 0;
        this.remainingSeconds = this.elapsedSeconds;
      } else {
        const rawTotal = parseInt(savedSession.totalSeconds, 10);
        this.totalSeconds = (Number.isFinite(rawTotal) && rawTotal > 0) ? rawTotal : 3000;

        const rawRem = parseInt(savedSession.remainingSeconds, 10);
        this.remainingSeconds = (Number.isFinite(rawRem) && rawRem > 0) ? Math.min(this.totalSeconds, rawRem) : 0;
      }

      this.isProctored = !!savedSession.isProctored;
      this.maxViolations = Number.isFinite(savedSession.maxViolations) && savedSession.maxViolations > 0 ? savedSession.maxViolations : 3;
      this.isDisqualified = Boolean(savedSession.isDisqualified);
      this.disqualifiedReason = this.isDisqualified ? String(savedSession.disqualifiedReason || '') : '';
      this.isLocked = Boolean(savedSession.isLocked) || this.isDisqualified || (!this.isUnlimitedTime && this.remainingSeconds <= 0);
      this.isSubmitting = false;
      this.hasSubmitted = false;
      this.examState = 'taking';

      if (this.isProctored) {
        const antiCheatCfg = {
          ...(this.examConfig.antiCheat || { enabled: true, maxViolations: this.maxViolations }),
          initialViolationCount: savedSession.violationCount || 0,
          initialViolationLogs: savedSession.violationLogs || []
        };
        Proctor.init(antiCheatCfg,
          (record, remaining, total) => {
            const badgeEl = document.getElementById('proctor-violation-badge');
            if (badgeEl) {
              badgeEl.innerHTML = `Vi phạm: <strong class="text-white">${total}</strong>/${this.maxViolations}`;
              badgeEl.className = 'text-[11px] font-mono px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold animate-pulse';
            }
            this.saveCurrentSession();
          },
          (logs) => {
            this.terminateExamDueToCheating(logs);
          }
        );
        if (!this.isLocked) Proctor.start();   // bài đã khóa chỉ còn việc nộp: giữ biên bản cũ, không giám sát thêm
      }

      document.body.classList.add('in-exam');
      this.saveCurrentSession(true);
      if (!this.isLocked) this.startTimer();
      this.renderExamInterface();
      if (this.isLocked) this.submitExam(true, this.disqualifiedReason || 'Hết giờ làm bài');
      return true;
    } catch (err) {
      console.error('Lỗi khôi phục phiên làm bài:', err);
      return false;
    }
  },

  /**
   * Debounced Auto-Save:
   * Debounce saving exam state to localStorage (250ms) so rapid option clicking
   * or navigation doesn't block the UI thread with synchronous disk I/O.
   * Pass immediate=true for synchronous saves on start, resume, or beforeunload.
   */
  saveCurrentSession(immediate = false) {
    if (this.examState !== 'taking' || this.hasSubmitted) return;

    const executeSave = () => {
      this._saveTimer = null;
      if (this.examState !== 'taking' || this.hasSubmitted) return;
      try {
        Storage.saveActiveExamSession({
          examConfig: this.examConfig,
          examCode: this.examCode || '101',
          examQuestions: this.examQuestions,
          userAnswers: this.userAnswers,
          flaggedQuestions: [...this.flaggedQuestions],
          currentIndex: this.currentIndex,
          totalSeconds: this.totalSeconds,
          remainingSeconds: this.remainingSeconds,
          isUnlimitedTime: !!this.isUnlimitedTime,
          elapsedSeconds: this.elapsedSeconds || 0,
          deadlineAt: this.deadlineAt || 0,
          isLocked: Boolean(this.isLocked),
          isDisqualified: Boolean(this.isDisqualified),
          disqualifiedReason: this.disqualifiedReason || '',
          isProctored: this.isProctored,
          maxViolations: this.maxViolations,
          violationCount: this.isProctored ? Proctor.violationCount : 0,
          violationLogs: this.isProctored ? Proctor.violationLogs : []
        });
      } catch (e) {
        console.warn('Lỗi lưu phiên làm bài vào Storage:', e);
      }
    };

    if (immediate) {
      if (this._saveTimer) {
        clearTimeout(this._saveTimer);
        this._saveTimer = null;
      }
      executeSave();
    } else {
      if (this._saveTimer) clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(executeSave, 250);
    }
  },

  sampleQuestions(pool, count, shouldShuffle = true) {
    if (shouldShuffle) {
      const shuffled = shuffle(pool);
      return shuffled.slice(0, count);
    }
    return pool.slice(0, count);
  },

  // --- TIMER ---
  startTimer() {
    // Tính theo mốc giờ thật: trình duyệt làm chậm setInterval khi tab chạy nền nên không được đếm từng nhịp.
    if (this.timerInterval) clearInterval(this.timerInterval);
    let savedAt = Date.now();
    const autoSave = () => {
      if (Date.now() - savedAt < 5000) return;
      savedAt = Date.now();
      this.saveCurrentSession();
    };

    if (this.isUnlimitedTime) {
      const startedAt = Date.now() - (this.elapsedSeconds || 0) * 1000;
      this.elapsedSeconds = this.elapsedSeconds || 0;
      this.updateTimerDisplay();
      this.timerInterval = setInterval(() => {
        this.elapsedSeconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
        this.remainingSeconds = this.elapsedSeconds;
        this.updateTimerDisplay();
        autoSave();
      }, 1000);
      return;
    }

    this.deadlineAt = Date.now() + this.remainingSeconds * 1000;
    this.saveCurrentSession(true);
    this.timerInterval = setInterval(() => {
      this.remainingSeconds = Math.max(0, Math.ceil((this.deadlineAt - Date.now()) / 1000));
      this.updateTimerDisplay();
      autoSave();
      if (this.remainingSeconds <= 0) this.onTimeUp();
    }, 1000);
  },

  /** Hết giờ: khóa bài làm rồi tự nộp. Đang nộp dở thì chỉ khóa; lượt nộp đó sẽ tự lo phần còn lại. */
  onTimeUp() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    this.isLocked = true;
    this.saveCurrentSession(true);
    if (this.hasSubmitted || this.isSubmitting) return;
    this.closeSubmitConfirmationModal();
    alertDialog('Hết giờ làm bài! Hệ thống sẽ tự động nộp bài.');
    this.submitExam(true, 'Hết giờ làm bài');
  },

  updateTimerDisplay() {
    const timerEl = document.getElementById('exam-timer');
    if (!timerEl) return;

    if (this.isUnlimitedTime) {
      timerEl.textContent = `${formatMMSS(this.elapsedSeconds)} (Tự do)`;
      timerEl.className = 'text-emerald-600 dark:text-emerald-400 font-bold text-lg';
      return;
    }

    timerEl.textContent = formatMMSS(this.remainingSeconds);

    // Cảnh báo màu khi còn ít thời gian
    if (this.remainingSeconds <= 60) {
      timerEl.className = 'text-rose-600 dark:text-rose-400 font-extrabold text-xl animate-pulse';
    } else if (this.remainingSeconds <= 300) {
      timerEl.className = 'text-amber-600 dark:text-amber-400 font-bold text-xl';
    } else {
      timerEl.className = 'text-blue-600 dark:text-blue-400 font-bold text-xl';
    }
  },

  // --- RENDER GIAO DIỆN PHÒNG THI ---
  renderExamInterface() {
    const total = this.examQuestions.length;
    const currentQ = this.examQuestions[this.currentIndex];
    const isFlagged = this.flaggedQuestions.has(currentQ.id);

    this.container.innerHTML = `
      <!-- Thanh công cụ phòng thi -->
      <div class="sticky top-16 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 p-2.5 sm:p-4 mb-3 sm:mb-6">
        <div class="flex items-center justify-between gap-2 sm:gap-4">
          <div class="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <span class="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-xs sm:text-sm shrink-0">
              TIN
            </span>
            <div class="min-w-0 flex-1">
              <h2 class="text-xs sm:text-sm font-bold text-slate-800 dark:text-white leading-tight truncate">
                ${escapeHtml(this.examConfig.title || 'Đề thi thử Tin học THPT')}
              </h2>
              <p class="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Khối ${escapeHtml(this.examConfig.grade)} • ${total} câu hỏi
              </p>
              <div class="flex items-center gap-1 sm:gap-1.5 flex-wrap mt-1">
                <span class="inline-flex items-center gap-1 text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 font-mono">
                  <i class="fa-solid fa-barcode text-[8px] sm:text-[9px]"></i> Mã đề: ${escapeHtml(this.examCode || '101')}
                </span>
                ${this.examConfig.topic && this.examConfig.topic !== 'all' ? `
                  <span class="inline-flex items-center gap-1 text-[9px] sm:text-[10px] font-medium px-1.5 sm:px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 truncate max-w-[140px] sm:max-w-none">
                    <i class="fa-solid fa-folder text-[8px] sm:text-[9px]"></i> ${escapeHtml(this.examConfig.topic)}
                  </span>
                ` : ''}
                ${this.examConfig.lesson && this.examConfig.lesson !== 'all' ? `
                  <span class="inline-flex items-center gap-1 text-[9px] sm:text-[10px] font-medium px-1.5 sm:px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 dark:bg-teal-900/40 dark:text-teal-300 truncate max-w-[140px] sm:max-w-none">
                    <i class="fa-solid fa-book-bookmark text-[8px] sm:text-[9px]"></i> ${escapeHtml(this.examConfig.lesson)}
                  </span>
                ` : ''}
                <span class="hidden md:inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md ${this.examConfig.shuffleQuestions ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'}">
                  <i class="fa-solid fa-shuffle text-[9px]"></i> Đảo câu: ${this.examConfig.shuffleQuestions ? 'Bật' : 'Tắt'}
                </span>
                <span class="hidden md:inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md ${this.examConfig.shuffleOptions ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'}">
                  <i class="fa-solid fa-list-check text-[9px]"></i> Đảo phương án: ${this.examConfig.shuffleOptions ? 'Bật' : 'Tắt'}
                </span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <!-- Nút mở bảng câu hỏi trên điện thoại -->
            <button id="btn-open-mobile-palette" class="lg:hidden px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] sm:text-xs font-bold flex items-center gap-1 sm:gap-1.5 shadow-sm">
              <i class="fa-solid fa-table-cells"></i>
              <span>${this.getCompletedCount()}/${total}</span>
            </button>

            <!-- Đồng hồ bấm giờ -->
            <div class="flex items-center gap-1 sm:gap-2 bg-slate-100 dark:bg-slate-800 px-2 sm:px-4 py-1.5 sm:py-2 rounded-xl border border-slate-200 dark:border-slate-700">
              <i class="fa-regular fa-clock text-slate-400 text-xs sm:text-sm"></i>
              <span id="exam-timer" class="text-blue-600 dark:text-blue-400 font-bold text-sm sm:text-xl font-mono">00:00</span>
            </div>

            <!-- Nút nộp bài -->
            <button id="btn-submit-exam" class="px-3 sm:px-5 py-1.5 sm:py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md shadow-emerald-500/20 transition flex items-center gap-1 sm:gap-1.5">
              <i class="fa-solid fa-cloud-arrow-up"></i> <span class="hidden sm:inline">Nộp bài</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Khu vực nội dung bài thi: 2 Cột (Câu hỏi + Ma trận câu hỏi) -->
      <div class="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
        
        <!-- Cột 1: Câu hỏi đang hiển thị (3 phần) -->
        <div class="lg:col-span-3 space-y-6">

          <!-- Banner Giám Sát Chống Gian Lận Đa Nền Tảng (Nếu có bật) -->
          ${this.isProctored ? `
            <div class="p-3.5 bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-sm border border-slate-700/80">
              <div class="flex items-center gap-2.5">
                <span class="w-3 h-3 rounded-full ${Proctor.violationCount > 0 ? 'bg-amber-400 animate-ping' : 'bg-emerald-400 animate-pulse'} shrink-0"></span>
                <div>
                  <span class="font-bold text-xs flex items-center flex-wrap gap-1.5 text-white">
                    <i class="fa-solid fa-shield-halved text-blue-400"></i> Giám sát đa nền tảng:
                    <span class="px-2 py-0.5 rounded bg-blue-500/20 border border-blue-400/30 text-blue-200 font-mono text-[10px]">${escapeHtml(Proctor.platform?.os || 'Thiết bị')}</span>
                  </span>
                  <span class="text-[10px] text-slate-400 block mt-0.5">
                    Chống chuyển Tab/App • Chống Split-Screen • Màn chắn chống chụp màn hình • Tự động lưu nháp
                  </span>
                </div>
              </div>

              <div class="flex items-center gap-2">
                <span id="proctor-violation-badge" class="text-[11px] font-mono px-3 py-1 rounded-xl ${Proctor.violationCount > 0 ? 'bg-rose-600 text-white font-bold animate-pulse' : 'bg-white/10 text-slate-300'}">
                  Vi phạm: <strong class="text-white">${Proctor.violationCount}</strong>/${this.maxViolations || 3}
                </span>
                ${Proctor.platform?.shouldEnforceFullscreen ? `
                  <button type="button" id="btn-toggle-fullscreen" class="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-slate-200 rounded-xl text-xs font-semibold transition border border-white/10 flex items-center gap-1">
                    <i class="fa-solid fa-expand text-[10px]"></i> Toàn màn hình
                  </button>
                ` : `
                  <span class="px-2.5 py-1 bg-emerald-500/20 text-emerald-300 rounded-xl text-[10px] font-bold border border-emerald-500/30 flex items-center gap-1">
                    <i class="fa-solid fa-lock text-[9px]"></i> ${Proctor.platform?.deviceType === 'Tablet' ? 'Chế độ Tablet An toàn' : 'Khung hình Di động An toàn'}
                  </span>
                `}
              </div>
            </div>
          ` : ''}

          <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 sm:p-8">
            
            <!-- Header câu hỏi -->
            <div class="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-100 dark:border-slate-700">
              <div class="flex items-center gap-2">
                <span class="text-base font-extrabold text-blue-600 dark:text-blue-400">
                  Câu ${this.currentIndex + 1}
                </span>
                <span class="text-xs text-slate-400">/ ${total} câu</span>
                ${this.getSectionBadge(currentQ)}
              </div>

              <button id="btn-flag-q" class="text-xs px-3 py-1.5 rounded-xl border transition flex items-center gap-1.5 ${isFlagged ? 'bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-slate-50 dark:bg-slate-700 text-slate-500 border-slate-200 dark:border-slate-600 hover:text-amber-500'}">
                <i class="${isFlagged ? 'fa-solid' : 'fa-regular'} fa-flag"></i>
                <span>${isFlagged ? 'Đã gắn cờ' : 'Gắn cờ xem lại'}</span>
              </button>
            </div>

            <!-- Nội dung câu hỏi -->
            <h3 class="text-base sm:text-lg font-bold text-slate-800 dark:text-white leading-relaxed mb-6">
              ${escapeHtml(currentQ.question)}
            </h3>

            <!-- Phương án trả lời -->
            <div id="exam-options-container">
              ${this.renderExamOptions(currentQ)}
            </div>

            <!-- Nút chuyển câu Trước / Sau -->
            <div class="mt-8 pt-4 border-t border-slate-100 dark:border-slate-700 flex items-center justify-between">
              <button id="btn-exam-prev" ${this.currentIndex === 0 ? 'disabled' : ''} class="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700 transition">
                <i class="fa-solid fa-arrow-left mr-1"></i>Câu trước
              </button>

              <button id="btn-exam-next" ${this.currentIndex === total - 1 ? 'disabled' : ''} class="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-40 transition shadow-md shadow-blue-500/20">
                Câu sau<i class="fa-solid fa-arrow-right ml-1"></i>
              </button>
            </div>
          </div>
        </div>

        <!-- Cột 2: Ma trận điều hướng câu hỏi (Palette trên Desktop/Laptop >= 1024px) -->
        <div class="hidden lg:block lg:col-span-1 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-5 sticky top-36">
          <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center justify-between">
            <span>Danh sách câu hỏi</span>
            <span class="text-blue-600 font-mono">${this.getCompletedCount()}/${total}</span>
          </h4>

          <!-- Chú giải -->
          <div class="grid grid-cols-2 gap-2 text-[11px] text-slate-500 mb-4 pb-3 border-b border-slate-100 dark:border-slate-700">
            <div class="flex items-center gap-1.5">
              <span class="w-3.5 h-3.5 rounded bg-blue-600 shrink-0"></span> Đã làm
            </div>
            <div class="flex items-center gap-1.5">
              <span class="w-3.5 h-3.5 rounded bg-slate-200 dark:bg-slate-700 shrink-0"></span> Chưa làm
            </div>
            <div class="flex items-center gap-1.5">
              <span class="w-3.5 h-3.5 rounded border-2 border-amber-500 shrink-0"></span> Gắn cờ
            </div>
            <div class="flex items-center gap-1.5">
              <span class="w-3.5 h-3.5 rounded ring-2 ring-blue-500 shrink-0"></span> Đang xem
            </div>
          </div>

          <!-- Lưới các ô câu hỏi trên máy tính / tablet -->
          <div class="grid grid-cols-5 gap-2 max-h-[380px] overflow-y-auto pr-1">
            ${this.renderPaletteButtons()}
          </div>
        </div>

      </div>

      <!-- Mobile Bottom Sheet Drawer cho danh sách câu hỏi (Điện thoại 16:9 đến 21:9) -->
      <div id="mobile-palette-drawer" class="hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end lg:hidden">
        <div class="bg-white dark:bg-slate-800 w-full max-h-[75dvh] rounded-t-3xl p-5 overflow-y-auto border-t border-slate-200 dark:border-slate-700 shadow-2xl">
          <div class="flex items-center justify-between pb-3 mb-4 border-b border-slate-100 dark:border-slate-700">
            <div>
              <h4 class="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <i class="fa-solid fa-list-ol text-blue-600"></i> Bảng điều hướng (${total} câu)
              </h4>
              <span class="text-[11px] text-slate-400">Đã làm: ${this.getCompletedCount()}/${total}</span>
            </div>
            <button id="btn-close-mobile-palette" class="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 hover:text-slate-800 flex items-center justify-center text-xs">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
          <div class="grid grid-cols-7 sm:grid-cols-10 gap-2 mb-2">
            ${this.renderPaletteButtons()}
          </div>
        </div>
      </div>
    `;

    this.updateTimerDisplay();
    this.bindExamEvents(currentQ);
    renderMath(this.container);
  },

  isQuestionAnsweredComplete(q) {
    if (!q || !q.id) return false;
    const ans = this.userAnswers ? this.userAnswers[q.id] : null;
    if (!ans) return false;
    const lvl = String(q.level || '1').trim().toUpperCase();
    if (lvl === 'DS') {
      return Array.isArray(ans.choices) && [0, 1, 2, 3].every(i => ans.choices[i] === 'Đ' || ans.choices[i] === 'S');
    }
    if (lvl === 'TLN') {
      return Boolean(ans.input && String(ans.input).trim());
    }
    return Boolean(ans.chosen && String(ans.chosen).trim());
  },

  getCompletedCount() {
    return (this.examQuestions || []).reduce((cnt, q) => cnt + (this.isQuestionAnsweredComplete(q) ? 1 : 0), 0);
  },

  getIncompleteQuestions() {
    const out = [];
    (this.examQuestions || []).forEach((q, idx) => {
      if (!this.isQuestionAnsweredComplete(q)) {
        const lvl = String(q.level || '1').trim().toUpperCase();
        const ans = this.userAnswers ? this.userAnswers[q.id] : null;
        let partialNote = '';
        if (lvl === 'DS' && Array.isArray(ans?.choices)) {
          const done = [0, 1, 2, 3].filter(i => ans.choices[i] === 'Đ' || ans.choices[i] === 'S').length;
          if (done > 0 && done < 4) partialNote = ` (${done}/4 ý)`;
        }
        out.push({ index: idx, number: idx + 1, q, partialNote });
      }
    });
    return out;
  },

  updatePaletteButtonStatus(idx) {
    const q = this.examQuestions[idx];
    if (!q) return;
    const isAnswered = this.isQuestionAnsweredComplete(q);
    const flagged = this.flaggedQuestions.has(q.id);
    const isCurrent = (idx === this.currentIndex);

    const buttons = this.container.querySelectorAll(`[data-jump-idx="${idx}"]`);
    buttons.forEach(btn => {
      btn.classList.toggle('answered', isAnswered);
      btn.classList.toggle('unanswered', !isAnswered);
      btn.classList.toggle('flagged', flagged);
      btn.classList.toggle('active', isCurrent);
    });
  },

  updateAnsweredCounter() {
    const total = this.examQuestions.length;
    const answeredCount = this.getCompletedCount();
    const countStr = `${answeredCount}/${total}`;

    const mobileBtnSpan = this.container.querySelector('#btn-open-mobile-palette span');
    if (mobileBtnSpan) mobileBtnSpan.textContent = countStr;

    const desktopCounter = this.container.querySelector('.lg\\:col-span-1 h4 span.font-mono');
    if (desktopCounter) desktopCounter.textContent = countStr;

    const drawerSub = this.container.querySelector('#mobile-palette-drawer h4 + span');
    if (drawerSub) drawerSub.textContent = `Đã làm: ${countStr}`;
  },

  renderPaletteButtons() {
    return this.examQuestions.map((q, idx) => {
      const isAnswered = this.isQuestionAnsweredComplete(q);
      const isCurrent = (idx === this.currentIndex);
      const flagged = this.flaggedQuestions.has(q.id);

      let cls = isAnswered ? 'answered' : 'unanswered';
      if (flagged) cls += ' flagged';
      if (isCurrent) cls += ' active';

      return `
        <button type="button" data-jump-idx="${idx}" class="palette-btn w-full aspect-square rounded-xl text-xs font-bold flex items-center justify-center ${cls}">
          ${idx + 1}
        </button>
      `;
    }).join('');
  },

  renderExamOptions(q) {
    const letters = ['A', 'B', 'C', 'D'];
    const userAns = this.userAnswers[q.id];

    if (['1', '2', '3', '4'].includes(q.level)) {
      // MCQ
      const options = q.displayOptions || q.options;
      return `
        <div class="space-y-3 w-full">
          ${options.map((opt, idx) => {
            const letter = letters[idx];
            const isChosen = (userAns && userAns.chosen === letter);

            return `
              <button type="button" data-exam-mcq="${letter}" class="option-btn w-full text-left p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/60 flex items-start ${isChosen ? 'selected' : ''}">
                <span class="w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${isChosen ? 'bg-blue-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'} shrink-0 mr-3">
                  ${letter}
                </span>
                <span class="text-sm font-medium text-slate-800 dark:text-slate-200 pt-0.5 break-words">
                  ${escapeHtml(opt)}
                </span>
              </button>
            `;
          }).join('')}
        </div>
      `;
    } else if (q.level === 'DS') {
      // Đúng / Sai
      const subLetters = ['a', 'b', 'c', 'd'];
      const choices = (userAns && userAns.choices) ? userAns.choices : ['', '', '', ''];

      return `
        <div class="space-y-3.5 w-full">
          <p class="text-xs text-slate-500 italic mb-2">Đánh dấu Đúng hoặc Sai cho mỗi ý:</p>
          ${q.options.map((opt, idx) => {
            const letter = subLetters[idx];
            const chosen = choices[idx];

            return `
              <div class="w-full p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div class="text-sm font-medium text-slate-800 dark:text-slate-200 flex items-start gap-2.5 flex-1 pr-2">
                  <span class="font-bold text-blue-600 dark:text-blue-400 shrink-0">${letter})</span>
                  <span class="break-words leading-relaxed">${escapeHtml(opt)}</span>
                </div>
                <div class="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button type="button" data-exam-tf="${idx}" data-val="Đ" class="px-4 py-2 rounded-xl text-xs font-bold border transition ${chosen === 'Đ' ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:border-blue-400'}">
                    Đúng
                  </button>
                  <button type="button" data-exam-tf="${idx}" data-val="S" class="px-4 py-2 rounded-xl text-xs font-bold border transition ${chosen === 'S' ? 'bg-rose-600 text-white border-rose-600 shadow-sm' : 'bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600 hover:border-rose-400'}">
                    Sai
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (q.level === 'TLN') {
      // Trả lời ngắn
      const currentVal = (userAns && userAns.input) ? userAns.input : '';
      return `
        <div class="space-y-3 w-full">
          <p class="text-xs text-slate-500 italic mb-2">Nhập kết quả ngắn gọn vào ô bên dưới:</p>
          <input aria-label="Đáp án trả lời ngắn" type="text" id="exam-tln-input" value="${escapeHtml(currentVal)}" placeholder="Điền đáp án của bạn..." class="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 dark:text-white" />
        </div>
      `;
    }
  },

  getSectionBadge(q) {
    if (['1', '2', '3', '4'].includes(q.level)) {
      return `<span class="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">Phần I: Trắc nghiệm</span>`;
    } else if (q.level === 'DS') {
      return `<span class="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">Phần II: Đúng / Sai</span>`;
    } else if (q.level === 'TLN') {
      return `<span class="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300">Phần III: Trả lời ngắn</span>`;
    }
    return '';
  },

  safeNavigate(direction) {
    if (this.isSubmitting || this.hasSubmitted) return;
    const now = Date.now();
    if (now - this._lastNavTime < 100) return; // 100ms throttle
    this._lastNavTime = now;
    if (direction === 'prev' && this.currentIndex > 0) {
      this.currentIndex--;
      this.saveCurrentSession();
      this.renderExamInterface();
    } else if (direction === 'next' && this.currentIndex < this.examQuestions.length - 1) {
      this.currentIndex++;
      this.saveCurrentSession();
      this.renderExamInterface();
    }
  },

  showSubmitConfirmationModal() {
    if (this.isSubmitting || this.hasSubmitted) return;

    // Chống Modal Spam: luôn làm mới theo trạng thái câu đã chọn mới nhất
    const existing = document.getElementById('exam-confirm-submit-modal');
    if (existing) existing.remove();

    const total = this.examQuestions.length;
    const incompleteList = this.getIncompleteQuestions();
    const answeredCount = total - incompleteList.length;
    const unansweredCount = incompleteList.length;
    const mustCompleteAll = Boolean(this.examConfig?.requireAllAnswered);
    const blockedByIncomplete = mustCompleteAll && unansweredCount > 0;

    const modal = document.createElement('div');
    modal.id = 'exam-confirm-submit-modal';
    modal.className = 'fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn';
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4">
        <div class="flex items-center gap-3">
          <div class="w-12 h-12 rounded-2xl ${unansweredCount > 0 ? (blockedByIncomplete ? 'bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400' : 'bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400') : 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400'} flex items-center justify-center text-xl shrink-0">
            <i class="fa-solid ${unansweredCount > 0 ? (blockedByIncomplete ? 'fa-ban' : 'fa-triangle-exclamation') : 'fa-clipboard-check'}"></i>
          </div>
          <div>
            <h3 class="text-base font-bold text-slate-800 dark:text-white">
              ${blockedByIncomplete ? 'Chưa thể nộp bài thi' : 'Xác nhận nộp bài thi'}
            </h3>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Mã đề: <span class="font-mono font-bold">${escapeHtml(this.examCode || '101')}</span> • ${total} câu hỏi
            </p>
          </div>
        </div>

        <div class="p-3.5 bg-slate-50 dark:bg-slate-700/50 rounded-2xl border border-slate-100 dark:border-slate-700 text-xs space-y-2">
          <div class="flex justify-between items-center text-slate-700 dark:text-slate-200">
            <span>Đã hoàn thành đủ:</span>
            <span class="font-bold font-mono text-emerald-600 dark:text-emerald-400">${answeredCount} / ${total} câu</span>
          </div>
          ${unansweredCount > 0 ? `
            <div class="flex justify-between items-center text-rose-600 dark:text-rose-400 font-bold">
              <span>Chưa chọn / chưa đủ ý:</span>
              <span class="font-mono">${unansweredCount} câu</span>
            </div>
            ${blockedByIncomplete ? `
              <p class="text-[11px] text-rose-600 dark:text-rose-400 pt-1.5 border-t border-slate-200 dark:border-slate-600 font-semibold leading-relaxed">
                <i class="fa-solid fa-circle-exclamation mr-1"></i> Quy định thi thử: Em phải chọn đáp án cho <b>tất cả ${total} câu</b> (đủ cả 4 ý a, b, c, d với câu Đúng/Sai) mới có thể nộp bài. Bấm vào câu bên dưới để làm tiếp:
              </p>
              <div class="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pt-1">
                ${incompleteList.map(item => `
                  <button type="button" data-jump-missing-idx="${item.index}" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/80 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[11px] font-bold transition">
                    Câu ${item.number}${escapeHtml(item.partialNote)}
                  </button>
                `).join('')}
              </div>
            ` : `
              <p class="text-[11px] text-amber-600 dark:text-amber-400 pt-1 border-t border-slate-200 dark:border-slate-600 italic">
                <i class="fa-solid fa-circle-info mr-1"></i> Các câu chưa trả lời sẽ không được tính điểm. Bạn có chắc chắn muốn nộp bài ngay bây giờ?
              </p>
            `}
          ` : `
            <p class="text-[11px] text-emerald-600 dark:text-emerald-400 pt-1 border-t border-slate-200 dark:border-slate-600">
              <i class="fa-solid fa-circle-check mr-1"></i> Bạn đã hoàn thành tất cả ${total} câu hỏi!
            </p>
          `}
        </div>

        <div class="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" id="btn-cancel-submit-exam" class="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold transition">
            Quay lại làm tiếp
          </button>
          <button type="button" id="btn-confirm-submit-exam" ${blockedByIncomplete ? 'disabled' : ''} class="px-5 py-2.5 rounded-xl ${blockedByIncomplete ? 'bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-500/20'} text-xs font-bold transition flex items-center gap-1.5">
            <i class="fa-solid ${blockedByIncomplete ? 'fa-lock' : 'fa-cloud-arrow-up'}"></i>
            <span>${blockedByIncomplete ? 'Chọn đủ câu để nộp' : 'Nộp bài ngay'}</span>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelectorAll('[data-jump-missing-idx]').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.getAttribute('data-jump-missing-idx'), 10);
        this.closeSubmitConfirmationModal();
        if (Number.isFinite(idx) && idx >= 0 && idx < this.examQuestions.length) {
          this.currentIndex = idx;
          this.saveCurrentSession();
          this.renderExamInterface();
        }
      };
    });

    const cancelBtn = modal.querySelector('#btn-cancel-submit-exam');
    const confirmBtn = modal.querySelector('#btn-confirm-submit-exam');

    if (cancelBtn) {
      cancelBtn.onclick = () => {
        if (this.isSubmitting) return;
        this.closeSubmitConfirmationModal();
      };
    }

    if (confirmBtn && !blockedByIncomplete) {
      confirmBtn.onclick = async () => {
        if (this.isSubmitting || this.hasSubmitted) return;
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang nộp bài...';
        if (cancelBtn) cancelBtn.disabled = true;
        await this.submitExam();
      };
    }

    modal.onclick = (e) => {
      if (e.target === modal && !this.isSubmitting) {
        this.closeSubmitConfirmationModal();
      }
    };
  },

  closeSubmitConfirmationModal() {
    const modals = document.querySelectorAll('#exam-confirm-submit-modal');
    modals.forEach(m => m.remove());
  },

  bindExamEvents(currentQ) {
    // Fullscreen Toggle in Proctor mode
    const fsBtn = this.container.querySelector('#btn-toggle-fullscreen');
    if (fsBtn) {
      fsBtn.onclick = () => {
        Proctor.requestFullscreen();
      };
    }

    // Mobile Drawer Open / Close (dùng onclick và stopPropagation chống click spam & nhân bản backdrop)
    const openMobilePaletteBtn = this.container.querySelector('#btn-open-mobile-palette');
    const closeMobilePaletteBtn = this.container.querySelector('#btn-close-mobile-palette');
    const mobilePaletteDrawer = this.container.querySelector('#mobile-palette-drawer');

    if (openMobilePaletteBtn && mobilePaletteDrawer) {
      openMobilePaletteBtn.onclick = (e) => {
        e.stopPropagation();
        mobilePaletteDrawer.classList.remove('hidden');
      };
    }

    if (closeMobilePaletteBtn && mobilePaletteDrawer) {
      closeMobilePaletteBtn.onclick = (e) => {
        e.stopPropagation();
        mobilePaletteDrawer.classList.add('hidden');
      };
    }

    if (mobilePaletteDrawer) {
      mobilePaletteDrawer.onclick = (e) => {
        if (e.target === mobilePaletteDrawer) {
          mobilePaletteDrawer.classList.add('hidden');
        }
      };
    }

    // Jump Palette (chống spam chuyển câu làm nghẽn KaTeX DOM)
    this.container.querySelectorAll('[data-jump-idx]').forEach(btn => {
      btn.onclick = () => {
        if (this.isSubmitting || this.hasSubmitted) return;
        const idx = parseInt(btn.getAttribute('data-jump-idx'), 10);
        if (this.currentIndex !== idx && Number.isFinite(idx) && idx >= 0 && idx < this.examQuestions.length) {
          const now = Date.now();
          if (now - this._lastNavTime < 80) return;
          this._lastNavTime = now;
          this.currentIndex = idx;
          this.saveCurrentSession();
          this.renderExamInterface();
        }
      };
    });

    // Prev / Next (được điều tiết qua safeNavigate chống spam)
    const prevBtn = this.container.querySelector('#btn-exam-prev');
    const nextBtn = this.container.querySelector('#btn-exam-next');
    if (prevBtn) prevBtn.onclick = () => this.safeNavigate('prev');
    if (nextBtn) nextBtn.onclick = () => this.safeNavigate('next');

    // Flag toggle (Lightweight - Zero Layout Thrashing)
    const flagBtn = this.container.querySelector('#btn-flag-q');
    if (flagBtn) {
      flagBtn.onclick = () => {
        if (this.isSubmitting || this.hasSubmitted) return;
        if (this.flaggedQuestions.has(currentQ.id)) {
          this.flaggedQuestions.delete(currentQ.id);
        } else {
          this.flaggedQuestions.add(currentQ.id);
        }
        this.saveCurrentSession();
        const isFlagged = this.flaggedQuestions.has(currentQ.id);
        flagBtn.className = `text-xs px-3 py-1.5 rounded-xl border transition flex items-center gap-1.5 ${isFlagged ? 'bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-slate-50 dark:bg-slate-700 text-slate-500 border-slate-200 dark:border-slate-600 hover:text-amber-500'}`;
        flagBtn.innerHTML = `
          <i class="${isFlagged ? 'fa-solid' : 'fa-regular'} fa-flag"></i>
          <span>${isFlagged ? 'Đã gắn cờ' : 'Gắn cờ xem lại'}</span>
        `;
        this.updatePaletteButtonStatus(this.currentIndex);
      };
    }

    // MCQ select (Lightweight Option Selection - Zero Layout Thrashing)
    const mcqBtns = this.container.querySelectorAll('[data-exam-mcq]');
    mcqBtns.forEach(btn => {
      btn.onclick = () => {
        if (this.isSubmitting || this.hasSubmitted) return;
        const letter = btn.getAttribute('data-exam-mcq');
        this.userAnswers[currentQ.id] = { chosen: letter };
        this.saveCurrentSession(); // Debounced 250ms

        // Cập nhật giao diện trực tiếp trên phần tử mục tiêu và các lựa chọn cùng câu
        mcqBtns.forEach(b => {
          const isTarget = (b === btn);
          b.classList.toggle('selected', isTarget);
          const badge = b.querySelector('span');
          if (badge) {
            if (isTarget) {
              badge.classList.remove('bg-slate-200', 'dark:bg-slate-700', 'text-slate-700', 'dark:text-slate-300');
              badge.classList.add('bg-blue-600', 'text-white');
            } else {
              badge.classList.remove('bg-blue-600', 'text-white');
              badge.classList.add('bg-slate-200', 'dark:bg-slate-700', 'text-slate-700', 'dark:text-slate-300');
            }
          }
        });

        this.updatePaletteButtonStatus(this.currentIndex);
        this.updateAnsweredCounter();
      };
    });

    // TF select (Lightweight Option Selection - Zero Layout Thrashing)
    const tfBtns = this.container.querySelectorAll('[data-exam-tf]');
    tfBtns.forEach(btn => {
      btn.onclick = () => {
        if (this.isSubmitting || this.hasSubmitted) return;
        const idx = parseInt(btn.getAttribute('data-exam-tf'), 10);
        const val = btn.getAttribute('data-val');
        
        let existing = this.userAnswers[currentQ.id] ? [...this.userAnswers[currentQ.id].choices] : ['', '', '', ''];
        existing[idx] = val;
        this.userAnswers[currentQ.id] = { choices: existing };
        this.saveCurrentSession(); // Debounced 250ms

        // Cập nhật trực tiếp nút trên hàng mà không re-render toàn bộ DOM
        const rowBtns = this.container.querySelectorAll(`[data-exam-tf="${idx}"]`);
        rowBtns.forEach(b => {
          const bVal = b.getAttribute('data-val');
          if (bVal === val) {
            b.className = `px-4 py-2 rounded-xl text-xs font-bold border transition ${val === 'Đ' ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-rose-600 text-white border-rose-600 shadow-sm'}`;
          } else {
            b.className = `px-4 py-2 rounded-xl text-xs font-bold border transition bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600 ${bVal === 'Đ' ? 'hover:border-blue-400' : 'hover:border-rose-400'}`;
          }
        });

        this.updatePaletteButtonStatus(this.currentIndex);
        this.updateAnsweredCounter();
      };
    });

    // TLN input
    const tlnInput = this.container.querySelector('#exam-tln-input');
    if (tlnInput) {
      tlnInput.oninput = (e) => {
        if (this.isSubmitting || this.hasSubmitted) return;
        const val = e.target.value;
        if (val.trim()) {
          this.userAnswers[currentQ.id] = { input: val };
        } else {
          delete this.userAnswers[currentQ.id];
        }
        this.saveCurrentSession(); // Debounced 250ms
        this.updatePaletteButtonStatus(this.currentIndex);
        this.updateAnsweredCounter();
      };
    }

    // Nộp bài: Mở Modal xác nhận nộp bài (chống spam nhiều lần)
    const submitBtn = this.container.querySelector('#btn-submit-exam');
    if (submitBtn) {
      submitBtn.onclick = () => {
        if (this.isSubmitting || this.hasSubmitted) return;
        this.showSubmitConfirmationModal();
      };
    }

    // Phím tắt điều hướng câu hỏi (Mũi tên Trái / Phải)
    if (!this._onExamKeyDown) {
      this._onExamKeyDown = (e) => {
        if (this.examState !== 'taking' || this.isSubmitting || this.hasSubmitted) return;
        const tag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea') return;

        if (e.key === 'ArrowLeft') {
          if (this.currentIndex > 0) {
            e.preventDefault();
            this.safeNavigate('prev');
          }
        } else if (e.key === 'ArrowRight') {
          if (this.currentIndex < this.examQuestions.length - 1) {
            e.preventDefault();
            this.safeNavigate('next');
          }
        }
      };
      window.addEventListener('keydown', this._onExamKeyDown);
    }
  },

  terminateExamDueToCheating(logs) {
    if (this.isDisqualified || this.hasSubmitted || this.isSubmitting) return;
    this.isDisqualified = true;
    this.isLocked = true;
    this.disqualifiedReason = `Đình chỉ thi do vi phạm quy chế quá ${this.maxViolations} lần cho phép (rời khỏi màn hình làm bài)`;
    this.saveCurrentSession(true);   // tải lại trang lúc đang nộp cũng không gỡ được đình chỉ
    this.closeSubmitConfirmationModal();
    const warnModals = document.querySelectorAll('#proctor-warning-modal');
    warnModals.forEach(m => m.remove());
    this.submitExam(true, this.disqualifiedReason, logs);
  },

  // --- NỘP BÀI & CHẤM ĐIỂM ---
  async submitExam(isForced = false, forceReason = '', forcedLogs = null) {
    // Khóa nguyên tử (Atomic Lock): chống gửi trùng lặp & xung đột race-condition với Timer
    if (this.hasSubmitted || this.isSubmitting) {
      return;
    }
    if (!isForced && this.examConfig?.requireAllAnswered && this.getIncompleteQuestions().length > 0) {
      this.showSubmitConfirmationModal();
      return;
    }
    this.isSubmitting = true;

    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }

    // Cập nhật trạng thái giao diện nút nộp bài sang loading
    const submitBtn = document.getElementById('btn-submit-exam');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.setAttribute('disabled', 'true');
      submitBtn.classList.add('opacity-70', 'cursor-not-allowed');
      submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i> Đang nộp...';
    }

    const confirmBtn = document.getElementById('btn-confirm-submit-exam');
    const cancelBtn = document.getElementById('btn-cancel-submit-exam');
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.setAttribute('disabled', 'true');
      confirmBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> Đang nộp bài...';
    }
    if (cancelBtn) {
      cancelBtn.disabled = true;
      cancelBtn.setAttribute('disabled', 'true');
    }

    // Hàm phục hồi khóa và nút bấm khi gặp sự cố mạng
    const restoreButtonsOnFailure = () => {
      this.isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.removeAttribute('disabled');
        submitBtn.classList.remove('opacity-70', 'cursor-not-allowed');
        submitBtn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> <span class="hidden sm:inline">Nộp bài</span>';
      }
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.removeAttribute('disabled');
        confirmBtn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> <span>Nộp bài ngay</span>';
      }
      if (cancelBtn) {
        cancelBtn.disabled = false;
        cancelBtn.removeAttribute('disabled');
      }
      this.closeSubmitConfirmationModal();
    };

    let timeSpent = this.isUnlimitedTime ? (this.elapsedSeconds || 0) : (this.totalSeconds - Math.max(0, this.remainingSeconds));
    // Hết giờ (isForced) chỉ là nộp bài tự động — CHỈ đình chỉ khi Proctor đã đặt cờ vi phạm.
    let isDisqualified = Boolean(this.isDisqualified);
    let disqualifiedReason = isDisqualified ? (this.disqualifiedReason || forceReason || '') : '';
    const violationLogs = forcedLogs || (this.isProctored ? Proctor.violationLogs : []);
    let violationCount = this.isProctored ? Proctor.violationCount : 0;
    const user = (typeof Auth !== 'undefined')
      ? (typeof Auth.getCurrentUser === 'function' ? Auth.getCurrentUser() : Auth.currentUser)
      : null;
    const studentNameVal = user?.fullName || 'Thí sinh tự do';
    const studentClassVal = user?.className || user?.studentClass || '';
    const studentSchoolVal = user?.school || user?.studentSchool || '';

    let totalScore = 0;
    let rawScore = 0;
    let part1Score = 0;
    let part2Score = 0;
    let correctCount = 0;
    let details = [];
    let submissionId = null;
    let isSyncedByWorker = false;
    let serverGraded = false;
    let effectiveDisplayMode = this.examConfig?.resultDisplayMode || 'both';
    // Máy chủ giữ kín điểm (chế độ "hidden") -> bản lưu trên máy KHÔNG có điểm thật (0 chỉ là chỗ trống)
    let scoreHiddenByServer = false;

    // Chuẩn bị danh sách câu trả lời giàu thông tin (kèm ký tự và nội dung phương án để Worker chấm chính xác khi đảo phương án)
    const enrichedAnswers = {};
    if (this.userAnswers && typeof this.userAnswers === 'object') {
      Object.entries(this.userAnswers).forEach(([qid, ans]) => {
        if (!ans) return;
        const q = this.examQuestions.find(eq => eq.id === qid);
        const copy = { ...ans };
        if (q && Array.isArray(q.displayOptions) && q.displayOptions.length === 4) {
          const letter = (ans.chosen || ans.chosenLetter || '').trim().toUpperCase();
          const idx = ['A', 'B', 'C', 'D'].indexOf(letter);
          if (idx !== -1 && q.displayOptions[idx]) {
            copy.chosenLetter = letter;
            copy.chosenText = q.displayOptions[idx];
          }
        }
        enrichedAnswers[qid] = copy;
      });
    }

    // Chuẩn bị payload nộp bài gửi lên Cloudflare Worker
    const payload = {
      roomId: this.examConfig?.roomId || null,
      examConfig: this.examConfig,
      examCode: this.examCode || '101',
      timeSpentSeconds: timeSpent,
      answers: enrichedAnswers,
      examQuestions: this.examQuestions.map(q => ({
        id: q.id,
        level: q.level,
        options: q.options || q.displayOptions || []
      })),
      proctor: {
        isProctored: this.isProctored,
        violationCount,
        violationLogs,
        isDisqualified,
        disqualifiedReason
      },
      studentName: studentNameVal,
      studentClass: studentClassVal,
      className: studentClassVal,
      studentSchool: studentSchoolVal,
      school: studentSchoolVal
    };

    let serverProfile = null;
    let savedEarlier = null;     // bài đã nộp từ trước: máy chủ trả lại kết quả đã lưu
    let failure = { status: 0, message: '' };
    try {
      // 15s: đủ cho mạng 3G/4G và lúc cả lớp nộp cùng lúc, nhưng không treo spinner mãi
      const res = await apiJson('/api/exam/submit', { method: 'POST', body: payload, timeoutMs: 15000 });

      if (res && res.ok) {
        const sRes = res.data;
        if (sRes?.alreadySubmitted) savedEarlier = sRes;
        if (sRes?.resolvedProfile && typeof sRes.resolvedProfile === 'object') {
          serverProfile = sRes.resolvedProfile;
        }
        const serverMissingAnswers = Array.isArray(sRes?.unknownIds) && sRes.unknownIds.length > 0 && !sRes.isSyncedByWorker;
        if (sRes && sRes.success && sRes.resultHidden) {
          submissionId = sRes.submissionId;
          isSyncedByWorker = !!sRes.isSyncedByWorker;
          effectiveDisplayMode = 'hidden';
          scoreHiddenByServer = true;
          serverGraded = true;
          totalScore = 0;
          rawScore = 0;
          part1Score = 0;
          part2Score = 0;
          correctCount = 0;
          details = [];
        } else if (sRes && sRes.success && !serverMissingAnswers) {
          totalScore = sRes.score;
          rawScore = sRes.rawScore;
          part1Score = sRes.part1Score;
          part2Score = sRes.part2Score;
          correctCount = sRes.correctCount;
          submissionId = sRes.submissionId;
          isSyncedByWorker = !!sRes.isSyncedByWorker;
          if (sRes.resultDisplayMode) effectiveDisplayMode = sRes.resultDisplayMode;
          serverGraded = true;

          // Gắn thêm đối tượng question vào từng detail để màn hình review hiển thị đầy đủ
          details = (sRes.details || []).map(d => ({
            ...d,
            question: this.examQuestions.find(eq => eq.id === d.questionId) || d.question || null
          }));
        }
      } else {
        failure = { status: res?.status || 0, message: String(res?.data?.message || '') };
        console.warn('Máy chủ chấm điểm phản hồi HTTP ' + (res?.status || 'lỗi'));
      }
    } catch (err) {
      console.warn('Không thể kết nối Worker API hoặc quá thời gian chờ:', err);
    }

    // Bài phòng thi của học sinh chỉ máy chủ được chấm và lưu. Chưa nộp được -> giữ nguyên bài trên máy
    // để nộp lại; không tự chấm ở máy vì điểm đó không vào Sổ điểm.
    // Giáo viên/admin làm thử: chỉ chấm ở máy khi đề còn đủ đáp án, thiếu thì cũng không chấm bừa.
    const answersStripped = Boolean(this.examConfig?.roomId) && this.examQuestions.some(q => !q.answer);
    if (!serverGraded && (this.isStudentRoomExam() || answersStripped)) {
      restoreButtonsOnFailure();
      this.keepForResubmit(failure);
      return;
    }
    if (savedEarlier) {
      timeSpent = savedEarlier.timeSpentSeconds || timeSpent;
      isDisqualified = Boolean(savedEarlier.isDisqualified);
      disqualifiedReason = savedEarlier.disqualifiedReason || '';
      violationCount = savedEarlier.violationCount || 0;
    }

    try {
      // Đánh dấu nộp bài thành công hoàn tất
      this.hasSubmitted = true;
      this.isSubmitting = false;
      this.closeSubmitConfirmationModal();
      this.closePendingSubmitPanel();
      document.body.classList.remove('in-exam');
      this.examState = 'submitted';

      if (this._onExamKeyDown) {
        window.removeEventListener('keydown', this._onExamKeyDown);
        this._onExamKeyDown = null;
      }

      if (this.isProctored) {
        try {
          Proctor.stop();
        } catch {}
      }

      // Không chấm được trên máy chủ (mất mạng) hoặc máy chủ không có đáp án của một số câu
      // (câu tự tạo khi không có phiên đăng nhập) -> chấm cục bộ bằng CÙNG lõi chấm với Worker.
      if (!serverGraded) {
        const customAnswersMap = {};
        this.examQuestions.forEach(q => {
          customAnswersMap[q.id] = { level: q.level, answer: q.answer, options: q.options || [] };
        });
        const local = gradeSubmission(payload, { answerStore: {}, customAnswersMap });
        totalScore = local.score;
        rawScore = local.rawScore;
        part1Score = local.part1Score;
        part2Score = local.part2Score;
        correctCount = local.correctCount;
        details = local.details.map(d => ({
          ...d,
          question: this.examQuestions.find(eq => eq.id === d.questionId) || null
        }));
      }

      // Tự động ghi nhận câu thành thạo (Mastered) hoặc câu hay sai (Wrong) theo lô (1 lần ghi)
      const correctQuestions = [];
      const wrongQuestions = [];
      details.forEach(item => {
        const q = this.examQuestions.find(eq => eq.id === item.questionId) || item.question;
        if (q) {
          if (item.isCorrect) {
            correctQuestions.push(q);
          } else {
            wrongQuestions.push(q);
          }
        }
      });
      if (correctQuestions.length > 0 || wrongQuestions.length > 0) {
        try {
          Storage.recordMasteredAndWrongBatch(correctQuestions, wrongQuestions);
        } catch (e) {
          console.warn('Lỗi ghi nhận mastered/wrong batch:', e);
        }
      }

      this.examResult = {
        _batchRecorded: true,
        id: submissionId || (genId('exam', 4)),
        emasiExamId: this.examConfig?.emasiExamId || null,
        title: this.examConfig?.title || 'Đề thi thử Tin học',
        type: this.examConfig?.type || 'bgd_2025',
        grade: this.examConfig?.grade || '12',
        examCode: this.examCode || '101',
        topic: this.examConfig?.topic || null,
        lesson: this.examConfig?.lesson || null,
        contentScope: this.examConfig?.contentScope || null,
        selectedLessons: this.examConfig?.selectedLessons || null,
        selectedTopics: this.examConfig?.selectedTopics || null,
        resultDisplayMode: effectiveDisplayMode,
        score: totalScore,
        rawScore,
        part1Score: Math.round(part1Score * 100) / 100,
        part2Score: Math.round(part2Score * 100) / 100,
        totalQuestions: savedEarlier?.totalQuestions || this.examQuestions.length,
        correctCount: Math.round(correctCount),
        timeSpentSeconds: timeSpent,
        ...(savedEarlier?.submittedAt ? { date: savedEarlier.submittedAt } : {}),
        studentName: serverProfile?.studentName || studentNameVal,
        studentClass: serverProfile?.studentClass || studentClassVal,
        className: serverProfile?.studentClass || studentClassVal,
        studentSchool: serverProfile?.studentSchool || studentSchoolVal,
        school: serverProfile?.studentSchool || studentSchoolVal,
        studentEmail: user?.email || '',
        ...(user?.firebaseUid ? { uid: user.firebaseUid } : {}),
        roomId: this.examConfig?.roomId || null,
        roomTitle: this.examConfig?.roomTitle || null,
        isProctored: this.isProctored,
        violationCount,
        violationLogs,
        isDisqualified,
        disqualifiedReason,
        isSyncedByWorker,
        ...(scoreHiddenByServer ? { scoreHiddenByServer: true } : {}),
        details
      };

      // Xóa cache Bảng vinh danh phía client để lần mở tiếp theo luôn cập nhật điểm/lớp mới
      if (typeof window !== 'undefined' && window.Leaderboard?.remoteCache?.clear) {
        window.Leaderboard.remoteCache.clear();
      }

      // Lưu vào LocalStorage an toàn
      try {
        Storage.saveExamResult(this.examResult);
      } catch (e) {
        console.warn('Lỗi lưu kết quả bài thi:', e);
      }

      // Kích hoạt pháo hoa chúc mừng nếu đạt điểm cao và không bị đình chỉ
      if (!isDisqualified && totalScore >= 8.0) {
        fireConfetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
      }

      this.renderResultView();
      if (savedEarlier) alertDialog('Bài của em đã được nộp trước đó rồi. Đây là kết quả đã lưu.');
    } catch (fatalErr) {
      console.error('Lỗi nghiêm trọng khi nộp bài:', fatalErr);
      if (!this.hasSubmitted) {
        restoreButtonsOnFailure();
        alertDialog('Đã xảy ra lỗi trong quá trình xử lý nộp bài. Vui lòng bấm Nộp bài lại!');
      }
    }
  },

  /** Bài trong phòng thi do học sinh làm (giáo viên/admin làm thử thì không tính). */
  isStudentRoomExam() {
    return Boolean(this.examConfig?.roomId) && !(Auth.isAdmin() || Auth.isTeacher());
  },

  /**
   * Chưa nộp được bài phòng thi: lưu lại bài làm. Còn giờ thì em tự bấm nộp lại; hết giờ (hoặc bị đình chỉ)
   * thì khóa bài, hiện bảng chờ và tự nộp lại khi có mạng.
   */
  keepForResubmit({ status, message }) {
    const text = status === 0
      ? 'Chưa kết nối được máy chủ để nộp bài.\nBài làm của em vẫn được giữ trên máy này. Em kiểm tra mạng rồi nộp lại nhé!'
      : (message || 'Máy chủ chưa nhận được bài của em. Bài làm vẫn được giữ trên máy này, em nộp lại sau ít phút nhé!');
    if (!this.isLocked && !this.isUnlimitedTime && this.deadlineAt) {
      this.remainingSeconds = Math.max(0, Math.ceil((this.deadlineAt - Date.now()) / 1000));
      this.isLocked = this.remainingSeconds <= 0;
    }
    if (!this.isLocked) {
      this.startTimer();   // lượt nộp đã dừng đồng hồ: chạy tiếp theo đúng mốc giờ cũ
      this.saveCurrentSession(true);
      alertDialog(text);
      return;
    }
    try { Proctor.stop(); } catch {}
    this.saveCurrentSession(true);
    this.showPendingSubmitPanel(text, [0, 401, 408, 409, 429].includes(status) || status >= 500);
  },

  showPendingSubmitPanel(message, autoRetry) {
    this.closePendingSubmitPanel();
    if (!document.body?.appendChild) return;
    const panel = document.createElement('div');
    panel.id = 'exam-pending-submit-panel';
    panel.className = 'fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'exam-pending-submit-title');
    panel.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4">
        <h3 id="exam-pending-submit-title" class="text-base font-bold text-slate-800 dark:text-white">Bài làm đã khóa, đang chờ nộp</h3>
        <p class="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed">${escapeHtml(message)}</p>
        ${autoRetry ? '<p class="text-xs text-slate-500 dark:text-slate-400">Hệ thống tự nộp lại khi có mạng. Em đừng xóa dữ liệu trình duyệt.</p>' : ''}
        <div class="flex justify-end gap-2 pt-1">
          <button type="button" data-pending-later class="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold">Về trang chủ</button>
          <button type="button" data-pending-retry class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">Nộp lại ngay</button>
        </div>
      </div>`;
    const retry = () => { if (!this.isSubmitting) this.submitExam(true, this.disqualifiedReason || 'Hết giờ làm bài'); };
    panel.querySelector('[data-pending-retry]').onclick = (e) => {
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = 'Đang nộp...';
      retry();
    };
    panel.querySelector('[data-pending-later]').onclick = () => {
      this.resetState();   // phiên vẫn còn trong Storage; trang chủ hiện nút nộp lại
      window.dispatchEvent(new CustomEvent('nav-to-tab', { detail: 'home' }));
    };
    document.body.appendChild(panel);
    if (autoRetry) {
      window.addEventListener('online', retry);
      const timer = setInterval(retry, 20000);
      this._stopAutoRetry = () => { clearInterval(timer); window.removeEventListener('online', retry); };
    }
  },

  closePendingSubmitPanel() {
    this._stopAutoRetry?.();
    this._stopAutoRetry = null;
    document.getElementById('exam-pending-submit-panel')?.remove?.();
  },

  viewSavedResult(savedItem) {
    try {
      if (!savedItem) return;
      if (typeof savedItem === 'string') {
        savedItem = safeJsonParse(savedItem, null);
      }
      if (!savedItem || typeof savedItem !== 'object') return;
      this.resetState();
      this.examState = 'submitted';
      this.hasSubmitted = true;
      this.isSubmitting = false;
      this.examConfig = {
        type: savedItem.totalQuestions === 28 ? 'bgd_2025' : (savedItem.type || 'custom'),
        title: savedItem.title || 'Đề thi thử Tin học',
        grade: savedItem.grade || '12',
        duration: 50,
        count: savedItem.totalQuestions || 28,
        examCode: savedItem.examCode || '101',
        topic: savedItem.topic || null,
        lesson: savedItem.lesson || null,
        resultDisplayMode: savedItem.resultDisplayMode || 'both'
      };
      this.examCode = savedItem.examCode || '101';
      this.examResult = {
        ...savedItem,
        type: savedItem.type || (savedItem.totalQuestions === 28 ? 'bgd_2025' : 'custom'),
        examCode: savedItem.examCode || '101',
        topic: savedItem.topic || null,
        lesson: savedItem.lesson || null,
        resultDisplayMode: savedItem.resultDisplayMode || 'both',
        details: Array.isArray(savedItem.details) ? savedItem.details : []
      };
      this.renderResultView();
    } catch (e) {
      console.error('Lỗi xem bài thi đã lưu:', e);
    }
  },

  // --- HIỂN THỊ KẾT QUẢ & PHÂN TÍCH ĐỀ THI ---
  renderResultView() {
    const res = this.examResult;
    const mins = Math.floor(res.timeSpentSeconds / 60);
    const secs = res.timeSpentSeconds % 60;
    const timeFormatted = `${mins} phút ${secs} giây`;

    const isTeacher = typeof Auth !== 'undefined' && Auth.isTeacher();
    const isAdmin = typeof Auth !== 'undefined' && Auth.isAdmin();
    const isPrivileged = isTeacher || isAdmin;
    const displayMode = res.resultDisplayMode || 'both';

    // CHẾ ĐỘ 1: KHÔNG XEM ĐIỂM & ĐÁP ÁN (Dành cho Học sinh)
    if (!isPrivileged && displayMode === 'hidden') {
      this.container.innerHTML = `
        <div class="max-w-2xl mx-auto space-y-6 animate-fadeIn py-6">
          <div class="bg-white dark:bg-slate-800 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 p-8 sm:p-10 text-center relative overflow-hidden space-y-6">
            <div class="absolute -top-24 -right-24 w-48 h-48 bg-purple-500/10 rounded-full blur-3xl pointer-events-none"></div>

            <div class="w-20 h-20 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-4xl mx-auto shadow-lg shadow-emerald-500/20">
              <i class="fa-solid fa-circle-check"></i>
            </div>

            <div>
              <span class="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-purple-100 text-purple-700 dark:bg-purple-950/70 dark:text-purple-300 mb-3">
                <i class="fa-solid fa-lock text-[11px]"></i> Bảo Mật Kết Quả Phòng Thi
              </span>
              <h2 class="text-2xl sm:text-3xl font-black text-slate-800 dark:text-white">
                Đã Nộp Bài Thi Thành Công!
              </h2>
              <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-2 max-w-md mx-auto leading-relaxed">
                Bài làm của bạn đã được ghi nhận và lưu trữ an toàn trong Sổ điểm của Thầy/Cô phụ trách.
              </p>
            </div>

            <!-- Thông tin biên bản chi tiết -->
            <div class="p-5 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-700 text-left text-xs space-y-3">
              <div class="flex items-center justify-between pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
                <span class="text-slate-400">Tên bài kiểm tra:</span>
                <span class="font-bold text-slate-800 dark:text-white text-right">${escapeHtml(res.title)}</span>
              </div>
              <div class="flex items-center justify-between pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
                <span class="text-slate-400">Thí sinh:</span>
                <span class="font-bold text-slate-800 dark:text-white">${escapeHtml(res.studentName)} (${escapeHtml(res.studentClass || 'Tự do')})</span>
              </div>
              <div class="flex items-center justify-between pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
                <span class="text-slate-400">Trường học:</span>
                <span class="font-bold text-slate-800 dark:text-white">${escapeHtml(res.studentSchool || '---')}</span>
              </div>
              <div class="flex items-center justify-between pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
                <span class="text-slate-400">Mã đề / Phòng thi:</span>
                <span class="font-mono font-bold text-purple-600 dark:text-purple-400">Mã đề: ${escapeHtml(res.examCode || '101')} ${res.roomId ? `• Phòng: ${escapeHtml(res.roomId)}` : ''}</span>
              </div>
              <div class="flex items-center justify-between pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
                <span class="text-slate-400">Thời gian làm bài:</span>
                <span class="font-bold text-slate-800 dark:text-white">${timeFormatted}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-slate-400">Trạng thái ghi nhận:</span>
                <span class="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <i class="fa-solid fa-cloud-arrow-up"></i> Đã đồng bộ an toàn vào hệ thống
                </span>
              </div>
            </div>

            <!-- Hộp lưu ý sư phạm -->
            <div class="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-left text-xs text-amber-800 dark:text-amber-300 flex items-start gap-3">
              <i class="fa-solid fa-circle-info text-amber-600 text-base mt-0.5 shrink-0"></i>
              <div class="space-y-1">
                <strong>Quy định bảo mật phòng thi:</strong>
                <p class="text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  Thầy/Cô đã kích hoạt chế độ <b>"Không xem điểm & đáp án"</b> cho đợt kiểm tra này. Điểm số và lời giải chi tiết sẽ được Thầy/Cô thông báo đến lớp sau khi kết thúc đợt thi.
                </p>
              </div>
            </div>

            <!-- Các nút điều hướng -->
            <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button id="btn-back-home" class="px-6 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold rounded-2xl text-xs transition shadow-lg shadow-blue-500/20 flex items-center gap-2">
                <i class="fa-solid fa-house"></i> Về Trang Chủ
              </button>
              <button id="btn-back-tasks" class="px-6 py-3 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-700 dark:text-slate-200 font-bold rounded-2xl text-xs transition flex items-center gap-2">
                <i class="fa-solid fa-list-check"></i> Xem Nhiệm Vụ Khác
              </button>
            </div>
          </div>
        </div>
      `;

      this.container.querySelector('#btn-back-home')?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('nav-to-tab', { detail: 'home' }));
      });
      this.container.querySelector('#btn-back-tasks')?.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('nav-to-tab', { detail: 'exam-setup' }));
      });
      return;
    }

    let rankBadge = { text: 'Xuất sắc', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' };
    if (res.score < 5.0) {
      rankBadge = { text: 'Cần cố gắng', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' };
    } else if (res.score < 6.5) {
      rankBadge = { text: 'Trung bình', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' };
    } else if (res.score < 8.0) {
      rankBadge = { text: 'Khá', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300' };
    } else if (res.score < 9.0) {
      rankBadge = { text: 'Giỏi', cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300' };
    }

    this.container.innerHTML = `
      <div class="max-w-4xl mx-auto space-y-8">
        
        <!-- Bảng tổng kết điểm số -->
        <div class="bg-white dark:bg-slate-800 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 p-8 text-center relative overflow-hidden">
          <div class="absolute -top-24 -right-24 w-48 h-48 bg-blue-500/10 rounded-full blur-3xl"></div>
          
          ${(isPrivileged && displayMode !== 'both') ? `
            <div class="mb-3 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <i class="fa-solid fa-user-tie"></i> Chế độ xem của Thầy/Cô: Học sinh được cài đặt [${displayMode === 'hidden' ? 'Không xem điểm & đáp án' : 'Chỉ xem điểm, ẩn đáp án'}]
            </div>
          ` : ''}

          <span class="inline-block px-4 py-1.5 rounded-full text-xs font-extrabold uppercase tracking-widest ${rankBadge.cls} mb-3">
            Xếp loại: ${rankBadge.text}
          </span>

          <!-- Thẻ thông tin học sinh & Đề thi -->
          <div class="mb-4 inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs px-4 py-2 bg-slate-100 dark:bg-slate-700/60 rounded-2xl text-slate-700 dark:text-slate-200 font-medium">
            <span><i class="fa-solid fa-user-graduate text-blue-600 mr-1.5"></i>Thí sinh: <b>${escapeHtml(res.studentName)}</b></span>
            ${res.studentClass ? `<span>•</span><span>Lớp: <b>${escapeHtml(res.studentClass)}</b></span>` : ''}
            ${res.studentSchool ? `<span>•</span><span>Trường: <b>${escapeHtml(res.studentSchool)}</b></span>` : ''}
            <span>•</span><span class="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-mono font-bold"><i class="fa-solid fa-barcode text-[10px] mr-1"></i>Mã đề: ${escapeHtml(res.examCode || '101')}</span>
            ${res.roomId ? `<span>•</span><span class="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-bold font-mono">Phòng: ${escapeHtml(res.roomId)}</span>` : ''}
            ${res.topic ? `<span>•</span><span class="text-slate-500 dark:text-slate-400">Chủ đề: <b class="text-slate-700 dark:text-slate-200">${escapeHtml(res.topic)}</b></span>` : ''}
            ${res.lesson ? `<span>•</span><span class="text-slate-500 dark:text-slate-400">Bài: <b class="text-slate-700 dark:text-slate-200">${escapeHtml(res.lesson)}</b></span>` : ''}
          </div>

          <!-- Thông báo kết quả giám sát chống gian lận -->
          ${res.isDisqualified ? `
            <div class="p-5 bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-500 rounded-3xl text-center space-y-3 mb-6 shadow-sm max-w-lg mx-auto">
              <div class="w-14 h-14 rounded-full bg-rose-600 text-white flex items-center justify-center text-2xl mx-auto shadow-lg shadow-rose-600/30">
                <i class="fa-solid fa-ban"></i>
              </div>
              <h3 class="text-base font-black text-rose-700 dark:text-rose-300">
                BÀI THI BỊ ĐÌNH CHỈ DO GIAN LẬN
              </h3>
              <p class="text-xs text-rose-600 dark:text-rose-400 font-bold leading-relaxed">
                ${escapeHtml(res.disqualifiedReason || 'Vi phạm quy chế quá số lần cho phép')}
              </p>
              <div class="p-3 bg-white dark:bg-slate-800 rounded-2xl border border-rose-200 dark:border-rose-900 text-left text-xs space-y-1">
                <p class="font-bold text-slate-800 dark:text-white mb-1 flex items-center gap-1.5">
                  <i class="fa-solid fa-clipboard-list text-rose-500"></i> Biên bản mốc thời gian vi phạm:
                </p>
                ${(res.violationLogs || []).map((l, i) => `
                  <p class="text-rose-600 dark:text-rose-400 font-mono text-[11px] leading-snug">
                    • [${escapeHtml(l.time)}] Lần ${i+1}: ${escapeHtml(l.reason)}
                  </p>
                `).join('')}
              </div>
            </div>
          ` : (res.violationCount > 0 ? `
            <div class="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-2xl text-left text-xs mb-6 max-w-lg mx-auto flex items-start gap-2.5">
              <i class="fa-solid fa-triangle-exclamation text-amber-500 text-base mt-0.5 shrink-0"></i>
              <div>
                <strong class="text-amber-800 dark:text-amber-300 block mb-0.5">Cảnh báo giám sát phòng thi:</strong>
                <span class="text-slate-600 dark:text-slate-400 text-[11px] leading-relaxed">
                  Hệ thống ghi nhận thí sinh có <b>${res.violationCount} lần</b> rời màn hình hoặc chuyển tab. Mốc thời gian vi phạm đã được ghi vào biên bản nộp cho Thầy Cô.
                </span>
              </div>
            </div>
          ` : '')}

          <h2 class="text-2xl sm:text-3xl font-extrabold text-slate-800 dark:text-white mb-2">
            Kết Quả Bài Thi Thử
          </h2>
          <p class="text-sm text-slate-500 dark:text-slate-400 mb-8">
            ${escapeHtml(res.title)} • Khối ${escapeHtml(res.grade)}
          </p>

          <!-- Điểm số lớn -->
          <div class="inline-flex flex-col items-center justify-center w-36 h-36 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-xl shadow-blue-500/25 mb-6">
            <span class="text-4xl sm:text-5xl font-black">${res.score}</span>
            <span class="text-xs uppercase tracking-widest text-blue-200 font-bold">Thang điểm 10</span>
          </div>

          <!-- Phân tích điểm theo cấu trúc đề chuẩn THPTQG -->
          ${res.type === 'bgd_2025' ? `
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-lg mx-auto mb-6 text-left">
              <div class="p-4 rounded-2xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 flex items-center justify-between">
                <div>
                  <span class="text-xs font-bold text-blue-700 dark:text-blue-300 block">Phần I: Trắc nghiệm (24 câu)</span>
                  <span class="text-[11px] text-slate-400">Mỗi câu 0.25 điểm</span>
                </div>
                <span class="text-xl font-black text-blue-700 dark:text-blue-300 font-mono">${res.part1Score ?? 0} <span class="text-xs font-semibold text-slate-400">/ 6.0đ</span></span>
              </div>
              <div class="p-4 rounded-2xl bg-purple-50/80 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 flex items-center justify-between">
                <div>
                  <span class="text-xs font-bold text-purple-700 dark:text-purple-300 block">Phần II: Đúng / Sai (4 câu)</span>
                  <span class="text-[11px] text-slate-400">Thang điểm 0.1 - 0.25 - 0.5 - 1.0</span>
                </div>
                <span class="text-xl font-black text-purple-700 dark:text-purple-300 font-mono">${res.part2Score ?? 0} <span class="text-xs font-semibold text-slate-400">/ 4.0đ</span></span>
              </div>
            </div>
          ` : ''}

          <!-- Các chỉ số thống kê -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 max-w-2xl mx-auto text-left">
            <div class="bg-slate-50 dark:bg-slate-700/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-700">
              <span class="text-xs text-slate-400 block mb-1">Thời gian làm bài</span>
              <span class="text-sm font-bold text-slate-800 dark:text-white">${timeFormatted}</span>
            </div>
            <div class="bg-slate-50 dark:bg-slate-700/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-700">
              <span class="text-xs text-slate-400 block mb-1">Số câu đúng</span>
              <span class="text-sm font-bold text-emerald-600 dark:text-emerald-400">${res.correctCount} / ${res.totalQuestions}</span>
            </div>
            <div class="bg-slate-50 dark:bg-slate-700/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-700">
              <span class="text-xs text-slate-400 block mb-1">Tỷ lệ chính xác</span>
              <span class="text-sm font-bold text-blue-600 dark:text-blue-400">${Math.round((res.score / 10) * 100)}%</span>
            </div>
            <div class="bg-slate-50 dark:bg-slate-700/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-700">
              <span class="text-xs text-slate-400 block mb-1">Trạng thái</span>
              <span class="text-sm font-bold text-indigo-600 dark:text-indigo-400">Đã lưu bài</span>
            </div>
          </div>

          <!-- Các nút hành động -->
          <div class="flex flex-wrap items-center justify-center gap-3 mt-8">
            ${(!res.roomId || isPrivileged) ? `
            <button id="btn-retake-exam" class="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm transition shadow-lg shadow-blue-500/20 flex items-center gap-2">
              <i class="fa-solid fa-arrows-rotate"></i> Làm lại đề này
            </button>
            ` : ''}
            ${res.roomId ? (isPrivileged ? `
              <button id="btn-view-room-scores" data-room-id="${escapeHtml(res.roomId)}" class="px-6 py-3 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-sm transition shadow-lg shadow-amber-500/25 flex items-center gap-2">
                <i class="fa-solid fa-table-list"></i> Xem điểm kỳ thi này
              </button>
            ` : '') : `
              <button id="btn-view-leaderboard" class="px-6 py-3 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-sm transition shadow-lg shadow-amber-500/25 flex items-center gap-2">
                <i class="fa-solid fa-crown text-yellow-300"></i> Xem Bảng Vinh Danh
              </button>
            `}
            <button id="btn-new-exam" class="px-6 py-3 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-sm transition flex items-center gap-2">
              <i class="fa-solid fa-plus"></i> Tạo đề thi mới
            </button>
            ${(isPrivileged && res.id) ? `
              <button id="btn-delete-saved-exam" data-exam-id="${escapeHtml(res.id)}" class="px-5 py-3 bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300 font-bold rounded-xl text-sm transition flex items-center gap-2" title="Quyền Quản trị viên / Giáo viên: Xóa bài thi này">
                <i class="fa-solid fa-trash-can"></i> Xóa bài thi (Admin/GV)
              </button>
            ` : ''}
          </div>
        </div>

        ${(!isPrivileged && displayMode === 'score_only') ? `
          <!-- Thông báo Khóa Đáp Án Bảo Mật -->
          <div class="bg-white dark:bg-slate-800 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 p-8 sm:p-10 text-center space-y-4">
            <div class="w-16 h-16 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 flex items-center justify-center text-2xl mx-auto shadow-inner">
              <i class="fa-solid fa-shield-halved"></i>
            </div>
            <h3 class="text-base sm:text-lg font-bold text-slate-800 dark:text-white">
              Đáp Án & Lời Giải Chi Tiết Đang Được Khóa Bảo Mật
            </h3>
            <p class="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
              Theo quy định của Thầy/Cô phụ trách phòng thi, phần đối chiếu đáp án chi tiết từng câu hỏi hiện đang được khóa bảo mật để đảm bảo tính công bằng và nghiêm túc cho toàn bộ các lớp tham gia đợt thi.
            </p>
            <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold">
              <i class="fa-solid fa-circle-check text-emerald-500"></i> Điểm số của bạn đã được công bố chính xác ở bảng tổng kết trên.
            </div>
          </div>
        ` : `
          <!-- Chi tiết đáp án và lời giải -->
          <div class="bg-white dark:bg-slate-800 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 sm:p-8">
            <div class="flex flex-wrap items-center justify-between gap-4 pb-6 mb-6 border-b border-slate-100 dark:border-slate-700">
              <div>
                <h3 class="text-lg font-bold text-slate-800 dark:text-white">
                  Xem Lại Chi Tiết Toàn Bộ Bài Thi
                </h3>
                <p class="text-xs text-slate-400">
                  Đối chiếu câu trả lời của bạn với đáp án chuẩn
                </p>
              </div>

              <!-- Bộ lọc xem lại -->
              <div class="flex items-center gap-2 text-xs">
                <button data-review-filter="all" class="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold">Tất cả</button>
                <button data-review-filter="wrong" class="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-medium hover:text-rose-500">Chỉ câu sai</button>
                <button data-review-filter="correct" class="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-medium hover:text-emerald-500">Chỉ câu đúng</button>
              </div>
            </div>

            <!-- Danh sách câu hỏi xem lại -->
            <div id="review-list" class="space-y-6">
              ${this.renderReviewItems(res.details, 'all')}
            </div>
          </div>
        ` }

      </div>
    `;

    this.bindResultEvents();
    renderMath(this.container);
  },

  /** Câu hỏi của một dòng xem lại, luôn có id và khối để tìm được đoạn video. */
  reviewQuestion(item, q = item.question || this.examQuestions?.find(eq => eq.id === item.questionId) || {}) {
    return { ...q, id: q.id || item.questionId, grade: q.grade || this.examResult?.grade || this.examConfig?.grade };
  },

  renderReviewItems(details, filter) {
    // Máy chủ trả theo thứ tự đề gốc; xếp lại theo thứ tự câu học sinh đã làm (đề được trộn riêng cho từng em)
    const list = (details || []).map((item, i) => {
      const q = item.question || (this.examQuestions && this.examQuestions.find(eq => eq.id === item.questionId)) || {};
      return { item, q, qIndex: q.examIndex || (i + 1) };
    }).filter(({ item }) => (filter === 'wrong' ? !item.isCorrect : (filter === 'correct' ? item.isCorrect : true)))
      .sort((a, b) => a.qIndex - b.qIndex);

    if (list.length === 0) {
      return `
        <div class="text-center py-10 text-slate-400 text-sm">
          Không có câu hỏi nào thuộc phân loại này.
        </div>
      `;
    }

    return list.map(({ item, q, qIndex }) => {
      const qLevel = q.level || item.level || '1';
      const letters = ['A', 'B', 'C', 'D'];
      const qOptions = q.displayOptions || q.options || [];
      const userChoice = item.userChoice || '';

      return `
        <div class="p-6 rounded-2xl border ${item.isCorrect ? 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/20' : 'border-rose-200 dark:border-rose-900/50 bg-rose-50/20'}">
          <div class="flex items-center justify-between gap-3 mb-3">
            <span class="text-xs font-bold px-2.5 py-1 rounded-lg ${item.isCorrect ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300'}">
              Câu ${qIndex}: ${item.isCorrect ? 'Đúng (+ ' + (item.score || 0) + 'đ)' : 'Sai (' + (item.score || 0) + 'đ)'}
            </span>
            <span class="text-xs text-slate-400">${escapeHtml(q.lesson || '')}</span>
          </div>

          <h4 class="text-sm sm:text-base font-bold text-slate-800 dark:text-white mb-4">
            ${escapeHtml(q.question || 'Câu hỏi #' + qIndex)}
          </h4>

          ${['1', '2', '3', '4'].includes(qLevel) ? `
            <div class="space-y-2 mb-3">
              ${qOptions.map((opt, oIdx) => {
                const letter = letters[oIdx];
                const isCorrectAns = item.correctAnswerText
                  ? (String(opt).trim() === String(item.correctAnswerText).trim())
                  : (letter === (q.displayAnswer || q.answer || item.correctAnswer));
                const isUserChoice = (letter === userChoice);

                let optClass = 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400';
                if (isCorrectAns) optClass = 'border-emerald-500 bg-emerald-100/60 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-bold';
                else if (isUserChoice) optClass = 'border-rose-500 bg-rose-100/60 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200';

                return `
                  <div class="p-3 rounded-xl border text-xs sm:text-sm flex items-center justify-between ${optClass}">
                    <div class="flex items-center gap-2">
                      <span class="font-bold">${letter}.</span>
                      <span>${escapeHtml(opt)}</span>
                    </div>
                    ${isCorrectAns ? '<span class="text-emerald-600 font-bold shrink-0 text-xs">Đáp án đúng</span>' : ''}
                    ${isUserChoice && !isCorrectAns ? '<span class="text-rose-600 font-bold shrink-0 text-xs">Bạn đã chọn</span>' : ''}
                  </div>
                `;
              }).join('')}
            </div>
          ` : (qLevel === 'DS' ? `
            <div class="text-xs space-y-1.5 mb-3">
              ${(qOptions.length ? qOptions : ['Ý 1', 'Ý 2', 'Ý 3', 'Ý 4']).map((opt, oIdx) => {
                const subL = ['a', 'b', 'c', 'd'][oIdx];
                const choices = item.choices || item.userChoices || [];
                const userVal = choices[oIdx] || 'Chưa chọn';
                const parts = item.correctParts || [];
                const correctVal = parts[oIdx] || '';
                const match = (userVal && correctVal && userVal === correctVal);

                return `
                  <div class="p-2.5 rounded-lg border ${match ? 'border-emerald-300 bg-emerald-50/40' : 'border-rose-300 bg-rose-50/40'} flex items-center justify-between">
                    <div><b>${subL})</b> ${escapeHtml(opt)}</div>
                    <div class="shrink-0 ml-2">
                      Bạn chọn: <b>${escapeHtml(userVal || 'Bỏ qua')}</b> | Đ/A: <b class="text-blue-600">${escapeHtml(correctVal)}</b>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `
            <div class="text-xs p-3 rounded-lg bg-slate-100 dark:bg-slate-700/60 space-y-1">
              <div>Câu trả lời của bạn: <b>${escapeHtml(item.userInput || item.userChoice || 'Chưa nhập')}</b></div>
              <div>Đáp án chính xác: <b class="text-emerald-600">${escapeHtml(item.correctAnswer || q.answer || '')}</b></div>
            </div>
          `)}
          ${q.explanation ? `
            <div class="mt-3 p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/50 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2">
              <i class="fa-solid fa-lightbulb text-amber-500 mt-0.5 shrink-0"></i>
              <div><strong class="text-blue-700 dark:text-blue-300">Giải thích:</strong> ${escapeHtml(q.explanation)}</div>
            </div>
          ` : ''}
          ${item.isCorrect ? '' : clipButtonHtml(this.reviewQuestion(item, q))}
        </div>
      `;
    }).join('');
  },

  bindResultEvents() {
    bindClipButtons(this.container, id => {
      const item = this.examResult?.details?.find(d => this.reviewQuestion(d).id === id);
      return item && this.reviewQuestion(item);
    });
    const retakeBtn = this.container.querySelector('#btn-retake-exam');
    const newExamBtn = this.container.querySelector('#btn-new-exam');
    const lbBtn = this.container.querySelector('#btn-view-leaderboard');

    if (lbBtn) {
      lbBtn.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('nav-to-tab', { detail: 'leaderboard' }));
      });
    }

    // Bài thi trong kỳ thi: chỉ xem điểm của đúng kỳ thi đó (Sổ điểm lọc theo phòng)
    const roomScoresBtn = this.container.querySelector('#btn-view-room-scores');
    if (roomScoresBtn) {
      roomScoresBtn.addEventListener('click', () => {
        const roomId = roomScoresBtn.getAttribute('data-room-id');
        window.dispatchEvent(new CustomEvent('filter-gradebook-by-room', { detail: { roomId } }));
      });
    }

    if (retakeBtn) {
      retakeBtn.addEventListener('click', () => {
        // Bài trong phòng thi: học sinh không được tự làm lại (đã xem đáp án), phải vào lại qua mã phòng
        if (this.examConfig?.roomId && !(Auth.isAdmin() || Auth.isTeacher())) return;
        this.generateExam(this.examConfig);
      });
    }

    if (newExamBtn) {
      newExamBtn.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('nav-to-tab', { detail: 'exam-setup' }));
      });
    }

    const deleteBtn = this.container.querySelector('#btn-delete-saved-exam');
    if (deleteBtn) {
      let isDeleting = false;
      deleteBtn.onclick = async () => {
        if (isDeleting) return;
        const isPrivilegedUser = typeof Auth !== 'undefined' && (Auth.isAdmin() || Auth.isTeacher());
        if (!isPrivilegedUser) {
          alertDialog('Học sinh không có quyền xóa lịch sử bài thi!');
          return;
        }
        isDeleting = true;
        try {
          const id = deleteBtn.getAttribute('data-exam-id');
          if (await confirmDialog('Thầy/Cô có chắc chắn muốn xóa bài thi này khỏi lịch sử và hệ thống không?')) {
            const res = Storage.deleteExamResult(id);
            if (res.success) {
              alertDialog(res.message);
              window.dispatchEvent(new CustomEvent('nav-to-tab', { detail: 'history' }));
            } else {
              alertDialog(res.message || 'Không thể xóa bài thi. Vui lòng kiểm tra lại quyền hạn!');
            }
          }
        } catch (e) {
          console.warn('Lỗi khi xóa bài thi:', e);
        } finally {
          isDeleting = false;
        }
      };
    }

    // Filter review items
    this.container.querySelectorAll('[data-review-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        const f = btn.getAttribute('data-review-filter');
        this.container.querySelectorAll('[data-review-filter]').forEach(b => {
          b.className = 'px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-medium';
        });
        btn.className = 'px-3 py-1.5 rounded-lg bg-blue-600 text-white font-bold';

        const listEl = this.container.querySelector('#review-list');
        if (listEl) {
          listEl.innerHTML = this.renderReviewItems(this.examResult.details, f);
          renderMath(listEl);
        }
      });
    });
  },

  deleteExamHistoryItem(id) {
    const isPrivileged = typeof Auth !== 'undefined' && (Auth.isAdmin() || Auth.isTeacher());
    if (!isPrivileged) {
      console.warn('Học sinh không có quyền xóa bài thi hoặc lịch sử thi.');
      if (typeof alert === 'function') alertDialog('Học sinh không có quyền xóa lịch sử bài thi!');
      return false;
    }
    return Storage.deleteExamResult(id)?.success ?? false;
  }
};

