/**
 * js/arena/audio.js — phần `ArenaAudio` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import { getAudioContext, playTone } from '../core/audio.js?v=20261203_334';

export const ArenaAudio = {
  // ==========================================
  // 1. WEB AUDIO API SYNTHESIZER (ÂM THANH ĐỘNG)
  // ==========================================
  initAudio() {
    this.soundCtx = getAudioContext();
  },

  playTone(freq, duration, type = 'sine', gainVal = 0.15) {
    if (this.isMuted) return;
    playTone(freq, duration, { type, gain: gainVal });
  },

  playChime() {
    this.playTone(523.25, 0.15, 'triangle', 0.2); // C5
    setTimeout(() => this.playTone(659.25, 0.15, 'triangle', 0.2), 100); // E5
    setTimeout(() => this.playTone(783.99, 0.25, 'triangle', 0.2), 200); // G5
    setTimeout(() => this.playTone(1046.50, 0.35, 'triangle', 0.25), 300); // C6
  },

  playWrong() {
    this.playTone(260, 0.18, 'sawtooth', 0.2);
    setTimeout(() => this.playTone(220, 0.25, 'sawtooth', 0.2), 120);
  },

  playChest() {
    this.playTone(440, 0.1, 'sine', 0.15);
    setTimeout(() => this.playTone(554.37, 0.1, 'sine', 0.15), 80);
    setTimeout(() => this.playTone(659.25, 0.1, 'sine', 0.15), 160);
    setTimeout(() => this.playTone(880, 0.3, 'sine', 0.25), 240);
  },

  playSteal() {
    this.playTone(880, 0.1, 'sawtooth', 0.2);
    setTimeout(() => this.playTone(440, 0.2, 'sawtooth', 0.2), 80);
  },

  playBossHit() {
    this.playTone(150, 0.2, 'square', 0.25);
    setTimeout(() => this.playTone(90, 0.3, 'sawtooth', 0.3), 80);
  },

  playTick() {
    this.playTone(800, 0.04, 'sine', 0.05);
  },

  playFanfare() {
    const notes = [523, 523, 523, 659, 784, 1046];
    const delays = [0, 120, 240, 360, 480, 640];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.25, 'triangle', 0.25), delays[idx]);
    });
  },

  toggleMute() {
    this.isMuted = !this.isMuted;
    const btn = document.getElementById('arena-btn-toggle-sound');
    if (btn) {
      btn.innerHTML = this.isMuted ? '<i class="fa-solid fa-volume-xmark text-rose-500"></i>' : '<i class="fa-solid fa-volume-high text-emerald-500"></i>';
      btn.title = this.isMuted ? 'Đang tắt âm (Bấm để bật)' : 'Đang bật âm (Bấm để tắt)';
    }
  },
};
