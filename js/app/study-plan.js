/**
 * js/app/study-plan.js — Lịch ôn trước kỳ thi: lập, xem tình hình, sửa, xóa.
 * Phép tính ở js/core/study-core.js (planStatus), lưu ở js/storage/study.js; file này chỉ dựng giao diện.
 */
import { Storage } from '../storage.js?v=20261226_349';
import { escapeHtml, localDay } from '../utils.js?v=20261226_349';
import { confirmDialog } from '../ui/dialog.js?v=20261226_349';
import { lessonNeeds, planStatus, DAILY_MAX } from '../core/study-core.js?v=20261226_349';
import { lessonsOfGrade } from '../storage/study.js?v=20261226_349';
import { shortDay } from './study-states.js?v=20261226_349';

const DEFAULT_NAME = 'Kỳ thi';
const NAME_MAX = 60;
const CARD = 'bg-white dark:bg-slate-800 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4';
const BUTTON = 'min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5';
const PRIMARY = `${BUTTON} bg-blue-600 hover:bg-blue-700 text-white shadow-sm`;
const PLAIN = `${BUTTON} bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200`;
const INPUT = 'w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500';
const HEADING = 'text-base sm:text-lg font-black text-slate-800 dark:text-white break-words';
const TEXT = 'text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words';

const title = (text) => `<h3 class="${HEADING}">${text}</h3>`;
const dateText = (day) => String(day || '').split('-').reverse().join('/');

// --- BIỂU MẪU ---
/** Kiểm tra biểu mẫu: { values, errors }. errors rỗng là hợp lệ. */
export function checkPlanForm({ name, date, lessons }, today) {
  const errors = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) errors.date = 'Em chọn ngày thi nhé.';
  else if (date <= today) errors.date = 'Ngày thi phải từ ngày mai trở đi.';
  if (!lessons?.length) errors.lessons = 'Em chọn ít nhất một bài cần ôn.';
  return { values: { name: String(name || '').trim().slice(0, NAME_MAX) || DEFAULT_NAME, date, lessons: lessons || [] }, errors };
}

/** Câu ước tính hiện ngay khi em thay đổi biểu mẫu. `ctx` = Storage.planContext(...) */
export function estimateText({ date, lessons }, ctx) {
  const { errors } = checkPlanForm({ date, lessons }, ctx.today);
  if (errors.date || errors.lessons) return 'Chọn ngày thi và các bài cần ôn để xem mỗi ngày làm bao nhiêu câu.';
  const need = lessonNeeds(lessons, ctx).reduce((n, l) => n + l.need, 0);
  const s = planStatus({ date, lessons, createdAt: ctx.today, need }, ctx);
  if (s.remain === 0) return 'Em đã vững các bài này. Mỗi ngày app chỉ hỏi lại những câu đến hạn ôn.';
  const text = `Khoảng ${s.perDay} câu mới mỗi ngày, trong ${s.studyDays} ngày${s.finalDays ? `, rồi ${s.finalDays} ngày cuối để tổng ôn` : ''}.`;
  return s.tooMuch ? `${text} Như vậy là quá nhiều, em nên chọn bớt bài.` : text;
}

const topicsOf = (lessons) => {
  const topics = new Map();
  lessons.forEach((lesson, index) => topics.set(lesson.topic, [...(topics.get(lesson.topic) || []), { name: lesson.name, index }]));
  return [...topics];
};
const pickLabel = (all) => (all ? 'Bỏ chọn chủ đề' : 'Chọn cả chủ đề');

export function planFormHtml({ values, lessons, today, tomorrow, editing = false, estimate = '' }) {
  const picked = new Set(values.lessons || []);
  return `
    <section class="${CARD}">
      ${title(editing ? 'Sửa lịch ôn thi' : 'Lập lịch ôn thi')}
      <form data-plan-form novalidate class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="study-plan-name" class="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">Tên kỳ thi</label>
            <input id="study-plan-name" type="text" maxlength="${NAME_MAX}" autocomplete="off" value="${escapeHtml(values.name || '')}" placeholder="Ví dụ: Kiểm tra cuối kỳ 1" class="${INPUT}" />
          </div>
          <div>
            <label for="study-plan-date" class="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">Ngày thi</label>
            <input id="study-plan-date" type="date" min="${tomorrow}" value="${escapeHtml(values.date || '')}" aria-describedby="study-plan-date-error" class="${INPUT}" />
            <p id="study-plan-date-error" role="alert" class="hidden text-xs font-bold text-rose-600 dark:text-rose-400 mt-1.5"></p>
          </div>
        </div>
        <fieldset aria-describedby="study-plan-lessons-error" class="space-y-3">
          <legend class="text-xs font-bold text-slate-600 dark:text-slate-300">Các bài cần ôn</legend>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span data-plan-count class="${TEXT}">Đã chọn ${picked.size}/${lessons.length} bài</span>
            <button type="button" data-plan-all class="${PLAIN}">${lessons.every(l => picked.has(l.name)) ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</button>
          </div>
          <p id="study-plan-lessons-error" role="alert" class="hidden text-xs font-bold text-rose-600 dark:text-rose-400"></p>
          ${topicsOf(lessons).map(([topic, rows], t) => {
            const count = rows.filter(r => picked.has(r.name)).length;
            return `
              <div data-plan-topic="${t}" class="p-3 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="min-w-0">
                    <span class="block text-sm font-bold text-slate-800 dark:text-white break-words">${escapeHtml(topic)}</span>
                    <span data-plan-topic-count class="text-xs text-slate-500 dark:text-slate-400">Đã chọn ${count}/${rows.length} bài</span>
                  </div>
                  <button type="button" data-plan-topic-all aria-label="${pickLabel(count === rows.length)}: ${escapeHtml(topic)}" class="${PLAIN}">${pickLabel(count === rows.length)}</button>
                </div>
                <details ${count > 0 && count < rows.length ? 'open' : ''}>
                  <summary class="cursor-pointer min-h-[44px] py-3 text-xs font-bold text-blue-600 dark:text-blue-400">Chọn từng bài</summary>
                  ${rows.map(r => `
                    <label class="flex items-center gap-3 min-h-[44px] py-2 cursor-pointer text-sm text-slate-700 dark:text-slate-200">
                      <input type="checkbox" data-plan-lesson="${r.index}" ${picked.has(r.name) ? 'checked' : ''} class="w-5 h-5 rounded text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0" />
                      <span class="min-w-0 break-words">${escapeHtml(r.name)}</span>
                    </label>
                  `).join('')}
                </details>
              </div>
            `;
          }).join('')}
        </fieldset>
        <p data-plan-estimate aria-live="polite" class="p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/40 text-sm text-blue-800 dark:text-blue-300">${escapeHtml(estimate)}</p>
        <div class="flex flex-wrap items-center gap-2">
          <button type="submit" class="${PRIMARY}">${editing ? 'Lưu lịch' : 'Lập lịch'}</button>
          <button type="button" data-plan-cancel class="${PLAIN}">Hủy</button>
        </div>
      </form>
    </section>
  `;
}

// --- THẺ LỊCH ÔN ---
/** Chưa có lịch cho khối này. `otherExam`: lịch đang có của khối khác (mỗi lúc chỉ giữ một lịch). */
export function noPlanHtml(otherExam = null) {
  if (otherExam) {
    return `
      <section class="${CARD}">
        ${title('Lịch ôn thi')}
        <p class="${TEXT}">Em đang có lịch ôn khối ${escapeHtml(otherExam.grade)}: <b>${escapeHtml(otherExam.name)}</b>, thi ngày ${escapeHtml(dateText(otherExam.date))}. Chuyển sang khối ${escapeHtml(otherExam.grade)} để xem lịch. Muốn lập lịch cho khối này, em xóa lịch cũ trước.</p>
        <button type="button" data-plan-delete class="${PLAIN}">Xóa lịch khối ${escapeHtml(otherExam.grade)}</button>
      </section>
    `;
  }
  return `
    <section class="${CARD}">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1">
          ${title('Sắp có kỳ thi?')}
          <p class="${TEXT}">Chọn ngày thi và các bài cần ôn, app sẽ chia đều ra từng ngày cho em.</p>
        </div>
        <button type="button" data-plan-open class="${PRIMARY} shrink-0"><i class="fa-solid fa-calendar-days" aria-hidden="true"></i> Lập lịch ôn thi</button>
      </div>
    </section>
  `;
}

const notice = (tone, icon, html) => {
  const tones = {
    good: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300',
    warn: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
  };
  return `<p class="p-3 rounded-2xl text-sm leading-relaxed break-words ${tones[tone]}"><i class="${icon} mr-1.5" aria-hidden="true"></i>${html}</p>`;
};

function noticesHtml(status) {
  const { phase, remain, perDay, behind, tooMuch, studyDays, needs } = status;
  if (phase === 'today') return notice('good', 'fa-solid fa-star', 'Hôm nay em thi. Đọc kỹ đề, câu chắc làm trước. Chúc em làm bài tốt!');
  if (phase === 'past') return `<p class="${TEXT}">Kỳ thi này đã qua. Em xóa lịch hoặc lập lịch mới cho kỳ thi tới nhé.</p>`;
  if (phase === 'final') return notice('good', 'fa-solid fa-flag-checkered', 'Những ngày cuối: em tổng ôn các câu đến hạn và làm một đề thi thử, không cần học thêm bài mới.');
  if (remain === 0) return notice('good', 'fa-solid fa-circle-check', 'Em đã vững tất cả các bài trong lịch. Làm thêm một đề thi thử để quen với thời gian nhé.');
  if (tooMuch) {
    const strong = needs.filter(l => l.state === 'strong').map(l => escapeHtml(l.name));
    return notice('warn', 'fa-solid fa-triangle-exclamation',
      `<b>Không đủ thời gian cho tất cả các bài.</b> Còn ${remain} câu mới trong ${studyDays} ngày, mà mỗi ngày em chỉ nên làm tối đa ${DAILY_MAX} câu. Em bấm "Sửa lịch" và bỏ bớt bài ít quan trọng.${strong.length ? ` Các bài em đã vững không tính vào số câu này: ${strong.join('; ')}.` : ''}`);
  }
  // Lệch dưới một ngày học thì chưa báo chậm
  return behind > perDay
    ? notice('warn', 'fa-solid fa-clock', `<b>Chậm ${behind} câu so với lịch.</b> Số câu mỗi ngày đã được chia lại để kịp ngày thi.`)
    : notice('good', 'fa-solid fa-circle-check', '<b>Đang kịp lịch.</b> Em giữ đều mỗi ngày nhé.');
}

function scheduleHtml({ schedule, tooMuch }, today) {
  if (!schedule.length) return '';
  const content = (d) => {
    if (d.final) return 'Tổng ôn và thi thử';
    if (!d.lessons.length) return 'Ôn lại các câu đến hạn';
    // Không đủ thời gian thì số câu chia ra không làm nổi, chỉ nêu tên bài
    return d.lessons.map(l => `${escapeHtml(l.name)}${tooMuch ? '' : ` <span class="whitespace-nowrap text-slate-500 dark:text-slate-400">(${l.count} câu)</span>`}`).join('<br>');
  };
  return `
    <div class="space-y-2">
      <h4 class="text-sm font-bold text-slate-800 dark:text-white">${schedule.length === 7 ? '7 ngày tới' : 'Từ nay đến ngày thi'}</h4>
      <ol class="divide-y divide-slate-100 dark:divide-slate-700/60">
        ${schedule.map(d => `
          <li class="py-2.5 flex items-start gap-3 text-sm">
            <span class="w-20 shrink-0 font-bold ${d.day === today ? 'text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-300'}">${d.day === today ? 'Hôm nay' : shortDay(d.day)}</span>
            <span class="min-w-0 flex-1 break-words text-slate-700 dark:text-slate-200">${content(d)}</span>
          </li>
        `).join('')}
      </ol>
    </div>
  `;
}

/** Thẻ của lịch đang có. `exam` = Storage.getExamPlan(...) */
export function examPlanHtml(exam, today) {
  const s = exam.status;
  const when = { past: 'Đã thi', today: 'Hôm nay' }[s.phase] || `Còn ${s.daysLeft} ngày`;
  const pace = s.phase === 'study' && s.remain > 0 && !s.tooMuch ? `, mỗi ngày khoảng ${s.perDay} câu mới` : '';
  return `
    <section class="${CARD}">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0 space-y-1">
          ${title(`Lịch ôn: ${escapeHtml(exam.name)}`)}
          <p class="${TEXT}">Ngày thi ${escapeHtml(dateText(exam.date))}. <b>${when}</b>${pace}.</p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" data-plan-open class="${PLAIN}">${s.phase === 'past' ? 'Lập lịch mới' : 'Sửa lịch'}</button>
          <button type="button" data-plan-delete class="${BUTTON} text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40">Xóa lịch</button>
        </div>
      </div>
      ${noticesHtml(s)}
      ${scheduleHtml(s, today)}
    </section>
  `;
}

// --- GẮN VÀO TRANG ---
let draft = null;   // { owner, grade, values, editing }: biểu mẫu đang điền dở, giữ lại khi trang được vẽ lại sau lần đồng bộ

/** Vẽ lịch ôn thi của khối đang xem. `onChange()` được gọi sau khi lưu hoặc xóa lịch. */
export function renderExamPlan(container, { grade, manifest, questions = [], onChange }) {
  if (!container) return;
  const today = localDay();
  const redraw = () => renderExamPlan(container, { grade, manifest, questions, onChange });
  const saved = Storage.getStudyPlan().exam || null;
  const other = saved && String(saved.grade) !== String(grade) ? saved : null;

  const { owner } = Storage.getProgressSyncState();
  if (draft?.owner !== owner) draft = null;   // máy dùng chung: em khác đăng nhập thì không thấy biểu mẫu của em trước
  if (draft && String(draft.grade) === String(grade) && !other) {
    bindForm(container, { grade, manifest, questions, today, redraw, onChange });
    return;
  }

  const exam = other ? null : Storage.getExamPlan(grade, manifest, questions);
  const usable = exam?.status ? exam : null;   // lịch hỏng (thiếu ngày thi) coi như chưa có
  container.innerHTML = usable ? examPlanHtml(usable, today) : noPlanHtml(other);

  container.querySelector('[data-plan-open]')?.addEventListener('click', () => {
    const known = new Set(lessonsOfGrade(manifest, grade).map(l => l.name));
    const editing = Boolean(usable) && usable.status.phase !== 'past';
    draft = {
      owner, grade, editing,
      values: editing
        ? { name: usable.name, date: usable.date, lessons: (usable.lessons || []).filter(n => known.has(n)) }
        : { name: '', date: '', lessons: [] }
    };
    redraw();
    container.querySelector('#study-plan-name')?.focus();
  });
  container.querySelector('[data-plan-delete]')?.addEventListener('click', async () => {
    const target = usable || other;
    if (!await confirmDialog(`Xóa lịch ôn "${target.name}"? Kết quả học của em vẫn được giữ.`, { okText: 'Xóa lịch', danger: true })) return;
    Storage.deleteExamPlan();
    redraw();
    onChange?.();
  });
}

function bindForm(container, { grade, manifest, questions, today, redraw, onChange }) {
  const lessons = lessonsOfGrade(manifest, grade);
  const ctx = Storage.planContext(grade, manifest, questions);
  const { values } = draft;
  container.innerHTML = planFormHtml({
    values, lessons, today, tomorrow: localDay(1), editing: draft.editing, estimate: estimateText(values, ctx)
  });
  const $ = (selector) => container.querySelector(selector);
  const boxes = [...container.querySelectorAll('[data-plan-lesson]')];

  const showErrors = (errors) => ['date', 'lessons'].forEach(field => {
    const el = $(`#study-plan-${field}-error`);
    el.textContent = errors[field] || '';
    el.classList.toggle('hidden', !errors[field]);
    if (field === 'date') $('#study-plan-date').setAttribute('aria-invalid', String(Boolean(errors.date)));
  });
  // Chỉ cập nhật chữ và ô đánh dấu, không vẽ lại biểu mẫu, để không mất chỗ em đang bấm
  const refresh = () => {
    values.lessons = boxes.filter(b => b.checked).map(b => lessons[Number(b.dataset.planLesson)].name);
    $('[data-plan-count]').textContent = `Đã chọn ${values.lessons.length}/${lessons.length} bài`;
    $('[data-plan-all]').textContent = values.lessons.length === lessons.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
    container.querySelectorAll('[data-plan-topic]').forEach(topic => {
      const own = [...topic.querySelectorAll('[data-plan-lesson]')];
      const count = own.filter(b => b.checked).length;
      topic.querySelector('[data-plan-topic-count]').textContent = `Đã chọn ${count}/${own.length} bài`;
      const btn = topic.querySelector('[data-plan-topic-all]');
      btn.textContent = pickLabel(count === own.length);
      btn.setAttribute('aria-label', `${btn.textContent}: ${lessons[Number(own[0].dataset.planLesson)].topic}`);
    });
    $('[data-plan-estimate]').textContent = estimateText(values, ctx);
    // Lỗi đang hiện thì mất ngay khi em sửa xong ô đó
    const { errors } = checkPlanForm(values, today);
    if (!errors.date) $('#study-plan-date-error').classList.add('hidden');
    if (!errors.lessons) $('#study-plan-lessons-error').classList.add('hidden');
  };
  const toggle = (group) => {
    const on = !group.every(b => b.checked);
    group.forEach(b => { b.checked = on; });
    refresh();
  };

  $('#study-plan-name').oninput = (e) => { values.name = e.target.value; };
  $('#study-plan-date').oninput = (e) => { values.date = e.target.value; refresh(); };
  boxes.forEach(b => { b.onchange = refresh; });
  $('[data-plan-all]').onclick = () => toggle(boxes);
  container.querySelectorAll('[data-plan-topic-all]').forEach(btn => {
    btn.onclick = () => toggle([...btn.closest('[data-plan-topic]').querySelectorAll('[data-plan-lesson]')]);
  });
  $('[data-plan-cancel]').onclick = () => { draft = null; redraw(); };
  $('[data-plan-form]').onsubmit = (e) => {
    e.preventDefault();
    const result = checkPlanForm(values, today);
    showErrors(result.errors);
    if (result.errors.date) { $('#study-plan-date').focus(); return; }
    if (result.errors.lessons) { $('[data-plan-all]').focus(); return; }
    Storage.saveExamPlan({ ...result.values, grade }, manifest, questions);
    draft = null;
    redraw();
    onChange?.();
  };
}
