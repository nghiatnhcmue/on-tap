/**
 * js/app/practice-setup.js — nhóm phương thức `AppPracticeSetup` của class App (mixin vào App.prototype tại js/app.js).
 */
import { Storage } from '../storage.js?v=20261126_311';
import { Practice } from '../practice.js?v=20261126_311';
import { escapeHtml, shuffle } from '../utils.js?v=20261126_311';
import { alertDialog } from '../ui/dialog.js?v=20261126_311';

export const AppPracticeSetup = {
  async initPracticeView(targetSubmode = 'questions') {
    // 1. Chuyển đổi giữa 2 phân khu: Ôn tập câu hỏi vs Tự thi thử
    const btnSubQuestions = document.getElementById('btn-practice-submode-questions');
    const btnSubMockexam = document.getElementById('btn-practice-submode-mockexam');
    const subviewQuestions = document.getElementById('practice-subview-questions');
    const subviewMockexam = document.getElementById('practice-subview-mockexam');

    const switchSubmode = (mode) => {
      const isMock = (mode === 'mockexam');
      if (subviewQuestions) subviewQuestions.classList.toggle('hidden', isMock);
      if (subviewMockexam) subviewMockexam.classList.toggle('hidden', !isMock);

      if (btnSubQuestions) {
        btnSubQuestions.classList.toggle('bg-white', !isMock);
        btnSubQuestions.classList.toggle('dark:bg-slate-800', !isMock);
        btnSubQuestions.classList.toggle('text-blue-600', !isMock);
        btnSubQuestions.classList.toggle('dark:text-blue-400', !isMock);
        btnSubQuestions.classList.toggle('shadow-sm', !isMock);
        btnSubQuestions.classList.toggle('text-slate-600', isMock);
        btnSubQuestions.classList.toggle('dark:text-slate-400', isMock);
      }

      if (btnSubMockexam) {
        btnSubMockexam.classList.toggle('bg-white', isMock);
        btnSubMockexam.classList.toggle('dark:bg-slate-800', isMock);
        btnSubMockexam.classList.toggle('text-blue-600', isMock);
        btnSubMockexam.classList.toggle('dark:text-blue-400', isMock);
        btnSubMockexam.classList.toggle('shadow-sm', isMock);
        btnSubMockexam.classList.toggle('text-slate-600', !isMock);
        btnSubMockexam.classList.toggle('dark:text-slate-400', !isMock);
      }

      if (isMock) {
        this.renderMockExamSetup();
      }
    };

    if (btnSubQuestions) btnSubQuestions.onclick = () => switchSubmode('questions');
    if (btnSubMockexam) btnSubMockexam.onclick = () => switchSubmode('mockexam');

    if (targetSubmode === 'mockexam') {
      switchSubmode('mockexam');
    } else {
      switchSubmode('questions');
    }

    // 2. Khởi tạo dữ liệu câu hỏi luyện tập
    const questions = await this.loadGradeData(this.currentGrade);
    const container = document.getElementById('practice-question-area');
    Practice.init(container, questions, this.manifest);
    this.populatePracticeFilters();
    Practice.setQuestions(questions);

    // Cập nhật số lượng câu hay sai trên thanh công cụ Luyện tập
    const wrongCountEl = document.getElementById('practice-wrong-count');
    const wrongBtn = document.getElementById('btn-practice-wrong-questions');
    const wrongList = Storage.getWrongQuestions();
    if (wrongCountEl) wrongCountEl.textContent = wrongList.length;
    if (wrongBtn) {
      wrongBtn.onclick = () => {
        const latestWrong = Storage.getWrongQuestions();
        if (latestWrong.length === 0) {
          alertDialog('Tuyệt vời! Hiện tại bạn không có câu hỏi nào trong danh sách làm sai.');
          return;
        }
        Practice.setQuestions(latestWrong);
      };
    }

    // Bật tắt xáo trộn câu hỏi và phương án trong Luyện tập
    const pShuffleQ = document.getElementById('practice-cfg-shuffle-questions');
    const pShuffleOpt = document.getElementById('practice-cfg-shuffle-options');
    if (pShuffleQ && pShuffleOpt) {
      const onPracticeShuffleChange = () => {
        Practice.setShuffle(pShuffleQ.checked, pShuffleOpt.checked);
      };
      pShuffleQ.onchange = onPracticeShuffleChange;
      pShuffleOpt.onchange = onPracticeShuffleChange;
    }
  },

  populatePracticeFilters() {
    const topicSelect = document.getElementById('practice-topic-select');
    const lessonSelect = document.getElementById('practice-lesson-select');
    const gradeSelect = document.getElementById('practice-grade-select');
    const levelSelect = document.getElementById('practice-level-select');

    if (!this.manifest || !this.manifest.grades[this.currentGrade]) return;

    if (gradeSelect) gradeSelect.value = this.currentGrade;

    const gradeData = this.manifest.grades[this.currentGrade];
    const topics = Object.keys(gradeData.topics || {});

    if (topicSelect) {
      topicSelect.innerHTML = `<option value="all">Tất cả chủ đề (${gradeData.total} câu)</option>` +
        topics.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)} (${gradeData.topics[t].total} câu)</option>`).join('');
    }

    const updateLessons = () => {
      const selTopic = topicSelect ? topicSelect.value : 'all';
      if (lessonSelect) {
        if (selTopic === 'all') {
          lessonSelect.innerHTML = `<option value="all">Tất cả bài học</option>`;
          lessonSelect.disabled = true;
        } else {
          lessonSelect.disabled = false;
          const lessons = Object.keys(gradeData.topics[selTopic]?.lessons || {});
          lessonSelect.innerHTML = `<option value="all">Tất cả bài trong chủ đề này</option>` +
            lessons.map(l => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join('');
        }
      }
    };

    updateLessons();

    const doFilter = () => {
      const g = gradeSelect ? gradeSelect.value : this.currentGrade;
      const t = topicSelect ? topicSelect.value : 'all';
      const l = lessonSelect ? lessonSelect.value : 'all';
      const lvl = levelSelect ? levelSelect.value : 'all';
      const excludeMastered = !!document.getElementById('practice-cfg-exclude-mastered')?.checked;
      Practice.filter(g, t, l, lvl, excludeMastered);
    };

    if (topicSelect) topicSelect.onchange = () => { updateLessons(); doFilter(); };
    if (lessonSelect) lessonSelect.onchange = doFilter;
    if (levelSelect) levelSelect.onchange = doFilter;
    const pExcludeMastered = document.getElementById('practice-cfg-exclude-mastered');
    if (pExcludeMastered) pExcludeMastered.onchange = doFilter;
    if (gradeSelect) {
      gradeSelect.onchange = async (e) => {
        await this.switchGrade(e.target.value);
        this.populatePracticeFilters();
        if (typeof this.renderMockExamSetup === 'function') {
          this.renderMockExamSetup();
        }
      };
    }
  },
};
