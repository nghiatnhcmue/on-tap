/**
 * js/ui/video-clip.js — Xem lại đoạn video giảng ứng với một câu hỏi, dùng sau khi học sinh làm sai.
 *
 * Mỗi mốc dừng của bài hỏi về phần vừa giảng trước đó, nên đoạn cần xem là từ mốc trước tới mốc của câu.
 * Đoạn này chỉ gần đúng (có câu hỏi về phần không nằm trong đoạn), nên luôn có nút xem từ đầu bài và tua tự do được.
 * Đây là cửa sổ riêng: không giám sát, không tính điểm, không đổi tiến độ của Video tương tác.
 */
import { Storage } from '../storage.js?v=20261226_350';
import { escapeHtml, formatMMSS } from '../utils.js?v=20261226_350';
import { loadGrade, loadManifest } from '../core/grade-data.js?v=20261226_350';
import { resolveVideoUrl } from '../core/video-url.js?v=20261226_350';
import { lessonsOfGrade } from '../storage/study.js?v=20261226_350';
import { openModal, closeModal, isModalOpen } from './modal.js?v=20261226_350';
import { alertDialog } from './dialog.js?v=20261226_350';

const MODAL_ID = 'modal-video-clip';
const BANK_ID = /^q_(10|11|12)_\d+$/;
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const clock = (sec) => formatMMSS(sec).replace(/^0(?=\d:)/, '');   // 1:52
const gradeOf = (q) => String(q?.grade || String(q?.id || '').match(BANK_ID)?.[1] || '');

/** 152 | '152' | '2:32' -> số giây; không có mốc -> 0 */
function toSeconds(value) {
  const [min, sec] = String(value ?? '').trim().split(':');
  const n = sec === undefined ? parseInt(min, 10) : (parseInt(min, 10) || 0) * 60 + (parseInt(sec, 10) || 0);
  return n > 0 ? n : 0;
}

/**
 * Đoạn video của câu hỏi: { video, lesson, start, end }, hoặc null nếu bài không có video.
 * Câu không có mốc thì mở từ đầu và không tự dừng (end = null).
 * @param {object} question câu gốc trong ngân hàng (cần grade, lesson, video, video_stop)
 * @param {Array} lessons kết quả của lessonsOfGrade(manifest, grade)
 */
export function clipFor(question, lessons) {
  if (!question) return null;
  const all = Array.isArray(lessons) ? lessons : [];
  const lesson = (question.video && all.find(l => l.video && same(l.video, question.video)))
    || (!question.video && question.lesson && all.find(l => l.video && l.name === question.lesson))
    || null;
  const video = lesson?.video || question.video || '';
  if (!video) return null;

  let stop = question.video_stop;
  let checkpoints = lesson?.checkpoints || [];
  const custom = Storage.getCustomVideoQuestions(gradeOf(question), video);
  if (custom?.length) {   // giáo viên đã đặt lại mốc của bài này
    checkpoints = custom.map(q => q?.video_stop);
    stop = custom.find(q => q?.id === question.id)?.video_stop ?? stop;
  }
  const end = toSeconds(stop) || null;
  const start = end ? Math.max(0, ...checkpoints.map(toSeconds).filter(sec => sec < end)) : 0;
  return { video, lesson: lesson?.name || question.lesson || '', start, end };
}

/** Nút mở đoạn video; chuỗi rỗng nếu biết chắc câu này không gắn với bài nào. */
export function clipButtonHtml(question) {
  if (!question?.id || !(question.video || question.lesson || BANK_ID.test(question.id))) return '';
  return `
    <button type="button" data-video-clip="${escapeHtml(question.id)}" class="mt-3 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition inline-flex items-center gap-2">
      <i class="fa-solid fa-circle-play" aria-hidden="true"></i> Xem lại video phần này
    </button>
  `;
}

const PLAIN_BUTTON = 'px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 text-xs font-bold transition';

const bound = new WeakSet();
/** Bắt sự kiện một lần cho mọi nút nằm trong `container`, kể cả nút vẽ ra sau này. */
export function bindClipButtons(container, findQuestion) {
  if (!container || bound.has(container)) return;
  bound.add(container);
  container.addEventListener('click', async (e) => {
    const btn = e.target.closest?.('[data-video-clip]');
    if (!btn || btn.disabled) return;
    const question = findQuestion(btn.getAttribute('data-video-clip'));
    if (!question) return;
    btn.disabled = true;
    try {
      await openClipForQuestion(question);
    } finally {
      btn.disabled = false;
    }
  });
}

/** Mở đoạn video của một câu. Câu trong danh sách hay sai và chi tiết bài thi thiếu mốc video nên tìm lại câu gốc. */
export async function openClipForQuestion(question) {
  const grade = gradeOf(question);
  const [bank, manifest] = await Promise.all([grade ? loadGrade(grade) : [], loadManifest()]);
  const original = bank.find(q => q.id === question.id);
  const clip = clipFor({ ...question, ...original, grade }, lessonsOfGrade(manifest, grade));
  if (!clip) {
    await alertDialog(manifest
      ? 'Phần này chưa có video bài giảng. Em xem lại bài trong sách giáo khoa nhé!'
      : 'Chưa tải được thông tin bài giảng. Em kiểm tra mạng rồi thử lại nhé!');
    return;
  }
  openVideoClip({
    ...clip,
    note: clip.end
      ? `Đoạn gần nhất với câu này, từ ${clock(clip.start)} đến ${clock(clip.end)}. Không thấy phần cần tìm thì em xem từ đầu bài nhé.`
      : 'Câu này chưa gắn với đoạn cụ thể, em xem từ đầu bài nhé.'
  });
}

/** Cửa sổ video đang mở: phím mũi tên là của video, không phải của trang bên dưới. */
export const isClipOpen = () => isModalOpen(MODAL_ID);

function ensureModal() {
  let modal = document.getElementById(MODAL_ID);
  if (modal) return modal;
  modal = document.createElement('div');
  modal.id = MODAL_ID;
  modal.className = 'hidden fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4';
  modal.style.zIndex = '99990';   // ngay dưới hộp thoại thông báo (js/ui/dialog.js)
  modal.setAttribute('aria-labelledby', `${MODAL_ID}-title`);
  modal.innerHTML = `
    <div class="w-full max-w-3xl bg-white dark:bg-slate-800 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 p-4 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 id="${MODAL_ID}-title" class="text-sm sm:text-base font-bold text-slate-800 dark:text-white break-words" data-clip-title></h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5" data-clip-note></p>
        </div>
        <button type="button" data-clip-close aria-label="Đóng video" class="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 transition flex items-center justify-center shrink-0">
          <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
      </div>
      <video controls playsinline preload="metadata" class="w-full aspect-video bg-black rounded-2xl"></video>
      <div role="status" data-clip-message class="hidden text-sm font-semibold text-slate-700 dark:text-slate-200"></div>
      <div class="flex flex-wrap gap-2">
        <button type="button" data-clip-replay class="hidden px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition">
          <i class="fa-solid fa-rotate-left mr-1.5" aria-hidden="true"></i>Xem lại đoạn này
        </button>
        <button type="button" data-clip-continue class="hidden ${PLAIN_BUTTON}">
          <i class="fa-solid fa-play mr-1.5" aria-hidden="true"></i>Xem tiếp
        </button>
        <button type="button" data-clip-whole class="hidden ${PLAIN_BUTTON}">
          <i class="fa-solid fa-backward-step mr-1.5" aria-hidden="true"></i>Xem từ đầu bài
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(modal); });
  modal.querySelector('[data-clip-close]').addEventListener('click', () => closeModal(modal));
  return modal;
}

/** Mở cửa sổ video. Có `end` thì tự dừng một lần ở đó; `note` là dòng dẫn dưới tên bài. */
export function openVideoClip({ video, lesson = '', start = 0, end = null, note = '' }) {
  const modal = ensureModal();
  const player = modal.querySelector('video');
  const message = modal.querySelector('[data-clip-message]');
  const button = (name) => modal.querySelector(`[data-clip-${name}]`);
  let stopped = !end;   // đã dừng ở cuối đoạn một lần (hoặc em tự tua qua) thì để em xem tự do
  const say = (text, atEnd = false) => {
    message.textContent = text;
    message.classList.toggle('hidden', !text);
    button('replay').classList.toggle('hidden', !atEnd);
    button('continue').classList.toggle('hidden', !atEnd);
  };
  const playFrom = (sec) => {
    say('');
    player.currentTime = sec;
    play();
  };
  const play = () => { player.play()?.catch?.(() => { /* trình duyệt chặn tự phát: em bấm nút phát */ }); };

  modal.querySelector('[data-clip-title]').textContent = lesson || 'Video bài giảng';
  modal.querySelector('[data-clip-note]').textContent = note;
  say('');

  player.onloadedmetadata = () => {
    if (start) player.currentTime = start;
    play();
  };
  player.ontimeupdate = () => {
    if (stopped || player.currentTime < end) return;
    stopped = true;
    if (player.currentTime > end + 2) return;
    player.pause();
    say('Hết đoạn này rồi.', true);
  };
  player.onerror = () => say('Chưa mở được video. Em kiểm tra mạng rồi thử lại, hoặc xem bài này ở mục Video tương tác nhé!');
  button('replay').onclick = () => { stopped = false; playFrom(start); };
  button('continue').onclick = () => { say(''); play(); };
  button('whole').classList.toggle('hidden', !end);
  button('whole').onclick = () => { stopped = true; playFrom(0); };

  player.src = resolveVideoUrl(video, {
    localVideoMap: window.InteractiveVideo?.localVideoMap,
    customUrl: Storage.getCustomVideoUrl(video) || '',
    baseUrl: Storage.getVideoBaseUrl()
  });
  openModal(modal, {
    onClose: () => {
      player.onloadedmetadata = player.ontimeupdate = player.onerror = null;
      player.pause();
      player.removeAttribute('src');
      player.load();
    }
  });
  button('close').focus();
}
