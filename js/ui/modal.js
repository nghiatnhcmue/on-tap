/**
 * js/ui/modal.js — Mở/đóng modal dùng chung: phím ESC, khóa cuộn trang, trả focus.
 *
 * Quy ước modal tĩnh trong index.html: phần tử gốc có class "hidden" khi đóng.
 * Một số modal cũ còn ép `display` bằng style inline; helper xử lý cả hai.
 */

const stack = [];

function resolve(elOrId) {
  if (!elOrId) return null;
  return typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
}

function onKeydown(e) {
  if (e.key !== 'Escape' || stack.length === 0) return;
  const top = stack[stack.length - 1];
  if (top.closeOnEsc === false) return;
  e.preventDefault();
  closeModal(top.el);
}

/**
 * @param {HTMLElement|string} elOrId
 * @param {{display?: string, closeOnEsc?: boolean, onClose?: Function}} [opts]
 */
export function openModal(elOrId, { display = 'flex', closeOnEsc = true, onClose = null } = {}) {
  const el = resolve(elOrId);
  if (!el) return null;
  el.classList.remove('hidden');
  el.style.setProperty('display', display, 'important');
  el.setAttribute('aria-modal', 'true');
  if (!el.getAttribute('role')) el.setAttribute('role', 'dialog');

  if (!stack.some(m => m.el === el)) {
    stack.push({ el, closeOnEsc, onClose, returnFocus: document.activeElement });
  }
  if (stack.length === 1) {
    document.addEventListener('keydown', onKeydown);
    document.body.style.overflow = 'hidden';
  }
  return el;
}

export function closeModal(elOrId) {
  const el = resolve(elOrId);
  if (!el) return;
  el.classList.add('hidden');
  el.style.setProperty('display', 'none', 'important');

  const idx = stack.findIndex(m => m.el === el);
  if (idx === -1) return;
  const [entry] = stack.splice(idx, 1);
  if (stack.length === 0) {
    document.removeEventListener('keydown', onKeydown);
    document.body.style.overflow = '';
  }
  try { entry.returnFocus?.focus?.(); } catch (e) { /* phần tử có thể đã bị gỡ */ }
  if (typeof entry.onClose === 'function') entry.onClose();
}

export function isModalOpen(elOrId) {
  const el = resolve(elOrId);
  return Boolean(el && !el.classList.contains('hidden'));
}
