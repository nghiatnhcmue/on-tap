/**
 * js/lazy-libs.js
 * Quản lý tải trễ (lazy-load) theo nhu cầu các thư viện bên ngoài nặng
 * (SheetJS ~276KB, Mammoth ~117KB) để tối ưu hóa First Load cho học sinh.
 */

let xlsxPromise = null;
let mammothPromise = null;
let confettiPromise = null;

export function ensureXLSX() {
  if (typeof window !== 'undefined' && window.XLSX) {
    return Promise.resolve(window.XLSX);
  }
  if (!xlsxPromise) {
    xlsxPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      script.async = true;
      script.onload = () => resolve(window.XLSX);
      script.onerror = () => {
        xlsxPromise = null;
        reject(new Error('Không thể tải thư viện xử lý file Excel (SheetJS). Vui lòng kiểm tra kết nối mạng.'));
      };
      document.head.appendChild(script);
    });
  }
  return xlsxPromise;
}

export function ensureMammoth() {
  if (typeof window !== 'undefined' && window.mammoth) {
    return Promise.resolve(window.mammoth);
  }
  if (!mammothPromise) {
    mammothPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js';
      script.async = true;
      script.onload = () => resolve(window.mammoth);
      script.onerror = () => {
        mammothPromise = null;
        reject(new Error('Không thể tải thư viện xử lý file Word (Mammoth). Vui lòng kiểm tra kết nối mạng.'));
      };
      document.head.appendChild(script);
    });
  }
  return mammothPromise;
}

/**
 * Pháo hoa chúc mừng (canvas-confetti ~10KB) — chỉ tải khi thật sự cần, không chặn lần tải trang đầu.
 * Lỗi mạng thì bỏ qua (hiệu ứng trang trí, không ảnh hưởng chức năng).
 */
export function ensureConfetti() {
  if (typeof window !== 'undefined' && typeof window.confetti === 'function') {
    return Promise.resolve(window.confetti);
  }
  if (typeof document === 'undefined') return Promise.resolve(null);
  if (!confettiPromise) {
    confettiPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.2/dist/confetti.browser.min.js';
      script.async = true;
      script.onload = () => resolve(window.confetti);
      script.onerror = () => {
        confettiPromise = null;
        reject(new Error('Không tải được hiệu ứng pháo hoa.'));
      };
      document.head.appendChild(script);
    });
  }
  return confettiPromise;
}

export function fireConfetti(options) {
  ensureConfetti()
    .then(fn => { if (typeof fn === 'function') fn(options); })
    .catch(() => {});
}
