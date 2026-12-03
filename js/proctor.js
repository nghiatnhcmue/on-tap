/**
 * TIN HỌC HUB - CROSS-PLATFORM PROCTOR & ANTI-CHEAT ENGINE
 * Hệ thống giám sát thi trực tuyến đa nền tảng: Windows, macOS, Android, iOS (iPhone / iPadOS)
 */

import { escapeHtml } from './utils.js?v=20261203_337';
import { getAudioContext } from './core/audio.js?v=20261203_337';

export const Proctor = {
  active: false,
  config: {
    enabled: true,
    maxViolations: 3,
    enforceFullscreen: true,
    preventTabSwitch: true,
    disableCopyPaste: true,
    blockDevTools: true,
    detectSplitScreen: true
  },
  platform: {
    os: 'Desktop',
    deviceType: 'Desktop',
    isIOS: false,
    isIPad: false,
    isAndroid: false,
    isMac: false,
    isWindows: false,
    isTouch: false,
    isTouchDevice: false,
    supportsFullscreen: false,
    shouldEnforceFullscreen: false
  },
  TIMING: {
    cooldownMs: 1800,
    resizeDebounceMs: 600,
    touchVisibilityGraceMs: 500,
    touchBlurGraceMs: 2500,
    desktopBlurGraceMs: 300,
    recentActivityGraceMs: 1500,
    inputBlurGraceMs: 1500,
    multiTouchSwipeMaxMs: 800,
    multiTouchSwipeMinDy: 75,
    desktopCheckIntervalMs: 1000,
    desktopGateDelayMs: 250
  },
  violationCount: 0,
  violationLogs: [],
  lastViolationTime: 0,
  audioCtx: null,
  wakeLockSentinel: null,
  resizeTimer: null,
  blurTimer: null,
  visibilityTimer: null,
  privacyShieldTimer: null,
  desktopCheckInterval: null,
  desktopGateTimer: null,
  hiddenAt: 0,
  lastScrollTime: 0,
  lastTouchTime: 0,
  lastResizeTime: 0,
  lastInputBlurTime: 0,
  baselineViewport: null,
  hasPassedInitialGate: false,
  _multiTouchStart: null,

  callbacks: {
    onViolation: null,
    onDisqualify: null
  },

  detectPlatform() {
    const ua = navigator.userAgent || '';
    const platformStr = navigator.platform || '';
    const uaData = navigator.userAgentData || null;
    const uaDataPlatform = uaData?.platform || '';
    const uaDataMobile = !!uaData?.mobile;
    const maxTouch = navigator.maxTouchPoints || 0;

    const matchMediaSafe = (q) => {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
      } catch {
        return false;
      }
    };
    const isCoarsePointer = matchMediaSafe('(pointer: coarse)');
    const isAnyCoarsePointer = matchMediaSafe('(any-pointer: coarse)');
    const hasNoHover = matchMediaSafe('(hover: none)');

    const hasTouchApi = ('ontouchstart' in window) || ('TouchEvent' in window) || maxTouch > 0 || isAnyCoarsePointer;
    const isMacLike = /Mac/i.test(platformStr) || /Macintosh|Mac OS X/i.test(ua);
    const isIOSBrowserUA = /iPad|iPhone|iPod|CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
    const isIPad = /iPad/i.test(ua) || (isMacLike && (hasTouchApi || isIOSBrowserUA)) || (isIOSBrowserUA && !/iPhone|iPod|Mobile/i.test(ua));
    const isIOS = isIOSBrowserUA || isIPad;
    const isAndroid = /Android/i.test(ua) || /Android/i.test(uaDataPlatform);
    const isMac = !isIOS && isMacLike;
    const isWindows = /Win/i.test(platformStr || ua);
    const isTouch = hasTouchApi;

    const isTouchPrimary = isTouch && (isCoarsePointer || hasNoHover || uaDataMobile);
    const screenMax = Math.max(
      window.screen?.availWidth || window.screen?.width || window.innerWidth || 0,
      window.screen?.availHeight || window.screen?.height || window.innerHeight || 0
    );

    const docEl = document.documentElement || {};
    const supportsFullscreen = !!(
      docEl.requestFullscreen ||
      docEl.webkitRequestFullscreen ||
      docEl.msRequestFullscreen
    ) && !isIOS; // Tắt hoàn toàn Fullscreen API trên iOS & iPadOS (kéo xuống làm thoát fullscreen)

    let os = 'Máy tính';
    if (isIPad) os = 'iPadOS';
    else if (isIOS) os = 'iOS (iPhone)';
    else if (isAndroid) os = 'Android';
    else if (isMac) os = 'macOS';
    else if (isWindows) os = 'Windows';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let deviceType = 'Desktop';
    if (isIPad || (isAndroid && !/Mobile/i.test(ua))) deviceType = 'Tablet';
    else if (isIOS || isAndroid) deviceType = 'Mobile';
    else if (isTouchPrimary) {
      deviceType = screenMax >= 768 ? 'Tablet' : 'Mobile';
      os = screenMax >= 768 ? 'Máy tính bảng' : 'Thiết bị di động';
    }

    const isTouchDevice = Boolean(isIOS || isAndroid || deviceType === 'Tablet' || deviceType === 'Mobile' || isTouchPrimary);
    // Không ép Fullscreen trên Tablet/Mobile vì thao tác vuốt cuộn hoặc bàn phím ảo dễ tự thoát Fullscreen
    const shouldEnforceFullscreen = Boolean(supportsFullscreen && !isTouchDevice);

    this.platform = {
      os,
      deviceType,
      isIOS,
      isIPad,
      isAndroid,
      isMac,
      isWindows,
      isTouch,
      isTouchDevice,
      supportsFullscreen,
      shouldEnforceFullscreen
    };

    return this.platform;
  },

  clearTimers() {
    clearTimeout(this.resizeTimer);
    clearTimeout(this.blurTimer);
    clearTimeout(this.visibilityTimer);
    clearTimeout(this.privacyShieldTimer);
    clearTimeout(this.desktopGateTimer);
    clearInterval(this.desktopCheckInterval);
    this.resizeTimer = null;
    this.blurTimer = null;
    this.visibilityTimer = null;
    this.privacyShieldTimer = null;
    this.desktopGateTimer = null;
    this.desktopCheckInterval = null;
  },

  markAsTouchDeviceIfMacLike() {
    const ua = navigator.userAgent || '';
    const platformStr = navigator.platform || '';
    const isMacLike = this.platform.isMac || /Mac/i.test(platformStr) || /Macintosh|Mac OS X/i.test(ua);
    if (!isMacLike || this.platform.isIPad) return;

    this.platform = {
      ...this.platform,
      os: 'iPadOS',
      deviceType: 'Tablet',
      isIOS: true,
      isIPad: true,
      isMac: false,
      isTouch: true,
      isTouchDevice: true,
      supportsFullscreen: false,
      shouldEnforceFullscreen: false
    };

    try {
      if (this.isInFullscreen()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
        if (exit) exit.call(document)?.catch?.(() => {});
      }
    } catch (e) {}
  },

  isProctoredSessionActive() {
    // 1. Kiểm tra Bài thi trực tuyến: Exam đang taking
    const isExamTaking = (typeof window !== 'undefined' && window.Exam && window.Exam.examState === 'taking');
    // 2. Kiểm tra Video tương tác: InteractiveVideo đang có activeLesson
    const isVideoPlaying = (typeof window !== 'undefined' && window.InteractiveVideo && !!window.InteractiveVideo.activeLesson);
    return Boolean(isExamTaking || isVideoPlaying);
  },

  init(config = {}, onViolation = null, onDisqualify = null) {
    this.clearTimers();
    this.unbindEvents();
    this.detectPlatform();
    this.config = {
      enabled: config.enabled ?? true,
      maxViolations: config.maxViolations ?? 3,
      enforceFullscreen: config.enforceFullscreen ?? true,
      preventTabSwitch: config.preventTabSwitch ?? true,
      disableCopyPaste: config.disableCopyPaste ?? true,
      blockDevTools: config.blockDevTools ?? true,
      detectSplitScreen: config.detectSplitScreen ?? true
    };
    this.callbacks.onViolation = onViolation;
    this.callbacks.onDisqualify = onDisqualify;
    this.violationCount = config.initialViolationCount || 0;
    this.violationLogs = Array.isArray(config.initialViolationLogs) ? [...config.initialViolationLogs] : [];
    this.lastViolationTime = 0;
    this.hiddenAt = 0;
    this.lastScrollTime = 0;
    this.lastTouchTime = 0;
    this.lastResizeTime = 0;
    this.lastInputBlurTime = 0;
    this.baselineViewport = null;
    this.hasPassedInitialGate = false;
    this._multiTouchStart = null;
    this.active = false;
  },

  start() {
    if (!this.config.enabled) return;
    // BẢO VỆ CHẶT CHẼ: Chỉ kích hoạt giám sát khi đang thực sự trong Bài thi hoặc Video tương tác!
    if (!this.isProctoredSessionActive()) {
      console.warn('Proctor: Không kích hoạt vì hiện không ở trong Bài thi hay Video tương tác!');
      this.stop();
      return;
    }
    this.detectPlatform();
    this.clearTimers();
    this.active = true;
    this.lastViolationTime = Date.now(); // Tránh báo lỗi giả ngay giây đầu tiên khi vừa mở phòng thi
    this.hiddenAt = 0;
    this.lastScrollTime = 0;
    this.lastTouchTime = 0;
    this.lastResizeTime = 0;
    this.lastInputBlurTime = 0;
    const initW = window.innerWidth || 0;
    const initH = window.innerHeight || 0;
    this.baselineViewport = { w: initW, h: initH, isLandscape: initW >= initH };
    this.hasPassedInitialGate = false;
    this._multiTouchStart = null;

    document.documentElement?.classList?.add('in-proctored-exam');
    document.body?.classList?.add('in-proctored-exam');
    this.setPrivacyShield(false);

    // Khởi tạo âm thanh cảnh báo và giữ màn hình luôn sáng (Wake Lock cho Android/iOS)
    this.initAudio();
    this.acquireWakeLock();

    // Chỉ bắt buộc toàn màn hình trên máy tính (Desktop), không ép trên Tablet/Mobile
    if (this.config.enforceFullscreen && this.platform.shouldEnforceFullscreen) {
      this.requestFullscreen();
    }

    // Gắn các bộ lắng nghe sự kiện đa nền tảng
    this.bindEvents();

    // Trên máy tính (macOS / Windows / Linux), giám sát chặt Split View / Split Tab & Toàn màn hình
    if (!this.platform.isTouchDevice) {
      const splitNow = this.isDesktopWindowSplit();
      const fsOk = !this.config.enforceFullscreen || !this.platform.shouldEnforceFullscreen || this.isInFullscreen();
      if (!splitNow.isSplit && fsOk) {
        this.hasPassedInitialGate = true;
      } else {
        this.desktopGateTimer = setTimeout(() => {
          this.desktopGateTimer = null;
          this.checkDesktopCompliance({ penalize: false });
        }, this.TIMING.desktopGateDelayMs);
      }

      this.desktopCheckInterval = setInterval(() => {
        this.checkDesktopCompliance({ penalize: true });
      }, this.TIMING.desktopCheckIntervalMs);
      this.desktopCheckInterval?.unref?.();
    }
  },

  setPrivacyShield(enabled) {
    if (enabled && !this.isProctoredSessionActive()) {
      document.body?.classList?.remove('proctor-privacy-shield');
      return;
    }
    if (!enabled) {
      clearTimeout(this.privacyShieldTimer);
      this.privacyShieldTimer = null;
    }
    document.body?.classList?.toggle('proctor-privacy-shield', !!enabled);
  },

  syncPrivacyShield() {
    if (
      !document.hidden &&
      !document.getElementById('proctor-warning-modal') &&
      !document.getElementById('proctor-fullscreen-gate')
    ) {
      this.setPrivacyShield(false);
    }
  },

  isDesktopWindowSplit() {
    if (this.platform.isTouchDevice || !this.config.detectSplitScreen) {
      return { isSplit: false, isWidthSplit: false, isHeightSplit: false, widthPct: 100, heightPct: 100 };
    }
    const { expectedW, expectedH } = this.getExpectedScreenDimensions();
    const outerW = Number(window.outerWidth) || 0;
    const outerH = Number(window.outerHeight) || 0;
    const curW = Number(window.innerWidth) || 0;
    const curH = Number(window.innerHeight) || 0;

    // Lớp 1: Kích thước cửa sổ OS (chặn macOS Split View, Window Tiling, và miễn nhiễm zoom Cmd - / Cmd +)
    const outerWidthSplit = outerW > 0 && expectedW > 320 && (outerW / expectedW) < 0.85;
    const outerHeightSplit = outerH > 0 && expectedH > 480 && (outerH / expectedH) < 0.78;

    // Lớp 2: Split Tab / Side Panel nội bộ trình duyệt (tỷ lệ rW / rH bất biến với mọi mức zoom Cmd - / Cmd +)
    let inBrowserWidthSplit = false;
    let inBrowserHeightSplit = false;
    let rW = 1;
    let rH = 1;

    if (outerW > 0 && outerH > 0 && curW > 0 && curH > 0) {
      rW = curW / outerW;
      rH = curH / outerH;
      inBrowserWidthSplit = rH > 0 && (rW / rH) < 0.86;
      inBrowserHeightSplit = rW > 0 && (rH / rW) < 0.72;
    } else {
      inBrowserWidthSplit = outerW === 0 && expectedW > 320 && curW > 0 && (curW / expectedW) < 0.85;
      inBrowserHeightSplit = outerH === 0 && expectedH > 480 && curH > 0 && (curH / expectedH) < 0.78;
    }

    const isWidthSplit = Boolean(outerWidthSplit || inBrowserWidthSplit);
    const isHeightSplit = Boolean(outerHeightSplit || inBrowserHeightSplit);

    let widthPct = 100;
    if (outerWidthSplit && expectedW > 0) {
      widthPct = Math.min(100, Math.round((outerW / expectedW) * 100));
    } else if (inBrowserWidthSplit) {
      widthPct = (outerW > 0 && outerH > 0 && curW > 0 && curH > 0 && rH > 0)
        ? Math.min(100, Math.round((rW / rH) * 100))
        : (expectedW > 0 ? Math.min(100, Math.round((curW / expectedW) * 100)) : 100);
    }

    let heightPct = 100;
    if (outerHeightSplit && expectedH > 0) {
      heightPct = Math.min(100, Math.round((outerH / expectedH) * 100));
    } else if (inBrowserHeightSplit) {
      heightPct = (outerW > 0 && outerH > 0 && curW > 0 && curH > 0 && rW > 0)
        ? Math.min(100, Math.round((rH / rW) * 100))
        : (expectedH > 0 ? Math.min(100, Math.round((curH / expectedH) * 100)) : 100);
    }

    return {
      isSplit: Boolean(isWidthSplit || isHeightSplit),
      isWidthSplit,
      isHeightSplit,
      widthPct,
      heightPct
    };
  },

  showDesktopComplianceGate(mode = 'fullscreen', splitInfo = { widthPct: 100, heightPct: 100 }) {
    if (!this.active || !this.isProctoredSessionActive() || this.platform.isTouchDevice) return;
    if (document.getElementById('proctor-warning-modal')) return;

    this.setPrivacyShield(true);

    const existing = document.getElementById('proctor-fullscreen-gate');
    if (existing) existing.remove();

    const isSplitMode = mode === 'split';
    const isHeightOnly = Boolean(splitInfo?.isHeightSplit && !splitInfo?.isWidthSplit);
    const title = isSplitMode
      ? 'Phát Hiện Chia Đôi Màn Hình / Chia Đôi Cửa Sổ'
      : 'Bắt Buộc Chế Độ Toàn Màn Hình';
    const desc = isSplitMode
      ? (isHeightOnly
          ? `Khung làm bài hiện chỉ chiếm ${Number(splitInfo?.heightPct) || 0}% chiều cao màn hình. Vui lòng tắt Split View / Split Tab trên trình duyệt và phóng to cửa sổ ra toàn màn hình để tiếp tục làm bài.`
          : `Khung làm bài hiện chỉ chiếm ${Number(splitInfo?.widthPct) || 0}% chiều rộng màn hình. Vui lòng tắt Split View / Split Tab trên trình duyệt và phóng to cửa sổ ra toàn màn hình để tiếp tục làm bài.`)
      : `Trên máy tính (${this.platform.os}), thí sinh cần bật chế độ Toàn màn hình để chống chia đôi cửa sổ trong lúc làm bài.`;
    const btnLabel = isSplitMode ? 'Mở Toàn Màn Hình & Tiếp Tục' : 'Bật Toàn Màn Hình & Làm Bài';

    const gate = document.createElement('div');
    gate.id = 'proctor-fullscreen-gate';
    gate.className = 'fixed inset-0 z-[95] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4';
    gate.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border-2 border-amber-500 text-center space-y-4">
        <div class="w-16 h-16 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto text-3xl shadow-inner">
          <i class="fa-solid ${isSplitMode ? 'fa-table-columns' : 'fa-expand'}"></i>
        </div>
        <div>
          <span class="inline-block px-3 py-1 bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 font-extrabold text-xs uppercase tracking-wider rounded-lg mb-2">
            YÊU CẦU GIÁM SÁT (${escapeHtml(this.platform.os)})
          </span>
          <h3 class="text-lg font-black text-slate-800 dark:text-white">
            ${escapeHtml(title)}
          </h3>
          <p class="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-2">
            ${escapeHtml(desc)}
          </p>
        </div>
        <button id="btn-proctor-enter-fullscreen" class="w-full py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg shadow-blue-600/30 transition">
          ${escapeHtml(btnLabel)}
        </button>
      </div>
    `;

    document.body.appendChild(gate);

    const btn = gate.querySelector('#btn-proctor-enter-fullscreen');
    if (btn) {
      btn.addEventListener('click', () => {
        if (this.config.enforceFullscreen && this.platform.shouldEnforceFullscreen && !this.isInFullscreen()) {
          this.requestFullscreen();
        }
        clearTimeout(this.desktopGateTimer);
        this.desktopGateTimer = setTimeout(() => {
          this.desktopGateTimer = null;
          this.checkDesktopCompliance({ penalize: false });
        }, this.TIMING.desktopGateDelayMs);
      });
    }
  },

  hideDesktopComplianceGate() {
    const gate = document.getElementById('proctor-fullscreen-gate');
    if (gate) gate.remove();
    this.syncPrivacyShield();
  },

  checkDesktopCompliance({ penalize = false } = {}) {
    if (!this.active || !this.isProctoredSessionActive() || this.platform.isTouchDevice) {
      return true;
    }

    const split = this.isDesktopWindowSplit();
    const needsFullscreen = Boolean(
      this.config.enforceFullscreen &&
      this.platform.shouldEnforceFullscreen &&
      !this.isInFullscreen()
    );

    if (!split.isSplit && !needsFullscreen) {
      this.hasPassedInitialGate = true;
      this.hideDesktopComplianceGate();
      return true;
    }

    const warningOpen = Boolean(document.getElementById('proctor-warning-modal'));
    const gateOpen = Boolean(document.getElementById('proctor-fullscreen-gate'));

    if (penalize && this.hasPassedInitialGate && !warningOpen && !gateOpen) {
      const reason = split.isSplit
        ? `Phát hiện chia đôi màn hình (Split-Screen) hoặc thu nhỏ cửa sổ thi (${this.platform.os})`
        : `Thoát chế độ Toàn màn hình trong khi thi (${this.platform.os})`;
      this.triggerViolation(reason);
    }

    if (!document.getElementById('proctor-warning-modal')) {
      this.showDesktopComplianceGate(split.isSplit ? 'split' : 'fullscreen', split);
    }
    return false;
  },

  getExpectedScreenDimensions() {
    const rawW = window.screen?.availWidth || window.screen?.width || window.innerWidth || 0;
    const rawH = window.screen?.availHeight || window.screen?.height || window.innerHeight || 0;
    const curW = window.innerWidth || 0;
    const curH = window.innerHeight || 0;

    const orientType = window.screen?.orientation?.type || '';
    if (orientType.startsWith('landscape')) {
      return { expectedW: Math.max(rawW, rawH), expectedH: Math.min(rawW, rawH) };
    }
    if (orientType.startsWith('portrait')) {
      return { expectedW: Math.min(rawW, rawH), expectedH: Math.max(rawW, rawH) };
    }

    if (typeof window.orientation === 'number') {
      const isLandscape = Math.abs(window.orientation) === 90;
      return isLandscape
        ? { expectedW: Math.max(rawW, rawH), expectedH: Math.min(rawW, rawH) }
        : { expectedW: Math.min(rawW, rawH), expectedH: Math.max(rawW, rawH) };
    }

    // Safari trên iPadOS giữ availWidth/availHeight cố định theo chiều dọc ngay cả khi xoay ngang
    if (this.platform.isIOS && curW > curH && rawW < rawH) {
      return { expectedW: rawH, expectedH: rawW };
    }

    return { expectedW: rawW, expectedH: rawH };
  },

  async acquireWakeLock() {
    try {
      if ('wakeLock' in navigator && this.active) {
        this.wakeLockSentinel = await navigator.wakeLock.request('screen');
      }
    } catch (e) {
      // Trình duyệt không hỗ trợ hoặc từ chối WakeLock
    }
  },

  async releaseWakeLock() {
    try {
      if (this.wakeLockSentinel) {
        await this.wakeLockSentinel.release();
        this.wakeLockSentinel = null;
      }
    } catch (e) {}
  },

  isInFullscreen() {
    return !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.msFullscreenElement
    );
  },

  isVirtualKeyboardOpen() {
    const el = document.activeElement;
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || el.isContentEditable) {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (!['radio', 'checkbox', 'button', 'submit'].includes(type)) {
        return true;
      }
    }
    return false;
  },

  initAudio() {
    this.audioCtx = getAudioContext();
  },

  triggerHaptic(pattern = [200, 100, 200]) {
    try {
      if (navigator.vibrate) {
        navigator.vibrate(pattern);
      }
    } catch (e) {}
  },

  playWarningBeep() {
    this.triggerHaptic([200, 100, 200]);
    try {
      this.initAudio();
      if (!this.audioCtx) return;
      
      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(650, now);
      osc.frequency.exponentialRampToValueAtTime(850, now + 0.15);

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);

      osc.start(now);
      osc.stop(now + 0.35);

      // Beep thứ 2
      setTimeout(() => {
        try {
          const osc2 = this.audioCtx.createOscillator();
          const gain2 = this.audioCtx.createGain();
          const t2 = this.audioCtx.currentTime;
          osc2.type = 'sawtooth';
          osc2.frequency.setValueAtTime(750, t2);
          osc2.frequency.exponentialRampToValueAtTime(950, t2 + 0.15);
          gain2.gain.setValueAtTime(0.3, t2);
          gain2.gain.exponentialRampToValueAtTime(0.01, t2 + 0.35);
          osc2.connect(gain2);
          gain2.connect(this.audioCtx.destination);
          osc2.start(t2);
          osc2.stop(t2 + 0.35);
        } catch (err) {}
      }, 150);
    } catch (e) {
      console.warn('Audio play error', e);
    }
  },

  playDisqualifySiren() {
    this.triggerHaptic([400, 150, 400, 150, 600]);
    try {
      this.initAudio();
      if (!this.audioCtx) return;
      const now = this.audioCtx.currentTime;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.linearRampToValueAtTime(900, now + 0.3);
      osc.frequency.linearRampToValueAtTime(400, now + 0.6);
      osc.frequency.linearRampToValueAtTime(900, now + 0.9);

      gain.gain.setValueAtTime(0.4, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 1.2);

      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(now);
      osc.stop(now + 1.2);
    } catch (e) {}
  },

  bindEvents() {
    this.unbindEvents();

    // Theo dõi hoạt động cuộn / chạm / rời ô nhập liệu để tránh bắt nhầm khi dùng máy tính bảng
    this._onScroll = () => {
      if (!this.active || !this.isProctoredSessionActive()) return;
      this.lastScrollTime = Date.now();
      clearTimeout(this.blurTimer);
      this.blurTimer = null;
    };

    this._onPointerDown = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) return;
      this.lastTouchTime = Date.now();
      clearTimeout(this.blurTimer);
      this.blurTimer = null;
      if (e?.pointerType === 'touch') {
        this.markAsTouchDeviceIfMacLike();
      }
      this.syncPrivacyShield();
    };

    this._onFocusOut = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) return;
      const el = e?.target;
      if (!el) return;
      const tag = (el.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || el.isContentEditable) {
        const type = (el.getAttribute?.('type') || 'text').toLowerCase();
        if (!['radio', 'checkbox', 'button', 'submit'].includes(type)) {
          this.lastInputBlurTime = Date.now();
        }
      }
    };

    // 1. Phát hiện chuyển tab / ẩn trình duyệt / vuốt Home trên Android & iOS
    this._onVisibilityChange = () => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (document.hidden) {
        clearTimeout(this.blurTimer);
        this.blurTimer = null;
        this.setPrivacyShield(true);
        if (this.config.preventTabSwitch) {
          const msg = this.platform.isTouchDevice
            ? `Rời màn hình thi hoặc chuyển ứng dụng trên ${this.platform.os}`
            : `Chuyển sang tab khác hoặc thu nhỏ trình duyệt (${this.platform.os})`;
          if (this.platform.isTouchDevice) {
            this.hiddenAt = Date.now();
            clearTimeout(this.visibilityTimer);
            this.visibilityTimer = setTimeout(() => {
              this.visibilityTimer = null;
              if (!this.active || !this.isProctoredSessionActive() || !document.hidden) return;
              this.hiddenAt = 0;
              this.triggerViolation(msg);
            }, this.TIMING.touchVisibilityGraceMs);
          } else {
            this.triggerViolation(msg);
          }
        }
      } else {
        if (this.hiddenAt > 0) {
          const elapsed = Date.now() - this.hiddenAt;
          clearTimeout(this.visibilityTimer);
          this.visibilityTimer = null;
          this.hiddenAt = 0;
          if (elapsed >= this.TIMING.touchVisibilityGraceMs && this.config.preventTabSwitch) {
            this.triggerViolation(`Rời màn hình thi hoặc chuyển ứng dụng trên ${this.platform.os}`);
          }
        }
        // Khi quay lại tab, khôi phục WakeLock và đồng bộ lại màn chắn
        this.acquireWakeLock();
        this.syncPrivacyShield();
      }
    };

    // 2. Phát hiện mất tiêu điểm cửa sổ (phân biệt cử chỉ cuộn/thanh địa chỉ trên Tablet với rời cửa sổ thật)
    this._onWindowBlur = () => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      // Bỏ qua nếu đang mở hộp thoại cảnh báo, cổng khóa toàn màn hình, tab đã ẩn, hoặc không bật chống chuyển tab
      if (
        document.getElementById('proctor-warning-modal') ||
        document.getElementById('proctor-fullscreen-gate') ||
        document.hidden ||
        !this.config.preventTabSwitch
      ) {
        return;
      }

      const blurAt = Date.now();
      clearTimeout(this.blurTimer);

      if (this.platform.isTouchDevice) {
        // Trên tablet/điện thoại, thao tác lướt lên làm hiện thanh địa chỉ hoặc đóng bàn phím ảo có thể gây blur thoáng qua
        if (
          this.isVirtualKeyboardOpen() ||
          (blurAt - this.lastScrollTime < this.TIMING.recentActivityGraceMs) ||
          (blurAt - this.lastTouchTime < this.TIMING.recentActivityGraceMs) ||
          (blurAt - this.lastResizeTime < this.TIMING.recentActivityGraceMs) ||
          (blurAt - this.lastInputBlurTime < this.TIMING.inputBlurGraceMs)
        ) {
          return;
        }
        this.blurTimer = setTimeout(() => {
          this.blurTimer = null;
          if (!this.active || !this.isProctoredSessionActive()) return;
          if (document.hidden || document.getElementById('proctor-warning-modal')) return;
          if (typeof document.hasFocus === 'function' && document.hasFocus()) return;
          if (
            this.lastScrollTime >= blurAt ||
            this.lastTouchTime >= blurAt ||
            this.lastResizeTime >= blurAt
          ) {
            return;
          }
          this.triggerViolation(`Mở thanh điều khiển / thông báo hoặc chuyển sang cửa sổ ứng dụng khác (${this.platform.os})`);
        }, this.TIMING.touchBlurGraceMs);
        return;
      }

      this.setPrivacyShield(true);
      this.blurTimer = setTimeout(() => {
        this.blurTimer = null;
        if (!this.active || !this.isProctoredSessionActive()) return;
        if (document.hidden || document.getElementById('proctor-warning-modal')) return;
        if (typeof document.hasFocus === 'function' && document.hasFocus()) {
          this.syncPrivacyShield();
          return;
        }
        this.triggerViolation(`Rời khỏi cửa sổ thi (click sang ứng dụng khác trên ${this.platform.os})`);
      }, this.TIMING.desktopBlurGraceMs);
    };

    this._onWindowFocus = () => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      clearTimeout(this.blurTimer);
      this.blurTimer = null;
      this.syncPrivacyShield();
    };

    // 3. Phát hiện thoát Toàn màn hình (chỉ áp dụng cho Desktop, tuyệt đối bỏ qua trên iOS/iPadOS/Tablet)
    this._onFullscreenChange = () => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (this.isInFullscreen()) {
        if (!this.platform.isTouchDevice) {
          this.checkDesktopCompliance({ penalize: false });
        }
        return;
      }
      if (this.config.enforceFullscreen && this.platform.shouldEnforceFullscreen && !this.platform.isIOS) {
        this.triggerViolation(`Thoát chế độ Toàn màn hình trong khi thi (${this.platform.os})`);
        if (!document.getElementById('proctor-warning-modal')) {
          this.checkDesktopCompliance({ penalize: false });
        }
      }
    };

    // 4. Phát hiện Chia đôi màn hình (Split-Screen / Slide Over / Cửa sổ nổi) trên Android, iPadOS & Desktop
    this._onResize = () => {
      if (!this.active || !this.config.detectSplitScreen || !this.isProctoredSessionActive()) {
        if (this.active && !this.isProctoredSessionActive()) this.stop();
        return;
      }
      this.lastResizeTime = Date.now();
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => {
        this.resizeTimer = null;
        if (!this.active || !this.isProctoredSessionActive() || this.isVirtualKeyboardOpen()) return;
        if (Date.now() - this.lastInputBlurTime < this.TIMING.inputBlurGraceMs) return;
        if (window.visualViewport && typeof window.visualViewport.scale === 'number' && window.visualViewport.scale > 1.05) {
          return;
        }

        if (!this.platform.isTouchDevice) {
          this.checkDesktopCompliance({ penalize: true });
          return;
        }

        const { expectedW, expectedH } = this.getExpectedScreenDimensions();
        const curW = window.innerWidth;
        const curH = window.innerHeight;
        const heightThreshold = 0.48;

        // Nếu chiều rộng bị thu hẹp dưới 62% màn hình, hoặc Split View 2/3-1/3 trên iPadOS/Tablet,
        // hoặc chiều cao dưới ngưỡng cho phép khi không mở bàn phím ảo
        const wRatio = expectedW > 320 ? (curW / expectedW) : 1;
        const hRatio = expectedH > 480 ? (curH / expectedH) : 1;
        const isWidthSplit =
          (expectedW > 320 && wRatio < 0.62) ||
          (expectedW > 320 && expectedH > 480 && wRatio < 0.82 && hRatio > 0.72 && (wRatio / hRatio) < 0.82);

        if (!isWidthSplit) {
          const curIsLandscape = curW >= curH;
          if (!this.baselineViewport || (this.baselineViewport.isLandscape !== curIsLandscape && expectedW > 0 && (curW / expectedW) >= 0.85)) {
            this.baselineViewport = { w: curW, h: curH, isLandscape: curIsLandscape };
          } else if (this.baselineViewport.h > 0 && (this.baselineViewport.h - curH) <= 220) {
            // Bỏ qua khi kéo xuống làm hiện thanh địa chỉ/thanh tab Safari hoặc khi đang bật Page Zoom
            return;
          }
        }

        const isHeightSplit = expectedH > 480 && (curH / expectedH) < heightThreshold;

        if (isWidthSplit || isHeightSplit) {
          this.triggerViolation(`Phát hiện chia đôi màn hình (Split-Screen) hoặc thu nhỏ cửa sổ thi (${this.platform.os})`);
        }
      }, this.TIMING.resizeDebounceMs);
    };

    // 5. Chặn menu chuột phải & nhấn giữ (Long-press callout) trên iOS / Android / Desktop
    this._onContextMenu = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (this.config.disableCopyPaste) {
        e.preventDefault();
        return false;
      }
    };

    // 6. Chặn bôi đen & kéo thả văn bản (trừ ô input trả lời ngắn)
    this._onSelectStart = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (!this.config.disableCopyPaste) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag !== 'input' && tag !== 'textarea') {
        e.preventDefault();
        return false;
      }
    };

    this._onDragStart = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (!this.config.disableCopyPaste) return;
      e.preventDefault();
      return false;
    };

    // 7. Phát hiện cử chỉ vuốt 3 ngón tay đồng bộ xuống dưới (chụp màn hình) thay vì chạm tì viền
    this._onTouchStart = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      this.lastTouchTime = Date.now();
      this.markAsTouchDeviceIfMacLike();
      clearTimeout(this.blurTimer);
      this.blurTimer = null;
      this.syncPrivacyShield();

      if (e.touches && e.touches.length >= 3) {
        const points = {};
        for (let i = 0; i < 3; i++) {
          const t = e.touches[i];
          const id = t.identifier ?? i;
          points[id] = { x: t.clientX, y: t.clientY };
        }
        this._multiTouchStart = { time: Date.now(), points };
      }
    };

    this._onTouchMove = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) return;
      this.lastTouchTime = Date.now();
      clearTimeout(this.blurTimer);
      this.blurTimer = null;

      if (!this._multiTouchStart || !e.touches || e.touches.length < 3) return;
      if (Date.now() - this._multiTouchStart.time > this.TIMING.multiTouchSwipeMaxMs) {
        this._multiTouchStart = null;
        return;
      }

      const startPoints = this._multiTouchStart.points;
      if (Object.keys(startPoints).length < 3) return;

      let matchedCount = 0;
      let allSwipedDown = true;
      for (let i = 0; i < e.touches.length; i++) {
        const t = e.touches[i];
        const id = String(t.identifier ?? i);
        if (startPoints[id]) {
          matchedCount++;
          const dy = t.clientY - startPoints[id].y;
          if (dy < this.TIMING.multiTouchSwipeMinDy) {
            allSwipedDown = false;
            break;
          }
        }
      }

      if (matchedCount >= 3 && allSwipedDown) {
        this._multiTouchStart = null;
        this.triggerViolation('Sử dụng cử chỉ vuốt 3 ngón tay (chụp màn hình)');
      }
    };

    this._onTouchEnd = (e) => {
      this.lastTouchTime = Date.now();
      if (!e.touches || e.touches.length < 3) {
        this._multiTouchStart = null;
      }
    };

    // 8. Chặn Copy / Paste / Cut
    this._onCopy = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (this.config.disableCopyPaste) {
        e.preventDefault();
        this.triggerViolation('Cố ý sao chép (Copy) nội dung đề thi');
        return false;
      }
    };

    this._onPaste = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (this.config.disableCopyPaste) {
        const tag = (e.target?.tagName || '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea') {
          e.preventDefault();
          return false;
        }
      }
    };

    this._onCut = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (this.config.disableCopyPaste) {
        e.preventDefault();
        return false;
      }
    };

    // 9. Chặn phím tắt gian lận trên cả Windows/Linux (Ctrl, Alt, F12, PrintScreen) và macOS (Command ⌘, Option)
    this._onKeyDown = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      const key = e.key || '';
      const keyLower = key.toLowerCase();
      const cmdOrCtrl = e.ctrlKey || e.metaKey;

      // Chặn F12 (Windows / Linux)
      if (key === 'F12' && this.config.blockDevTools) {
        e.preventDefault();
        this.triggerViolation('Cố ý mở công cụ nhà phát triển (F12)');
        return false;
      }

      // Chặn DevTools trên Windows (Ctrl+Shift+I/J/C) & macOS (Cmd+Option+I/J/C)
      if (this.config.blockDevTools) {
        const isWinDevTools = e.ctrlKey && e.shiftKey && ['i', 'j', 'c', 'k'].includes(keyLower);
        const isMacDevTools = e.metaKey && e.altKey && ['i', 'j', 'c', 'k', 'u'].includes(keyLower);
        if (isWinDevTools || isMacDevTools) {
          e.preventDefault();
          this.triggerViolation(`Cố ý mở Developer Tools (${this.platform.os})`);
          return false;
        }
      }

      // Chặn chụp màn hình macOS (Cmd + Shift + 3 / 4 / 5) và Windows (Win + Shift + S)
      if ((e.metaKey && e.shiftKey && ['3', '4', '5', 's'].includes(keyLower)) || key === 'PrintScreen') {
        this.setPrivacyShield(true);
        clearTimeout(this.privacyShieldTimer);
        this.privacyShieldTimer = setTimeout(() => {
          this.privacyShieldTimer = null;
          this.syncPrivacyShield();
        }, 800);
        e.preventDefault();
        this.triggerViolation(`Cố ý chụp ảnh màn hình đề thi (${this.platform.os})`);
        return false;
      }

      // Chặn Ctrl/Cmd + U (Xem nguồn trang), Ctrl/Cmd + S (Lưu trang), Ctrl/Cmd + P (In đề), Ctrl/Cmd + F/G (Tìm kiếm trong trang)
      if (cmdOrCtrl && ['u', 's', 'p', 'f', 'g'].includes(keyLower)) {
        e.preventDefault();
        return false;
      }

      // Chặn Ctrl/Cmd + C / V / X / A ngoài ô nhập liệu
      if (cmdOrCtrl && ['c', 'v', 'x', 'a'].includes(keyLower) && this.config.disableCopyPaste) {
        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (activeTag !== 'input' && activeTag !== 'textarea') {
          e.preventDefault();
          return false;
        }
      }
    };

    this._onKeyUp = (e) => {
      if (!this.active || !this.isProctoredSessionActive()) {
        if (this.active) this.stop();
        return;
      }
      if (e.key === 'PrintScreen') {
        this.setPrivacyShield(true);
        clearTimeout(this.privacyShieldTimer);
        this.privacyShieldTimer = setTimeout(() => {
          this.privacyShieldTimer = null;
          this.syncPrivacyShield();
        }, 800);
        try { navigator.clipboard?.writeText(''); } catch (err) {}
        this.triggerViolation(`Chụp màn hình bằng phím PrintScreen (${this.platform.os})`);
      }
    };

    window.addEventListener('scroll', this._onScroll, { passive: true });
    document.addEventListener('pointerdown', this._onPointerDown, { passive: true });
    document.addEventListener('focusout', this._onFocusOut, true);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    window.addEventListener('blur', this._onWindowBlur);
    window.addEventListener('focus', this._onWindowFocus);
    document.addEventListener('fullscreenchange', this._onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', this._onFullscreenChange);
    window.addEventListener('resize', this._onResize);
    document.addEventListener('contextmenu', this._onContextMenu);
    document.addEventListener('selectstart', this._onSelectStart);
    document.addEventListener('dragstart', this._onDragStart);
    document.addEventListener('touchstart', this._onTouchStart, { passive: true });
    document.addEventListener('touchmove', this._onTouchMove, { passive: true });
    document.addEventListener('touchend', this._onTouchEnd, { passive: true });
    document.addEventListener('copy', this._onCopy);
    document.addEventListener('paste', this._onPaste);
    document.addEventListener('cut', this._onCut);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  },

  unbindEvents() {
    if (this._onScroll) window.removeEventListener('scroll', this._onScroll);
    if (this._onPointerDown) document.removeEventListener('pointerdown', this._onPointerDown);
    if (this._onFocusOut) document.removeEventListener('focusout', this._onFocusOut, true);
    if (this._onVisibilityChange) document.removeEventListener('visibilitychange', this._onVisibilityChange);
    if (this._onWindowBlur) window.removeEventListener('blur', this._onWindowBlur);
    if (this._onWindowFocus) window.removeEventListener('focus', this._onWindowFocus);
    if (this._onFullscreenChange) {
      document.removeEventListener('fullscreenchange', this._onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', this._onFullscreenChange);
    }
    if (this._onResize) window.removeEventListener('resize', this._onResize);
    if (this._onContextMenu) document.removeEventListener('contextmenu', this._onContextMenu);
    if (this._onSelectStart) document.removeEventListener('selectstart', this._onSelectStart);
    if (this._onDragStart) document.removeEventListener('dragstart', this._onDragStart);
    if (this._onTouchStart) document.removeEventListener('touchstart', this._onTouchStart);
    if (this._onTouchMove) document.removeEventListener('touchmove', this._onTouchMove);
    if (this._onTouchEnd) document.removeEventListener('touchend', this._onTouchEnd);
    if (this._onCopy) document.removeEventListener('copy', this._onCopy);
    if (this._onPaste) document.removeEventListener('paste', this._onPaste);
    if (this._onCut) document.removeEventListener('cut', this._onCut);
    if (this._onKeyDown) window.removeEventListener('keydown', this._onKeyDown);
    if (this._onKeyUp) window.removeEventListener('keyup', this._onKeyUp);
  },

  requestFullscreen() {
    if (!this.platform.shouldEnforceFullscreen) return;
    try {
      const docEl = document.documentElement;
      const req = docEl.requestFullscreen || docEl.webkitRequestFullscreen || docEl.msRequestFullscreen;
      if (req) {
        const promise = req.call(docEl);
        if (promise && promise.catch) {
          promise.catch(() => {
            if (this.active && !this.platform.isTouchDevice) {
              this.checkDesktopCompliance({ penalize: false });
            }
          });
        }
      }
    } catch (e) {
      console.warn('Could not enter fullscreen', e);
    }
  },

  triggerViolation(reason) {
    if (!this.active || !this.isProctoredSessionActive()) {
      if (this.active) this.stop();
      return;
    }

    // Cooldown debounce để tránh 1 thao tác chuyển tab/ứng dụng kích hoạt kép blur + visibilitychange
    const now = Date.now();
    if (now - this.lastViolationTime < this.TIMING.cooldownMs) {
      return;
    }
    this.lastViolationTime = now;

    this.violationCount++;
    const record = {
      id: Date.now(),
      index: this.violationCount,
      time: new Date().toLocaleTimeString('vi-VN'),
      device: `${this.platform.os} (${this.platform.deviceType})`,
      reason
    };
    this.violationLogs.push(record);

    const max = this.config.maxViolations;
    const remaining = Math.max(0, max - this.violationCount);

    if (this.violationCount >= max) {
      this.playDisqualifySiren();
      this.showDisqualifyModal(record);
      if (this.callbacks.onDisqualify) {
        this.callbacks.onDisqualify(this.violationLogs);
      }
    } else {
      this.playWarningBeep();
      this.showWarningModal(record, remaining);
      if (this.callbacks.onViolation) {
        this.callbacks.onViolation(record, remaining, this.violationCount);
      }
    }
  },

  showWarningModal(record, remaining) {
    if (!this.isProctoredSessionActive()) {
      this.stop();
      return;
    }

    const existing = document.getElementById('proctor-warning-modal');
    if (existing) existing.remove();

    this.setPrivacyShield(true);

    const modal = document.createElement('div');
    modal.id = 'proctor-warning-modal';
    modal.className = 'fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-4';
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border-2 border-rose-500 animate-alert-shake text-center space-y-4">
        <div class="w-16 h-16 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto text-3xl shadow-inner">
          <i class="fa-solid fa-triangle-exclamation animate-bounce"></i>
        </div>

        <div>
          <span class="inline-block px-3 py-1 bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 font-extrabold text-xs uppercase tracking-wider rounded-lg mb-2">
            CẢNH BÁO VI PHẠM (Lần ${record.index}/${this.config.maxViolations})
          </span>
          <h3 class="text-lg font-black text-slate-800 dark:text-white">
            Phát Hiện Vi Phạm Quy Chế Thi!
          </h3>
          <p class="text-xs text-rose-600 dark:text-rose-400 font-bold mt-1">
            ${escapeHtml(record.reason)} (${escapeHtml(record.time)})
          </p>
        </div>

        <div class="p-3.5 bg-rose-50 dark:bg-rose-950/30 rounded-2xl border border-rose-200 dark:border-rose-900/40 text-xs text-slate-700 dark:text-slate-300 leading-relaxed text-left">
          <p class="font-bold text-rose-700 dark:text-rose-300 mb-1">
            <i class="fa-solid fa-shield-halved mr-1"></i> Giám sát đa nền tảng (${escapeHtml(this.platform.os)}):
          </p>
          <ul class="list-disc list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
            <li>Không chuyển tab, vuốt sang ứng dụng khác hoặc chia đôi màn hình (Split-Screen).</li>
            <li>Không chụp ảnh màn hình, sao chép câu hỏi hoặc mở thanh điều khiển.</li>
            <li>Bạn chỉ còn <strong class="text-rose-600 dark:text-rose-400 text-xs font-black">${remaining} lần cảnh báo</strong> trước khi bài thi bị khóa tự động!</li>
          </ul>
        </div>

        <button id="btn-ack-proctor-warning" class="w-full py-3.5 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 text-white font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg shadow-rose-600/30 transition">
          Tôi Đã Hiểu & Quay Lại Làm Bài
        </button>
      </div>
    `;

    document.body.appendChild(modal);

    const btn = modal.querySelector('#btn-ack-proctor-warning');
    if (btn) {
      btn.addEventListener('click', () => {
        modal.remove();
        this.setPrivacyShield(false);
        this.lastViolationTime = Date.now();
        if (this.config.enforceFullscreen && this.platform.shouldEnforceFullscreen && !this.isInFullscreen()) {
          this.requestFullscreen();
        }
        if (!this.platform.isTouchDevice) {
          clearTimeout(this.desktopGateTimer);
          this.desktopGateTimer = setTimeout(() => {
            this.desktopGateTimer = null;
            this.checkDesktopCompliance({ penalize: false });
          }, this.TIMING.desktopGateDelayMs);
        }
      });
    }
  },

  showDisqualifyModal(record) {
    if (!this.isProctoredSessionActive()) {
      this.stop();
      return;
    }

    this.hideDesktopComplianceGate();
    const existing = document.getElementById('proctor-warning-modal');
    if (existing) existing.remove();

    this.setPrivacyShield(false);

    const modal = document.createElement('div');
    modal.id = 'proctor-warning-modal';
    modal.className = 'fixed inset-0 z-[100] bg-black/90 backdrop-blur-lg flex items-center justify-center p-4';
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border-4 border-rose-600 text-center space-y-5">
        <div class="w-20 h-20 rounded-full bg-rose-600 text-white flex items-center justify-center mx-auto text-4xl shadow-xl shadow-rose-600/40 animate-pulse">
          <i class="fa-solid fa-ban"></i>
        </div>

        <div>
          <span class="inline-block px-3 py-1 bg-rose-600 text-white font-extrabold text-xs uppercase tracking-wider rounded-lg mb-2">
            ĐÌNH CHỈ THI (${escapeHtml(this.platform.os)})
          </span>
          <h3 class="text-xl font-black text-slate-800 dark:text-white">
            Bài Thi Đã Bị Khóa Tự Động!
          </h3>
          <p class="text-xs text-rose-600 dark:text-rose-400 font-bold mt-1">
            Bạn đã vi phạm quy chế quá ${this.config.maxViolations} lần cho phép.
          </p>
        </div>

        <div class="p-3.5 bg-slate-100 dark:bg-slate-700/60 rounded-2xl text-xs text-slate-700 dark:text-slate-300 leading-relaxed text-left max-h-36 overflow-y-auto">
          <p class="font-bold text-slate-800 dark:text-white mb-2">Nhật ký vi phạm đã ghi nhận:</p>
          <ul class="space-y-1 text-[11px] font-mono">
            ${this.violationLogs.map((log, i) => `
              <li class="text-rose-600 dark:text-rose-400">
                • [${escapeHtml(log.time)}] Lần ${i + 1}: ${escapeHtml(log.reason)}
              </li>
            `).join('')}
          </ul>
        </div>

        <p class="text-xs text-slate-500">
          Hệ thống đã tự động thu bài và gửi biên bản giám sát cho Giáo viên.
        </p>

        <button id="btn-close-disqualify-modal" class="w-full py-3 bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs uppercase rounded-2xl transition">
          Xem Biên Bản Kết Quả
        </button>
      </div>
    `;

    document.body.appendChild(modal);

    const btn = modal.querySelector('#btn-close-disqualify-modal');
    if (btn) {
      btn.addEventListener('click', () => {
        modal.remove();
      });
    }
  },

  stop() {
    this.active = false;
    this.clearTimers();
    this.unbindEvents();
    this.hiddenAt = 0;
    this.baselineViewport = null;
    this.hasPassedInitialGate = false;
    this._multiTouchStart = null;
    this.hideDesktopComplianceGate();
    document.documentElement?.classList?.remove('in-proctored-exam');
    document.body?.classList?.remove('in-proctored-exam', 'proctor-privacy-shield');
    this.releaseWakeLock();

    const modal = document.getElementById('proctor-warning-modal');
    if (modal) modal.remove();

    try {
      if (this.isInFullscreen()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
        if (exit) exit.call(document).catch?.(() => {});
      }
    } catch (e) {}
  },

  getAuditData() {
    return {
      violationCount: this.violationCount,
      violationLogs: [...this.violationLogs],
      deviceInfo: `${this.platform.os} (${this.platform.deviceType})`,
      isDisqualified: (this.violationCount >= this.config.maxViolations)
    };
  }
};
