/**
 * tinhoc-hub: Cloud Synchronization Engine (js/cloud-sync.js)
 * Chuyển đổi TinHocHub từ Web Tĩnh sang Web Động Đa Nền Tảng (Dynamic Realtime Web App).
 * 
 * Tính năng cốt lõi:
 * 1. Đồng bộ 2 chiều (Bi-directional Sync) giữa LocalStorage và Cloud Database (Firebase / REST API).
 * 2. Đồng bộ Tài khoản học sinh & giáo viên (Accounts): HS đăng ký trên điện thoại -> Hiện ngay trên Admin máy Thầy.
 * 3. Đồng bộ Phòng thi & Giao đề (Exam Rooms): Thầy tạo phòng trên máy Thầy -> Mọi HS trên điện thoại đều vào được.
 * 4. Đồng bộ Điểm số & Lịch sử thi (Exam History): HS nộp bài -> Tự động đổ về Sổ điểm (Gradebook) của Thầy.
 * 5. Cơ chế Local-First an toàn: Mất mạng vẫn làm bài bình thường, khi có mạng tự động đẩy dữ liệu lên đám mây.
 */

import { Storage } from './storage.js?v=20261212_347';
import { alertDialog, confirmDialog } from './ui/dialog.js?v=20261212_347';
import { normalizeVideoBaseUrl } from './core/video-url.js?v=20261212_347';
import { getFirebaseUser, authedFetch } from './api.js?v=20261212_347';
import { showToast } from './ui/toast.js?v=20261212_347';
import { mergeProgress, normalizeProgress } from './core/progress-merge.js?v=20261212_347';
import {
  CLOUD_CONFIG_KEY, getDbBaseUrl, normalizeDbBaseUrl, firebaseKey,
  dbGet, dbPut, dbPatch, dbDelete, dbSoftDelete
} from './core/db.js?v=20261212_347';
import {
  FIREBASE_DB_URL as DEFAULT_FIREBASE_DB_URL,
  FIREBASE_PROJECT_ID as DEFAULT_FIREBASE_PROJECT_ID,
  FIREBASE_AUTH_DOMAIN as DEFAULT_FIREBASE_AUTH_DOMAIN,
  FIREBASE_API_KEY as DEFAULT_FIREBASE_API_KEY,
  cleanFirebaseApiKey, isFirebaseApiKey
} from './core/firebase-config.js?v=20261212_347';

// Giữ các tên export cũ để không vỡ module đang import từ cloud-sync.js
export { DEFAULT_FIREBASE_DB_URL, DEFAULT_FIREBASE_PROJECT_ID, DEFAULT_FIREBASE_AUTH_DOMAIN, DEFAULT_FIREBASE_API_KEY };

export const CloudSync = {
  config: null,
  syncInterval: null,
  isSyncing: false,
  listeners: [],

  // 1. KHỞI TẠO VÀ NẠP CẤU HÌNH
  init() {
    this.loadConfig();
    this.setupAutoSync();
    this.setupVisibilitySync();

    // Đồng bộ tức thì cấu hình xác thực Auth & Khóa S3 Video từ máy chủ ngay khi khởi động
    if (getFirebaseUser()) {
      this.syncAuthConfig();
      this.syncVideoConfig();
    }

    // Đồng bộ toàn bộ dữ liệu từ Cloud NGAY LẬP TỨC để người dùng nhận dữ liệu mới nhất
    this.syncAll(false);
    // Firebase khôi phục phiên đăng nhập bất đồng bộ: đồng bộ ngay khi có phiên (không đợi chu kỳ 20 giây)
    try {
      if (typeof firebase !== 'undefined' && typeof firebase.auth === 'function' && !this._authSyncHooked) {
        this._authSyncHooked = true;
        firebase.auth().onAuthStateChanged(u => { if (u) this.syncAll(false); });
      }
    } catch (e) { /* SDK chưa sẵn sàng: chu kỳ 20 giây vẫn đồng bộ */ }
  },

  getBaseUrl() {
    return getDbBaseUrl();
  },

  loadConfig() {
    try {
      const saved = localStorage.getItem(CLOUD_CONFIG_KEY);
      const parsed = saved ? JSON.parse(saved) : null;
      this.config = {
        enabled: true,
        provider: 'firebase', // 'firebase' | 'custom'
        databaseUrl: DEFAULT_FIREBASE_DB_URL,
        apiKey: DEFAULT_FIREBASE_API_KEY,
        autoSync: true,
        intervalMinutes: 1,
        lastSync: null,
        ...(parsed || {})
      };
      // Luôn chuẩn hóa databaseUrl, apiKey mặc định và ép buộc enabled = true (Cloud Sync mặc định của TinHocHub)
      this.config.databaseUrl = DEFAULT_FIREBASE_DB_URL;
      if (!this.config.apiKey || !this.config.apiKey.startsWith('AIza')) {
        this.config.apiKey = DEFAULT_FIREBASE_API_KEY;
      }
      this.config.enabled = true;
      try {
        localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(this.config));
      } catch (e) {}
    } catch (e) {
      this.config = {
        enabled: true,
        provider: 'firebase',
        databaseUrl: DEFAULT_FIREBASE_DB_URL,
        apiKey: DEFAULT_FIREBASE_API_KEY,
        autoSync: true,
        intervalMinutes: 1,
        lastSync: null
      };
      try {
        localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(this.config));
      } catch (e) {}
    }
    return this.config;
  },

  saveConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
    this.config.databaseUrl = (this.config.databaseUrl || DEFAULT_FIREBASE_DB_URL).trim().replace(/\/+$/, '');
    this.config.enabled = true;
    try {
      localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(this.config));
    } catch (e) {
      console.error('Lỗi lưu cấu hình Cloud:', e);
    }
    this.setupAutoSync();
    this.notifyStatusChange();
    return this.config;
  },

  isConfigured() {
    return true; // Luôn kết nối với cơ sở dữ liệu đám mây chính thức của TinHocHub
  },

  getCleanKey(key) {
    return firebaseKey(key);
  },

  // 2. LẮNG NGHE SỰ KIỆN TRẠNG THÁI
  onStatusChange(fn) {
    if (typeof fn === 'function') {
      this.listeners.push(fn);
    }
  },

  notifyStatusChange() {
    this.listeners.forEach(fn => {
      try { fn(this.getStatus()); } catch (e) { console.error(e); }
    });
  },

  getStatus() {
    return {
      isConfigured: true,
      enabled: true,
      isSyncing: this.isSyncing,
      lastSync: this.config?.lastSync || null,
      databaseUrl: this.getBaseUrl(),
      provider: this.config?.provider || 'firebase'
    };
  },

  // 3. THIẾT LẬP ĐỒNG BỘ NỀN TỰ ĐỘNG
  setupAutoSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    // Tự động đồng bộ nền định kỳ mỗi 20 giây để học sinh & giáo viên luôn nhận dữ liệu mới nhất
    this.syncInterval = setInterval(() => {
      if (!document.hidden) {
        this.syncAll(false);
      }
    }, 20000);
  },

  setupVisibilitySync() {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.isConfigured()) {
        // Học sinh hoặc Thầy vừa quay lại tab -> đồng bộ ngay để nhận điểm/phòng mới
        this.syncAll(false);
      }
    });
  },

  // 4. KIỂM TRA KẾT NỐI MÁY CHỦ (PING TEST)
  async testConnection(urlToCheck = null) {
    const url = normalizeDbBaseUrl(urlToCheck || this.config?.databaseUrl);
    if (!url || !url.startsWith('http')) {
      return { success: false, message: 'URL cơ sở dữ liệu không hợp lệ!' };
    }

    try {
      const testData = {
        timestamp: new Date().toISOString(),
        client: 'TinHocHub-Web'
      };

      const putRes = await dbPut('system_ping', testData, { base: url });

      if (!putRes.ok) {
        return {
          success: false,
          message: `Máy chủ phản hồi mã lỗi HTTP ${putRes.status} (${putRes.statusText}). Vui lòng kiểm tra lại quyền truy cập (Rules) của Firebase.`
        };
      }

      const data = await dbGet('system_ping', { base: url });

      if (data && data.client === 'TinHocHub-Web') {
        return {
          success: true,
          message: 'Kết nối Đám mây thành công 100%! Cơ sở dữ liệu sẵn sàng đồng bộ đa thiết bị.'
        };
      }

      return { success: false, message: 'Phản hồi từ máy chủ không khớp.' };
    } catch (e) {
      return {
        success: false,
        message: `Lỗi kết nối: ${e.message}. Kiểm tra xem URL có đúng định dạng Firebase Realtime Database không.`
      };
    }
  },

  // 5. ĐỒNG BỘ TẤT CẢ DỮ LIỆU (ACCOUNTS, ROOMS, HISTORY)
  async syncAll(showUiNotice = false) {
    if (this.isSyncing) return false;
    // Chưa có phiên Firebase: mọi nhánh đều bị Rules từ chối (401) -> bỏ qua, tránh hàng loạt request lỗi.
    // Đăng nhập xong onAuthStateChanged sẽ gọi đồng bộ lại.
    if (!getFirebaseUser()) return false;

    this.isSyncing = true;
    this.notifyStatusChange();

    try {
      const baseUrl = this.getBaseUrl();

      // 0. Đồng bộ tức thì Cấu hình Xác thực Google & Khóa Lưu Trữ Video S3 ngay đầu tiên
      await this.syncAuthConfig(baseUrl);
      await this.syncVideoConfig(baseUrl);

      // 1. Đồng bộ Tài khoản (Accounts)
      await this.syncAccounts(baseUrl);

      // 2. Đồng bộ Phòng thi (Exam Rooms)
      await this.syncRooms(baseUrl);

      // 3. Đồng bộ Kết quả thi (Exam History)
      await this.syncHistory(baseUrl);

      // 3b. Đồng bộ Tiến trình Học tập Cá nhân theo từng Tài khoản (Practice, Bookmarks, Wrong Qs, Video Progress, Streak)
      await this.syncUserProgress(baseUrl);

      // 4. Đồng bộ Câu hỏi dừng tùy biến & URL Video trực tiếp
      await this.syncCustomVideoQuestions(baseUrl);
      await this.syncCustomVideoUrls(baseUrl);

      // 6. Đồng bộ Ngân hàng Câu hỏi Tùy biến (Custom Questions do GV/Admin tạo & chỉnh sửa)
      await this.syncCustomQuestions(baseUrl);

      // 7. Đồng bộ Cấu trúc Trường - Lớp, Danh mục Môn học & Phân công Giảng dạy Giáo viên
      await this.syncSchoolsData(baseUrl);
      await this.syncSubjects(baseUrl);
      await this.syncTeacherAssignments(baseUrl);

      // 8. Đồng bộ Câu hỏi Đóng góp (Excel/Soạn tay) & Video Bài giảng của Giáo viên
      await this.syncTeacherContributions(baseUrl);
      await this.syncTeacherVideos(baseUrl);

      // 9. Đồng bộ Phòng Đấu trường Game Trí tuệ (Blooket & Wayground Arena)
      await this.syncArenaRooms(baseUrl);

      this.config.lastSync = new Date().toISOString();
      try {
        localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(this.config));
      } catch (e) {}

      // Phát sự kiện toàn cục để toàn bộ giao diện (Sổ điểm, Bảng vinh danh, Phòng thi) tự động cập nhật
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tinhoc-cloud-synced', {
          detail: { timestamp: new Date().toISOString() }
        }));
      }

      if (showUiNotice && window.alert) {
        alertDialog('✅ Đồng bộ dữ liệu Đám mây thành công!\nToàn bộ Tài khoản, Phòng thi, Câu hỏi và Điểm số đã được cập nhật mới nhất.');
      }

      return true;
    } catch (err) {
      console.warn('Lỗi trong quá trình đồng bộ Cloud:', err);
      if (showUiNotice && window.alert) {
        alertDialog('⚠️ Đồng bộ chưa hoàn tất do lỗi kết nối. Dữ liệu vẫn được lưu trên máy và sẽ tự đồng bộ lại khi có mạng.');
      }
      return false;
    } finally {
      this.isSyncing = false;
      this.notifyStatusChange();
    }
  },

  // --- CHI TIẾT ĐỒNG BỘ CẤU HÌNH XÁC THỰC GOOGLE (FIREBASE AUTH API KEY) ---
  async syncAuthConfig(baseUrl = null) {
    if (!getFirebaseUser()) return null; // Rules chỉ cho người đã đăng nhập đọc config/auth
    const url = normalizeDbBaseUrl(baseUrl) || this.getBaseUrl();
    if (!url || !url.startsWith('http')) return;

    try {
      const remoteAuth = await dbGet(`config/auth`, { base: url });
      if (remoteAuth === undefined) return;
      const localAuth = Storage.getFirebaseAuthConfig ? Storage.getFirebaseAuthConfig() : {};

      if (remoteAuth && remoteAuth.apiKey && typeof remoteAuth.apiKey === 'string' && remoteAuth.apiKey.startsWith('AIza')) {
        // Server đã lưu API Key của Admin -> nạp tự động cho máy học sinh / giáo viên
        if (!localAuth.apiKey || localAuth.apiKey !== remoteAuth.apiKey) {
          Storage.saveFirebaseAuthConfig({
            apiKey: remoteAuth.apiKey,
            projectId: remoteAuth.projectId || DEFAULT_FIREBASE_PROJECT_ID,
            authDomain: remoteAuth.authDomain || DEFAULT_FIREBASE_AUTH_DOMAIN,
            databaseURL: remoteAuth.databaseURL || url
          });
          if (window.Auth && typeof window.Auth.initFirebaseAuth === 'function') {
            window.Auth.initFirebaseAuth();
          }
        }
      } else if (localAuth.apiKey && typeof localAuth.apiKey === 'string' && localAuth.apiKey.startsWith('AIza')) {
        // Server chưa có API Key nhưng Admin trên máy tính này đã nhập -> tự động đẩy lên server lưu vĩnh viễn
        await this.pushAuthConfigToCloud(localAuth, url);
      }
    } catch (e) {
      console.warn('Lỗi đồng bộ cấu hình xác thực từ máy chủ:', e);
    }
  },

  async pushAuthConfigToCloud(authConfig, baseUrl = null) {
    // Rules: chỉ admin (đã đăng nhập Firebase) được ghi config/auth
    if (!getFirebaseUser() || !this.isCurrentUserAdmin()) return;
    const url = normalizeDbBaseUrl(baseUrl) || this.getBaseUrl();
    if (!url || !url.startsWith('http') || !authConfig || !authConfig.apiKey) return;
    const cleanKey = cleanFirebaseApiKey(String(authConfig.apiKey));
    if (!isFirebaseApiKey(cleanKey)) return;

    const payload = {
      apiKey: cleanKey,
      projectId: authConfig.projectId || DEFAULT_FIREBASE_PROJECT_ID,
      authDomain: authConfig.authDomain || DEFAULT_FIREBASE_AUTH_DOMAIN,
      databaseURL: authConfig.databaseURL || url,
      updatedAt: new Date().toISOString()
    };

    try {
      const res = await dbPut(`config/auth`, payload, { base: url });
      if (res.ok) {
        console.log('✅ Đã lưu cấu hình Firebase Auth lên máy chủ thành công!');
      }
    } catch (e) {
      console.warn('Lỗi đẩy cấu hình xác thực lên máy chủ:', e);
    }
  },

  async fetchAuthConfigFromServer(baseUrl = null) {
    if (!getFirebaseUser()) return null; // Rules chỉ cho người đã đăng nhập đọc config/auth
    const url = normalizeDbBaseUrl(baseUrl) || this.getBaseUrl();
    if (!url || !url.startsWith('http')) return null;
    try {
      const remote = await dbGet(`config/auth`, { base: url });
      if (remote === undefined) return null;
      if (remote && remote.apiKey && typeof remote.apiKey === 'string' && remote.apiKey.startsWith('AIza')) {
        Storage.saveFirebaseAuthConfig({
          apiKey: remote.apiKey,
          projectId: remote.projectId || DEFAULT_FIREBASE_PROJECT_ID,
          authDomain: remote.authDomain || DEFAULT_FIREBASE_AUTH_DOMAIN,
          databaseURL: remote.databaseURL || url
        });
        if (window.Auth && typeof window.Auth.initFirebaseAuth === 'function') {
          window.Auth.initFirebaseAuth();
        }
        return remote;
      }
    } catch (e) {
      console.warn('fetchAuthConfigFromServer error:', e);
    }
    return null;
  },

  // --- CHI TIẾT ĐỒNG BỘ TÀI KHOẢN ---
  sanitizeAccountForCloud(user) {
    if (!user || typeof user !== 'object') return null;
    const { password, passwordHash, pass, role, ...rest } = user;
    const g = String(rest.grade ?? '12').trim();
    return {
      ...rest,
      fullName: String(rest.fullName || 'Thành viên').trim().slice(0, 150),
      email: String(rest.email || '').trim().toLowerCase().slice(0, 150),
      school: String(rest.school || '').trim().slice(0, 150),
      className: String(rest.className || '').trim().slice(0, 80),
      grade: ['10', '11', '12', 'all'].includes(g) ? g : '12'
    };
  },

  /** Đọc hồ sơ của chính học sinh từ /accounts/<uid Firebase> (Rules cho phép auth.uid === $uid). */
  async syncOwnAccount(firebaseUid = null, baseUrl = null) {
    const fbUser = getFirebaseUser();
    const uid = firebaseUid || fbUser?.uid;
    if (!uid) return null;
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteAcc = await dbGet(`accounts/${this.getCleanKey(uid)}`, { base: url });
      if (!remoteAcc || typeof remoteAcc !== 'object' || remoteAcc.isDeleted) return null;
      const { password, passwordHash, pass, ...cleanRemote } = remoteAcc;
      const mergedRemote = { ...cleanRemote, firebaseUid: cleanRemote.firebaseUid || uid };

      const localList = Storage.getAccountsList();
      const idx = localList.findIndex(a =>
        (a.firebaseUid && a.firebaseUid === uid) ||
        (a.uid && a.uid === uid) ||
        (mergedRemote.email && a.email && a.email.toLowerCase() === mergedRemote.email.toLowerCase())
      );
      if (idx >= 0) {
        localList[idx] = { ...localList[idx], ...mergedRemote };
      } else {
        localList.unshift(mergedRemote);
      }
      localStorage.setItem('tinhoc_user_accounts', JSON.stringify(localList));
      return mergedRemote;
    } catch (e) {
      console.warn('syncOwnAccount error:', e);
      return null;
    }
  },

  async syncAccounts(baseUrl) {
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteDataRaw = await dbGet(`accounts`, { base: url });
      if (remoteDataRaw === undefined) {
        // Học sinh không đọc được toàn bộ /accounts -> chỉ đồng bộ hồ sơ của chính mình
        await this.syncOwnAccount(null, url);
        return;
      }
      const remoteData = remoteDataRaw || {};
      
      const localList = Storage.getAccountsList();
      const localMap = new Map();
      localList.forEach(acc => {
        const key = this.getCleanKey(acc.email || acc.uid);
        localMap.set(key, acc);
      });

      // Hợp nhất từ Cloud vào Local (tuyệt đối không lưu password vào localStorage)
      let updated = false;
      Object.entries(remoteData).forEach(([key, remoteAccRaw]) => {
        if (!remoteAccRaw || typeof remoteAccRaw !== 'object') return;
        const { password, passwordHash, pass, ...remoteAcc } = remoteAccRaw;
        if (Storage.isLegacySeedAccount && Storage.isLegacySeedAccount(remoteAcc)) return;
        const cleanKey = this.getCleanKey(remoteAcc.email || remoteAcc.uid || key);
        if (remoteAcc.isDeleted) {
          if (localMap.has(cleanKey)) { localMap.delete(cleanKey); updated = true; }
          if (localMap.has(key)) { localMap.delete(key); updated = true; }
          return;
        }
        const localAcc = localMap.get(cleanKey) || localMap.get(key);
        if (!localAcc) {
          localMap.set(cleanKey, { ...remoteAcc, firebaseUid: remoteAcc.firebaseUid || key });
          updated = true;
        } else {
          const remoteHasProfile = Boolean((remoteAcc.profileCompleted || remoteAcc.profileUpdatedAt) && remoteAcc.school && remoteAcc.className);
          const localHasProfile = Boolean((localAcc.profileCompleted || localAcc.profileUpdatedAt) && localAcc.school && localAcc.className);
          const remoteTime = new Date(remoteAcc.profileUpdatedAt || remoteAcc.lastActive || 0).getTime();
          const localTime = new Date(localAcc.profileUpdatedAt || localAcc.lastActive || 0).getTime();

          const { password: _lp, passwordHash: _lph, pass: _lpass, ...cleanLocal } = localAcc;
          const mergedAcc = { ...cleanLocal, ...remoteAcc, firebaseUid: remoteAcc.firebaseUid || cleanLocal.firebaseUid || key };

          if ((remoteHasProfile && !localHasProfile) || (remoteHasProfile === localHasProfile && remoteTime > localTime)) {
            localMap.set(cleanKey, mergedAcc);
            updated = true;
          } else if ((localHasProfile && !remoteHasProfile) || (remoteHasProfile === localHasProfile && localTime > remoteTime)) {
            this.pushAccountToCloud(cleanLocal).catch(() => {});
          } else {
            localMap.set(cleanKey, mergedAcc);
            updated = true;
          }
        }
      });

      if (updated) {
        const mergedList = Array.from(localMap.values());
        localStorage.setItem('tinhoc_user_accounts', JSON.stringify(mergedList));
      }

      // Đẩy ngược các tài khoản local đã hoàn tất hồ sơ nhưng chưa có trên Cloud
      for (const [key, localAcc] of localMap.entries()) {
        if (!localAcc || localAcc.isDeleted) continue;
        const fbKey = localAcc.firebaseUid ? this.getCleanKey(localAcc.firebaseUid) : key;
        const canPush = localAcc && (localAcc.role !== 'student' || localAcc.profileCompleted || localAcc.profileUpdatedAt);
        if (!remoteData[fbKey] && !remoteData[key] && canPush) {
          this.pushAccountToCloud(localAcc).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('Sync accounts error', e);
    }
  },

  async pushAccountToCloud(user) {
    if (!user) return;
    const fbUser = getFirebaseUser();
    const userEmail = String(user.email || '').trim().toLowerCase();
    const isSelf = Boolean(fbUser && fbUser.uid && (!userEmail || !fbUser.email || userEmail === fbUser.email));
    // Khóa /accounts/<uid Firebase> để khớp Rules `auth.uid === $uid`
    const targetUid = user.firebaseUid || (isSelf ? fbUser.uid : '') || user.uid || user.email;
    const key = this.getCleanKey(targetUid);
    if (!key) return;
    const url = this.getBaseUrl();
    try {
      const sanitizedUser = this.sanitizeAccountForCloud({ ...user, firebaseUid: user.firebaseUid || (isSelf ? fbUser.uid : '') });
      if (!sanitizedUser) return;
      await dbPut(`accounts/${key}`, sanitizedUser, { base: url });
    } catch (e) {
      console.warn('Lỗi push tài khoản lên cloud:', e);
    }
  },

  async deleteAccountFromCloud(emailOrUid) {
    if (!emailOrUid) return;
    const key = this.getCleanKey(emailOrUid);
    const url = this.getBaseUrl();
    try {
      await dbSoftDelete(`accounts/${key}`, { email: emailOrUid, updatedAt: new Date().toISOString() }, { base: url });
    } catch (e) {
      console.warn('Lỗi xóa tài khoản trên cloud:', e);
    }
  },

  // --- CHI TIẾT ĐỒNG BỘ PHÒNG THI (Tách mật khẩu & đáp án sang /exam_room_secrets) ---
  isCurrentUserAdmin() {
    try {
      const raw = localStorage.getItem('tinhoc_user');
      const u = raw ? JSON.parse(raw) : null;
      return String(u?.role || '').trim().toLowerCase() === 'admin';
    } catch (e) {
      return false;
    }
  },

  isCurrentUserPrivileged() {
    try {
      const raw = localStorage.getItem('tinhoc_user');
      const u = raw ? JSON.parse(raw) : null;
      const role = String(u?.role || '').trim().toLowerCase();
      return role === 'teacher' || role === 'admin';
    } catch (e) {
      return false;
    }
  },

  stripRoomSecretsForClient(room) {
    if (!room || typeof room !== 'object') return room;
    const { password, fixedQuestions, answerKey, ...rest } = room;
    const hasPwd = Boolean(String(password || '').trim() || rest.hasPassword);
    const fixedLen = Array.isArray(fixedQuestions) ? fixedQuestions.length : (Number(rest.fixedQuestionCount) || 0);
    return {
      ...rest,
      hasPassword: hasPwd,
      hasFixedQuestions: Boolean(fixedLen > 0 || rest.hasFixedQuestions),
      fixedQuestionCount: fixedLen
    };
  },

  async syncRooms(baseUrl) {
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteDataRaw = await dbGet(`exam_rooms`, { base: url });
      if (remoteDataRaw === undefined) return;
      const remoteData = remoteDataRaw || {};

      // Chỉ Giáo viên/Admin mới đọc /exam_room_secrets (học sinh không có quyền & không cần gọi tránh 401)
      const isPrivileged = this.isCurrentUserPrivileged();
      let remoteSecrets = {};
      if (isPrivileged) {
        const secRaw = await dbGet(`exam_room_secrets`, { base: url }).catch(() => undefined);
        if (secRaw && typeof secRaw === 'object') remoteSecrets = secRaw;
      }

      const localRooms = Storage.getExamRooms();
      const localMap = new Map();
      localRooms.forEach(r => localMap.set(r.id.toUpperCase(), r));

      let updated = false;
      const legacyToMigrate = [];

      Object.entries(remoteData).forEach(([cleanId, remoteRoomRaw]) => {
        if (!remoteRoomRaw || !remoteRoomRaw.id) return;
        const id = remoteRoomRaw.id.toUpperCase();
        if (remoteRoomRaw.isDeleted) {
          if (localMap.has(id)) {
            localMap.delete(id);
            updated = true;
          }
          return;
        }

        const hasLegacySecretsOnPublic = Boolean(
          String(remoteRoomRaw.password || '').trim() ||
          (Array.isArray(remoteRoomRaw.fixedQuestions) && remoteRoomRaw.fixedQuestions.length > 0) ||
          remoteRoomRaw.answerKey
        );

        let remoteRoom;
        if (isPrivileged) {
          const sec = remoteSecrets[cleanId] || remoteSecrets[this.getCleanKey(id)] || null;
          remoteRoom = {
            ...remoteRoomRaw,
            ...(sec && sec.password !== undefined ? { password: sec.password } : {}),
            ...(sec && Array.isArray(sec.fixedQuestions) ? { fixedQuestions: sec.fixedQuestions } : {})
          };
          if (hasLegacySecretsOnPublic) {
            legacyToMigrate.push(remoteRoom);
          }
        } else {
          remoteRoom = this.stripRoomSecretsForClient(remoteRoomRaw);
        }

        const localRoom = localMap.get(id);
        if (!localRoom) {
          localMap.set(id, { ...remoteRoom, cloudSyncedAt: Date.now() });
          updated = true;
        } else {
          const remoteTime = new Date(remoteRoom.updatedAt || remoteRoom.createdDate || 0).getTime();
          const localTime = new Date(localRoom.updatedAt || localRoom.createdDate || 0).getTime();
          if (remoteTime > localTime) {
            localMap.set(id, { ...localRoom, ...remoteRoom, cloudSyncedAt: Date.now() });
            updated = true;
          } else {
            // Đảm bảo GV nhận password/fixedQuestions từ exam_room_secrets và HS bị gỡ bản cũ nếu còn sót
            const merged = isPrivileged
              ? {
                ...localRoom,
                ...(remoteRoom.password !== undefined ? { password: remoteRoom.password } : {}),
                ...(Array.isArray(remoteRoom.fixedQuestions) ? { fixedQuestions: remoteRoom.fixedQuestions } : {}),
                cloudSyncedAt: localRoom.cloudSyncedAt || Date.now()
              }
              : { ...this.stripRoomSecretsForClient(localRoom), cloudSyncedAt: localRoom.cloudSyncedAt || Date.now() };
            if (!localRoom.cloudSyncedAt || !isPrivileged || merged.password !== localRoom.password || merged.fixedQuestions !== localRoom.fixedQuestions) {
              localMap.set(id, merged);
              updated = true;
            }
          }
        }
      });

      // Phòng có ở máy nhưng KHÔNG còn trên Cloud:
      //  - đã từng đồng bộ (cloudSyncedAt) hoặc không phải phòng của mình -> đã bị xóa ở máy khác: bỏ.
      //  - phòng của mình tạo lúc offline, chưa từng lên Cloud -> đẩy lên.
      const myEmail = this.getCurrentUserEmail();
      const toPush = [];
      for (const [id, localRoom] of Array.from(localMap.entries())) {
        if (remoteData[this.getCleanKey(id)] || localRoom.isDeleted) continue;
        const isMine = Boolean(myEmail) && String(localRoom.createdBy || '').toLowerCase() === myEmail;
        if (isMine && !localRoom.cloudSyncedAt) {
          toPush.push(localRoom);
        } else {
          localMap.delete(id);
          updated = true;
        }
      }

      if (updated) {
        const mergedRooms = Array.from(localMap.values());
        localStorage.setItem('tinhoc_exam_rooms', JSON.stringify(mergedRooms));
      }

      toPush.forEach(room => { this.pushRoomToCloud(room, { notify: false }).catch(() => {}); });
      // Tự động di trú phòng thi bản cũ (đang chứa password/fixedQuestions công khai) sang /exam_room_secrets
      if (legacyToMigrate.length > 0 && await this.isSecureRoomStorageReady()) {
        legacyToMigrate.forEach(room => { this.pushRoomToCloud(room, { notify: false }).catch(() => {}); });
      }
    } catch (e) {
      console.warn('Sync rooms error', e);
    }
  },

  /**
   * Máy chủ đã sẵn sàng giữ bí mật phòng thi chưa? (Worker có khóa quản trị RTDB để đọc
   * /exam_room_secrets khi học sinh vào phòng & chấm bài). Chưa sẵn sàng mà vẫn tách bí mật thì
   * học sinh KHÔNG vào được phòng có mật khẩu / đề chọn đích danh -> giữ cách lưu cũ.
   * Kết quả được nhớ 5 phút.
   */
  async isSecureRoomStorageReady() {
    const now = Date.now();
    if (this._secureRoomReady && this._secureRoomReady.expiresAt > now) return this._secureRoomReady.value;
    let value = false;
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
      const res = await fetch('/api/health', { cache: 'no-store', ...(ctrl ? { signal: ctrl.signal } : {}) });
      if (timer) clearTimeout(timer);
      const data = res && res.ok ? await res.json() : null;
      value = Boolean(data && data.adminRtdbConfigured === true);
    } catch (e) {
      value = false;
    }
    this._secureRoomReady = { value, expiresAt: now + 5 * 60 * 1000 };
    return value;
  },

  /** Cách lưu cũ (trước khi tách bí mật): toàn bộ phòng — kể cả mật khẩu & đề — ở /exam_rooms. */
  async pushRoomLegacy(room, key, url, notify) {
    const { cloudSyncedAt, answerKey, ...payload } = room;
    const res = await dbPut(`exam_rooms/${key}`, payload, { base: url });
    if (res && res.ok) {
      if (typeof Storage.markExamRoomCloudSynced === 'function') Storage.markExamRoomCloudSynced(room.id);
      return true;
    }
    console.warn('Cloud từ chối lưu phòng thi:', res && res.status);
    if (notify && res && (res.status === 401 || res.status === 403)) {
      showToast('Phòng thi mới chỉ lưu trên máy này: tài khoản của thầy/cô chưa được cấp quyền Giáo viên trên hệ thống nên học sinh chưa vào được. Vui lòng gửi "Yêu cầu cấp quyền" cho Quản trị viên.', 'warning', { duration: 9000 });
    }
    return false;
  },

  /**
   * Đẩy phòng thi lên Cloud:
   *  - /exam_room_secrets/<id>: mật khẩu + fixedQuestions (chỉ GV/Admin + Worker Admin đọc được)
   *  - /exam_rooms/<id>: siêu dữ liệu công khai (KHÔNG chứa password, fixedQuestions, answerKey)
   * Khi máy chủ chưa sẵn sàng (Worker chưa có khóa quản trị) hoặc Rules chưa có node
   * exam_room_secrets -> dùng cách lưu cũ để học sinh vẫn vào được phòng.
   * @returns {Promise<boolean>} true khi Cloud đã nhận.
   */
  async pushRoomToCloud(room, { notify = true } = {}) {
    if (!room || !room.id) return false;
    const key = this.getCleanKey(room.id);
    const url = this.getBaseUrl();
    try {
      const { cloudSyncedAt, password, fixedQuestions, answerKey, ...rest } = room;
      const cleanPwd = String(password || '').trim();
      const cleanFixed = Array.isArray(fixedQuestions) && fixedQuestions.length > 0 ? fixedQuestions : null;
      const hadSecretFlags = Boolean(room.hasPassword || room.hasFixedQuestions);

      if ((cleanPwd || cleanFixed) && !(await this.isSecureRoomStorageReady())) {
        return await this.pushRoomLegacy(room, key, url, notify);
      }

      // 1. Lưu phần bí mật vào /exam_room_secrets/<key> trước (hoặc xóa nếu GV vừa bỏ mật khẩu & đề cố định)
      if (cleanPwd || cleanFixed) {
        const secretPayload = {
          id: room.id,
          password: cleanPwd,
          fixedQuestions: cleanFixed,
          updatedAt: room.updatedAt || new Date().toISOString()
        };
        const secRes = await dbPut(`exam_room_secrets/${key}`, secretPayload, { base: url });
        if (!secRes || !secRes.ok) {
          console.warn('Cloud từ chối lưu bí mật phòng thi:', secRes && secRes.status);
          // Rules trên Firebase chưa có node exam_room_secrets (chưa dán Rules mới) -> cách lưu cũ
          if (secRes && (secRes.status === 401 || secRes.status === 403)) {
            return await this.pushRoomLegacy(room, key, url, notify);
          }
          return false;
        }
      } else if (hadSecretFlags) {
        await dbDelete(`exam_room_secrets/${key}`, { base: url }).catch(() => {});
      }

      // 2. Lưu siêu dữ liệu công khai (không có password / fixedQuestions / answerKey) vào /exam_rooms/<key>
      const publicPayload = {
        ...rest,
        hasPassword: Boolean(cleanPwd),
        hasFixedQuestions: Boolean(cleanFixed),
        fixedQuestionCount: cleanFixed ? cleanFixed.length : 0
      };
      const res = await dbPut(`exam_rooms/${key}`, publicPayload, { base: url });
      if (res && res.ok) {
        if (typeof Storage.markExamRoomCloudSynced === 'function') Storage.markExamRoomCloudSynced(room.id);
        return true;
      }
      console.warn('Cloud từ chối lưu phòng thi:', res && res.status);
      if (notify && res && (res.status === 401 || res.status === 403)) {
        showToast('Phòng thi mới chỉ lưu trên máy này: tài khoản của thầy/cô chưa được cấp quyền Giáo viên trên hệ thống nên học sinh chưa vào được. Vui lòng gửi "Yêu cầu cấp quyền" cho Quản trị viên.', 'warning', { duration: 9000 });
      }
      return false;
    } catch (e) {
      console.warn('Lỗi push phòng thi lên cloud:', e);
      return false;
    }
  },

  getCurrentUserEmail() {
    try {
      const raw = localStorage.getItem('tinhoc_user');
      const u = raw ? JSON.parse(raw) : null;
      return String(u?.email || '').trim().toLowerCase();
    } catch (e) {
      return '';
    }
  },

  async deleteRoomFromCloud(roomId) {
    if (!roomId) return;
    const key = this.getCleanKey(roomId);
    const url = this.getBaseUrl();
    try {
      // Đánh dấu isDeleted trên /exam_rooms và xóa sạch bí mật ở /exam_room_secrets
      await dbSoftDelete(`exam_rooms/${key}`, { id: roomId, updatedAt: new Date().toISOString() }, { base: url });
      await dbDelete(`exam_room_secrets/${key}`, { base: url }).catch(() => {});
    } catch (e) {
      console.warn('Lỗi xóa phòng thi trên cloud:', e);
    }
  },

  // Tìm phòng thi trực tiếp từ Cloud (dành cho học sinh làm bài hoặc mở link ?room=XYZ)
  async fetchRoomFromCloud(roomId) {
    if (!roomId) return null;
    const raw = String(roomId).trim().toUpperCase();
    const key = this.getCleanKey(raw);
    const compactKey = raw.replace(/[-_\s#]/g, '');
    const url = this.getBaseUrl();
    const isPrivileged = this.isCurrentUserPrivileged();

    const finalizeFetchedRoom = async (room) => {
      if (isPrivileged) {
        const sec = await dbGet(`exam_room_secrets/${this.getCleanKey(room.id)}`, { base: url }).catch(() => null);
        const merged = sec && typeof sec === 'object'
          ? {
            ...room,
            ...(sec.password !== undefined ? { password: sec.password } : {}),
            ...(Array.isArray(sec.fixedQuestions) ? { fixedQuestions: sec.fixedQuestions } : {})
          }
          : room;
        Storage.saveExamRoom(merged, true);
        return merged;
      }
      const safe = this.stripRoomSecretsForClient(room);
      Storage.saveExamRoom(safe, true);
      return safe;
    };

    const candidates = [key];
    const dashed = key.replace(/[\s_]+/g, '-');
    if (!candidates.includes(dashed)) candidates.push(dashed);
    if (compactKey && !candidates.includes(compactKey)) candidates.push(compactKey);
    if (!key.startsWith('ROOM-') && /^\d+$/.test(compactKey)) candidates.push(`ROOM-${compactKey}`);
    if (key.startsWith('ROOM-')) candidates.push(key.replace(/^ROOM-/, ''));

    for (const cand of candidates) {
      try {
        const room = await dbGet(`exam_rooms/${cand}`, { base: url });
        if (room !== undefined) {
          if (room && room.id && !room.isDeleted) {
            return await finalizeFetchedRoom(room);
          }
        }
      } catch (e) {}
    }

    // Fallback: Tìm trong toàn bộ danh sách exam_rooms trên cloud nếu direct key chưa ra
    try {
      const allDataRaw = await dbGet(`exam_rooms`, { base: url });
      if (allDataRaw !== undefined) {
        const allData = allDataRaw || {};
        for (const [k, r] of Object.entries(allData)) {
          if (!r || r.isDeleted) continue;
          const rId = String(r.id || k).trim().toUpperCase();
          const rPin = String(r.pin || '').trim().toUpperCase();
          const rIdNorm = rId.replace(/[-_\s#]/g, '');
          const rPinNorm = rPin.replace(/[-_\s#]/g, '');
          if (rId === raw || rPin === raw || rIdNorm === compactKey || (compactKey && rPinNorm === compactKey)) {
            return await finalizeFetchedRoom(r);
          }
        }
      }
    } catch (e) {
      console.warn('Fetch room from cloud error:', e);
    }
    return null;
  },

  // --- CHI TIẾT ĐỒNG BỘ KẾT QUẢ THI ---
  normalizeExamResultForCloud(result) {
    const payload = { ...result };
    delete payload.cloudSyncedAt;
    delete payload._batchRecorded;
    const clampNum = (v, min, max, roundInt = false) => {
      const n = Number(v);
      const safe = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
      return roundInt ? Math.round(safe) : safe;
    };
    const clampStr = (v, max) => String(v ?? '').trim().slice(0, max);

    payload.score = clampNum(payload.score, 0, 10);
    if (payload.rawScore !== undefined && payload.rawScore !== null && payload.rawScore !== '') {
      payload.rawScore = clampNum(payload.rawScore, 0, 10);
    } else {
      delete payload.rawScore;
    }
    ['part1Score', 'part2Score', 'part3Score'].forEach(k => {
      if (payload[k] !== undefined && payload[k] !== null && payload[k] !== '') {
        payload[k] = clampNum(payload[k], 0, 10);
      } else {
        delete payload[k];
      }
    });
    if (payload.maxScore !== undefined && payload.maxScore !== null && payload.maxScore !== '') {
      payload.maxScore = clampNum(payload.maxScore, 0, 100);
    } else {
      delete payload.maxScore;
    }
    payload.totalQuestions = clampNum(payload.totalQuestions, 0, 5000, true);
    payload.correctCount = clampNum(payload.correctCount, 0, 5000, true);
    payload.timeSpentSeconds = clampNum(payload.timeSpentSeconds ?? payload.timeSpent, 0, 86400, true);
    payload.violationCount = clampNum(payload.violationCount, 0, 1000, true);
    payload.isDisqualified = Boolean(payload.isDisqualified);
    payload.isProctored = Boolean(payload.isProctored);
    payload.isArenaGame = Boolean(payload.isArenaGame);
    if (payload.autoSubmittedOnTimeout !== undefined) {
      payload.autoSubmittedOnTimeout = Boolean(payload.autoSubmittedOnTimeout);
    }
    delete payload.isDeleted; // Học sinh không được ghi isDeleted; xóa mềm đi qua deleteExamResultFromCloud

    payload.title = clampStr(payload.title || payload.examTitle || 'Đề thi thử Tin học', 300);
    payload.date = clampStr(payload.date || payload.completedAt || payload.submittedAt || new Date().toISOString(), 64);
    const g = String(payload.grade ?? '12').trim();
    payload.grade = ['10', '11', '12', 'all'].includes(g) ? g : '12';
    payload.studentName = clampStr(payload.studentName || 'Thí sinh', 150);
    payload.studentClass = clampStr(payload.studentClass || payload.className || '', 80);
    payload.className = clampStr(payload.className || payload.studentClass || '', 80);
    payload.studentSchool = clampStr(payload.studentSchool || payload.school || '', 150);
    payload.school = clampStr(payload.school || payload.studentSchool || '', 150);
    payload.studentEmail = clampStr(payload.studentEmail || '', 150);
    payload.disqualifiedReason = clampStr(payload.disqualifiedReason || '', 300);
    if (payload.id !== undefined && payload.id !== null) payload.id = clampStr(payload.id, 128);
    if (payload.roomId) payload.roomId = clampStr(payload.roomId, 100); else delete payload.roomId;
    if (payload.roomTitle) payload.roomTitle = clampStr(payload.roomTitle, 300); else delete payload.roomTitle;
    if (payload.examCode) payload.examCode = clampStr(payload.examCode, 32); else delete payload.examCode;
    const dm = String(payload.resultDisplayMode || '').trim();
    if (['both', 'score_only', 'hidden'].includes(dm)) payload.resultDisplayMode = dm; else delete payload.resultDisplayMode;
    const st = String(payload.status || 'completed').trim();
    payload.status = ['completed', 'in_progress', 'valid'].includes(st) ? st : 'completed';
    return payload;
  },

  /** Kéo lịch sử thi của chính học sinh theo truy vấn orderBy="uid"&equalTo="<auth.uid>". */
  async syncOwnHistory(baseUrl = null) {
    const fbUser = getFirebaseUser();
    if (!fbUser || !fbUser.uid) return;
    const url = (baseUrl || this.getBaseUrl()).replace(/\/+$/, '');
    const askedAt = Date.now();
    try {
      const qUrl = `${url}/exam_history.json?orderBy=${encodeURIComponent('"uid"')}&equalTo=${encodeURIComponent(JSON.stringify(fbUser.uid))}`;
      const res = await authedFetch(qUrl, { cache: 'no-cache' });
      if (!res || !res.ok) return;
      const remoteData = (await res.json()) || {};
      if (typeof remoteData !== 'object') return;

      const localHistory = Storage.getExamHistory();
      const localMap = new Map();
      localHistory.forEach(item => {
        localMap.set(this.getResultUniqueKey(item), item);
      });

      let updated = false;
      // Bài phòng thi đã từng lên Cloud mà nay không còn -> giáo viên đã xóa để em làm lại
      const remoteKeys = new Set(Object.values(remoteData).filter(r => r && !r.isDeleted).map(r => this.getResultUniqueKey(r)));
      for (const [key, item] of localMap) {
        const wasOnCloud = item.cloudSyncedAt || item.isSyncedByWorker;
        const isOwn = item.uid ? item.uid === fbUser.uid : String(item.studentEmail || '').toLowerCase() === fbUser.email;
        const settled = askedAt - new Date(item.date || 0).getTime() > 5 * 60_000;   // không đụng bài vừa nộp
        if (item.roomId && wasOnCloud && isOwn && settled && !remoteKeys.has(key)) {
          localMap.delete(key);
          updated = true;
        }
      }
      Object.entries(remoteData).forEach(([, remoteItem]) => {
        if (!remoteItem || remoteItem.isDeleted) return;
        const key = this.getResultUniqueKey(remoteItem);
        const localItem = localMap.get(key);
        if (!localItem) {
          localMap.set(key, { ...remoteItem, cloudSyncedAt: remoteItem.cloudSyncedAt || Date.now() });
          updated = true;
        } else {
          const remoteTime = new Date(remoteItem.updatedAt || 0).getTime();
          const localTime = new Date(localItem.updatedAt || 0).getTime();
          if (remoteTime > localTime || localItem.scoreHiddenByServer) {
            const { scoreHiddenByServer, ...localRest } = localItem;
            localMap.set(key, { ...localRest, ...remoteItem, cloudSyncedAt: Date.now() });
            updated = true;
          } else if (!localItem.cloudSyncedAt) {
            localMap.set(key, { ...localItem, cloudSyncedAt: Date.now() });
            updated = true;
          }
        }
      });

      if (updated) {
        const mergedHistory = Array.from(localMap.values()).sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
        Storage.setExamHistory(mergedHistory);
      }
    } catch (e) {
      console.warn('syncOwnHistory error:', e);
    }
  },

  async syncHistory(baseUrl) {
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteDataRaw = await dbGet(`exam_history`, { base: url });
      if (remoteDataRaw === undefined) {
        // Học sinh không có quyền đọc toàn bộ exam_history -> kéo lịch sử của chính mình & đẩy bù bài chưa lên
        await this.syncOwnHistory(url);
        await this.pushUnsyncedOwnResults();
        return;
      }
      const remoteData = remoteDataRaw || {};

      const localHistory = Storage.getExamHistory();
      const localMap = new Map();
      localHistory.forEach(item => {
        const key = this.getResultUniqueKey(item);
        localMap.set(key, item);
      });

      let updated = false;
      Object.entries(remoteData).forEach(([rKey, remoteItem]) => {
        if (!remoteItem) return;
        const key = this.getResultUniqueKey(remoteItem);
        if (remoteItem.isDeleted) {
          if (localMap.has(key)) {
            localMap.delete(key);
            updated = true;
          }
          if (remoteItem.id) {
            for (const [lKey, lItem] of localMap.entries()) {
              if (lItem.id === remoteItem.id) {
                localMap.delete(lKey);
                updated = true;
              }
            }
          }
          return;
        }
        const localItem = localMap.get(key);
        if (!localItem) {
          localMap.set(key, { ...remoteItem, cloudSyncedAt: remoteItem.cloudSyncedAt || Date.now() });
          updated = true;
        } else {
          // Điểm được sửa trên máy khác (updatedAt mới hơn) -> cập nhật bản ở máy này
          const remoteTime = new Date(remoteItem.updatedAt || 0).getTime();
          const localTime = new Date(localItem.updatedAt || 0).getTime();
          if (remoteTime > localTime || localItem.scoreHiddenByServer) {
            const { scoreHiddenByServer, ...localRest } = localItem;
            localMap.set(key, { ...localRest, ...remoteItem, cloudSyncedAt: Date.now() });
            updated = true;
          } else if (!localItem.cloudSyncedAt) {
            localMap.set(key, { ...localItem, cloudSyncedAt: Date.now() });
            updated = true;
          }
        }
      });

      if (updated) {
        // Sắp xếp theo ngày thi mới nhất
        const mergedHistory = Array.from(localMap.values()).sort((a, b) => {
          return new Date(b.date || 0) - new Date(a.date || 0);
        });
        localStorage.setItem('tinhoc_exam_history', JSON.stringify(mergedHistory));
      }

      // Đẩy ngược CHỈ những kết quả chưa từng lên Cloud (bài làm offline). Kết quả đã từng đồng bộ
      // mà nay không còn trên Cloud là đã bị xóa -> không đẩy lại.
      for (const [key, localItem] of localMap.entries()) {
        if (!localItem || localItem.isDeleted || localItem.cloudSyncedAt) continue;
        const cleanKey = this.getCleanKey(key);
        if (!remoteData[cleanKey]) {
          this.pushExamResultToCloud(localItem).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('Sync history error', e);
    }
  },

  getResultUniqueKey(item) {
    if (!item) return 'res_' + Date.now();
    if (item.id) return item.id;
    // Khóa duy nhất: Email + Phòng + Ngày giờ
    const email = item.studentEmail || item.studentName || 'hs';
    const room = item.roomId || item.title || 'exam';
    const date = item.date || '';
    return `${email}__${room}__${date}`.replace(/[.#$/[\]]/g, '_');
  },

  /**
   * Đẩy một kết quả (thi thử, tự luyện, video tương tác, live) lên /exam_history.
   * Security Rules chỉ cho học sinh ghi khi bản ghi có `uid` = auth.uid của chính mình —
   * trước đây bản ghi không có `uid` nên mọi kết quả tự luyện/video bị từ chối âm thầm,
   * giáo viên và bảng vinh danh không thấy. Trả về true nếu máy chủ chấp nhận.
   */
  async pushExamResultToCloud(result) {
    if (!result) return false;
    if (result.scoreHiddenByServer) return true; // Worker đã ghi bản có điểm thật; bản máy chỉ là chỗ trống
    // Điểm phòng thi của học sinh chỉ do Worker ghi; máy học sinh chỉ được cập nhật hồ sơ trên bài đã có
    if (result.roomId && !result.cloudSyncedAt && !result.isSyncedByWorker && !this.isCurrentUserPrivileged()) return false;
    const key = this.getCleanKey(this.getResultUniqueKey(result));
    const url = this.getBaseUrl();
    const fbUser = getFirebaseUser();
    const payload = this.normalizeExamResultForCloud(result);
    const ownerEmail = String(result.studentEmail || '').toLowerCase();
    // Chỉ gắn uid khi bản ghi thuộc đúng người đang đăng nhập (máy dùng chung có thể chứa bài của người khác)
    if (fbUser && !payload.uid && (!ownerEmail || ownerEmail === fbUser.email)) {
      payload.uid = fbUser.uid;
    }
    try {
      const res = await dbPut(`exam_history/${key}`, payload, { base: url });
      if (!res.ok) {
        console.warn(`Máy chủ từ chối lưu kết quả "${result.title || key}" (HTTP ${res.status}).`);
        return false;
      }
      if (result.id && typeof Storage.markExamResultCloudSynced === 'function') {
        Storage.markExamResultCloudSynced(result.id, payload.uid || null);
      }
      return true;
    } catch (e) {
      console.warn('Lỗi push điểm thi lên cloud:', e);
      return false;
    }
  },

  /** Đẩy bù các kết quả của chính người dùng chưa lên được Cloud (dùng khi không đọc được toàn bộ exam_history). */
  async pushUnsyncedOwnResults(limit = 30) {
    const fbUser = getFirebaseUser();
    if (!fbUser) return 0;
    const pending = Storage.getExamHistory()
      .filter(h => h && !h.cloudSyncedAt && !h.isSyncedByWorker && !h.isDeleted)
      .filter(h => !h.studentEmail || String(h.studentEmail).toLowerCase() === fbUser.email)
      .slice(0, limit);
    let ok = 0;
    for (const item of pending) {
      if (await this.pushExamResultToCloud(item)) ok++;
    }
    return ok;
  },

  async deleteExamResultFromCloud(resultOrId) {
    if (!resultOrId) return;
    const idVal = typeof resultOrId === 'object' ? (resultOrId.id || '') : String(resultOrId);
    const key = this.getCleanKey(typeof resultOrId === 'object' ? this.getResultUniqueKey(resultOrId) : String(resultOrId));
    const url = this.getBaseUrl();
    try {
      await dbSoftDelete(`exam_history/${key}`, { id: idVal, updatedAt: new Date().toISOString() }, { base: url });
    } catch (e) {
      console.warn('Lỗi xóa kết quả thi trên cloud:', e);
    }
  },

  // --- ĐỒNG BỘ TIẾN TRÌNH HỌC TẬP CÁ NHÂN THEO TỪNG TÀI KHOẢN (PRACTICE, BOOKMARKS, WRONG QS, VIDEO) ---
  /**
   * Khóa /user_progress/<khóa>: Rules chỉ cho chủ tài khoản ghi/đọc khi <khóa> = auth.uid, nên khóa
   * PHẢI là uid Firebase (trước đây dùng email -> mọi lần đồng bộ bị từ chối âm thầm).
   * Không có phiên Firebase, hoặc user khác người đang đăng nhập (máy dùng chung) -> null (bỏ qua).
   */
  getUserProgressKey(user = null) {
    const fbUser = getFirebaseUser();
    if (!fbUser || !fbUser.uid) return null;
    let cur = user;
    if (!cur) {
      try {
        const raw = localStorage.getItem('tinhoc_user');
        if (raw) cur = JSON.parse(raw);
      } catch (e) {}
    }
    const curEmail = String(cur?.email || '').trim().toLowerCase();
    if (curEmail && fbUser.email && curEmail !== fbUser.email) return null;
    return fbUser.uid;
  },

  async syncUserProgress(baseUrl = null, user = null) {
    const userKey = this.getUserProgressKey(user);
    if (!userKey) return null;
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteSnap = await dbGet(`user_progress/${userKey}`, { base: url });
      if (remoteSnap === undefined) return null;
      const localSnap = Storage.getUserProgressSnapshot();
      const { owner, dirtyAt } = Storage.getProgressSyncState();
      const isOthers = Boolean(owner) && owner !== userKey;   // máy dùng chung: dữ liệu của tài khoản trước

      // Khôi phục tên file .mp4 cho videoProgress
      const remote = remoteSnap ? {
        ...remoteSnap,
        videoProgress: Object.fromEntries(Object.entries(remoteSnap.videoProgress || {})
          .map(([k, val]) => [this.restoreVideoFileName(k) || k, val]))
      } : null;

      let merged;
      if (isOthers) merged = normalizeProgress(remote);
      else if (!remote || dirtyAt) merged = mergeProgress(localSnap, remote);
      else merged = normalizeProgress(remote);
      merged.updatedAt = remoteSnap?.updatedAt || new Date().toISOString();

      // Trong lúc chờ mạng em có thể đã làm thêm câu -> để lượt đồng bộ sau xử lý, không ghi đè
      if (Storage.getProgressSyncState().dirtyAt !== dirtyAt) return localSnap;
      Storage.applyUserProgressSnapshot(merged);
      Storage.setProgressSyncState({ owner: userKey, ...(isOthers ? { dirtyAt: 0 } : {}) });
      if (!isOthers && (dirtyAt || !remote)) await this.pushUserProgressToCloud(user);
      return merged;
    } catch (e) {
      console.warn('Lỗi đồng bộ tiến trình học tập cá nhân:', e);
      return null;
    }
  },

  async pushUserProgressToCloud(user = null) {
    const userKey = this.getUserProgressKey(user);
    if (!userKey || !Storage.getUserProgressSnapshot) return false;
    const url = this.getBaseUrl();
    try {
      const { owner, dirtyAt } = Storage.getProgressSyncState();
      if (owner !== userKey) {   // chưa biết dữ liệu trên máy là của ai: đồng bộ (và gộp) trước rồi mới đẩy
        await this.syncUserProgress(null, user);
        return true;
      }
      const snap = Storage.getUserProgressSnapshot();
      const cleanVidProg = {};
      if (snap.videoProgress && typeof snap.videoProgress === 'object') {
        Object.entries(snap.videoProgress).forEach(([k, val]) => {
          cleanVidProg[this.getCleanKey(k)] = val;
        });
      }
      const payload = {
        ...snap,
        videoProgress: cleanVidProg,
        updatedAt: new Date().toISOString()
      };
      const res = await dbPut(`user_progress/${userKey}`, payload, { base: url });
      if (res.ok && Storage.getProgressSyncState().dirtyAt === dirtyAt) Storage.setProgressSyncState({ dirtyAt: 0 });
      return res.ok;
    } catch (e) {
      console.warn('Lỗi đẩy tiến trình học tập cá nhân lên cloud:', e);
      return false;
    }
  },

  restoreVideoFileName(cleanKey) {
    if (!cleanKey) return '';
    return String(cleanKey).replace(/_(mp4|webm|ogg|mov|mkv)$/i, '.$1');
  },

  // --- ĐỒNG BỘ CẤU HÌNH KHO VIDEO ĐA THIẾT BỊ (chỉ base URL & danh sách đã tải lên; không có khóa bí mật) ---
  async syncVideoConfig(baseUrl) {
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteConfig = (await dbGet(`config/video`, { base: url }).catch(() => undefined)) ?? null;
      const localConfig = Storage.getVideoConfig();

      // Base URL cũ trỏ archive.org (kho trước đây) tự chuyển về kho R2 mặc định '/media/'
      const cleanBaseUrl = normalizeVideoBaseUrl(remoteConfig?.videoBaseUrl || localConfig?.videoBaseUrl);

      const restoredUploadedVideos = { ...(localConfig?.uploadedVideos || {}) };
      if (remoteConfig?.uploadedVideos && typeof remoteConfig.uploadedVideos === 'object') {
        Object.entries(remoteConfig.uploadedVideos).forEach(([k, val]) => {
          const restoredName = this.restoreVideoFileName(k);
          restoredUploadedVideos[k] = val;
          if (restoredName && restoredName !== k) {
            restoredUploadedVideos[restoredName] = val;
          }
        });
      }

      const { archiveIdentifier, archiveAccessKey, archiveSecretKey, ...remoteRest } = remoteConfig || {};
      const merged = Storage.saveVideoConfig({
        ...localConfig,
        ...remoteRest,
        videoBaseUrl: cleanBaseUrl,
        uploadedVideos: restoredUploadedVideos
      }, false);

      if (typeof document !== 'undefined') {
        const elBase = document.getElementById('media-cfg-base-url');
        if (elBase && document.activeElement !== elBase && cleanBaseUrl) {
          elBase.value = cleanBaseUrl;
        }
      }

      return merged;
    } catch (e) {
      console.warn('Lỗi đồng bộ cấu hình video từ Cloud:', e);
      return null;
    }
  },

  async pushVideoConfigToCloud(config) {
    if (!config) return false;
    const url = this.getBaseUrl();
    try {
      // Chỉ đồng bộ base URL phát video; xóa trường của kho Archive.org cũ trên RTDB
      const payload = {
        videoBaseUrl: normalizeVideoBaseUrl(config.videoBaseUrl),
        storage: 'cloudflare-r2',
        archiveIdentifier: null,
        updatedAt: new Date().toISOString()
      };

      const res = await dbPatch(`config/video`, payload, { base: url }).catch(err => {
        console.warn('Lỗi push /config/video.json:', err);
        return null;
      });

      // Đồng bộ danh sách video đã tải lên ở nhánh con độc lập
      if (config.uploadedVideos && Object.keys(config.uploadedVideos).length > 0) {
        const cleanUploaded = {};
        Object.entries(config.uploadedVideos).forEach(([k, val]) => {
          cleanUploaded[this.getCleanKey(k)] = val;
        });
        dbPatch(`config/video/uploadedVideos`, cleanUploaded, { base: url }).catch(() => null);
      }

      return Boolean(res && (res.ok || res.status === 200));
    } catch (e) {
      console.warn('Lỗi pushVideoConfigToCloud:', e);
      return false;
    }
  },

  // --- ĐỒNG BỘ CÂU HỎI DỪNG VIDEO TÙY BIẾN CHO GIÁO VIÊN ---
  async syncCustomVideoQuestions(baseUrl) {
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteData = await dbGet(`custom_video_questions`, { base: url });
      if (remoteData === undefined) return;
      if (!remoteData || typeof remoteData !== 'object') return;

      const localAll = Storage.getAllCustomVideoQuestions();
      let changed = false;

      Object.entries(remoteData).forEach(([grade, videoMap]) => {
        if (!videoMap || typeof videoMap !== 'object') return;
        if (!localAll[grade]) localAll[grade] = {};
        Object.entries(videoMap).forEach(([vKey, questions]) => {
          if (Array.isArray(questions)) {
            const restoredName = this.restoreVideoFileName(vKey);
            localAll[grade][vKey] = questions;
            if (restoredName && restoredName !== vKey) {
              localAll[grade][restoredName] = questions;
            }
            changed = true;
          }
        });
      });

      if (changed) {
        localStorage.setItem('tinhoc_custom_video_questions', JSON.stringify(localAll));
      }
    } catch (e) {
      console.warn('Lỗi đồng bộ câu hỏi video từ cloud:', e);
    }
  },

  async pushCustomVideoQuestionsToCloud(grade, videoFile, questionsList) {
    if (!videoFile) return;
    grade = String(grade || '12');
    const key = this.getCleanKey(videoFile);
    const url = this.getBaseUrl();
    try {
      await dbPut(`custom_video_questions/${grade}/${key}`, questionsList || [], { base: url });
    } catch (e) {
      console.warn('Lỗi push câu hỏi video lên cloud:', e);
    }
  },

  async deleteCustomVideoQuestionsFromCloud(grade, videoFile) {
    if (!videoFile) return;
    grade = String(grade || '12');
    const key = this.getCleanKey(videoFile);
    const url = this.getBaseUrl();
    try {
      await dbDelete(`custom_video_questions/${grade}/${key}`, { base: url });
    } catch (e) {
      console.warn('Lỗi xóa câu hỏi video trên cloud:', e);
    }
  },

  // --- ĐỒNG BỘ URL VIDEO TRỰC TIẾP ---
  async syncCustomVideoUrls(baseUrl) {
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteData = await dbGet(`config/custom_video_urls`, { base: url });
      if (remoteData === undefined) return;
      if (!remoteData || typeof remoteData !== 'object') return;

      const localUrls = Storage.getCustomVideoUrls();
      let changed = false;
      Object.entries(remoteData).forEach(([vKey, u]) => {
        if (u && typeof u === 'string') {
          const restoredName = this.restoreVideoFileName(vKey);
          localUrls[vKey] = u;
          if (restoredName && restoredName !== vKey) {
            localUrls[restoredName] = u;
          }
          changed = true;
        }
      });
      if (changed) {
        Storage.setCustomVideoUrls(localUrls);
      }
    } catch (e) {
      console.warn('Lỗi đồng bộ URL video từ cloud:', e);
    }
  },

  async pushCustomVideoUrlToCloud(videoFile, videoUrl) {
    if (!videoFile) return;
    const key = this.getCleanKey(videoFile);
    const url = this.getBaseUrl();
    try {
      if (videoUrl && videoUrl.trim()) {
        await dbPut(`config/custom_video_urls/${key}`, videoUrl.trim(), { base: url });
      } else {
        await dbDelete(`config/custom_video_urls/${key}`, { base: url });
      }
    } catch (e) {
      console.warn('Lỗi đẩy URL video lên cloud:', e);
    }
  },

  // --- ĐỒNG BỘ CÂU HỎI TÙY BIẾN (CUSTOM, MODIFIED, DELETED QUESTIONS) ---
  async syncCustomQuestions(baseUrl) {
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteData = await dbGet(`custom_questions`, { base: url });
      if (remoteData === undefined) return;
      if (!remoteData) {
        // Nếu trên Cloud chưa có gì mà máy có câu hỏi tự tạo, đẩy lên Cloud
        const customAll = Storage.getCustomQuestions ? Storage.getCustomQuestions() : {};
        const modified = Storage.getModifiedQuestions ? Storage.getModifiedQuestions() : {};
        const deleted = Storage.getDeletedQuestionIds ? Storage.getDeletedQuestionIds() : [];
        const hasLocal = (customAll['10']?.length || customAll['11']?.length || customAll['12']?.length || Object.keys(modified).length || deleted.length);
        if (hasLocal) {
          await this.pushCustomQuestionsToCloud();
        }
        return;
      }

      let changed = false;

      // 1. Đồng bộ câu hỏi tự tạo (custom)
      if (remoteData.custom && typeof remoteData.custom === 'object') {
        const localCustom = Storage.getCustomQuestions ? Storage.getCustomQuestions() : { '10': [], '11': [], '12': [] };
        ['10', '11', '12'].forEach(grade => {
          const remoteList = remoteData.custom[grade] || [];
          if (Array.isArray(remoteList) && remoteList.length > 0) {
            const map = new Map();
            (localCustom[grade] || []).forEach(q => { if (q && q.id) map.set(q.id, q); });
            remoteList.forEach(q => {
              if (q && q.id && !map.has(q.id)) {
                map.set(q.id, q);
                changed = true;
              }
            });
            localCustom[grade] = Array.from(map.values());
          }
        });
        localStorage.setItem('tinhoc_custom_questions', JSON.stringify(localCustom));
      }

      // 2. Đồng bộ câu hỏi gốc được sửa (modified)
      if (remoteData.modified && typeof remoteData.modified === 'object') {
        const localModified = Storage.getModifiedQuestions ? Storage.getModifiedQuestions() : {};
        Object.entries(remoteData.modified).forEach(([id, q]) => {
          if (q && id && !localModified[id]) {
            localModified[id] = q;
            changed = true;
          }
        });
        localStorage.setItem('tinhoc_modified_questions', JSON.stringify(localModified));
      }

      // 3. Đồng bộ câu hỏi gốc bị xóa (deleted)
      if (Array.isArray(remoteData.deleted)) {
        const localDeleted = new Set(Storage.getDeletedQuestionIds ? Storage.getDeletedQuestionIds() : []);
        remoteData.deleted.forEach(id => {
          if (id && !localDeleted.has(id)) {
            localDeleted.add(id);
            changed = true;
          }
        });
        localStorage.setItem('tinhoc_deleted_question_ids', JSON.stringify(Array.from(localDeleted)));
      }

      if (changed) {
        console.log('✅ Đã cập nhật ngân hàng câu hỏi mới nhất từ Cloud');
        if (typeof window !== 'undefined' && window.App) {
          window.App.gradeCache = {};
        }
      }
    } catch (e) {
      console.warn('Lỗi đồng bộ câu hỏi từ cloud:', e);
    }
  },

  async pushCustomQuestionsToCloud() {
    const url = this.getBaseUrl();
    try {
      const payload = {
        custom: Storage.getCustomQuestions ? Storage.getCustomQuestions() : { '10': [], '11': [], '12': [] },
        modified: Storage.getModifiedQuestions ? Storage.getModifiedQuestions() : {},
        deleted: Storage.getDeletedQuestionIds ? Storage.getDeletedQuestionIds() : [],
        updatedAt: new Date().toISOString()
      };
      await dbPut(`custom_questions`, payload, { base: url });
      console.log('✅ Đã đẩy cập nhật ngân hàng câu hỏi lên Cloud thành công!');
    } catch (e) {
      console.warn('Lỗi đẩy câu hỏi lên cloud:', e);
    }
  },

  async pushQuestionsToCloud(grade = null) {
    return await this.pushCustomQuestionsToCloud(grade);
  },

  // 6. ĐẨY TOÀN BỘ DỮ LIỆU LOCAL LÊN ĐÁM MÂY (FORCE PUSH)
  async pushAllLocalToCloud() {
    if (!this.isConfigured()) {
      alertDialog('Vui lòng nhập URL Cơ sở dữ liệu Cloud và Bật kết nối trước!');
      return false;
    }

    const confirmPush = await confirmDialog('Bạn có chắc chắn muốn TẢI TOÀN BỘ dữ liệu từ máy tính này lên Cloud không?\n(Dữ liệu bao gồm: Tất cả Tài khoản, Phòng thi và Lịch sử điểm)');
    if (!confirmPush) return false;

    this.isSyncing = true;
    this.notifyStatusChange();

    try {
      const accounts = Storage.getAccountsList();
      const rooms = Storage.getExamRooms();
      const history = Storage.getExamHistory();

      let accSuccess = 0;
      for (const acc of accounts) {
        await this.pushAccountToCloud(acc);
        accSuccess++;
      }

      let roomSuccess = 0;
      for (const r of rooms) {
        await this.pushRoomToCloud(r);
        roomSuccess++;
      }

      let histSuccess = 0;
      for (const h of history) {
        await this.pushExamResultToCloud(h);
        histSuccess++;
      }

      await this.pushCustomQuestionsToCloud();
      await this.pushVideoConfigToCloud(Storage.getVideoConfig());
      await this.pushSchoolsDataToCloud(Storage.getSchoolsData());
      await this.pushSubjectsToCloud(Storage.getSubjectsList());
      await this.pushTeacherAssignmentsToCloud(Storage.getAllTeacherAssignments());

      alertDialog(`✅ Tải lên Đám mây thành công!\n• ${accSuccess} Tài khoản\n• ${roomSuccess} Phòng thi\n• ${histSuccess} Lượt thi\n• Ngân hàng câu hỏi tùy biến`);
      return true;
    } catch (e) {
      alertDialog(`⚠️ Lỗi tải lên: ${e.message}`);
      return false;
    } finally {
      this.isSyncing = false;
      this.notifyStatusChange();
    }
  },

  // 7. KÉO TOÀN BỘ DỮ LIỆU TỪ ĐÁM MÂY VỀ MÁY (FORCE PULL)
  async pullAllCloudToLocal() {
    if (!this.isConfigured()) {
      alertDialog('Vui lòng cấu hình URL Cloud trước!');
      return false;
    }

    const confirmPull = await confirmDialog('Kéo toàn bộ dữ liệu từ Đám mây về trình duyệt máy này?');
    if (!confirmPull) return false;

    const ok = await this.syncAll(true);
    return ok;
  },

  // --- 8. ĐỒNG BỘ CẤU TRÚC TRƯỜNG - LỚP, MÔN HỌC & PHÂN CÔNG GIÁO VIÊN ---
  async syncSchoolsData(baseUrl = null) {
    const url = normalizeDbBaseUrl(baseUrl) || this.getBaseUrl();
    if (!url || !url.startsWith('http')) return;

    try {
      const remote = await dbGet(`school_structure`, { base: url });
      if (remote === undefined) return;
      if (remote && typeof remote === 'object' && Object.keys(remote).length > 0) {
        const local = Storage.getSchoolsData();
        const merged = { ...local, ...remote };
        localStorage.setItem('tinhoc_schools_data', JSON.stringify(merged));
      } else {
        const local = Storage.getSchoolsData();
        await this.pushSchoolsDataToCloud(local);
      }
    } catch (e) {
      console.warn('Lỗi syncSchoolsData:', e);
    }
  },

  async pushSchoolsDataToCloud(schoolsData = null) {
    const url = this.getBaseUrl();
    if (!url || !url.startsWith('http')) return false;

    try {
      const data = schoolsData || Storage.getSchoolsData();
      await dbPut(`school_structure`, data, { base: url });
      return true;
    } catch (e) {
      console.warn('Lỗi pushSchoolsDataToCloud:', e);
      return false;
    }
  },

  async syncSubjects(baseUrl = null) {
    const url = normalizeDbBaseUrl(baseUrl) || this.getBaseUrl();
    if (!url || !url.startsWith('http')) return;

    try {
      const remote = await dbGet(`subjects_list`, { base: url });
      if (remote === undefined) return;
      if (Array.isArray(remote) && remote.length > 0) {
        localStorage.setItem('tinhoc_subjects_list', JSON.stringify(remote));
      } else {
        const local = Storage.getSubjectsList();
        await this.pushSubjectsToCloud(local);
      }
    } catch (e) {
      console.warn('Lỗi syncSubjects:', e);
    }
  },

  async pushSubjectsToCloud(subjects = null) {
    const url = this.getBaseUrl();
    if (!url || !url.startsWith('http')) return false;

    try {
      const data = subjects || Storage.getSubjectsList();
      await dbPut(`subjects_list`, data, { base: url });
      return true;
    } catch (e) {
      console.warn('Lỗi pushSubjectsToCloud:', e);
      return false;
    }
  },

  async syncTeacherAssignments(baseUrl = null) {
    const url = normalizeDbBaseUrl(baseUrl) || this.getBaseUrl();
    if (!url || !url.startsWith('http')) return;

    try {
      const remote = await dbGet(`teacher_assignments`, { base: url });
      if (remote === undefined) return;
      if (remote && typeof remote === 'object' && Object.keys(remote).length > 0) {
        const local = Storage.getAllTeacherAssignments();
        const merged = { ...local, ...remote };
        localStorage.setItem('tinhoc_teacher_assignments', JSON.stringify(merged));
      } else {
        const local = Storage.getAllTeacherAssignments();
        if (Object.keys(local).length > 0) {
          await this.pushTeacherAssignmentsToCloud(local);
        }
      }
    } catch (e) {
      console.warn('Lỗi syncTeacherAssignments:', e);
    }
  },


  // 12. ĐỒNG BỘ CÂU HỎI ĐÓNG GÓP TỪ GIÁO VIÊN (EXCEL / SOẠN TAY)
  async syncTeacherContributions(baseUrl = null) {
    const url = baseUrl || this.getBaseUrl();
    if (!url || !url.startsWith('http')) return;

    try {
      const cloudData = await dbGet(`teacher_contributions`, { base: url });
      if (cloudData !== undefined) {
        if (cloudData && typeof cloudData === 'object') {
          const cloudList = Array.isArray(cloudData) ? cloudData : Object.values(cloudData);
          const localList = Storage.getAllTeacherContributions();
          const map = new Map();
          localList.forEach(item => { if (item?.id) map.set(item.id, item); });
          cloudList.forEach(item => {
            if (item?.id) {
              const existing = map.get(item.id);
              if (!existing) {
                map.set(item.id, item);
              } else {
                const cTime = new Date(item.updatedAt || item.submittedAt || item.createdAt || 0).getTime();
                const lTime = new Date(existing.updatedAt || existing.submittedAt || existing.createdAt || 0).getTime();
                if (cTime >= lTime) map.set(item.id, item);
              }
            }
          });
          const merged = Array.from(map.values());
          localStorage.setItem('tinhoc_teacher_contributions', JSON.stringify(merged));
        } else {
          const localList = Storage.getAllTeacherContributions();
          if (localList.length > 0) await this.pushTeacherContributionsToCloud();
        }
      }
    } catch (e) {
      console.warn('Lỗi syncTeacherContributions:', e);
    }
  },

  async pushTeacherContributionsToCloud() {
    const url = this.getBaseUrl();
    if (!url || !url.startsWith('http')) return false;

    try {
      const list = Storage.getAllTeacherContributions();
      const obj = {};
      list.forEach(item => {
        if (item?.id) obj[item.id] = item;
      });
      await dbPut(`teacher_contributions`, obj, { base: url });
      return true;
    } catch (e) {
      console.warn('Lỗi pushTeacherContributionsToCloud:', e);
      return false;
    }
  },

  // 13. ĐỒNG BỘ VIDEO BÀI GIẢNG ĐÓNG GÓP TỰ DO TỪ GIÁO VIÊN
  async syncTeacherVideos(baseUrl = null) {
    const url = baseUrl || this.getBaseUrl();
    if (!url || !url.startsWith('http')) return;

    try {
      const cloudData = await dbGet(`teacher_videos`, { base: url });
      if (cloudData !== undefined) {
        if (cloudData && typeof cloudData === 'object') {
          const cloudList = Array.isArray(cloudData) ? cloudData : Object.values(cloudData);
          const localList = Storage.getAllTeacherVideos();
          const map = new Map();
          localList.forEach(item => { if (item?.id) map.set(item.id, item); });
          cloudList.forEach(item => {
            if (item?.id) {
              const existing = map.get(item.id);
              if (!existing) {
                map.set(item.id, item);
              } else {
                const cTime = new Date(item.updatedAt || item.submittedAt || item.createdAt || 0).getTime();
                const lTime = new Date(existing.updatedAt || existing.submittedAt || existing.createdAt || 0).getTime();
                if (cTime >= lTime) map.set(item.id, item);
              }
            }
          });
          const merged = Array.from(map.values());
          localStorage.setItem('tinhoc_teacher_videos', JSON.stringify(merged));
        } else {
          const localList = Storage.getAllTeacherVideos();
          if (localList.length > 0) await this.pushTeacherVideosToCloud();
        }
      }
    } catch (e) {
      console.warn('Lỗi syncTeacherVideos:', e);
    }
  },

  async pushTeacherVideosToCloud() {
    const url = this.getBaseUrl();
    if (!url || !url.startsWith('http')) return false;

    try {
      const list = Storage.getAllTeacherVideos();
      const obj = {};
      list.forEach(item => {
        if (item?.id) obj[item.id] = item;
      });
      await dbPut(`teacher_videos`, obj, { base: url });
      return true;
    } catch (e) {
      console.warn('Lỗi pushTeacherVideosToCloud:', e);
      return false;
    }
  },

  async pushTeacherAssignmentsToCloud(assignments = null) {
    const url = this.getBaseUrl();
    if (!url || !url.startsWith('http')) return false;

    try {
      const data = assignments || Storage.getAllTeacherAssignments();
      await dbPut(`teacher_assignments`, data, { base: url });
      return true;
    } catch (e) {
      console.warn('Lỗi pushTeacherAssignmentsToCloud:', e);
      return false;
    }
  },

  // --- ĐẤU TRƯỜNG ARENA SYNC (BLOOKET & WAYGROUND) ---
  async syncArenaRooms(baseUrl = null) {
    // Chỉ giáo viên/quản trị cần danh sách phòng đã tạo; học sinh vào phòng bằng mã PIN (đọc đúng 1 phòng)
    if (!this.isCurrentUserPrivileged()) return;
    const url = baseUrl || this.getBaseUrl();
    try {
      const remoteDataRaw = await dbGet(`arena_rooms`, { base: url });
      if (remoteDataRaw === undefined) return;
      const remoteData = remoteDataRaw || {};
      const localRooms = Storage.getArenaRooms();
      let updated = false;

      Object.entries(remoteData).forEach(([pin, remoteRoom]) => {
        if (!remoteRoom || !remoteRoom.pin) return;
        const localRoom = localRooms[pin];
        if (!localRoom || (remoteRoom.updatedAt || 0) > (localRoom.updatedAt || 0)) {
          localRooms[pin] = remoteRoom;
          updated = true;
        }
      });

      if (updated) {
        localStorage.setItem(Storage.STORAGE_KEYS?.ARENA_ROOMS || 'tinhoc_arena_rooms', JSON.stringify(localRooms));
      }
    } catch (e) {
      console.warn('CloudSync: Lỗi đồng bộ phòng arena:', e);
    }
  },

  async pushArenaRoomToCloud(room, baseUrl = null) {
    if (!room || !room.pin) return;
    const url = baseUrl || this.getBaseUrl();
    try {
      const res = await dbPut(`arena_rooms/${room.pin}`, room, { base: url });
      if (res && !res.ok) {
        console.warn('Cloud từ chối lưu phòng đấu trường:', res.status);
        if (res.status === 401 || res.status === 403) {
          showToast('Phòng đấu trường mới chỉ lưu trên máy này: tài khoản của thầy/cô chưa được cấp quyền Giáo viên trên hệ thống nên học sinh chưa vào được. Vui lòng gửi "Yêu cầu cấp quyền" cho Quản trị viên.', 'warning', { duration: 9000 });
        }
      }
    } catch (e) {
      console.warn('CloudSync: Lỗi đẩy phòng arena lên cloud:', e);
    }
  },

  async deleteArenaRoomFromCloud(pin, baseUrl = null) {
    if (!pin) return;
    const url = baseUrl || this.getBaseUrl();
    try {
      await dbDelete(`arena_rooms/${pin}`, { base: url });
      await dbDelete(`arena_room_secrets/${pin}`, { base: url });
    } catch (e) {}
  },
};
