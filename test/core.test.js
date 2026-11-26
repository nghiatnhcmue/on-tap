/**
 * test/core.test.js — Kiểm thử các helper dùng chung trong js/core/* và js/api.js
 * Chạy: node test/core.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  clear: () => store.clear()
};

const { FIREBASE_DB_URL, cleanFirebaseApiKey, isFirebaseApiKey, resolveFirebaseApiKey, FIREBASE_API_KEY, projectIdFromDbUrl } =
  await import('../js/core/firebase-config.js');
const { getDbBaseUrl, isValidDbBaseUrl, dbRestUrl, firebaseKey, CLOUD_CONFIG_KEY } = await import('../js/core/db.js');
const { isRtdbUrl, isWorkerApiUrl } = await import('../js/api.js');

// --- getDbBaseUrl: một resolver duy nhất ---
assert.equal(getDbBaseUrl(), FIREBASE_DB_URL, 'không có cấu hình -> DB mặc định');
localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ databaseUrl: 'https://other-proj-default-rtdb.europe-west1.firebasedatabase.app/' }));
assert.equal(getDbBaseUrl(), 'https://other-proj-default-rtdb.europe-west1.firebasedatabase.app', 'chấp nhận DB hợp lệ, bỏ "/" cuối');
localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ databaseUrl: 'https://on-tap-tinhoc-default-rtdb.firebaseio.com' }));
assert.equal(getDbBaseUrl(), FIREBASE_DB_URL, 'loại DB cũ firebaseio.com');
localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ databaseUrl: 'https://evil.example.com/x.firebasedatabase.app' }));
assert.equal(getDbBaseUrl(), FIREBASE_DB_URL, 'không cho host lạ giả dạng');
localStorage.setItem(CLOUD_CONFIG_KEY, '{hỏng');
assert.equal(getDbBaseUrl(), FIREBASE_DB_URL, 'JSON hỏng -> mặc định');
localStorage.clear();
assert.equal(isValidDbBaseUrl('http://a.firebasedatabase.app'), false, 'bắt buộc https');
console.log('  ✔ getDbBaseUrl / isValidDbBaseUrl');

// --- dbRestUrl ---
assert.equal(dbRestUrl('arena_rooms/123'), `${FIREBASE_DB_URL}/arena_rooms/123.json`);
assert.equal(dbRestUrl('/arena_rooms/123.json'), `${FIREBASE_DB_URL}/arena_rooms/123.json`);
assert.equal(dbRestUrl('x', { base: 'https://b.firebasedatabase.app/' }), 'https://b.firebasedatabase.app/x.json');
console.log('  ✔ dbRestUrl');

// --- firebaseKey ---
assert.equal(firebaseKey('a.b#c$d/e[f]g'), 'a_b_c_d_e_f_g');
assert.equal(firebaseKey(''), 'unknown');
assert.equal(firebaseKey(null), 'unknown');
assert.equal(firebaseKey(0), '0');
console.log('  ✔ firebaseKey');

// --- API key ---
const key = 'AIzaSyBOn_vHOZXDhRPpeOhjuZOiECpCRfhXPA0';
assert.equal(cleanFirebaseApiKey(` "${key}", `), key);
assert.equal(isFirebaseApiKey(key), true);
assert.equal(isFirebaseApiKey('abc'), false);
assert.equal(resolveFirebaseApiKey('rác'), FIREBASE_API_KEY);
assert.equal(projectIdFromDbUrl('https://abc-xyz-default-rtdb.asia-southeast1.firebasedatabase.app'), 'abc-xyz');
console.log('  ✔ firebase-config helpers');

// --- authedFetch chỉ đính token cho đúng đích ---
assert.equal(isRtdbUrl(`${FIREBASE_DB_URL}/a.json`), true);
assert.equal(isRtdbUrl('https://evil.com/?q=firebasedatabase.app'), false, 'không rò token qua query giả');
assert.equal(isRtdbUrl('http://x.firebasedatabase.app/a.json'), false);
assert.equal(isWorkerApiUrl('/api/exam/submit'), true);
assert.equal(isWorkerApiUrl('https://third-party.com/api/x'), false, 'không gửi Bearer cho bên thứ ba');
console.log('  ✔ isRtdbUrl / isWorkerApiUrl');

console.log('\n🎉 core.test.js: tất cả test PASS');
