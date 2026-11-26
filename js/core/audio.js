/**
 * js/core/audio.js — Bộ tổng hợp âm thanh Web Audio dùng chung (không cần file âm thanh).
 *
 * Dùng MỘT AudioContext cho cả trang (trình duyệt giới hạn số context; trước đây
 * arena / random-picker / proctor mỗi nơi tự tạo một cái).
 * Mỗi module tự giữ cờ tắt tiếng của mình và kiểm tra trước khi gọi.
 */

let ctx = null;

/** AudioContext dùng chung (đã resume nếu bị treo). null nếu trình duyệt không hỗ trợ. */
export function getAudioContext() {
  try {
    if (!ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
  } catch (e) {
    console.warn('Web Audio API không được hỗ trợ', e);
  }
  return ctx;
}

/**
 * Phát một nốt ngắn.
 * @param {number} freq      tần số (Hz)
 * @param {number} duration  thời lượng (giây)
 * @param {{type?: OscillatorType, gain?: number, endGain?: number, sweepTo?: number, delayMs?: number}} [opts]
 *   sweepTo: trượt tần số tới giá trị này (exponential) trong suốt nốt; delayMs: phát trễ.
 */
export function playTone(freq, duration, { type = 'sine', gain = 0.15, endGain = 0.001, sweepTo = null, delayMs = 0 } = {}) {
  const run = () => {
    try {
      const ac = getAudioContext();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (sweepTo) osc.frequency.exponentialRampToValueAtTime(sweepTo, now + duration * 0.85);
      g.gain.setValueAtTime(gain, now);
      g.gain.exponentialRampToValueAtTime(endGain, now + duration);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration);
    } catch (e) { /* âm thanh không quan trọng, bỏ qua lỗi */ }
  };
  if (delayMs > 0) setTimeout(run, delayMs);
  else run();
}

/** Phát chuỗi nốt: [[freq, delayMs], ...] với cùng duration/opts. */
export function playSequence(notes, duration, opts = {}) {
  notes.forEach(([freq, delayMs]) => playTone(freq, duration, { ...opts, delayMs }));
}
