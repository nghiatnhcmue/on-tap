/**
 * js/arena/create-modal.js — phần `ArenaCreateModal` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261226_349';
import { Storage } from '../storage.js?v=20261226_349';
import { Auth } from '../auth.js?v=20261226_349';
import { escapeHtml, shuffle } from '../utils.js?v=20261226_349';
import { loadGrade } from '../core/grade-data.js?v=20261226_349';
import { filterIndependentQuestions, answerToIndex, getLevelLabel } from '../core/question.js?v=20261226_349';
import { alertDialog } from '../ui/dialog.js?v=20261226_349';
import { ICONS, MODES, ANSWER_COLORS, LETTERS } from './ui-kit.js?v=20261226_349';

const PICK_PAGE = 40;

/**
 * Arena chỉ chơi câu trắc nghiệm 4 lựa chọn có đáp án A–D. Câu Đúng/Sai và trả lời ngắn bị loại ngay từ
 * lúc nạp, để giáo viên không tích chọn phải câu không chơi được.
 */
export function playableArenaQuestions(list) {
  return filterIndependentQuestions(Array.isArray(list) ? list : []).filter(q =>
    q && !['DS', 'TLN'].includes(String(q.level ?? '').trim().toUpperCase()) &&
    Array.isArray(q.options) && q.options.filter(o => String(o ?? '').trim()).length >= 2 &&
    (Number.isInteger(q.answer) ? (q.answer >= 0 && q.answer <= 3) : /^[A-D]$/i.test(String(q.answer ?? '').trim()))
  );
}

export const ArenaCreateModal = {
  // ==========================================
  // 3. MODAL TẠO ĐẤU TRƯỜNG DÀNH CHO GIÁO VIÊN (PLUGGABLE FLOW)
  // ==========================================
  openCreateArenaModal(defaultMode = 'resource_quest') {
    if (!this.checkIsTeacher()) {
      alertDialog('Chức năng tạo phòng Đấu trường chỉ dành riêng cho Giáo viên (GV) và Quản trị viên (Admin)!');
      return;
    }
    let modal = document.getElementById('modal-create-arena');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-create-arena';
      modal.className = 'ag-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'arena-create-heading');
      document.body.appendChild(modal);
    }

    const schoolsData = Storage.getSchoolsData();
    const schoolsList = Object.keys(schoolsData);
    const customPackages = Storage.getAllTeacherContributions().filter(p => p.questions && p.questions.length > 0);

    // Trạng thái cục bộ cho modal tạo đấu trường
    let activeScope = 'all'; // 'all' | 'by_topic' | 'by_lesson' | 'pick_questions'
    let loadedQuestions = [];
    let selectedLessonNames = new Set();
    const picked = new Set(); // vị trí câu trong loadedQuestions (mã câu có thể trùng hoặc thiếu)
    let pickShown = PICK_PAGE;
    let loadTicket = 0;

    modal.innerHTML = `
      <div class="ag-stage ag-sheet">
        <div class="ag-top ag-sheet__head">
          <h2 id="arena-create-heading" class="ag-title">Tạo phòng Đấu trường</h2>
          <button type="button" id="btn-close-create-arena" class="ag-btn ag-btn--sm" aria-label="Đóng cửa sổ tạo phòng">${ICONS.cross}</button>
        </div>

        <form id="form-create-arena-submit" class="ag-form">
          <fieldset>
            <legend>Chế độ chơi</legend>
            <div class="ag-pickmode">
              ${MODES.map(m => `
                <label style="--k:${ANSWER_COLORS[m.k]};--ki:${m.k === 2 ? '#2b1b00' : '#fff'}">
                  <input type="radio" name="arena-create-mode" value="${m.id}" />
                  <span class="ag-pickmode__tile">${ICONS[m.icon]}<b>${m.name}</b></span>
                </label>`).join('')}
            </div>
            <p id="arena-mode-desc" class="ag-sub" aria-live="polite"></p>
          </fieldset>

          <fieldset>
            <legend>Câu hỏi</legend>
            <div class="ag-fields">
              <div>
                <label for="arena-create-source">Ngân hàng câu hỏi</label>
                <select id="arena-create-source" class="ag-input">
                  <option value="grade_12" selected>Khối 12</option>
                  <option value="grade_11">Khối 11</option>
                  <option value="grade_10">Khối 10</option>
                  ${customPackages.map(p => `<option value="pkg_${escapeHtml(p.id)}">Gói Excel: ${escapeHtml(p.packageTitle)}</option>`).join('')}
                </select>
              </div>
              <div id="arena-qcount-field">
                <label for="arena-create-qcount">Số câu trong trận</label>
                <select id="arena-create-qcount" class="ag-input">
                  ${[10, 15, 20, 25, 30, 40].map(n => `<option value="${n}"${n === 15 ? ' selected' : ''}>${n} câu</option>`).join('')}
                  <option value="all">Tất cả câu phù hợp</option>
                </select>
              </div>
            </div>

            <div class="ag-tabs" role="group" aria-label="Cách lấy câu hỏi">
              ${[['all', 'Cả ngân hàng'], ['by_topic', 'Theo chủ đề'], ['by_lesson', 'Theo bài'], ['pick_questions', 'Chọn từng câu']]
                .map(([id, t]) => `<button type="button" data-arena-scope="${id}" class="arena-scope-btn ag-tab">${t}</button>`).join('')}
            </div>

            <div id="arena-panel-by-topic" class="hidden">
              <label for="arena-select-topic">Chủ đề</label>
              <select id="arena-select-topic" class="ag-input"></select>
            </div>

            <div id="arena-panel-by-lesson" class="hidden">
              <div class="ag-hud ag-form__tools">
                <button type="button" id="btn-arena-select-all-lessons" class="ag-btn ag-btn--sm"><span>Chọn tất cả</span></button>
                <button type="button" id="btn-arena-clear-lessons" class="ag-btn ag-btn--sm"><span>Bỏ chọn</span></button>
              </div>
              <div id="arena-lessons-checklist" class="ag-scroll"></div>
            </div>

            <div id="arena-panel-pick-questions" class="hidden">
              <div class="ag-fields ag-fields--3">
                <input aria-label="Tìm câu hỏi" type="search" id="arena-qpick-search" class="ag-input" placeholder="Tìm từ khóa" />
                <select aria-label="Lọc câu hỏi theo bài học" id="arena-qpick-filter-lesson" class="ag-input"></select>
                <select aria-label="Lọc câu hỏi theo mức độ" id="arena-qpick-filter-level" class="ag-input">
                  <option value="all">Mọi mức độ</option>
                  ${[1, 2, 3, 4].map(n => `<option value="${n}">${escapeHtml(getLevelLabel(n))}</option>`).join('')}
                </select>
              </div>
              <div class="ag-hud ag-form__tools">
                <button type="button" id="btn-arena-qpick-select-filtered" class="ag-btn ag-btn--sm"><span></span></button>
                <button type="button" id="btn-arena-qpick-clear" class="ag-btn ag-btn--sm"><span>Bỏ chọn hết</span></button>
              </div>
              <div id="arena-qpick-scroll-list" class="ag-scroll ag-scroll--tall"></div>
            </div>

            <p id="arena-scope-summary-badge" class="ag-summary" aria-live="polite">Đang tải câu hỏi…</p>
          </fieldset>

          <fieldset>
            <legend>Trận đấu</legend>
            <div class="ag-fields">
              <div>
                <label for="arena-create-title">Tên trận (không bắt buộc)</label>
                <input type="text" id="arena-create-title" class="ag-input" maxlength="120" placeholder="Ôn tập giữa kì I" />
              </div>
              <div>
                <label for="arena-create-target-class">Lớp (để lưu vào sổ điểm)</label>
                <select id="arena-create-target-class" class="ag-input">
                  <option value="all" selected>Không gắn với lớp nào</option>
                  ${schoolsList.map(s => {
                    const sInfo = schoolsData[s];
                    const cList = ['12', '11', '10'].flatMap(g => sInfo.classes?.[g] || []);
                    return cList.map(c => `<option value="${escapeHtml(s)}|${escapeHtml(c)}">${escapeHtml(sInfo.name)} – Lớp ${escapeHtml(c)}</option>`).join('');
                  }).join('')}
                </select>
              </div>
              <div>
                <label for="arena-create-timer">Thời gian mỗi câu</label>
                <select id="arena-create-timer" class="ag-input">
                  ${[15, 20, 30, 45].map(n => `<option value="${n}"${n === 20 ? ' selected' : ''}>${n} giây</option>`).join('')}
                </select>
              </div>
              <div id="arena-field-freq">
                <label for="arena-create-powerup-freq" id="arena-freq-label"></label>
                <select id="arena-create-powerup-freq" class="ag-input">
                  <option value="low"></option><option value="normal" selected></option><option value="high"></option>
                </select>
              </div>
              <div id="arena-field-goal">
                <label for="arena-create-goal-cap">Kết thúc sớm</label>
                <select id="arena-create-goal-cap" class="ag-input">
                  <option value="0" selected>Không, chơi hết số câu</option>
                  ${[500, 1000, 2500].map(n => `<option value="${n}">Khi có bạn đạt ${n.toLocaleString('vi-VN')} vàng</option>`).join('')}
                </select>
              </div>
            </div>
          </fieldset>

          <div class="ag-sheet__foot">
            <button type="button" id="btn-cancel-create-arena" class="ag-btn"><span>Hủy</span></button>
            <button type="submit" id="btn-submit-create-arena" class="ag-btn ag-btn--go">${ICONS.play}<span>Tạo phòng</span></button>
          </div>
        </form>
      </div>
    `;

    modal.classList.remove('hidden');

    // Đóng modal (nút, phím Esc) rồi trả con trỏ về nút đã mở
    const opener = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    const closeModal = () => {
      modal.classList.add('hidden');
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
    document.addEventListener('keydown', onKey);
    modal.querySelector('#btn-close-create-arena').onclick = closeModal;
    modal.querySelector('#btn-cancel-create-arena').onclick = closeModal;

    // Chế độ chơi: chỉ hiện thiết lập có tác dụng với chế độ đang chọn
    const modeInputs = [...modal.querySelectorAll('input[name="arena-create-mode"]')];
    const FREQ_TEXT = {
      resource_quest: ['Độ kịch tính của rương', 'Ít: chỉ vàng và khiên', 'Vừa', 'Nhiều: luôn có rương đặc biệt'],
      speed_race: ['Tặng thẻ trợ giúp', 'Ít: 4 câu đúng liên tiếp', 'Vừa: 3 câu đúng liên tiếp', 'Nhiều: 2 câu đúng liên tiếp']
    };
    const currentMode = () => modeInputs.find(i => i.checked)?.value || 'resource_quest';
    const updateModeUI = () => {
      const mode = currentMode();
      modal.querySelector('#arena-mode-desc').textContent = MODES.find(m => m.id === mode)?.desc || '';
      modal.querySelector('#arena-field-goal').classList.toggle('hidden', mode !== 'resource_quest');
      const ft = FREQ_TEXT[mode];
      modal.querySelector('#arena-field-freq').classList.toggle('hidden', !ft);
      if (ft) {
        modal.querySelector('#arena-freq-label').textContent = ft[0];
        modal.querySelectorAll('#arena-create-powerup-freq option').forEach((o, i) => { o.textContent = ft[i + 1]; });
      }
    };
    (modeInputs.find(i => i.value === defaultMode) || modeInputs[0]).checked = true;
    modeInputs.forEach(inp => inp.addEventListener('change', updateModeUI));
    updateModeUI();
    modeInputs.find(i => i.checked).focus();

    // ==================== PHẠM VI & CHỌN CÂU HỎI ====================
    const sourceSelect = modal.querySelector('#arena-create-source');
    const qCountSelect = modal.querySelector('#arena-create-qcount');
    const submitBtn = modal.querySelector('#btn-submit-create-arena');
    const selectTopicEl = modal.querySelector('#arena-select-topic');
    const checklistLessonsEl = modal.querySelector('#arena-lessons-checklist');
    const scrollQuestionsEl = modal.querySelector('#arena-qpick-scroll-list');
    const summaryEl = modal.querySelector('#arena-scope-summary-badge');
    const filterLessonEl = modal.querySelector('#arena-qpick-filter-lesson');
    const filterLevelEl = modal.querySelector('#arena-qpick-filter-level');
    const searchQuestionEl = modal.querySelector('#arena-qpick-search');
    const selectFilteredBtn = modal.querySelector('#btn-arena-qpick-select-filtered');
    const scopeButtons = modal.querySelectorAll('.arena-scope-btn');

    /** Các câu sẽ dùng theo phạm vi đang chọn. */
    const questionsInScope = () => {
      if (activeScope === 'pick_questions') return loadedQuestions.filter((_, i) => picked.has(i));
      if (activeScope === 'by_topic') return loadedQuestions.filter(q => q.topic === selectTopicEl.value);
      if (activeScope === 'by_lesson') return loadedQuestions.filter(q => selectedLessonNames.has(q.lesson));
      return loadedQuestions;
    };
    const updateSummary = () => {
      const n = questionsInScope().length;
      if (activeScope === 'pick_questions') {
        summaryEl.textContent = n ? `Đã chọn ${n} câu.${n < 5 ? ' Cần ít nhất 5 câu.' : ` Trận đấu dùng đúng ${n} câu này.`}` : 'Chưa chọn câu nào. Cần ít nhất 5 câu.';
        return;
      }
      const want = qCountSelect.value === 'all' ? n : Math.min(n, Number(qCountSelect.value));
      summaryEl.textContent = n ? `Lấy ngẫu nhiên ${want} trong ${n} câu phù hợp.` : 'Không có câu trắc nghiệm nào phù hợp. Hãy đổi phạm vi.';
    };

    const filteredIndexes = () => {
      const kw = searchQuestionEl.value.toLowerCase().trim();
      const out = [];
      loadedQuestions.forEach((q, i) => {
        if (filterLessonEl.value !== 'all' && q.lesson !== filterLessonEl.value) return;
        if (filterLevelEl.value !== 'all' && String(q.level) !== filterLevelEl.value) return;
        if (kw && !`${q.question || ''} ${q.options.join(' ')}`.toLowerCase().includes(kw)) return;
        out.push(i);
      });
      return out;
    };
    const renderQuestionsList = () => {
      if (activeScope !== 'pick_questions') return;
      const idxs = filteredIndexes();
      selectFilteredBtn.disabled = idxs.length === 0;
      selectFilteredBtn.querySelector('span').textContent = `Chọn cả ${idxs.length} câu đang lọc`;
      if (!idxs.length) {
        scrollQuestionsEl.innerHTML = '<p class="ag-empty">Không có câu nào khớp bộ lọc.</p>';
        return;
      }
      scrollQuestionsEl.innerHTML = idxs.slice(0, pickShown).map(i => {
        const q = loadedQuestions[i];
        const right = answerToIndex(q.answer);
        return `
          <label class="ag-q">
            <input type="checkbox" data-qpick-id="${i}" ${picked.has(i) ? 'checked' : ''} />
            <span>
              <b>${escapeHtml(q.question || '')}</b>
              <small>${[getLevelLabel(q.level), q.lesson || q.topic].filter(Boolean).map(x => escapeHtml(x)).join(' · ')}</small>
              <span class="ag-q__opts">${q.options.map((opt, o) => `<span class="${o === right ? 'is-right' : ''}">${LETTERS[o] || o + 1}. ${escapeHtml(opt)}${o === right ? ' (đúng)' : ''}</span>`).join('')}</span>
            </span>
          </label>`;
      }).join('') + (idxs.length > pickShown
        ? `<button type="button" id="btn-arena-qpick-more" class="ag-btn ag-btn--sm"><span>Hiện thêm (còn ${idxs.length - pickShown} câu)</span></button>` : '');
      scrollQuestionsEl.querySelectorAll('[data-qpick-id]').forEach(cb => {
        cb.onchange = () => {
          const i = Number(cb.getAttribute('data-qpick-id'));
          if (cb.checked) picked.add(i); else picked.delete(i);
          updateSummary();
        };
      });
      const more = scrollQuestionsEl.querySelector('#btn-arena-qpick-more');
      if (more) more.onclick = () => { pickShown += PICK_PAGE; renderQuestionsList(); };
    };

    const updateScopeUI = () => {
      scopeButtons.forEach(btn => {
        const on = btn.getAttribute('data-arena-scope') === activeScope;
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      modal.querySelector('#arena-panel-by-topic').classList.toggle('hidden', activeScope !== 'by_topic');
      modal.querySelector('#arena-panel-by-lesson').classList.toggle('hidden', activeScope !== 'by_lesson');
      modal.querySelector('#arena-panel-pick-questions').classList.toggle('hidden', activeScope !== 'pick_questions');
      modal.querySelector('#arena-qcount-field').classList.toggle('hidden', activeScope === 'pick_questions');
      renderQuestionsList();
      updateSummary();
    };

    // Nạp câu hỏi theo nguồn; bỏ kết quả cũ nếu giáo viên đã đổi sang nguồn khác
    const loadQuestionsForSource = async () => {
      const ticket = ++loadTicket;
      const src = sourceSelect.value;
      submitBtn.disabled = true;
      summaryEl.textContent = 'Đang tải câu hỏi…';
      let list = [];
      let failed = false;
      if (src.startsWith('pkg_')) {
        list = customPackages.find(p => String(p.id) === src.slice(4))?.questions || [];
      } else {
        try {
          list = await (this.loadGradeFn || loadGrade)(src.replace('grade_', ''));
        } catch (e) {
          console.warn('Lỗi nạp câu hỏi cho đấu trường:', e);
          failed = true;
        }
      }
      if (ticket !== loadTicket) return;
      loadedQuestions = playableArenaQuestions(list);
      picked.clear();
      pickShown = PICK_PAGE;

      const countBy = key => {
        const m = new Map();
        loadedQuestions.forEach(q => { if (q[key]) m.set(q[key], (m.get(q[key]) || 0) + 1); });
        return [...m];
      };
      const lessons = countBy('lesson');
      selectedLessonNames = new Set(lessons.map(([l]) => l));
      selectTopicEl.innerHTML = countBy('topic').map(([t, n]) => `<option value="${escapeHtml(t)}">${escapeHtml(t)} (${n} câu)</option>`).join('');
      filterLessonEl.innerHTML = '<option value="all">Mọi bài học</option>' + lessons.map(([l]) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`).join('');
      checklistLessonsEl.innerHTML = lessons.map(([l, n]) => `
        <label class="ag-q ag-q--row"><input type="checkbox" data-arena-lesson-cb="${escapeHtml(l)}" checked /><span><b>${escapeHtml(l)}</b></span><small>${n} câu</small></label>`).join('');
      checklistLessonsEl.querySelectorAll('[data-arena-lesson-cb]').forEach(cb => {
        cb.onchange = () => {
          const l = cb.getAttribute('data-arena-lesson-cb');
          if (cb.checked) selectedLessonNames.add(l); else selectedLessonNames.delete(l);
          updateSummary();
        };
      });
      submitBtn.disabled = false;
      updateScopeUI();
      if (failed) summaryEl.textContent = 'Chưa tải được câu hỏi. Kiểm tra mạng rồi mở lại cửa sổ này.';
    };

    scopeButtons.forEach(btn => {
      btn.onclick = () => { activeScope = btn.getAttribute('data-arena-scope'); updateScopeUI(); };
    });
    sourceSelect.onchange = loadQuestionsForSource;
    qCountSelect.onchange = updateSummary;
    selectTopicEl.onchange = updateSummary;
    const setAllLessons = on => {
      checklistLessonsEl.querySelectorAll('[data-arena-lesson-cb]').forEach(cb => {
        cb.checked = on;
        const l = cb.getAttribute('data-arena-lesson-cb');
        if (on) selectedLessonNames.add(l); else selectedLessonNames.delete(l);
      });
      updateSummary();
    };
    modal.querySelector('#btn-arena-select-all-lessons').onclick = () => setAllLessons(true);
    modal.querySelector('#btn-arena-clear-lessons').onclick = () => setAllLessons(false);
    const onFilter = () => { pickShown = PICK_PAGE; renderQuestionsList(); };
    searchQuestionEl.addEventListener('input', onFilter);
    filterLessonEl.addEventListener('change', onFilter);
    filterLevelEl.addEventListener('change', onFilter);
    selectFilteredBtn.onclick = () => { filteredIndexes().forEach(i => picked.add(i)); renderQuestionsList(); updateSummary(); };
    modal.querySelector('#btn-arena-qpick-clear').onclick = () => { picked.clear(); renderQuestionsList(); updateSummary(); };

    loadQuestionsForSource();

    // ==================== XỬ LÝ SUBMIT TẠO PHÒNG ĐẤU TRƯỜNG ====================
    const form = modal.querySelector('#form-create-arena-submit');
    const submitHtml = submitBtn.innerHTML;
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (submitBtn.disabled) return;
      const chosenQuestions = questionsInScope();
      const isPick = activeScope === 'pick_questions';
      if (isPick && chosenQuestions.length < 5) {
        alertDialog('Thầy/Cô vui lòng chọn ít nhất 5 câu hỏi.');
        return;
      }
      if (chosenQuestions.length === 0) {
        alertDialog('Không có câu trắc nghiệm nào trong phạm vi đã chọn. Thầy/Cô hãy đổi chủ đề, bài học hoặc ngân hàng câu hỏi.');
        return;
      }
      const mode = currentMode();
      const qCountVal = qCountSelect.value;
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span>Đang tạo phòng…</span>';
      try {
        await this.createNewArenaRoom({
          title: modal.querySelector('#arena-create-title').value.trim() || `Đấu trường: ${this.getModeTitle(mode)}`,
          mode,
          source: sourceSelect.value,
          questions: chosenQuestions,
          // Chọn từng câu: dùng đúng số câu đã chọn
          qCount: isPick || qCountVal === 'all' ? chosenQuestions.length : Math.min(Number(qCountVal) || 15, chosenQuestions.length),
          timerSec: parseInt(modal.querySelector('#arena-create-timer').value, 10) || 20,
          targetClass: modal.querySelector('#arena-create-target-class').value,
          goalCap: mode === 'resource_quest' ? (parseInt(modal.querySelector('#arena-create-goal-cap').value, 10) || 0) : 0,
          powerUpFrequency: modal.querySelector('#arena-create-powerup-freq').value || 'normal'
        });
        closeModal();
      } catch (err) {
        console.error('Lỗi khởi tạo đấu trường:', err);
        alertDialog('Chưa tạo được phòng. Vui lòng kiểm tra kết nối mạng rồi thử lại.');
        submitBtn.disabled = false;
        submitBtn.innerHTML = submitHtml;
      }
    };
  },

  async createNewArenaRoom({ title, mode, source, questions = null, qCount = 15, timerSec = 20, targetClass = 'all', goalCap = 0, powerUpFrequency = 'normal' }) {
    // 1. Sinh mã PIN 6 số ngẫu nhiên
    const pin = String(Math.floor(100000 + Math.random() * 900000));

    // 2. Lấy câu hỏi theo nguồn nếu chưa truyền vào
    let candidateQuestions = questions;
    if (!candidateQuestions || candidateQuestions.length === 0) {
      if (source.startsWith('pkg_')) {
        const pkgId = source.replace('pkg_', '');
        const pkg = Storage.getAllTeacherContributions().find(p => p.id === pkgId);
        if (pkg && pkg.questions) candidateQuestions = [...pkg.questions];
      } else {
        const grade = source.replace('grade_', '');
        try {
          candidateQuestions = await (this.loadGradeFn || loadGrade)(grade);
        } catch (err) {
          console.warn('Không tải được câu hỏi khối:', grade, err);
        }
      }
    }

    candidateQuestions = playableArenaQuestions(candidateQuestions);

    if (!candidateQuestions || candidateQuestions.length === 0) {
      if (typeof alert === 'function') {
        alertDialog('Không tìm thấy câu hỏi cho nguồn đề đã chọn. Vui lòng kiểm tra lại!');
      }
      return null;
    }

    // Xáo trộn và cắt đúng số lượng câu hỏi giáo dục (Decoupled questions)
    const shuffledQuestions = shuffle(candidateQuestions).slice(0, qCount);
    const hostUser = typeof Auth !== 'undefined' ? Auth.getCurrentUser() : null;

    // 3. Khởi tạo Normalized Session State thông qua GameEngine
    const session = defaultGameEngine.createSession({
      pin,
      hostId: hostUser?.email || hostUser?.username || 'host',
      quizId: source,
      gameMode: mode,
      questions: shuffledQuestions,
      timerSec,
      goalCap,
      powerUpFrequency,
      title: title || 'Đấu Trường TinHocHub',
      targetClass,
      hostName: hostUser?.fullName || 'Thầy/Cô',
      hostEmail: hostUser?.email || ''
    });
    session.pin = pin; // Tương thích ngược
    session.title = session.settings?.title || title || 'Đấu Trường TinHocHub';
    session.targetClass = session.settings?.targetClass || targetClass || 'all';

    // 4. Lưu LocalStorage & Đẩy lên Firebase RTDB
    await this.publishArenaRoom(session);

    // Mở màn hình Host (Máy chiếu)
    this.startHostView(session);
  },
};
