/**
 * js/app/study.js — nhóm phương thức `AppStudy` của class App (mixin vào App.prototype tại js/app.js).
 * Phân khu "Hôm nay" của trang Ôn Tập: bài ôn mỗi ngày, lịch ôn thi, bản đồ kiến thức.
 * Chọn câu và tính mức bài nằm ở js/core/study-core.js; lưu trữ ở js/storage/study.js.
 */
import { Storage } from '../storage.js?v=20261226_350';
import { Auth } from '../auth.js?v=20261226_350';
import { Practice } from '../practice.js?v=20261226_350';
import { escapeHtml, localDay } from '../utils.js?v=20261226_350';
import { daysBetween, DAILY_SIZE } from '../core/study-core.js?v=20261226_350';
import { lessonsOfGrade } from '../storage/study.js?v=20261226_350';
import { renderStudyMap } from './study-map.js?v=20261226_350';
import { renderExamPlan } from './study-plan.js?v=20261226_350';

const CARD = 'bg-white dark:bg-slate-800 p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4';
const PRIMARY = 'w-full sm:w-auto px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold transition shadow-sm flex items-center justify-center gap-2';
const SECONDARY = 'w-full sm:w-auto px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-sm font-bold transition flex items-center justify-center gap-2';
const SELECT = 'w-full px-3.5 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500';
const NOTE = 'text-sm text-slate-500 dark:text-slate-400 leading-relaxed';

const OVERVIEW = ['study-daily', 'study-exam-plan', 'study-map'];

const progressBar = (done, total) => `
  <div class="bg-slate-100 dark:bg-slate-700 h-2.5 rounded-full overflow-hidden" role="progressbar" aria-label="Tiến độ bài ôn hôm nay" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}">
    <div class="bg-blue-600 h-full transition-all duration-300" style="width: ${total ? Math.round((done / total) * 100) : 0}%"></div>
  </div>`;

/** "Hôm nay thi …" | "Còn n ngày tới …" | '' khi không có lịch hoặc đã thi xong. */
function examCountdown(exam, grade) {
  if (!exam?.date || String(exam.grade) !== String(grade)) return '';
  const days = daysBetween(localDay(), exam.date);
  if (!(days >= 0)) return '';
  return days === 0 ? `Hôm nay thi ${exam.name}` : `Còn ${days} ngày tới ${exam.name}`;
}

export const AppStudy = {
  // --- TRANG CHỦ ---
  renderStudyHomeCard() {
    const box = document.getElementById('home-study-today');
    if (!box) return;
    const isStaff = Auth.isTeacher() || Auth.isAdmin();
    box.classList.toggle('hidden', isStaff);
    box.innerHTML = isStaff ? '' : this.getStudyHomeCardHtml();
    box.querySelector('[data-open-study-today]')?.addEventListener('click', () => this.switchTab('practice', 'today'));
  },

  /** Thẻ "Bài ôn hôm nay" ở trang chủ. Chỉ đọc trạng thái đã lưu: trang chủ có thể vẽ trước khi nạp xong ngân hàng câu hỏi. */
  getStudyHomeCardHtml() {
    const grade = String(this.currentGrade);
    const plan = Storage.getStudyPlan();
    const day = plan.days?.[grade];
    const countdown = examCountdown(plan.exam, grade);
    const today = day?.date === localDay() && Array.isArray(day.ids) && day.ids.length ? day : null;
    const total = today ? today.ids.length : 0;
    const results = today ? today.ids.map(id => today.done?.[id]).filter(v => v !== undefined) : [];
    const finished = Boolean(today) && !today.stale && results.length === total;

    let title = 'Bài ôn hôm nay';
    let note = `App đã sẵn sàng soạn câu cho hôm nay: câu đến hạn ôn lại và câu mới vừa sức.`;
    let button = 'Bắt đầu';
    if (finished) {
      title = 'Em đã xong bài ôn hôm nay';
      note = `Đúng ${results.filter(Boolean).length}/${total} câu. Ngày mai app sẽ soạn bộ câu mới.`;
      button = 'Xem tổng kết';
    } else if (results.length) {
      title = `Bài ôn hôm nay: ${results.length}/${total} câu`;
      note = 'Em học tiếp từ chỗ đang dở nhé.';
      button = 'Học tiếp';
    } else if (!plan.lessons?.[grade] && !countdown) {
      note = `Em cho biết lớp đang học tới bài nào, app sẽ soạn ${DAILY_SIZE} câu vừa sức mỗi ngày.`;
      button = 'Chọn bài đang học';
    }
    return `
      <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-blue-200 dark:border-blue-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="flex items-start gap-3.5 flex-1 min-w-0">
          <div class="w-11 h-11 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center text-lg shrink-0">
            <i class="fa-solid ${finished ? 'fa-circle-check' : 'fa-calendar-check'}"></i>
          </div>
          <div class="flex-1 min-w-0 space-y-1.5">
            <h4 class="text-base font-bold text-slate-800 dark:text-white">${escapeHtml(title)}</h4>
            <p class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(note)}</p>
            ${results.length && !finished ? progressBar(results.length, total) : ''}
            ${countdown ? `<p class="text-xs font-bold text-amber-700 dark:text-amber-300"><i class="fa-solid fa-hourglass-half mr-1"></i>${escapeHtml(countdown)}</p>` : ''}
          </div>
        </div>
        <button type="button" data-open-study-today class="${PRIMARY} shrink-0">${escapeHtml(button)}</button>
      </div>
    `;
  },

  // --- PHÂN KHU "HÔM NAY" ---
  /** Rời phân khu: dừng phiên đang làm (câu đã làm đã được lưu) và dọn vùng câu hỏi. */
  leaveStudyToday() {
    this.studyRender = (this.studyRender || 0) + 1;   // lần vẽ đang chờ tải dữ liệu sẽ tự bỏ qua
    this.studyInSession = false;
    this.studyPicking = false;
    this.studyNotice = '';
    this.studySignature = '';
    Practice.endSession?.();
    const root = document.getElementById('practice-subview-today');
    if (root) root.innerHTML = '';
  },

  async renderStudyToday() {
    const root = document.getElementById('practice-subview-today');
    if (!root) return;
    const turn = (this.studyRender = (this.studyRender || 0) + 1);
    if (this.studyInSession) Practice.endSession?.();
    this.studyInSession = false;
    if (!root.querySelector('#study-daily')) {
      root.innerHTML = `<div class="${CARD}"><p class="${NOTE}"><i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Đang chuẩn bị bài ôn của em...</p></div>`;
    }

    const grade = String(this.currentGrade);
    const questions = await this.loadGradeData(grade);
    if (turn !== this.studyRender || this.practiceSubmode !== 'today') return;

    if (!questions.length || !lessonsOfGrade(this.manifest, grade).length) {
      root.innerHTML = `
        <div class="${CARD}">
          <h3 class="text-base font-bold text-slate-800 dark:text-white">Chưa tải được câu hỏi của khối ${escapeHtml(grade)}</h3>
          <p class="${NOTE}">Em kiểm tra kết nối mạng rồi thử lại nhé. Tiến độ học của em vẫn được giữ.</p>
          <button type="button" data-study-retry class="${PRIMARY}"><i class="fa-solid fa-rotate"></i> Thử lại</button>
        </div>`;
      root.querySelector('[data-study-retry]').onclick = async () => {
        if (!this.manifest) await this.loadManifest();
        this.renderStudyToday();
      };
      return;
    }

    // Giữ nguyên khung khi vẽ lại, để bản đồ nhớ các chủ đề em đang mở
    if (!root.querySelector('#study-map')) {
      root.innerHTML = `
        <div id="study-daily"></div>
        <div id="study-exam-plan"></div>
        <div id="study-map"></div>
        <div id="study-session" class="hidden space-y-4"></div>
      `;
    }
    OVERVIEW.forEach(id => root.querySelector(`#${id}`)?.classList.remove('hidden'));
    const session = root.querySelector('#study-session');
    session.classList.add('hidden');
    session.innerHTML = '';
    this.renderStudyDaily(questions);
    renderExamPlan(root.querySelector('#study-exam-plan'), {
      grade, manifest: this.manifest, questions, onChange: () => this.renderStudyToday()
    });
    renderStudyMap(root.querySelector('#study-map'), {
      lessons: Storage.getLessonProgress(grade, this.manifest, questions),
      onPractice: lesson => this.practiceLesson(lesson.topic, lesson.name),
      onVideo: lesson => this.openLessonVideo(lesson)
    });
    this.studySignature = this.getStudySignature();
  },

  /** Dữ liệu quyết định những gì đang hiện; không đổi thì không cần vẽ lại. */
  getStudySignature() {
    const { updatedAt, ...plan } = Storage.getStudyPlan();
    return JSON.stringify([
      localDay(), this.currentGrade, plan, Storage.getStudyStreak(),
      Storage.getAllMasteredQuestions(), Storage.getWrongQuestions().map(q => [q.id, q.wrongCount])
    ]);
  },

  /** Vừa đồng bộ với Cloud (có thể có câu làm ở máy khác). Không vẽ lại khi em đang làm bài hoặc đang chọn, đang nhập. */
  refreshStudyToday() {
    if (this.practiceSubmode !== 'today' || this.studyInSession) return;
    const root = document.getElementById('practice-subview-today');
    const editing = this.studyPicking || root?.querySelector('#study-exam-plan form')
      || (root?.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName));
    if (editing || this.studySignature === this.getStudySignature()) return;
    this.renderStudyToday();
  },

  async openLessonVideo(lesson) {
    const { openVideoClip } = await import('../ui/video-clip.js?v=20261226_350');
    openVideoClip({ video: lesson.video, lesson: lesson.name, start: 0, end: null });
  },

  // --- THẺ BÀI ÔN HÔM NAY ---
  renderStudyDaily(questions) {
    const box = document.getElementById('study-daily');
    if (!box) return;
    const grade = String(this.currentGrade);
    const current = Storage.getCurrentLesson(grade);
    const set = Storage.getDailySet(grade, this.manifest, questions);
    const plan = Storage.getStudyPlan();
    const countdown = examCountdown(plan.exam, grade);
    const picking = this.studyPicking || !set;

    let body;
    if (picking) body = this.getLessonPickerHtml(grade, current, Boolean(set));
    else if (!set.questions.length) {
      body = `
        <p class="${NOTE}">Hôm nay chưa có câu nào phù hợp để ôn: các câu của bài đang học đều đã làm và chưa đến hạn hỏi lại. Em đổi sang bài tiếp theo hoặc luyện thêm ở phần "Ôn theo bài" nhé.</p>
        <div class="flex flex-col sm:flex-row gap-3">
          <button type="button" data-study-pick class="${PRIMARY}"><i class="fa-solid fa-book-open"></i> Đổi bài đang học</button>
          <button type="button" data-study-questions class="${SECONDARY}">Ôn theo bài</button>
        </div>`;
    } else {
      const done = set.questions.filter(q => set.done[q.id] !== undefined).length;
      body = done === set.questions.length ? this.getDailySummaryHtml(set, questions) : this.getDailyProgressHtml(set, done);
    }

    const where = current
      ? `Đang học tới: <b class="text-slate-700 dark:text-slate-200">${escapeHtml(current)}</b>`
      : (countdown ? 'Câu mới lấy theo lịch ôn thi của em' : '');
    box.innerHTML = `
      <div class="${CARD}">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 class="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
            <i class="fa-solid fa-calendar-check text-blue-600 dark:text-blue-400"></i> Bài ôn hôm nay
          </h3>
          <div class="flex items-center gap-2">
            <label for="study-grade-select" class="text-xs font-bold text-slate-500 dark:text-slate-400">Khối</label>
            <select id="study-grade-select" class="px-3 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500">
              ${['10', '11', '12'].map(g => `<option value="${g}" ${g === grade ? 'selected' : ''}>Tin học ${g}</option>`).join('')}
            </select>
          </div>
        </div>
        ${countdown ? `<p class="text-sm font-bold text-amber-700 dark:text-amber-300"><i class="fa-solid fa-hourglass-half mr-1.5"></i>${escapeHtml(countdown)}</p>` : ''}
        ${!picking && where ? `
          <div class="flex flex-wrap items-center gap-3 ${NOTE}">
            <span>${where}</span>
            <button type="button" data-study-pick class="py-2 font-bold text-blue-600 dark:text-blue-400 hover:underline">${current ? 'Đổi bài' : 'Chọn bài lớp đang học'}</button>
          </div>` : ''}
        ${body}
        ${!picking && set.later > 0 && current ? `
          <p class="${NOTE}"><i class="fa-solid fa-circle-info mr-1.5"></i>Còn ${set.later} câu cần ôn ở các bài sau bài này. Nếu lớp đã học tới đó, em đổi bài đang học nhé.</p>` : ''}
      </div>
    `;
    this.bindStudyDaily(box, grade, set, questions);
  },

  getLessonPickerHtml(grade, current, canCancel) {
    const topics = new Map();
    lessonsOfGrade(this.manifest, grade).forEach(l => topics.set(l.topic, [...(topics.get(l.topic) || []), l.name]));
    return `
      <div class="space-y-3">
        <label for="study-lesson-select" class="block text-sm font-bold text-slate-800 dark:text-white">Lớp em đang học tới bài nào?</label>
        <p class="${NOTE}">App chỉ hỏi bài này và các bài trước đó, để em không gặp phần lớp chưa học.</p>
        <select id="study-lesson-select" class="${SELECT}">
          <option value="">Chọn bài học</option>
          ${[...topics].map(([topic, names]) => `
            <optgroup label="${escapeHtml(topic)}">
              ${names.map(name => `<option value="${escapeHtml(name)}" ${name === current ? 'selected' : ''}>${escapeHtml(name)}</option>`).join('')}
            </optgroup>`).join('')}
        </select>
        <div class="flex flex-col sm:flex-row gap-3">
          <button type="button" data-study-save-lesson ${current ? '' : 'disabled'} class="${PRIMARY}">${current ? 'Lưu bài đang học' : 'Bắt đầu'}</button>
          ${canCancel ? `<button type="button" data-study-cancel-pick class="${SECONDARY}">Giữ như cũ</button>` : ''}
        </div>
      </div>
    `;
  },

  getDailyProgressHtml(set, done) {
    const total = set.questions.length;
    const parts = [set.review && `${set.review} câu ôn lại`, set.fresh && `${set.fresh} câu mới`].filter(Boolean).join(', ');
    return `
      <div class="space-y-2">
        <div class="flex items-end justify-between gap-3">
          <span class="text-2xl font-black text-slate-800 dark:text-white">${done}/${total} câu</span>
          <span class="text-xs text-slate-500 dark:text-slate-400">${done ? `Còn ${total - done} câu` : escapeHtml(parts)}</span>
        </div>
        ${progressBar(done, total)}
      </div>
      <button type="button" data-study-start class="${PRIMARY}">
        <i class="fa-solid fa-play"></i> ${done ? 'Học tiếp' : 'Bắt đầu'}
      </button>
    `;
  },

  getDailySummaryHtml(set, questions) {
    const total = set.questions.length;
    const missed = set.questions.filter(q => set.done[q.id] === 0);
    const stillWrong = this.getDailyRetry(set);
    const right = total - missed.length;
    const { streak } = Storage.getStudyStreak();
    const due = Storage.getDueTomorrow(questions);
    const info = new Map(lessonsOfGrade(this.manifest, String(this.currentGrade)).map(l => [l.name, l]));
    const lessons = new Map();
    missed.forEach(q => lessons.set(q.lesson, (lessons.get(q.lesson) || 0) + 1));

    return `
      <div class="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-1">
        <p class="text-base font-black text-emerald-800 dark:text-emerald-300"><i class="fa-solid fa-circle-check mr-1.5"></i>Em đã xong bài ôn hôm nay</p>
        <p class="text-sm text-emerald-800 dark:text-emerald-300">Đúng <b>${right}/${total}</b> câu ở lần làm đầu.${streak > 0 ? ` Em đã học ${streak} ngày liên tiếp.` : ''}</p>
      </div>
      ${this.studyNotice ? `<p class="text-sm font-bold text-blue-600 dark:text-blue-400" role="status">${escapeHtml(this.studyNotice)}</p>` : ''}
      ${lessons.size ? `
        <div class="space-y-3">
          <h4 class="text-sm font-bold text-slate-800 dark:text-white">Bài cần xem lại</h4>
          ${[...lessons].sort((a, b) => b[1] - a[1]).map(([name, count]) => `
            <div class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div class="flex-1 min-w-0">
                <p class="text-sm font-bold text-slate-800 dark:text-white break-words">${escapeHtml(name)}</p>
                <p class="text-xs text-slate-500 dark:text-slate-400">Sai ${count} câu</p>
              </div>
              <div class="flex gap-2 shrink-0">
                ${info.get(name)?.video ? `<button type="button" data-study-video="${escapeHtml(name)}" class="${SECONDARY}"><i class="fa-solid fa-circle-play text-blue-600 dark:text-blue-400"></i> Xem video</button>` : ''}
                <button type="button" data-study-practice="${escapeHtml(name)}" class="${SECONDARY}">Luyện bài</button>
              </div>
            </div>`).join('')}
        </div>` : ''}
      <p class="${NOTE}">${due > 0
        ? `Tới ngày mai có ${due} câu đến hạn ôn lại. App sẽ tự đưa dần vào bài ôn mỗi ngày.`
        : 'Ngày mai chưa có câu nào đến hạn ôn lại, app sẽ soạn thêm câu mới cho em.'}</p>
      ${stillWrong.length ? `
        <button type="button" data-study-redo class="${PRIMARY}"><i class="fa-solid fa-rotate"></i> Làm lại ${stillWrong.length} câu sai</button>`
        : (missed.length ? `<p class="text-sm font-bold text-emerald-600 dark:text-emerald-400">Em đã làm lại đúng hết các câu sai.</p>` : '')}
    `;
  },

  /** Câu làm sai hôm nay mà em chưa làm lại đúng. */
  getDailyRetry(set) {
    const wrong = new Set(Storage.getWrongQuestions().map(q => q.id));
    return set.questions.filter(q => set.done[q.id] === 0 && wrong.has(q.id));
  },

  bindStudyDaily(box, grade, set, questions) {
    const on = (selector, handler) => box.querySelectorAll(selector).forEach(el => { el.onclick = () => handler(el); });
    const redraw = () => this.renderStudyToday();
    const lessonOf = (el, attr) => lessonsOfGrade(this.manifest, grade).find(l => l.name === el.getAttribute(attr));

    box.querySelector('#study-grade-select').onchange = (e) => {
      this.studyPicking = false;
      this.studyNotice = '';
      this.switchGrade(e.target.value);
    };
    on('[data-study-pick]', () => {
      this.studyPicking = true;
      this.renderStudyDaily(questions);
      document.getElementById('study-lesson-select')?.focus();
    });
    on('[data-study-cancel-pick]', () => { this.studyPicking = false; this.renderStudyDaily(questions); });

    const select = box.querySelector('#study-lesson-select');
    const save = box.querySelector('[data-study-save-lesson]');
    if (select && save) {
      select.onchange = () => { save.disabled = !select.value; };
      save.onclick = () => {
        if (!select.value) return;
        const firstTime = !set;
        this.studyPicking = false;
        if (select.value !== Storage.getCurrentLesson(grade)) Storage.setCurrentLesson(grade, select.value);
        const next = firstTime ? Storage.getDailySet(grade, this.manifest, questions) : null;
        if (next?.questions.length) this.startDailySession(next, questions);
        else redraw();
      };
    }

    on('[data-study-start]', () => this.startDailySession(set, questions));
    on('[data-study-redo]', () => {
      const list = this.getDailyRetry(set);
      this.openStudySession(questions, list, {
        title: 'Làm lại câu sai',
        offset: 0,
        total: list.length,
        onFinish: ({ correct, total }) => {
          this.studyNotice = `Em vừa làm lại đúng ${correct}/${total} câu.`;
          this.renderStudyToday();
        }
      });
    });
    on('[data-study-questions]', () => this.switchPracticeSubmode('questions'));
    on('[data-study-practice]', el => this.practiceLesson(lessonOf(el, 'data-study-practice')?.topic, el.getAttribute('data-study-practice')));
    on('[data-study-video]', el => this.openLessonVideo(lessonOf(el, 'data-study-video')));
  },

  // --- PHIÊN LÀM BÀI ---
  startDailySession(set, questions) {
    const grade = String(this.currentGrade);
    const left = set.questions.filter(q => set.done[q.id] === undefined);
    this.studyNotice = '';
    this.openStudySession(questions, left, {
      title: 'Bài ôn hôm nay',
      offset: set.questions.length - left.length,
      total: set.questions.length,
      onAnswer: (q, isCorrect) => Storage.markDailyAnswer(grade, q.id, isCorrect),
      onFinish: () => this.renderStudyToday()
    });
  },

  openStudySession(questions, list, session) {
    const root = document.getElementById('practice-subview-today');
    const area = document.getElementById('study-session');
    if (!root || !area || !list.length) return;
    this.studyInSession = true;
    OVERVIEW.forEach(id => document.getElementById(id)?.classList.add('hidden'));
    area.classList.remove('hidden');
    area.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <button type="button" data-study-back class="px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold transition flex items-center gap-2">
          <i class="fa-solid fa-arrow-left"></i> Nghỉ, học tiếp sau
        </button>
        <span class="text-xs text-slate-500 dark:text-slate-400">Câu đã làm được lưu ngay</span>
      </div>
      <div id="study-question-area"></div>
    `;
    area.querySelector('[data-study-back]').onclick = () => this.renderStudyToday();
    Practice.init(document.getElementById('study-question-area'), questions, this.manifest);
    Practice.startSession(list, session);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
};
