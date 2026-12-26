/**
 * js/app/study-map.js — Bản đồ kiến thức: mức của từng bài trong khối, bấm để luyện hoặc xem video.
 * Mức của bài tính ở js/core/study-core.js (lessonState); file này chỉ dựng giao diện.
 */
import { escapeHtml } from '../utils.js?v=20261226_349';
import { lessonTarget } from '../core/study-core.js?v=20261226_349';
import { LESSON_STATES } from './study-states.js?v=20261226_349';

const HINTS = {
  review: 'Câu sai và câu để quá lâu nhiều hơn câu em đang nhớ.',
  learning: 'Em đã làm nhưng chưa đủ để coi là vững.',
  strong: 'Em đang nhớ đủ số câu và sai rất ít.',
  new: 'Em chưa làm câu nào của bài.'
};

const badge = (state) => {
  const s = LESSON_STATES[state];
  return `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${s.badge}"><i class="${s.icon}" aria-hidden="true"></i>${s.label}</span>`;
};

export function lessonCardHtml(lesson, index) {
  const { name, state, stats } = lesson;
  const target = lessonTarget(lesson.total);
  const percent = Math.min(100, Math.round((stats.remembered / target) * 100));
  const need = stats.wrong + stats.due;
  const button = 'flex-1 min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center justify-center gap-1.5';
  return `
    <li class="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex flex-col justify-between gap-3">
      <div class="space-y-2">
        ${badge(state)}
        <h5 class="text-sm font-bold text-slate-800 dark:text-white leading-relaxed break-words">${escapeHtml(name)}</h5>
        <p class="text-xs text-slate-600 dark:text-slate-300">Đang nhớ <b>${stats.remembered}</b> câu${need > 0 ? `, <b>${need}</b> câu cần ôn` : ''}</p>
        <div class="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden" role="progressbar" aria-valuemin="0" aria-valuemax="${target}" aria-valuenow="${Math.min(target, stats.remembered)}" aria-label="Số câu đang nhớ, mốc vững là ${target} câu">
          <div class="h-full rounded-full ${LESSON_STATES[state].bar}" style="width: ${percent}%"></div>
        </div>
      </div>
      <div class="flex items-center gap-2">
        <button type="button" data-map-practice="${index}" aria-label="Luyện bài: ${escapeHtml(name)}" class="${button} bg-blue-600 hover:bg-blue-700 text-white">
          <i class="fa-solid fa-pen" aria-hidden="true"></i> Luyện bài
        </button>
        ${lesson.video ? `
          <button type="button" data-map-video="${index}" aria-label="Xem video: ${escapeHtml(name)}" class="${button} bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700">
            <i class="fa-solid fa-play" aria-hidden="true"></i> Xem video
          </button>
        ` : ''}
      </div>
    </li>
  `;
}

const countStates = (lessons) => lessons.reduce((n, l) => ({ ...n, [l.state]: (n[l.state] || 0) + 1 }), {});

/** `openTopics`: tập tên chủ đề em đang mở; bỏ trống thì mở chủ đề có bài cần ôn lại hoặc đang học. */
export function studyMapHtml(lessons, openTopics = null) {
  const topics = new Map();
  lessons.forEach((lesson, index) => {
    if (!topics.has(lesson.topic)) topics.set(lesson.topic, []);
    topics.get(lesson.topic).push({ lesson, index });
  });
  const active = [...topics].filter(([, rows]) => rows.some(({ lesson }) => ['review', 'learning'].includes(lesson.state))).map(([t]) => t);
  const open = openTopics || new Set(active.length ? active : [...topics.keys()].slice(0, 1));
  const total = countStates(lessons);
  const states = Object.keys(LESSON_STATES);

  return `
    <section class="bg-white dark:bg-slate-800 rounded-3xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700 shadow-sm space-y-4" aria-labelledby="study-map-title">
      <div class="space-y-1">
        <h3 id="study-map-title" class="text-base sm:text-lg font-black text-slate-800 dark:text-white">Bản đồ kiến thức</h3>
        <p class="text-xs text-slate-600 dark:text-slate-300">Xem bài nào em đã vững, bài nào nên ôn trước. Thầy/Cô dạy lớp em xem được mức của từng bài.</p>
      </div>
      ${lessons.length === 0 ? '<p class="text-sm text-slate-600 dark:text-slate-300">Khối này chưa có bài học nào.</p>' : `
        <dl class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          ${states.map(state => `
            <div class="p-3 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-1.5">
              <dt class="flex flex-wrap items-center gap-2">${badge(state)}</dt>
              <dd class="text-sm font-black text-slate-800 dark:text-white">${total[state] || 0} bài</dd>
              <dd class="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">${HINTS[state]}</dd>
            </div>
          `).join('')}
        </dl>
        <div class="space-y-3">
          ${[...topics].map(([topic, rows]) => {
            const counts = countStates(rows.map(r => r.lesson));
            return `
              <details data-map-topic="${escapeHtml(topic)}" ${open.has(topic) ? 'open' : ''} class="rounded-2xl border border-slate-200 dark:border-slate-700">
                <summary class="cursor-pointer min-h-[44px] px-4 py-3 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-700">
                  <span class="text-sm font-bold text-slate-800 dark:text-white">${escapeHtml(topic)}</span>
                  <span class="block text-xs text-slate-500 dark:text-slate-400 mt-1">${states.filter(s => counts[s]).map(s => `${counts[s]} ${LESSON_STATES[s].label.toLowerCase()}`).join(' • ')}</span>
                </summary>
                <ul class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 p-3">
                  ${rows.map(({ lesson, index }) => lessonCardHtml(lesson, index)).join('')}
                </ul>
              </details>
            `;
          }).join('')}
        </div>
      `}
    </section>
  `;
}

/**
 * @param {HTMLElement} container
 * @param {{lessons: object[], onPractice?: (lesson) => void, onVideo?: (lesson) => void}} opts
 *   lessons = Storage.getLessonProgress(...); hai hàm nhận nguyên đối tượng bài học
 */
export function renderStudyMap(container, { lessons, onPractice, onVideo }) {
  if (!container) return;
  // Vẽ lại (đồng bộ xong, học xong) thì giữ nguyên các chủ đề em đang mở
  const shown = [...container.querySelectorAll('[data-map-topic]')];
  const same = shown.length > 0 && shown.every(el => lessons.some(l => l.topic === el.dataset.mapTopic));
  container.innerHTML = studyMapHtml(lessons, same ? new Set(shown.filter(el => el.open).map(el => el.dataset.mapTopic)) : null);

  container.querySelectorAll('[data-map-practice]').forEach(btn => {
    btn.onclick = () => onPractice?.(lessons[Number(btn.dataset.mapPractice)]);
  });
  container.querySelectorAll('[data-map-video]').forEach(btn => {
    btn.onclick = () => onVideo?.(lessons[Number(btn.dataset.mapVideo)]);
  });
}
