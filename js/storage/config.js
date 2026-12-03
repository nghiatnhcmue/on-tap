/**
 * js/storage/config.js — phần `ConfigStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { STORAGE_KEYS, DEFAULT_FIREBASE_API_KEY } from './constants.js?v=20261203_333';
import { FIREBASE_PROJECT_ID, FIREBASE_AUTH_DOMAIN, FIREBASE_DB_URL, cleanFirebaseApiKey, resolveFirebaseApiKey, projectIdFromDbUrl } from '../core/firebase-config.js?v=20261203_333';

export const ConfigStore = {
  // --- CẤU HÌNH XÁC THỰC GOOGLE BẰNG FIREBASE AUTH ---
  getFirebaseAuthConfig() {
    let result = {
      apiKey: '',
      authDomain: '',
      projectId: '',
      databaseURL: ''
    };

    try {
      const data = localStorage.getItem('tinhoc_firebase_auth_config');
      if (data) {
        result = { ...result, ...JSON.parse(data) };
      }
    } catch (e) {}

    const cloudCfg = JSON.parse(localStorage.getItem('tinhoc_cloud_config') || '{}');
    const adminCfg = this.getAdminConfig();
    const dbUrl = (cloudCfg.databaseUrl || '').trim();
    const derivedProjectId = projectIdFromDbUrl(dbUrl);

    if (!result.apiKey) {
      result.apiKey = cloudCfg.apiKey || adminCfg.firebaseApiKey || DEFAULT_FIREBASE_API_KEY;
    }
    if (!result.authDomain) {
      result.authDomain = cloudCfg.authDomain || (derivedProjectId ? `${derivedProjectId}.firebaseapp.com` : FIREBASE_AUTH_DOMAIN);
    }
    if (!result.projectId) {
      result.projectId = cloudCfg.projectId || derivedProjectId || FIREBASE_PROJECT_ID;
    }
    if (!result.databaseURL) {
      result.databaseURL = dbUrl || FIREBASE_DB_URL;
    }

    // Kiểm tra và chuẩn hóa Firebase Web API Key: Bắt đầu bằng 'AIza'
    result.apiKey = resolveFirebaseApiKey(String(result.apiKey || ''));

    return result;
  },

  saveFirebaseAuthConfig(config) {
    try {
      const current = this.getFirebaseAuthConfig();
      const updated = { ...current, ...config };
      if (updated.apiKey) {
        updated.apiKey = cleanFirebaseApiKey(String(updated.apiKey));
      }
      localStorage.setItem('tinhoc_firebase_auth_config', JSON.stringify(updated));

      // Đồng thời cập nhật vào cloud config nếu có apiKey
      if (updated.apiKey) {
        const cloudCfg = JSON.parse(localStorage.getItem('tinhoc_cloud_config') || '{}');
        cloudCfg.apiKey = updated.apiKey;
        if (updated.authDomain) cloudCfg.authDomain = updated.authDomain;
        if (updated.projectId) cloudCfg.projectId = updated.projectId;
        localStorage.setItem('tinhoc_cloud_config', JSON.stringify(cloudCfg));

        // Tự động đẩy cấu hình lên server đám mây để toàn bộ học sinh được thừa hưởng
        const cs = this.cloudSync || (typeof window !== 'undefined' ? window.CloudSync : null);
        if (cs && typeof cs.pushAuthConfigToCloud === 'function') {
          cs.pushAuthConfigToCloud(updated);
        }
      }
      return updated;
    } catch (e) {
      console.error('Error saving firebase auth config:', e);
    }
  },

  // --- CẤU HÌNH ADMIN (KHÔNG lưu mã bí mật phân quyền ở trình duyệt — xác thực qua Worker Secrets) ---
  getAdminConfig() {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ADMIN_CONFIG);
      const cfg = data ? JSON.parse(data) : {};
      const { teacherSecretCode, adminSecretCode, ...rest } = cfg;
      // Tự dọn các mã cũ từng lưu ở localStorage nếu còn sót
      if ('teacherSecretCode' in cfg || 'adminSecretCode' in cfg) {
        try { localStorage.setItem(STORAGE_KEYS.ADMIN_CONFIG, JSON.stringify(rest)); } catch (e) {}
      }
      return {
        ...rest,
        adminEmail: rest.adminEmail || ''
      };
    } catch (e) {
      return { adminEmail: '' };
    }
  },

  saveAdminConfig(config) {
    try {
      const current = this.getAdminConfig();
      const { teacherSecretCode, adminSecretCode, ...safeInput } = config || {};
      const updated = { ...current, ...safeInput };
      delete updated.teacherSecretCode;
      delete updated.adminSecretCode;
      localStorage.setItem(STORAGE_KEYS.ADMIN_CONFIG, JSON.stringify(updated));
      return updated;
    } catch (e) {
      console.error('Error saving admin config', e);
    }
  },
};
