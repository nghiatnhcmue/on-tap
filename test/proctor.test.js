/**
 * test/proctor.test.js
 * Kiểm thử hệ thống giám sát thi Proctor trên Máy tính bảng (iPadOS / Android Tablet) & Desktop.
 * Đảm bảo không đánh vi phạm giả khi lướt/cuộn trang trên tablet nhưng vẫn bắt chuẩn các hành vi gian lận thật.
 */

import assert from 'node:assert/strict';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(predicate, timeoutMs = 1200, stepMs = 15) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(stepMs);
  }
  return Boolean(predicate());
}

function createClassList() {
  const set = new Set();
  return {
    add(...cls) { cls.forEach(c => set.add(c)); },
    remove(...cls) { cls.forEach(c => set.delete(c)); },
    toggle(c, force) {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c);
      else set.delete(c);
      return !!force;
    },
    contains(c) { return set.has(c); }
  };
}

function createEventTarget() {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      map.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      const listeners = map.get(type);
      if (!listeners) return;
      for (const fn of [...listeners]) {
        fn({ preventDefault() {}, ...event });
      }
    },
    listenerCount(type) {
      return map.get(type)?.size || 0;
    }
  };
}

const docTarget = createEventTarget();
const winTarget = createEventTarget();

let mockEnv = {};

function resetMockEnv(overrides = {}) {
  const docElClassList = createClassList();
  const bodyClassList = createClassList();
  const elements = new Map();
  let fullscreenRequested = 0;

  mockEnv = {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    platform: 'Win32',
    userAgentData: null,
    maxTouchPoints: 0,
    hasOntouchstart: false,
    hasTouchEvent: false,
    coarsePointer: false,
    anyCoarsePointer: false,
    noHover: false,
    availWidth: 1920,
    availHeight: 1080,
    outerWidth: 1920,
    outerHeight: 1080,
    innerWidth: 1920,
    innerHeight: 1000,
    orientationType: 'landscape-primary',
    windowOrientation: undefined,
    visualViewportScale: 1,
    hidden: false,
    focused: true,
    fullscreenEl: null,
    rejectFullscreen: false,
    activeElement: null,
    supportsFullscreenApi: true,
    docElClassList,
    bodyClassList,
    elements,
    get fullscreenRequested() { return fullscreenRequested; },
    ...overrides
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      get userAgent() { return mockEnv.ua; },
      get platform() { return mockEnv.platform; },
      get userAgentData() { return mockEnv.userAgentData; },
      get maxTouchPoints() { return mockEnv.maxTouchPoints; },
      vibrate() {},
      clipboard: { writeText: async () => {} }
    }
  });

  const docEl = {
    classList: docElClassList,
    requestFullscreen: mockEnv.supportsFullscreenApi
      ? () => {
          fullscreenRequested++;
          if (mockEnv.rejectFullscreen) {
            return Promise.reject(new Error('NotAllowedError'));
          }
          mockEnv.fullscreenEl = docEl;
          return Promise.resolve();
        }
      : undefined
  };

  globalThis.document = {
    documentElement: docEl,
    body: {
      classList: bodyClassList,
      appendChild(el) {
        if (el?.id) elements.set(el.id, el);
      }
    },
    get hidden() { return mockEnv.hidden; },
    get fullscreenElement() { return mockEnv.fullscreenEl; },
    get activeElement() { return mockEnv.activeElement; },
    hasFocus: () => mockEnv.focused,
    getElementById: id => elements.get(id) || null,
    createElement: tag => {
      const btnListeners = {};
      const mockBtn = {
        addEventListener(type, fn) { btnListeners[type] = fn; },
        click() { btnListeners.click?.(); }
      };
      return {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        innerHTML: '',
        querySelector: () => mockBtn,
        remove() {
          if (this.id) elements.delete(this.id);
        }
      };
    },
    exitFullscreen: () => {
      mockEnv.fullscreenEl = null;
      return Promise.resolve();
    },
    addEventListener: docTarget.addEventListener.bind(docTarget),
    removeEventListener: docTarget.removeEventListener.bind(docTarget)
  };

  const winObj = {
    Exam: { examState: 'taking' },
    get outerWidth() { return mockEnv.outerWidth; },
    get outerHeight() { return mockEnv.outerHeight; },
    get innerWidth() { return mockEnv.innerWidth; },
    get innerHeight() { return mockEnv.innerHeight; },
    get orientation() { return mockEnv.windowOrientation; },
    screen: {
      get availWidth() { return mockEnv.availWidth; },
      get availHeight() { return mockEnv.availHeight; },
      get width() { return mockEnv.availWidth; },
      get height() { return mockEnv.availHeight; },
      orientation: {
        get type() { return mockEnv.orientationType; }
      }
    },
    visualViewport: {
      get scale() { return mockEnv.visualViewportScale; }
    },
    matchMedia(query) {
      if (query.includes('any-pointer: coarse')) return { matches: mockEnv.anyCoarsePointer };
      if (query.includes('pointer: coarse')) return { matches: mockEnv.coarsePointer };
      if (query.includes('hover: none')) return { matches: mockEnv.noHover };
      return { matches: false };
    },
    addEventListener: winTarget.addEventListener.bind(winTarget),
    removeEventListener: winTarget.removeEventListener.bind(winTarget)
  };
  if (mockEnv.hasOntouchstart) winObj.ontouchstart = () => {};
  if (mockEnv.hasTouchEvent) winObj.TouchEvent = function TouchEvent() {};

  globalThis.window = winObj;
}

resetMockEnv();
const { Proctor } = await import('../js/proctor.js');

const ORIGINAL_TIMING = { ...Proctor.TIMING };
Object.assign(Proctor.TIMING, {
  cooldownMs: 120, // phải dài hơn hẳn desktopGateDelayMs như bản thật (1800 / 250), nếu không test chập chờn
  resizeDebounceMs: 30,
  touchVisibilityGraceMs: 350,
  touchBlurGraceMs: 80,
  desktopBlurGraceMs: 30,
  recentActivityGraceMs: 120,
  inputBlurGraceMs: 90,
  multiTouchSwipeMaxMs: 500,
  multiTouchSwipeMinDy: 75,
  desktopCheckIntervalMs: 90,
  desktopGateDelayMs: 25
});

function startProctor(envOverrides = {}, configOverrides = {}) {
  Proctor.stop();
  resetMockEnv(envOverrides);
  const violations = [];
  let disqualified = null;
  Proctor.init(
    { enabled: true, maxViolations: 3, enforceFullscreen: true, ...configOverrides },
    record => violations.push(record),
    logs => { disqualified = logs; }
  );
  Proctor.start();
  // Cho qua thời gian cooldown ban đầu ngay sau start()
  Proctor.lastViolationTime = 0;
  return {
    violations,
    get disqualified() { return disqualified; }
  };
}

try {
  // ---------------------------------------------------------------------------
  // 1. NHẬN DIỆN THIẾT BỊ (iPadOS, Android Tablet, Desktop Mode, Laptop cảm ứng)
  // ---------------------------------------------------------------------------
  resetMockEnv({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 820,
    availHeight: 1180
  });
  let p = Proctor.detectPlatform();
  assert.equal(p.os, 'iPadOS');
  assert.equal(p.deviceType, 'Tablet');
  assert.equal(p.isTouchDevice, true);
  assert.equal(p.shouldEnforceFullscreen, false, 'iPadOS không được ép Fullscreen');

  resetMockEnv({
    ua: 'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    platform: 'Linux armv8l',
    maxTouchPoints: 10,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 1280,
    availHeight: 800
  });
  p = Proctor.detectPlatform();
  assert.equal(p.os, 'Android');
  assert.equal(p.deviceType, 'Tablet');
  assert.equal(p.isTouchDevice, true);
  assert.equal(p.shouldEnforceFullscreen, false, 'Android Tablet không được ép Fullscreen');

  resetMockEnv({
    ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    platform: 'Linux x86_64',
    maxTouchPoints: 5,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 1280,
    availHeight: 800
  });
  p = Proctor.detectPlatform();
  assert.equal(p.deviceType, 'Tablet', 'Android Tablet bật chế độ máy tính vẫn phải nhận là Tablet');
  assert.equal(p.isTouchDevice, true);
  assert.equal(p.shouldEnforceFullscreen, false);

  resetMockEnv({
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    platform: 'Win32',
    maxTouchPoints: 10,
    hasOntouchstart: true,
    coarsePointer: false,
    noHover: false
  });
  p = Proctor.detectPlatform();
  assert.equal(p.os, 'Windows');
  assert.equal(p.deviceType, 'Desktop', 'Laptop Windows màn hình cảm ứng (chuột fine + hover) vẫn là Desktop');
  assert.equal(p.isTouchDevice, false);
  assert.equal(p.shouldEnforceFullscreen, true);

  // iPadOS chạy Chrome (CriOS) hoặc Edge (EdgiOS) với UA Macintosh & maxTouchPoints = 0
  resetMockEnv({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1',
    platform: 'MacIntel',
    maxTouchPoints: 0,
    hasOntouchstart: false,
    coarsePointer: true,
    noHover: true
  });
  p = Proctor.detectPlatform();
  assert.equal(p.os, 'iPadOS', 'iPad chạy Chrome (CriOS) vẫn phải nhận là iPadOS');
  assert.equal(p.deviceType, 'Tablet');
  assert.equal(p.supportsFullscreen, false);
  assert.equal(p.shouldEnforceFullscreen, false);

  // iPadOS gắn Magic Keyboard / Trackpad (pointer: fine + hover: hover, nhưng có any-pointer: coarse / TouchEvent)
  resetMockEnv({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 0,
    hasOntouchstart: false,
    hasTouchEvent: true,
    coarsePointer: false,
    anyCoarsePointer: true,
    noHover: false
  });
  p = Proctor.detectPlatform();
  assert.equal(p.os, 'iPadOS', 'iPad gắn Magic Keyboard vẫn phải nhận là iPadOS');
  assert.equal(p.deviceType, 'Tablet');
  assert.equal(p.supportsFullscreen, false);
  assert.equal(p.shouldEnforceFullscreen, false);

  // macOS thật (không touch, không TouchEvent, không any-pointer: coarse) vẫn là Desktop
  resetMockEnv({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 0,
    hasOntouchstart: false,
    hasTouchEvent: false,
    coarsePointer: false,
    anyCoarsePointer: false,
    noHover: false
  });
  p = Proctor.detectPlatform();
  assert.equal(p.os, 'macOS', 'macOS thật không cảm ứng vẫn phải nhận là macOS Desktop');
  assert.equal(p.deviceType, 'Desktop');
  assert.equal(p.isTouchDevice, false);
  assert.equal(p.shouldEnforceFullscreen, true);
  console.log('  ✔ Nhận diện chuẩn iPadOS (Safari/CriOS/Magic Keyboard), macOS, Android Tablet & Laptop cảm ứng');

  // ---------------------------------------------------------------------------
  // 2. CÁC THAO TÁC LƯỚT TRÊN TABLET KHÔNG ĐƯỢC ĐÁNH VI PHẠM GIẢ
  // ---------------------------------------------------------------------------

  // 2a. iPadOS xoay ngang lướt lên làm hiện thanh địa chỉ -> availWidth giữ nguyên 820x1180, innerHeight còn 590
  let tracker = startProctor({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 820,
    availHeight: 1180,
    innerWidth: 1180,
    innerHeight: 590,
    orientationType: 'landscape-primary'
  });
  assert.equal(mockEnv.fullscreenRequested, 0, 'Tablet không tự gọi requestFullscreen khi bắt đầu');
  Proctor.requestFullscreen();
  assert.equal(mockEnv.fullscreenRequested, 0, 'Gọi trực tiếp Proctor.requestFullscreen() trên iPadOS cũng bị chặn');
  winTarget.dispatch('resize');
  await sleep(75);
  assert.equal(tracker.violations.length, 0, 'iPad xoay ngang hiện thanh địa chỉ không bị phạt Split-Screen');

  // 2a-bis. iPadOS bật Safari Page Zoom (baseline 786x450) kéo xuống còn 393px (tụt 57px <= 220px) -> 0 vi phạm
  tracker = startProctor({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 820,
    availHeight: 1180,
    innerWidth: 786,
    innerHeight: 450,
    orientationType: 'landscape-primary'
  });
  mockEnv.innerHeight = 393;
  winTarget.dispatch('resize');
  await sleep(75);
  assert.equal(tracker.violations.length, 0, 'iPad bật Safari Page Zoom kéo xuống hiện thanh địa chỉ không bị phạt');

  // 2a-ter. Cơ chế dự phòng runtime: máy Macintosh giấu mọi dấu hiệu touch lúc khởi tạo, sau đó chạm màn hình & thoát fullscreen
  tracker = startProctor({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 0,
    hasOntouchstart: false,
    hasTouchEvent: false,
    coarsePointer: false,
    anyCoarsePointer: false,
    noHover: false
  });
  assert.equal(Proctor.platform.os, 'macOS');
  assert.ok(mockEnv.fullscreenEl, 'Trước khi chạm, giả lập lỡ vào fullscreen');
  docTarget.dispatch('pointerdown', { pointerType: 'touch' });
  assert.equal(Proctor.platform.os, 'iPadOS', 'Chạm cảm ứng phải tự chuyển sang iPadOS');
  assert.equal(Proctor.platform.shouldEnforceFullscreen, false);
  assert.equal(mockEnv.fullscreenEl, null, 'Tự thoát fullscreen an toàn khi phát hiện cảm ứng');
  docTarget.dispatch('fullscreenchange');
  assert.equal(tracker.violations.length, 0, 'Thoát fullscreen sau khi nhận diện cảm ứng không bị tính vi phạm');

  // 2b. Lướt lên gây scroll + window.blur (document.hidden vẫn false) -> không vi phạm, không bật màn chắn mờ
  winTarget.dispatch('scroll');
  mockEnv.focused = false;
  winTarget.dispatch('blur');
  assert.equal(mockEnv.bodyClassList.contains('proctor-privacy-shield'), false, 'blur trên Tablet không khóa màn chắn mờ ngay');
  await sleep(110);
  assert.equal(tracker.violations.length, 0, 'scroll + blur trên Tablet không bị đánh vi phạm');

  // 2c. Thoát Fullscreen trên Tablet không bị phạt
  docTarget.dispatch('fullscreenchange');
  assert.equal(tracker.violations.length, 0, 'fullscreenchange trên Tablet không bị đánh vi phạm');

  // 2d. Cầm viền Tablet bằng 2 ngón + 1 ngón lướt lên (3 điểm chạm, chỉ 1 ngón di chuyển)
  docTarget.dispatch('touchstart', {
    touches: [
      { identifier: 1, clientX: 20, clientY: 400 },
      { identifier: 2, clientX: 1160, clientY: 420 },
      { identifier: 3, clientX: 500, clientY: 300 }
    ]
  });
  assert.equal(mockEnv.bodyClassList.contains('proctor-privacy-shield'), false, 'touchstart 3 ngón không khóa màn chắn mờ ngay');
  docTarget.dispatch('touchmove', {
    touches: [
      { identifier: 1, clientX: 20, clientY: 400 },
      { identifier: 2, clientX: 1160, clientY: 420 },
      { identifier: 3, clientX: 500, clientY: 450 }
    ]
  });
  docTarget.dispatch('touchend', { touches: [{ identifier: 1 }, { identifier: 2 }] });
  assert.equal(tracker.violations.length, 0, 'Cầm viền 2 ngón + lướt 1 ngón không bị đánh vi phạm');

  // 2e. Chạm nhầm mép gây nháy visibilitychange < 350ms trên Tablet
  mockEnv.hidden = true;
  docTarget.dispatch('visibilitychange');
  await sleep(15);
  mockEnv.hidden = false;
  docTarget.dispatch('visibilitychange');
  assert.equal(tracker.violations.length, 0, 'Nháy visibilitychange cực ngắn trên Tablet không bị phạt');
  assert.equal(mockEnv.bodyClassList.contains('proctor-privacy-shield'), false, 'Màn chắn mờ phải tự gỡ khi quay lại');

  // 2f. Đóng bàn phím ảo (focusout input -> resize) & pinch-zoom (visualViewport.scale > 1.05)
  docTarget.dispatch('focusout', {
    target: { tagName: 'INPUT', getAttribute: () => 'text' }
  });
  mockEnv.innerHeight = 400;
  winTarget.dispatch('resize');
  await sleep(75);
  assert.equal(tracker.violations.length, 0, 'Đóng bàn phím ảo rồi resize không bị đánh vi phạm');

  await waitFor(() => Date.now() - Proctor.lastInputBlurTime >= Proctor.TIMING.inputBlurGraceMs + 15);
  mockEnv.visualViewportScale = 1.6;
  mockEnv.innerWidth = 500;
  winTarget.dispatch('resize');
  await sleep(75);
  assert.equal(tracker.violations.length, 0, 'Phóng to pinch-zoom trên Tablet không bị phạt Split-Screen');
  console.log('  ✔ Toàn bộ ca lướt/chạm/xoay ngang/bàn phím/zoom trên Tablet đều 0 vi phạm giả');

  // ---------------------------------------------------------------------------
  // 3. CÁC HÀNH VI GIAN LẬN THẬT VẪN BỊ BẮT CHÍNH XÁC
  // ---------------------------------------------------------------------------

  // 3a. Tablet chuyển tab / thoát ra Home >= 350ms -> bị bắt
  tracker = startProctor({
    ua: 'Mozilla/5.0 (Linux; Android 13; SM-X710) Chrome/120.0.0.0 Safari/537.36',
    platform: 'Linux armv8l',
    maxTouchPoints: 10,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 1280,
    availHeight: 800,
    innerWidth: 1280,
    innerHeight: 740,
    orientationType: 'landscape-primary'
  });
  mockEnv.hidden = true;
  docTarget.dispatch('visibilitychange');
  assert.ok(await waitFor(() => tracker.violations.length === 1), 'Chuyển tab/Home thật trên Tablet vẫn bị bắt vi phạm');
  mockEnv.hidden = false;
  docTarget.dispatch('visibilitychange');
  docTarget.dispatch('pointerdown');

  // 3b. Tablet đóng băng timer khi app ở nền -> quay lại sau >= 350ms vẫn bị bắt
  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.hidden = true;
  docTarget.dispatch('visibilitychange');
  // Giả lập OS đóng băng setTimeout khi ở nền
  clearTimeout(Proctor.visibilityTimer);
  Proctor.visibilityTimer = null;
  await sleep(380);
  mockEnv.hidden = false;
  docTarget.dispatch('visibilitychange');
  assert.equal(tracker.violations.length, 2, 'Khi OS đóng băng timer ở nền, quay lại vẫn bắt vi phạm');

  // 3c. Chia đôi màn hình thật trên Tablet xoay ngang (560 / 1280 = 0.4375 < 0.62)
  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.innerWidth = 560;
  mockEnv.innerHeight = 740;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => Proctor.violationCount === 3), 'Split-Screen thật trên Tablet vẫn bị bắt và đủ 3 lần đình chỉ');
  assert.equal(tracker.disqualified?.length, 3, 'Đủ 3 vi phạm phải gọi onDisqualify với đủ 3 log');

  // 3d. Vuốt 3 ngón tay đồng bộ xuống dưới (dy >= 75px cả 3 ngón) -> bị bắt
  tracker = startProctor({
    ua: 'Mozilla/5.0 (Linux; Android 13; SM-X710) Chrome/120.0.0.0 Safari/537.36',
    platform: 'Linux armv8l',
    maxTouchPoints: 10,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 1280,
    availHeight: 800,
    innerWidth: 1280,
    innerHeight: 740
  });
  docTarget.dispatch('touchstart', {
    touches: [
      { identifier: 10, clientX: 300, clientY: 100 },
      { identifier: 11, clientX: 400, clientY: 105 },
      { identifier: 12, clientX: 500, clientY: 100 }
    ]
  });
  docTarget.dispatch('touchmove', {
    touches: [
      { identifier: 10, clientX: 300, clientY: 195 },
      { identifier: 11, clientX: 400, clientY: 200 },
      { identifier: 12, clientX: 500, clientY: 195 }
    ]
  });
  assert.equal(tracker.violations.length, 1, 'Vuốt 3 ngón đồng bộ chụp màn hình phải bị bắt vi phạm');

  // 3e. Chia đôi màn hình thật trên Tablet xoay dọc (innerHeight 500 / 1180 = 0.42 < 0.48)
  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.availWidth = 820;
  mockEnv.availHeight = 1180;
  mockEnv.orientationType = 'portrait-primary';
  mockEnv.innerWidth = 820;
  mockEnv.innerHeight = 500;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => tracker.violations.length === 2), 'Split-Screen dọc thật trên Tablet vẫn bị bắt');

  // 3f. Desktop thoát Fullscreen, chuyển tab & click cửa sổ khác vẫn hoạt động nghiêm ngặt
  tracker = startProctor();
  assert.equal(mockEnv.fullscreenRequested, 1, 'Desktop phải yêu cầu Fullscreen khi bắt đầu');
  assert.ok(mockEnv.docElClassList.contains('in-proctored-exam'), 'Gắn in-proctored-exam lên <html>');
  assert.ok(mockEnv.bodyClassList.contains('in-proctored-exam'), 'Gắn in-proctored-exam lên <body>');

  mockEnv.fullscreenEl = null;
  docTarget.dispatch('fullscreenchange');
  assert.equal(tracker.violations.length, 1, 'Desktop thoát Fullscreen phải bị bắt');

  // Học sinh bấm "Tôi Đã Hiểu" để đóng cảnh báo
  document.getElementById('proctor-warning-modal')?.querySelector('#btn-ack-proctor-warning')?.click();
  assert.equal(document.getElementById('proctor-warning-modal'), null, 'Bấm Tôi Đã Hiểu phải đóng modal cảnh báo');

  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.focused = false;
  winTarget.dispatch('blur');
  assert.ok(await waitFor(() => tracker.violations.length === 2), 'Desktop rời cửa sổ thi phải bị bắt');

  document.getElementById('proctor-warning-modal')?.querySelector('#btn-ack-proctor-warning')?.click();
  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.hidden = true;
  docTarget.dispatch('visibilitychange');
  assert.equal(Proctor.violationCount, 3, 'Desktop chuyển tab phải bị bắt và kích hoạt đình chỉ');
  assert.equal(tracker.disqualified?.length, 3, 'Desktop đủ 3 vi phạm phải gọi onDisqualify');

  Proctor.stop();
  assert.equal(mockEnv.docElClassList.contains('in-proctored-exam'), false, 'stop() gỡ in-proctored-exam khỏi <html>');
  assert.equal(mockEnv.bodyClassList.contains('in-proctored-exam'), false, 'stop() gỡ in-proctored-exam khỏi <body>');
  assert.equal(mockEnv.bodyClassList.contains('proctor-privacy-shield'), false, 'stop() gỡ màn chắn mờ');
  assert.equal(document.getElementById('proctor-fullscreen-gate'), null, 'stop() gỡ cổng toàn màn hình');

  // ---------------------------------------------------------------------------
  // 4. MACOS CHIA ĐÔI MÀN HÌNH (SPLIT VIEW / SPLIT TAB / WINDOW TILING / ZOOM)
  // ---------------------------------------------------------------------------
  const macDesktopEnv = {
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 0,
    hasOntouchstart: false,
    hasTouchEvent: false,
    coarsePointer: false,
    anyCoarsePointer: false,
    noHover: false,
    availWidth: 1440,
    availHeight: 900,
    outerWidth: 1440,
    outerHeight: 900,
    innerWidth: 1440,
    innerHeight: 900
  };

  // 4a. macOS Native Split View (tab vẫn đang Fullscreen nhưng chỉ chiếm nửa màn hình: outerWidth=720, innerWidth=720)
  tracker = startProctor({
    ...macDesktopEnv,
    outerWidth: 720,
    innerWidth: 720
  });
  assert.ok(mockEnv.fullscreenEl, 'macOS Split View vẫn có fullscreenElement');
  assert.ok(await waitFor(() => Boolean(document.getElementById('proctor-fullscreen-gate'))), 'Phải hiện cổng khóa khi đang ở macOS Split View');
  assert.equal(tracker.violations.length, 0, 'Vào thi ở Split View không phạt oan ngay giây đầu nhưng phải khóa đề');
  assert.equal(mockEnv.bodyClassList.contains('proctor-privacy-shield'), true, 'Phải bật màn chắn mờ khóa làm bài');

  // Bấm nút trong cổng khi vẫn ở nửa màn hình -> vẫn bị giữ khóa
  document.getElementById('proctor-fullscreen-gate')?.querySelector('#btn-proctor-enter-fullscreen')?.click();
  await sleep(50);
  assert.ok(document.getElementById('proctor-fullscreen-gate'), 'Không thoát Split View thì cổng vẫn khóa');

  // Thoát Split View ra toàn màn hình thật -> cổng tự đóng, mở khóa làm bài
  mockEnv.outerWidth = 1440;
  mockEnv.innerWidth = 1440;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => !document.getElementById('proctor-fullscreen-gate')), 'Thoát Split View ra toàn màn hình phải tự mở khóa');
  assert.equal(mockEnv.bodyClassList.contains('proctor-privacy-shield'), false, 'Tắt màn chắn mờ khi đã toàn màn hình');

  // 4b. Đang làm bài toàn màn hình thì bật Split Tab trong trình duyệt (outerWidth=1440 nhưng innerWidth=720)
  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.innerWidth = 720;
  assert.ok(await waitFor(() => tracker.violations.length === 1), 'Split Tab trong trình duyệt (fullscreen nửa màn hình) phải bị bắt qua watchdog');
  // Đóng cảnh báo khi vẫn giữ Split Tab -> cổng khóa ngay không cho tiếp tục làm bài
  document.getElementById('proctor-warning-modal')?.querySelector('#btn-ack-proctor-warning')?.click();
  assert.ok(await waitFor(() => Boolean(document.getElementById('proctor-fullscreen-gate'))), 'Đóng cảnh báo mà chưa tắt Split Tab thì cổng phải khóa ngay');

  // 4c. Chia đôi cửa sổ 70/30 hoặc 50/50 + zoom out Cmd - (outerWidth=720, innerWidth=1200)
  mockEnv.outerWidth = 1440;
  mockEnv.innerWidth = 1440;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => !document.getElementById('proctor-fullscreen-gate')));

  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.outerWidth = 720;
  mockEnv.innerWidth = 1200; // Giả lập học sinh bấm Cmd - để lừa innerWidth
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => tracker.violations.length === 2), 'Thu nhỏ cửa sổ + Cmd - (zoom out) vẫn bị bắt qua outerWidth');
  document.getElementById('proctor-warning-modal')?.querySelector('#btn-ack-proctor-warning')?.click();
  assert.ok(await waitFor(() => Boolean(document.getElementById('proctor-fullscreen-gate'))));

  // 4d. Phóng to chữ Cmd + (150%, outerWidth=1440, innerWidth=960) & 200% (720x450) & Vertical Tabs (~14%) -> 0 vi phạm giả
  mockEnv.outerWidth = 1440;
  mockEnv.innerWidth = 960;
  mockEnv.innerHeight = 600;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => !document.getElementById('proctor-fullscreen-gate')));
  await sleep(120);
  assert.equal(tracker.violations.length, 2, 'Phóng to chữ Cmd + 150% trên macOS Fullscreen không bị báo nhầm Split-Screen');

  mockEnv.innerWidth = 720;
  mockEnv.innerHeight = 450;
  winTarget.dispatch('resize');
  await sleep(120);
  assert.equal(tracker.violations.length, 2, 'Phóng to chữ Cmd + 200% vẫn giữ tỷ lệ khung -> 0 vi phạm giả');
  assert.equal(document.getElementById('proctor-fullscreen-gate'), null);

  mockEnv.innerWidth = 1240;
  mockEnv.innerHeight = 840;
  winTarget.dispatch('resize');
  await sleep(120);
  assert.equal(tracker.violations.length, 2, 'Thanh Vertical Tabs ~14% trên trình duyệt không bị báo nhầm Split Tab');
  assert.equal(document.getElementById('proctor-fullscreen-gate'), null);

  // 4d-bis. Split trên trình duyệt tỷ lệ 75/25, 50/50 + Cmd- zoom out 50%, và chia trên-dưới + zoom out
  tracker = startProctor(macDesktopEnv);
  await waitFor(() => Proctor.hasPassedInitialGate);
  mockEnv.innerWidth = 1080; // Split trên trình duyệt 75/25 (kể cả khi đang fullscreen)
  mockEnv.innerHeight = 900;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => tracker.violations.length === 1), 'Split trên trình duyệt tỷ lệ 75/25 phải bị bắt vi phạm');
  assert.equal(Proctor.isDesktopWindowSplit().widthPct, 75);
  document.getElementById('proctor-warning-modal')?.querySelector('#btn-ack-proctor-warning')?.click();
  assert.ok(await waitFor(() => Boolean(document.getElementById('proctor-fullscreen-gate'))), 'Phải khóa cổng khi đang Split 75/25');

  mockEnv.innerWidth = 1440;
  mockEnv.innerHeight = 900;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => !document.getElementById('proctor-fullscreen-gate')));

  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.innerWidth = 1440; // Split 50/50 trong trình duyệt + bấm Cmd - (zoom out 50%)
  mockEnv.innerHeight = 1800;
  assert.equal(Proctor.isDesktopWindowSplit().widthPct, 50, 'Tỷ lệ widthPct phải phản ánh đúng 50% bất chấp Cmd -');
  assert.ok(await waitFor(() => tracker.violations.length === 2), 'Split 50/50 trong trình duyệt + Cmd - zoom out vẫn bị bắt');
  document.getElementById('proctor-warning-modal')?.querySelector('#btn-ack-proctor-warning')?.click();
  assert.ok(await waitFor(() => Boolean(document.getElementById('proctor-fullscreen-gate'))));

  mockEnv.innerWidth = 1440;
  mockEnv.innerHeight = 900;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => !document.getElementById('proctor-fullscreen-gate')));

  await waitFor(() => Date.now() - Proctor.lastViolationTime >= Proctor.TIMING.cooldownMs + 15);
  mockEnv.innerWidth = 2880; // Split trên-dưới 50/50 trong trình duyệt + zoom out 50%
  mockEnv.innerHeight = 900;
  assert.ok(await waitFor(() => Proctor.violationCount === 3), 'Split trên-dưới trong trình duyệt + Cmd - vẫn bị bắt');
  assert.equal(Proctor.isDesktopWindowSplit().heightPct, 50);

  // 4e. RequestFullscreen bị từ chối do async startExam -> hiện cổng bắt buộc Toàn màn hình trên macOS
  tracker = startProctor({
    ...macDesktopEnv,
    rejectFullscreen: true
  });
  assert.ok(await waitFor(() => Boolean(document.getElementById('proctor-fullscreen-gate'))), 'Khi requestFullscreen bị từ chối vì async, macOS phải hiện cổng bắt buộc Toàn màn hình');
  mockEnv.rejectFullscreen = false;
  document.getElementById('proctor-fullscreen-gate')?.querySelector('#btn-proctor-enter-fullscreen')?.click();
  assert.ok(await waitFor(() => !document.getElementById('proctor-fullscreen-gate')), 'Bấm nút bật Toàn màn hình thành công phải đóng cổng');

  // 4f. Tablet (iPadOS) không bao giờ hiện cổng khóa toàn màn hình, vẫn bắt iPadOS Split View 2/3 - 1/3
  tracker = startProctor({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 820,
    availHeight: 1180,
    outerWidth: 820,
    outerHeight: 1180,
    innerWidth: 1180,
    innerHeight: 590,
    orientationType: 'landscape-primary'
  });
  await sleep(120);
  assert.equal(document.getElementById('proctor-fullscreen-gate'), null, 'iPadOS tuyệt đối không hiện cổng khóa Toàn màn hình');
  assert.equal(tracker.violations.length, 0);

  // iPadOS Split View 2/3 - 1/3 (780 x 720 trên landscape 1180 x 820) -> bị bắt
  mockEnv.innerWidth = 780;
  mockEnv.innerHeight = 720;
  winTarget.dispatch('resize');
  assert.ok(await waitFor(() => tracker.violations.length === 1), 'iPadOS Split View tỷ lệ 2/3 - 1/3 phải bị bắt vi phạm');

  // iPadOS Safari Page Zoom 150% (786x450 -> kéo xuống còn 393) vẫn 0 vi phạm giả
  tracker = startProctor({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    hasOntouchstart: true,
    coarsePointer: true,
    noHover: true,
    availWidth: 820,
    availHeight: 1180,
    outerWidth: 820,
    outerHeight: 1180,
    innerWidth: 786,
    innerHeight: 450,
    orientationType: 'landscape-primary'
  });
  mockEnv.innerHeight = 393;
  winTarget.dispatch('resize');
  await sleep(60);
  assert.equal(tracker.violations.length, 0, 'iPadOS Safari Page Zoom 150% kéo xuống vẫn 0 vi phạm giả');
  console.log('  ✔ Toàn bộ ca gian lận thật (Split trên trình duyệt mọi tỷ lệ/zoom, iPadOS 2/3-1/3 & Desktop) hoạt động chính xác');

  console.log('\n🎉 proctor.test.js: TOÀN BỘ TEST CASE PASS 100%!');
} finally {
  Proctor.stop();
  Object.assign(Proctor.TIMING, ORIGINAL_TIMING);
}
