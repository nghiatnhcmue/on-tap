/**
 * js/app/practice-setup.js — nhóm phương thức `AppPracticeSetup` của class App (mixin vào App.prototype tại js/app.js).
 */
import { Storage } from '../storage.js?v=20261226_349';
import { Practice } from '../practice.js?v=20261226_349';
import { escapeHtml, shuffle } from '../utils.js?v=20261226_349';
import { alertDialog } from '../ui/dialog.js?v=20261226_349';

const PRACTICE_SUBMODES = ['today', 'questions', 'mockexam'];
const ACTIVE_TAB = ['bg-white', 'dark:bg-slate-800', 'text-blue-600', 'dark:text-blue-400', 'shadow-sm'];
const IDLE_TAB = ['text-slate-600', 'dark:text-slate-400', 'hover:text-slate-900', 'dark:hover:text-white'];

export const AppPracticeSetup = {
  /** Mở trang Ôn Tập. Không nêu phân khu (vd vừa đổi khối) thì giữ phân khu đang mở. */
  async initPracticeView(targetSubmode = this.practiceSubmode || 'questions') {
    PRACTICE_SUBMODES.forEach(mode => {
      const btn = document.getElementById(`btn-practice-submode-${mode}`);
      if (btn) btn.onclick = () => this.switchPracticeSubmode(mode);
    });
    this.practiceLoadedGrade = null;
    await this.switchPracticeSubmode(targetSubmode);
  },

  /** 'today' bài ôn mỗi ngày | 'questions' ôn theo bài | 'mockexam' tự thi thử */
  async switchPracticeSubmode(submode) {
    const mode = PRACTICE_SUBMODES.includes(submode) ? submode : 'questions';
    this.practiceSubmode = mode;
    PRACTICE_SUBMODES.forEach(name => {
      const active = name === mode;
      document.getElementById(`practice-subview-${name}`)?.classList.toggle('hidden', !active);
      const btn = document.getElementById(`btn-practice-submode-${name}`);
      if (!btn) return;
      ACTIVE_TAB.forEach(cls => btn.classList.toggle(cls, active));
      IDLE_TAB.forEach(cls => btn.classList.toggle(cls, !active));
      btn.setAttribute('aria-pressed', String(active));
    });

    // Practice chỉ vẽ ở một chỗ tại một thời điểm: rời phân khu nào thì dọn vùng câu hỏi của phân khu đó
    if (mode === 'today') {
      const area = document.getElementById('practice-question-area');
      if (area) area.innerHTML = '';
      this.practiceLoadedGrade = null;
      await this.renderStudyToday();
      return;
    }
    this.leaveStudyToday();
    if (mode === 'mockexam') this.renderMockExamSetup();
    if (this.practiceLoadedGrade !== this.currentGrade) await this.loadPracticeQuestions();
  },

  /** Nạp ngân hàng của khối vào phân khu "Ôn theo bài". */
  async loadPracticeQuestions() {
    const grade = this.currentGrade;
    this.practiceLoadedGrade = grade;
    const questions = await this.loadGradeData(grade);
    // Trong lúc chờ tải, học sinh có thể đã sang phân khu khác hoặc đổi khối
    if (this.practiceSubmode === 'today' || this.practiceLoadedGrade !== grade) return;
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

  /** Mở "Ôn theo bài" với bộ lọc đặt sẵn đúng chủ đề và bài. */
  async practiceLesson(topic, lesson) {
    if (this.currentTab === 'practice') await this.switchPracticeSubmode('questions');
    else if (await this.switchTab('practice', 'questions') === false) return;
    const pick = (id, value) => {
      const select = document.getElementById(id);
      if (!select || ![...select.options].some(o => o.value === value)) return;
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };
    pick('practice-topic-select', topic);
    pick('practice-lesson-select', lesson);
    document.getElementById('practice-question-area')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
