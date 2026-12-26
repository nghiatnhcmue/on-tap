/**
 * test/arena-join.test.js — Vào phòng Đấu trường bằng đúng các nút trên giao diện (không gọi thẳng hàm bên trong).
 * Trước 26/12/2026 nút tự chặn chính nó: form và joinArenaByPin cùng giữ một khóa chống bấm nhanh.
 * Chạy: node test/arena-join.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/', search: '' }, addEventListener() {}, dispatchEvent() {} };
const els = {};
globalThis.document = { getElementById: id => els[id] || null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, hidden: false };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
const hs = { uid: 'hs', email: 'hs@example.test', getIdToken: async () => 't' };
const authState = { currentUser: hs, onAuthStateChanged: (cb) => { setTimeout(() => cb(authState.currentUser), 0); return () => {}; } };
globalThis.firebase = { auth: () => authState };
const messages = [];
const log = console.log;
console.log = (...a) => (String(a[0]).startsWith('[dialog:') ? messages.push(String(a[0])) : log(...a));   // hộp thoại khi không có trang

const calls = [];
let reply = 503;
globalThis.fetch = async (url, init = {}) => {
  calls.push(`${init.method || 'GET'} ${new URL(url).pathname}`);
  if (reply === 'mất mạng') throw new Error('offline');
  return { ok: reply === 200, status: reply, json: async () => null };
};
console.warn = () => {};

const { Arena } = await import('../js/arena.js');
const button = (attr, value) => ({ getAttribute: a => (a === attr ? value : null) });
const quick = button('data-quick-join-arena-pin', '222222');
const solo = button('data-solo-arena-mode', 'classic');
Arena.container = {
  querySelectorAll: sel => (sel.includes('quick-join') ? [quick] : sel.includes('solo-arena') ? [solo] : [])
};
Arena.loadGradeFn = async (grade) => { calls.push(`câu hỏi khối ${grade}`); return []; };
els['form-join-arena'] = {};
els['arena-input-pin'] = { value: '111 111' };
els['arena-input-name'] = { value: 'An' };
Arena.bindMainEvents();

const settle = () => new Promise(r => setTimeout(r, 20));
const press = async (fn) => { Arena._actionLocks = {}; calls.length = 0; fn(); fn(); await settle(); return [...calls]; };
const submit = () => els['form-join-arena'].onsubmit({ preventDefault() {} });

assert.deepEqual(await press(submit), ['GET /arena_rooms/111111.json'], 'gõ PIN rồi bấm "Vào phòng chờ" phải tìm phòng, bấm hai lần liền chỉ tìm một lần');
console.log('  ✔ nút "Vào phòng chờ"');
assert.deepEqual(await press(() => quick.onclick()), ['GET /arena_rooms/222222.json']);
console.log('  ✔ nút vào nhanh phòng đang mở');
assert.deepEqual(await press(() => solo.onclick()), ['câu hỏi khối 12']);
console.log('  ✔ nút "Chơi thử"');

// Báo đúng lý do: đọc phòng cần đăng nhập, nên chưa đăng nhập hoặc mất mạng không được báo là "không tìm thấy phòng"
const join = async () => { Arena._actionLocks = {}; calls.length = 0; messages.length = 0; await Arena.joinArenaByPin('333333'); return messages.join(' | '); };
reply = 200;
assert.match(await join(), /Không tìm thấy phòng/);
for (reply of [503, 'mất mạng']) assert.match(await join(), /Chưa kết nối được/, String(reply));
reply = 200;
authState.currentUser = null;
let loginOpened = 0;
window.openLoginModal = () => { loginOpened++; };
assert.match(await join(), /đăng nhập/);
assert.deepEqual([calls.length, loginOpened], [0, 1], 'chưa đăng nhập: mở bảng đăng nhập, không hỏi máy chủ');
// Mở bằng link/QR: tài khoản nạp xong sau khi trang đã bắt đầu tìm phòng
authState.onAuthStateChanged = (cb) => { setTimeout(() => { authState.currentUser = hs; cb(hs); }, 120); return () => {}; };
await join();
assert.deepEqual(calls, ['GET /arena_rooms/333333.json'], 'chờ tài khoản nạp xong rồi mới tìm phòng');
assert.equal(loginOpened, 1, 'em đã đăng nhập không bị bắt đăng nhập lại');
console.log('  ✔ báo đúng lý do khi chưa đăng nhập, mất mạng, sai mã; link/QR chờ tài khoản');

console.log('\n🎉 arena-join.test.js: PASS');
process.exit(0);
