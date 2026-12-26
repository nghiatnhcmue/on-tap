/**
 * js/core/version-guard.js
 * Bộ giám sát phiên bản & bắt buộc tải lại trang sang bản mới nhất (hỗ trợ Safari iPadOS bfcache).
 */

import { BUILD } from '../version.js?v=20261226_350';
import { escapeHtml } from '../utils.js?v=20261226_350';

export const AUTO_RESUME_KEY = 'tinhoc_auto_resume_exam';
export const RELOAD_META_KEY = 'tinhoc_force_reload_meta';

const BUILD_RE = /^\d{8}_\d+$/;
const POLL_INTERVAL_MS = 45000;
const MIN_CHECK_GAP_MS = 15000;
const RELOAD_LOOP_WINDOW_MS = 20000;

export const VersionGuard = {
  currentBuild: BUILD,
  isReloading: false,
  lastCheckAt: 0,
  _pollTimer: null,
  _pendingCheck: null,

  isHttpRuntime() {
    try {
      return (
        typeof window !== 'undefined' &&
        typeof fetch === 'function' &&
        Boolean(window.location && typeof window.location.protocol === 'string' && window.location.protocol.startsWith('http'))
      );
    } catch {
      return false;
    }
  },

  buildReloadUrl(serverBuild, currentHref) {
    const rawHref = currentHref || (typeof window !== 'undefined' ? window.location.href : 'https://localhost/');
    const url = new URL(rawHref);
    if (serverBuild) url.searchParams.set('_v', serverBuild);
    url.searchParams.set('_t', String(Date.now()));
    return url.toString();
  },

  cleanReloadParamsFromUrl() {
    try {
      if (typeof window === 'undefined' || !window.location?.search || !window.history?.replaceState) return;
      const url = new URL(window.location.href);
      if (!url.searchParams.has('_v') && !url.searchParams.has('_t')) return;
      url.searchParams.delete('_v');
      url.searchParams.delete('_t');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', nextUrl);
    } catch {}
  },

  saveInProgressExamBeforeReload() {
    try {
      if (typeof window !== 'undefined' && window.Exam && window.Exam.examState === 'taking') {
        if (typeof window.Exam.saveCurrentSession === 'function') {
          window.Exam.saveCurrentSession(true);
        }
        window.sessionStorage?.setItem?.(AUTO_RESUME_KEY, '1');
        return true;
      }
    } catch {}
    return false;
  },

  async clearBrowserCaches() {
    const tasks = [];
    try {
      if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
        tasks.push(
          caches.keys()
            .then(names => Promise.all((names || []).map(name => caches.delete(name))))
            .catch(() => {})
        );
      }
    } catch {}
    try {
      if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function') {
        tasks.push(
          navigator.serviceWorker.getRegistrations()
            .then(regs => Promise.all((regs || []).map(reg => reg.unregister())))
            .catch(() => {})
        );
      }
    } catch {}
    if (tasks.length === 0) return;
    await Promise.race([
      Promise.all(tasks),
      new Promise(resolve => setTimeout(resolve, 400))
    ]);
  },

  performReload(serverBuild) {
    if (typeof window === 'undefined' || !window.location) return;
    const targetUrl = this.buildReloadUrl(serverBuild);
    if (typeof window.location.replace === 'function') {
      window.location.replace(targetUrl);
    } else {
      window.location.href = targetUrl;
    }
  },

  showUpdateOverlay({ manual = false, serverBuild = '', isTakingExam = false } = {}) {
    try {
      if (typeof document === 'undefined' || !document.body) return;
      const existing = document.getElementById('version-update-overlay');
      if (existing) existing.remove();

      const overlay = document.createElement('div');
      overlay.id = 'version-update-overlay';
      overlay.className = 'fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4';

      const examNote = isTakingExam
        ? '<p class="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Bài làm của em đã được lưu an toàn và sẽ tự tiếp tục ngay sau khi tải xong.</p>'
        : '';

      const actionHtml = manual
        ? `<button type="button" id="btn-force-reload-now" class="w-full py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg shadow-blue-600/30 transition cursor-pointer">
            Tải Lại Trang Ngay
          </button>`
        : `<div class="flex items-center justify-center gap-2 text-xs font-bold text-blue-600 dark:text-blue-400">
            <span class="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></span>
            <span>Đang cập nhật giao diện mới nhất…</span>
          </div>`;

      overlay.innerHTML = `
        <div class="bg-white dark:bg-slate-800 rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border border-blue-200 dark:border-slate-700 text-center space-y-4">
          <div class="w-16 h-16 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto text-3xl shadow-inner">
            <i class="fa-solid fa-arrows-rotate ${manual ? '' : 'animate-spin'}"></i>
          </div>
          <div class="space-y-2">
            <h3 class="text-lg font-black text-slate-800 dark:text-white">
              ${escapeHtml(manual ? 'Cần Tải Lại Trang Để Dùng Bản Mới' : 'Hệ Thống Vừa Cập Nhật Phiên Bản Mới')}
            </h3>
            <p class="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              ${escapeHtml(manual
                ? 'Trình duyệt đang giữ bản cũ trong bộ nhớ tạm. Em hãy bấm nút bên dưới để làm mới hoàn toàn.'
                : 'Hệ thống đang tự động tải lại trang để đảm bảo máy của em chạy phiên bản mới nhất.'
              )}
            </p>
            ${examNote}
          </div>
          ${actionHtml}
        </div>
      `;

      document.body.appendChild(overlay);

      if (manual) {
        const btn = overlay.querySelector('#btn-force-reload-now');
        if (btn) {
          btn.addEventListener('click', async () => {
            try {
              window.sessionStorage?.removeItem?.(RELOAD_META_KEY);
              window.localStorage?.setItem?.('tinhoc_build_ver', serverBuild || BUILD);
            } catch {}
            await this.clearBrowserCaches();
            this.performReload(serverBuild);
          });
        }
      }
    } catch {}
  },

  async handleOutdatedBuild(serverBuild) {
    const nextBuild = String(serverBuild || '').trim();
    if (!BUILD_RE.test(nextBuild) || nextBuild === BUILD) return false;
    if (this.isReloading) return true;
    // Đang mở Đấu trường 3D: tải lại sẽ mất trận. Lần kiểm tra định kỳ sau khi đóng sẽ tải lại.
    if (typeof document !== 'undefined' && document.getElementById?.('arena3d')) return false;

    const isTakingExam = this.saveInProgressExamBeforeReload();

    // Chống vòng lặp reload vô hạn nếu CDN hoặc trình duyệt trả HTML cũ
    try {
      const rawMeta = window.sessionStorage?.getItem?.(RELOAD_META_KEY);
      if (rawMeta) {
        const meta = JSON.parse(rawMeta);
        if (meta?.build === nextBuild && (Date.now() - Number(meta.at || 0)) < RELOAD_LOOP_WINDOW_MS) {
          this.showUpdateOverlay({ manual: true, serverBuild: nextBuild, isTakingExam });
          return false;
        }
      }
      window.sessionStorage?.setItem?.(RELOAD_META_KEY, JSON.stringify({ build: nextBuild, at: Date.now() }));
    } catch {}

    this.isReloading = true;
    try {
      window.localStorage?.setItem?.('tinhoc_build_ver', nextBuild);
    } catch {}

    this.showUpdateOverlay({ manual: false, serverBuild: nextBuild, isTakingExam });
    await this.clearBrowserCaches();

    if (isTakingExam) {
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    this.performReload(nextBuild);
    return true;
  },

  notifyServerBuild(serverBuild) {
    const nextBuild = String(serverBuild || '').trim();
    if (!this.isHttpRuntime()) return;
    if (BUILD_RE.test(nextBuild) && nextBuild !== BUILD) {
      this.handleOutdatedBuild(nextBuild);
    }
  },

  async checkNow({ force = false, timeoutMs = 4000 } = {}) {
    if (!this.isHttpRuntime()) {
      return { outdated: false, skipped: true };
    }
    if (this.isReloading) {
      return { outdated: true };
    }
    const now = Date.now();
    if (!force && (now - this.lastCheckAt) < MIN_CHECK_GAP_MS) {
      return { outdated: false, throttled: true };
    }
    if (this._pendingCheck) {
      return this._pendingCheck;
    }

    this.lastCheckAt = now;
    this._pendingCheck = (async () => {
      let timer = null;
      try {
        const init = { cache: 'no-store' };
        if (timeoutMs > 0 && typeof AbortController !== 'undefined') {
          const ctrl = new AbortController();
          timer = setTimeout(() => ctrl.abort(), timeoutMs);
          init.signal = ctrl.signal;
        }
        const res = await fetch(`/api/version?t=${Date.now()}`, init);
        const headerBuild = res?.headers?.get?.('X-App-Build') || '';
        const data = await res?.json?.().catch(() => ({}));
        const serverBuild = String(data?.build || headerBuild || '').trim();

        if (BUILD_RE.test(serverBuild) && serverBuild !== BUILD) {
          await this.handleOutdatedBuild(serverBuild);
          return { outdated: true, serverBuild };
        }
        return { outdated: false, serverBuild: serverBuild || BUILD };
      } catch {
        return { outdated: false, offline: true };
      } finally {
        if (timer) clearTimeout(timer);
        this._pendingCheck = null;
      }
    })();

    return this._pendingCheck;
  },

  start() {
    this.stop();
    if (!this.isHttpRuntime()) return;

    this.cleanReloadParamsFromUrl();
    this.checkNow({ force: true });

    this._onPageShow = (e) => {
      if (e?.persisted) {
        this.checkNow({ force: true });
      }
    };
    this._onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        this.checkNow();
      }
    };
    this._onOnline = () => {
      this.checkNow({ force: true });
    };

    window.addEventListener?.('pageshow', this._onPageShow);
    document?.addEventListener?.('visibilitychange', this._onVisibilityChange);
    window.addEventListener?.('online', this._onOnline);

    this._pollTimer = setInterval(() => {
      this.checkNow({ force: true });
    }, POLL_INTERVAL_MS);
    this._pollTimer?.unref?.();
  },

  stop() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    if (typeof window !== 'undefined') {
      if (this._onPageShow) window.removeEventListener?.('pageshow', this._onPageShow);
      if (this._onOnline) window.removeEventListener?.('online', this._onOnline);
    }
    if (typeof document !== 'undefined' && this._onVisibilityChange) {
      document.removeEventListener?.('visibilitychange', this._onVisibilityChange);
    }
  }
};
