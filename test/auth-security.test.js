/**
 * test/auth-security.test.js — Hồi quy các "cửa sau" đăng nhập đã gỡ (AGENTS.md B3).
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
global.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });

const { Storage } = await import('../js/storage.js');
const { Auth } = await import('../js/auth.js');

// 1. Không còn tài khoản mẫu admin/123456 được gieo sẵn
assert.equal(Storage.getAccountsList().length, 0, 'không gieo tài khoản mẫu');
storageMap.set('tinhoc_user_accounts', JSON.stringify([
  { uid: 'admin', username: 'admin', email: 'admin.tinhoc@gmail.com', password: '123456', role: 'admin', createdAt: '2026-10-30T00:00:00.000Z' },
  { uid: 'u1', email: 'hs1@gmail.com', password: 'matkhau-rieng', role: 'student', fullName: 'HS 1' },
  { uid: 'u2', email: 'hs2@gmail.com', password: '', role: 'student', fullName: 'HS 2' }
]));
const list = Storage.getAccountsList();
assert.ok(!list.some(a => a.uid === 'admin'), 'tài khoản mẫu cũ bị loại khỏi danh sách');
console.log('  ✔ không còn tài khoản mẫu admin/123456');

// 2. Mật khẩu vạn năng bị từ chối
for (const pwd of ['123456', 'ADMIN2025', 'GV2025']) {
  const r = Auth.loginWithCredentials('hs1@gmail.com', pwd);
  assert.equal(r.success, false, `mật khẩu vạn năng "${pwd}" phải bị từ chối`);
}
assert.equal(Auth.loginWithCredentials('admin', '123456').success, false, 'admin/123456 không còn đăng nhập được');
assert.equal(Auth.loginWithCredentials('hs1@gmail.com', 'matkhau-rieng').success, true, 'mật khẩu đúng vẫn đăng nhập được');
console.log('  ✔ chỉ chấp nhận mật khẩu riêng của tài khoản');

// 2b. Không đăng nhập bằng Họ và tên (AGENTS.md B3)
{
  const byName = Auth.loginWithCredentials('HS 1', 'matkhau-rieng');
  assert.equal(byName.success, false, 'họ tên không phải định danh đăng nhập');
  assert.equal(byName.code, 'NOT_FOUND');
  console.log('  ✔ không đăng nhập được bằng Họ và tên');
}

// 3. Tài khoản chưa có mật khẩu không nhận "mật khẩu bất kỳ"
const r3 = Auth.loginWithCredentials('hs2@gmail.com', 'bat-ky');
assert.equal(r3.success, false);
assert.equal(r3.code, 'NO_PASSWORD');
console.log('  ✔ tài khoản chưa đặt mật khẩu không bị chiếm quyền');

// 4. Không còn đăng nhập nhanh không mật khẩu / đăng nhập demo
assert.equal(typeof Auth.loginWithSavedAccount, 'undefined');
assert.equal(typeof Auth.loginWithGoogleDemo, 'undefined');
assert.equal(typeof Auth.switchRoleDemo, 'undefined');
assert.equal(Auth.getSavedAccountIdentity('u1'), 'hs1@gmail.com', 'chỉ điền sẵn định danh');
console.log('  ✔ không còn vào nhanh không cần mật khẩu');

// 5. Mã kích hoạt vai trò: không có mã mặc định, mã rỗng không cấp quyền
const cfg = Storage.getAdminConfig();
assert.equal(cfg.adminSecretCode, '');
assert.equal(cfg.teacherSecretCode, '');
assert.equal(Auth.upgradeRoleWithCode('').success, false, 'mã rỗng không được thành admin');
assert.equal(Auth.upgradeRoleWithCode('ADMIN2025').success, false);
const reg = Auth.registerUser({ fullName: 'X', email: 'x@gmail.com', password: 'abcdef', role: 'admin', secretCode: 'ADMIN2025', school: 'S', className: '10A1', grade: '10' });
assert.equal(reg.success, false, 'không tự đăng ký admin bằng mã mặc định');
console.log('  ✔ không có mã kích hoạt mặc định');

console.log('\n🎉 auth-security.test.js: tất cả test PASS');
process.exit(0);
