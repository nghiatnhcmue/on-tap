/**
 * js/arena/arena3d.js — Mở Đấu trường 3D (React, mã nguồn ở arena3d/, bản build ở assets/arena3d/app/).
 *
 * Phần React chỉ nhận dữ liệu qua đối tượng `host` dưới đây: câu hỏi, tiến trình và các hàm lưu.
 * Game chấm trên máy học sinh nên KHÔNG ghi Sổ điểm, bảng vinh danh hay lịch sử thi.
 */
import { Storage, CURRENT_BUILD } from '../storage.js?v=20261226_350';
import { Auth } from '../auth.js?v=20261226_350';
import { loadGrade } from '../core/grade-data.js?v=20261226_350';
import { alertDialog } from '../ui/dialog.js?v=20261226_350';

const ASSETS = new URL('../../assets/arena3d/', import.meta.url);
const GRADES = ['10', '11', '12'];
const PUSH_DELAY_MS = 4000;

let opening = false;

export function supportsWebGL2() {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(context);
  } catch {
    return false;
  }
}

function loadStyles() {
  if (document.getElementById('arena3d-css')) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.id = 'arena3d-css';
    link.rel = 'stylesheet';
    link.href = `${ASSETS}app/arena3d.css?v=${CURRENT_BUILD}`;
    link.onload = resolve;
    link.onerror = () => { link.remove(); reject(new Error('Không tải được giao diện đấu trường 3D')); };
    document.head.appendChild(link);
  });
}

/** Bấm thoát hai lần liền thì history.back() chạy hai lần và rời khỏi trang web. */
export function onceOnly(fn) {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fn();
  };
}

/** Cầu nối cho phần React. Tách riêng để kiểm thử. */
export function createArena3DHost({ onExit, loadGradeFn = loadGrade, pushDelay = PUSH_DELAY_MS } = {}) {
  let timer = null;
  // Trả lời nhanh thì gộp nhiều lượt vào một lần đẩy; dữ liệu trên máy đã được lưu và đánh dấu ngay lúc trả lời
  const pushSoon = () => { timer ||= setTimeout(flush, pushDelay); };
  const flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    Storage.notifyUserProgressChanged();
  };
  const userGrade = String(Auth.getCurrentUser()?.grade || '');
  return {
    flush,
    host: {
      assets: ASSETS.href,
      grade: Number(GRADES.includes(userGrade) ? userGrade : '10'),
      progress: Storage.getArena3D(),
      saveProgress(progress) {
        Storage.saveArena3D(progress);
        pushSoon();
      },
      loadGrade: grade => loadGradeFn(String(grade)),
      wrongIds: () => Storage.getWrongQuestions().filter(q => /^[1-4]$/.test(String(q.level))).map(q => q.id),
      record(correct, item) {
        Storage.recordPracticeResult(correct, item, { push: false });
        pushSoon();
      },
      muted: Storage.getArena3DMuted(),
      saveMuted: muted => Storage.setArena3DMuted(muted),
      onExit
    }
  };
}

export async function openArena3D({ loadGradeFn } = {}) {
  if (opening || document.getElementById('arena3d')) return;
  if (!supportsWebGL2()) {
    alertDialog('Trình duyệt này chưa hỗ trợ đồ họa 3D nên chưa mở được Đấu trường 3D.\nEm hãy cập nhật trình duyệt hoặc dùng máy khác. Các chế độ chơi còn lại ở trang này vẫn dùng bình thường.');
    return;
  }
  opening = true;
  let mount;
  try {
    [{ mount }] = await Promise.all([import(`${ASSETS}app/arena3d.js?v=${CURRENT_BUILD}`), loadStyles()]);
  } catch (e) {
    console.error('Không tải được Đấu trường 3D:', e);
    alertDialog('Chưa tải được Đấu trường 3D. Em kiểm tra kết nối mạng rồi thử lại nhé.');
    return;
  } finally {
    opening = false;
  }

  const element = document.createElement('div');
  element.id = 'arena3d';
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.setAttribute('aria-label', 'Đấu trường 3D');
  document.body.appendChild(element);
  const returnFocus = document.activeElement;
  const pageOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';

  // Nút Quay lại của trình duyệt đóng đấu trường thay vì rời khỏi trang
  history.pushState({ arena3d: true }, '');
  const { host, flush } = createArena3DHost({ onExit: onceOnly(() => history.back()), loadGradeFn });
  const unmount = mount(element, host);
  const onHide = () => { if (document.hidden) flush(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('popstate', () => {
    document.removeEventListener('visibilitychange', onHide);
    unmount();
    element.remove();
    document.documentElement.style.overflow = pageOverflow;
    flush();
    returnFocus?.focus?.();
  }, { once: true });
}
