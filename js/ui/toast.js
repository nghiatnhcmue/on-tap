/**
 * js/ui/toast.js — Thông báo nổi (toast) dùng chung, xếp chồng, tự ẩn.
 * Nội dung luôn gán bằng textContent (chống XSS — AGENTS.md C1).
 */

const STYLES = {
  success: { cls: 'bg-emerald-600 text-white border-emerald-400', icon: 'fa-circle-check' },
  error: { cls: 'bg-rose-600 text-white border-rose-400', icon: 'fa-circle-exclamation' },
  warning: { cls: 'bg-amber-500 text-slate-950 border-amber-300', icon: 'fa-triangle-exclamation' },
  info: { cls: 'bg-slate-900 text-white border-slate-700 dark:bg-slate-700', icon: 'fa-circle-info' }
};

function getContainer() {
  let box = document.getElementById('tinhoc-toast-container');
  if (!box) {
    box = document.createElement('div');
    box.id = 'tinhoc-toast-container';
    box.className = 'fixed top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-none';
    // z-index / bề rộng đặt inline vì css/tailwind.css build sẵn không có lớp tùy ý tương ứng
    box.style.zIndex = '100001';
    box.style.width = 'min(92vw, 28rem)';
    box.setAttribute('role', 'status');
    box.setAttribute('aria-live', 'polite');
  }
  // Khi đang toàn màn hình (video), gắn vào phần tử fullscreen để toast vẫn hiển thị
  const host = document.fullscreenElement || document.body;
  if (box.parentElement !== host) host.appendChild(box);
  return box;
}

/**
 * @param {string} message
 * @param {'success'|'error'|'warning'|'info'} [type]
 * @param {{duration?: number}} [opts]
 */
export function showToast(message, type = 'info', { duration = 4000 } = {}) {
  if (typeof document === 'undefined' || !document.body) {
    console.log(`[${type}] ${message}`);
    return;
  }
  try {
    const style = STYLES[type] || STYLES.info;
    const toast = document.createElement('div');
    toast.className = `w-full px-5 py-3 rounded-2xl text-xs font-bold shadow-2xl border flex items-start gap-2.5 transition-all duration-300 pointer-events-auto ${style.cls}`;
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-8px)';

    const icon = document.createElement('i');
    icon.className = `fa-solid ${style.icon} text-sm shrink-0 mt-0.5`;
    icon.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'leading-relaxed whitespace-pre-line';
    text.textContent = String(message ?? '');
    toast.append(icon, text);

    getContainer().appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateY(0)';
    });
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      setTimeout(() => toast.remove(), 300);
    }, duration);
  } catch (e) {
    console.warn('showToast error:', e);
  }
}
