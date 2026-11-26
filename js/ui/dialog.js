/**
 * js/ui/dialog.js — Hộp thoại thay alert()/confirm()/prompt() native.
 *
 * - Trả về Promise; các hộp thoại được xếp hàng, hiển thị lần lượt từng cái.
 * - Nội dung gán bằng textContent (giữ xuống dòng "\n") — không bao giờ innerHTML dữ liệu.
 * - Có thể đóng bằng ESC (= Hủy) và Enter (= Đồng ý).
 *
 *   alertDialog(msg)                         -> Promise<void>
 *   confirmDialog(msg, {okText, cancelText, danger}) -> Promise<boolean>
 *   promptDialog(msg, defaultValue)          -> Promise<string|null>  (null = Hủy, giống prompt())
 */

const queue = [];
let active = false;

function iconFor(msg, kind) {
  const m = String(msg || '').trim();
  if (m.startsWith('✅') || m.startsWith('🎉')) return { icon: 'fa-circle-check', cls: 'text-emerald-500' };
  if (m.startsWith('❌') || m.startsWith('⛔') || m.startsWith('🚫')) return { icon: 'fa-circle-xmark', cls: 'text-rose-500' };
  if (m.startsWith('⚠') || kind === 'confirm') return { icon: 'fa-triangle-exclamation', cls: 'text-amber-500' };
  return { icon: 'fa-circle-info', cls: 'text-blue-500' };
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function render({ kind, message, okText, cancelText, danger, defaultValue }) {
  return new Promise(resolve => {
    const overlay = el('div', 'fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4');
    overlay.style.zIndex = '100000'; // inline: tailwind.css build sẵn không có z-[100000]
    overlay.setAttribute('role', kind === 'alert' ? 'alertdialog' : 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const box = el('div', 'w-full max-w-md bg-white dark:bg-slate-800 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6 space-y-4');
    const head = el('div', 'flex items-start gap-3');
    const { icon, cls } = iconFor(message, kind);
    const ic = el('i', `fa-solid ${icon} ${cls} text-xl mt-0.5 shrink-0`);
    ic.setAttribute('aria-hidden', 'true');
    const msg = el('p', 'text-sm font-semibold text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line break-words max-h-[60vh] overflow-y-auto', String(message ?? ''));
    msg.id = `tinhoc-dialog-msg-${Date.now()}`;
    overlay.setAttribute('aria-describedby', msg.id);
    head.append(ic, msg);
    box.appendChild(head);

    let input = null;
    if (kind === 'prompt') {
      input = el('input', 'w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500');
      input.type = 'text';
      input.value = defaultValue ?? '';
      input.setAttribute('aria-labelledby', msg.id);
      box.appendChild(input);
    }

    const actions = el('div', 'flex justify-end gap-2 pt-1');
    const okBtn = el('button', `px-5 py-2.5 rounded-2xl text-xs font-black text-white transition ${danger ? 'bg-rose-600 hover:bg-rose-500' : 'bg-blue-600 hover:bg-blue-500'}`, okText);
    okBtn.type = 'button';
    let cancelBtn = null;
    if (kind !== 'alert') {
      cancelBtn = el('button', 'px-5 py-2.5 rounded-2xl text-xs font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-600 transition', cancelText);
      cancelBtn.type = 'button';
      actions.appendChild(cancelBtn);
    }
    actions.appendChild(okBtn);
    box.appendChild(actions);
    overlay.appendChild(box);

    const prevFocus = document.activeElement;
    const finish = (value) => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      try { prevFocus?.focus?.(); } catch (e) { /* bỏ qua */ }
      resolve(value);
    };
    const ok = () => finish(kind === 'prompt' ? input.value : (kind === 'confirm' ? true : undefined));
    const cancel = () => finish(kind === 'prompt' ? null : (kind === 'confirm' ? false : undefined));
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
      else if (e.key === 'Enter' && (kind !== 'prompt' || document.activeElement === input)) { e.preventDefault(); ok(); }
    };
    okBtn.addEventListener('click', ok);
    cancelBtn?.addEventListener('click', cancel);
    document.addEventListener('keydown', onKey, true);

    (document.fullscreenElement || document.body).appendChild(overlay);
    (input || okBtn).focus();
  });
}

function enqueue(opts) {
  // Môi trường không có DOM (test Node): ghi log và trả kết quả an toàn
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    console.log(`[dialog:${opts.kind}] ${opts.message}`);
    return Promise.resolve(opts.kind === 'confirm' ? false : (opts.kind === 'prompt' ? null : undefined));
  }
  return new Promise(resolve => {
    queue.push({ opts, resolve });
    pump();
  });
}

async function pump() {
  if (active) return;
  const next = queue.shift();
  if (!next) return;
  active = true;
  try {
    next.resolve(await render(next.opts));
  } finally {
    active = false;
    pump();
  }
}

export function alertDialog(message, { okText = 'Đã hiểu' } = {}) {
  return enqueue({ kind: 'alert', message, okText });
}

export function confirmDialog(message, { okText = 'Đồng ý', cancelText = 'Hủy', danger = false } = {}) {
  return enqueue({ kind: 'confirm', message, okText, cancelText, danger });
}

export function promptDialog(message, defaultValue = '', { okText = 'Xác nhận', cancelText = 'Hủy' } = {}) {
  return enqueue({ kind: 'prompt', message, defaultValue, okText, cancelText });
}
