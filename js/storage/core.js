/**
 * js/storage/core.js — phần `CoreStore` của đối tượng Storage (ghép tại js/storage.js).
 * Phương thức dùng `this` = Storage (facade), nên có thể gọi chéo sang domain khác.
 */
import { getCachedJson, setCachedJson, clearJsonCache } from './idb-cache.js?v=20261203_337';

export const CoreStore = {
  cloudSync: null,

  getCloudSync() {
    return this.cloudSync || (typeof window !== 'undefined' ? window.CloudSync : null);
  },

  // --- CLIENT-SIDE INDEXEDDB CACHE CHO JSON ASSETS ---
  getCachedJson(key, expectedVersion) {
    return getCachedJson(key, expectedVersion);
  },

  setCachedJson(key, version, data) {
    return setCachedJson(key, version, data);
  },

  clearJsonCache(key) {
    return clearJsonCache(key);
  },
};
