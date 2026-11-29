/**
 * test/auth-security.test.js — Hồi quy bảo mật xác thực & phân quyền (AGENTS.md B1/B2/B3).
 * Chạy: node test/auth-security.test.js
 */
import assert from 'node:assert/strict';

const storageMap = new Map();
global.localStorage = {
  getItem: (k) => storageMap.get(k) ?? null,
  setItem: (k, v) => storageMap.set(k, String(v)),
  removeItem: (k) => storageMap.delete(k)
};
const noopEl = () => ({
  value: '', innerHTML: '', textContent: '', dataset: {}, style: { setProperty() {}, removeProperty() {} },
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  addEventListener() {}, focus() {}, querySelectorAll: () => []
});
global.document = {
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: noopEl,
  addEventListener() {},
  body: noopEl(),
  documentElement: { classList: { add() {}, remove() {}, contains() { return false; } } }
};
global.window = { location: { origin: 'https://example.test', pathname: '/' }, dispatchEvent() {}, addEventListener() {} };
global.CustomEvent = class { constructor(name, opts) { this.type = name; this.detail = opts?.detail; } };

// Mock Firebase Auth cho kiểm thử Email/Password thật
const fbUsers = new Map([
  ['hs1@gmail.com', { uid: 'fb_hs1', email: 'hs1@gmail.com', password: 'matkhau-rieng', displayName: 'HS 1' }]
]);
let currentFbUser = null;
const mockAuthInstance = {
  get currentUser() { return currentFbUser; },
  onAuthStateChanged() {},
  getRedirectResult: async () => null,
  async signInWithEmailAndPassword(email, password) {
    const rec = fbUsers.get(String(email).toLowerCase());
    if (!rec) { const err = new Error('not found'); err.code = 'auth/user-not-found'; throw err; }
    if (rec.password !== password) { const err = new Error('wrong pwd'); err.code = 'auth/wrong-password'; throw err; }
    currentFbUser = {
      uid: rec.uid,
      email: rec.email,
      displayName: rec.displayName,
      providerData: [{ providerId: 'password' }],
      getIdToken: async () => 'mock-id-token'
    };
    return { user: currentFbUser };
  },
  async createUserWithEmailAndPassword(email, password) {
    const key = String(email).toLowerCase();
    if (fbUsers.has(key)) { const err = new Error('exists'); err.code = 'auth/email-already-in-use'; throw err; }
    const rec = { uid: 'fb_new_' + fbUsers.size, email: key, password, displayName: '' };
    fbUsers.set(key, rec);
    currentFbUser = {
      uid: rec.uid,
      email: rec.email,
      displayName: '',
      providerData: [{ providerId: 'password' }],
      updateProfile: async ({ displayName }) => { rec.displayName = displayName; currentFbUser.displayName = displayName; },
      getIdToken: async () => 'mock-id-token'
    };
    return { user: currentFbUser };
  },
  async signOut() { currentFbUser = null; }
};
global.firebase = {
  apps: [{}],
  initializeApp() {},
  auth: () => mockAuthInstance
};

global.fetch = async () => ({ ok: false, status: 403, json: async () => ({ message: 'Mã kích hoạt vai trò không chính xác.' }) });

const { Storage } = await import('../js/storage.js');
const { Auth } = await import('../js/auth.js');

// 1. Không còn tài khoản mẫu admin/123456; xóa sạch trường password cũ trong localStorage
assert.equal(Storage.getAccountsList().length, 0, 'không gieo tài khoản mẫu');
storageMap.set('tinhoc_user_accounts', JSON.stringify([
  { uid: 'admin', username: 'admin', email: 'admin.tinhoc@gmail.com', password: '123456', role: 'admin', createdAt: '2026-10-30T00:00:00.000Z' },
  { uid: 'u1', email: 'hs1@gmail.com', password: 'matkhau-rieng', role: 'student', fullName: 'HS 1' },
  { uid: 'u2', email: 'hs2@gmail.com', password: '', role: 'student', fullName: 'HS 2' }
]));
const list = Storage.getAccountsList();
assert.ok(!list.some(a => a.uid === 'admin'), 'tài khoản mẫu cũ bị loại khỏi danh sách');
assert.ok(list.every(a => !('password' in a)), 'mọi trường password plaintext phải bị loại khỏi localStorage');
console.log('  ✔ không còn tài khoản mẫu admin/123456 và đã dọn mật khẩu plaintext khỏi localStorage');

// 2. Không còn đăng nhập bằng mật khẩu localStorage hay mật khẩu vạn năng; phải qua Firebase Auth
for (const pwd of ['123456', 'ADMIN2025', 'GV2025']) {
  const r = await Auth.loginWithCredentialsAsync('hs1@gmail.com', pwd);
  assert.equal(r.success, false, `mật khẩu vạn năng "${pwd}" phải bị từ chối`);
}
assert.equal((await Auth.loginWithCredentialsAsync('admin', '123456')).success, false, 'admin/123456 không đăng nhập được');
assert.equal(Auth.loginWithCredentials('hs1@gmail.com', 'matkhau-rieng').success, false, 'hàm đồng bộ không được xác thực bằng localStorage');
const okLogin = await Auth.loginWithCredentialsAsync('hs1@gmail.com', 'matkhau-rieng');
assert.equal(okLogin.success, true, 'đăng nhập đúng mật khẩu qua Firebase Auth thành công');
assert.equal(okLogin.user.firebaseUid, 'fb_hs1', 'có phiên Firebase UID thật');
assert.ok(!('password' in okLogin.user), 'session người dùng không lưu mật khẩu');
console.log('  ✔ đăng nhập Email/Mật khẩu đi qua Firebase Auth thật, từ chối mật khẩu vạn năng');

// 3. Không đăng nhập được bằng Họ và tên (có dấu cách)
{
  const byName = await Auth.loginWithCredentialsAsync('HS 1', 'matkhau-rieng');
  assert.equal(byName.success, false, 'họ tên không phải định danh đăng nhập');
  assert.equal(byName.code, 'NOT_FOUND');
  console.log('  ✔ không đăng nhập được bằng Họ và tên');
}

// 4. Không còn đăng nhập nhanh không mật khẩu / đăng nhập demo
assert.equal(typeof Auth.loginWithSavedAccount, 'undefined');
assert.equal(typeof Auth.loginWithGoogleDemo, 'undefined');
assert.equal(typeof Auth.switchRoleDemo, 'undefined');
assert.equal(Auth.getSavedAccountIdentity('fb_hs1'), 'hs1@gmail.com', 'chỉ điền sẵn định danh');
assert.equal(Auth.getSavedAccountIdentity('u2'), 'hs2@gmail.com', 'điền sẵn định danh theo uid cũ');
console.log('  ✔ không còn vào nhanh không cần mật khẩu');

// 5. Mã kích hoạt vai trò: không còn lưu/kiểm tra ở localStorage; phải gọi Worker API
storageMap.set('tinhoc_admin_config', JSON.stringify({ teacherSecretCode: 'HACK_GV', adminSecretCode: 'HACK_ADMIN' }));
const cfg = Storage.getAdminConfig();
assert.equal(cfg.adminSecretCode, undefined, 'không giữ adminSecretCode ở trình duyệt');
assert.equal(cfg.teacherSecretCode, undefined, 'không giữ teacherSecretCode ở trình duyệt');
assert.equal((await Auth.activateRoleWithCode('')).success, false, 'mã rỗng không được thành admin');
assert.equal((await Auth.upgradeRoleWithCode('HACK_ADMIN')).success, false, 'mã cấy trong localStorage không thể nâng quyền');
assert.equal(Auth.currentUser.role, 'student', 'vai trò vẫn là student khi máy chủ từ chối');
const reg = await Auth.registerUser({ fullName: 'X', email: 'x@gmail.com', password: 'abcdef', role: 'admin', secretCode: 'ADMIN2025', school: 'S', className: '10A1', grade: '10' });
assert.equal(reg.user.role, 'student', 'không tự nâng quyền admin khi máy chủ từ chối mã');
assert.equal(reg.roleActivationFailed, true);
assert.ok(!('password' in reg.user), 'đăng ký không lưu mật khẩu trong localStorage');
console.log('  ✔ mã kích hoạt vai trò chỉ xác thực ở máy chủ, không thể tự nâng quyền qua localStorage');

console.log('\n🎉 auth-security.test.js: tất cả test PASS');
process.exit(0);
