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
globalThis.firebase = { auth: () => ({ currentUser: { uid: 'hs', email: 'hs@example.test', getIdToken: async () => 't' } }) };

const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push(`${init.method || 'GET'} ${new URL(url).pathname}`);
  return { ok: false, status: 503, json: async () => null };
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

console.log('\n🎉 arena-join.test.js: PASS');
process.exit(0);
