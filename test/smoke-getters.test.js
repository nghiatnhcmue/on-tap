/**
 * test/smoke-getters.test.js — Lưới an toàn sau khi tách module: gọi mọi phương thức get…, is…
 * không tham số của Storage và Auth với localStorage rỗng. Bắt ReferenceError (thiếu import
 * sau khi tách file) — loại lỗi mà `node --check` không phát hiện được.
 * Chạy: node test/smoke-getters.test.js
 */
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), clear: () => store.clear() };
globalThis.sessionStorage = globalThis.localStorage;
const el = () => ({ value: '', innerHTML: '', textContent: '', dataset: {}, style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, addEventListener() {}, querySelectorAll: () => [], appendChild() {}, setAttribute() {} });
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, addEventListener() {}, body: el(), documentElement: el(), readyState: 'complete' };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/', search: '', href: 'https://example.test/' }, addEventListener() {}, dispatchEvent() {} };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });

const { Storage } = await import('../js/storage.js');
const { Auth } = await import('../js/auth.js');

const failures = [];
let called = 0;
for (const [label, obj] of [['Storage', Storage], ['Auth', Auth]]) {
  for (const key of Object.keys(obj)) {
    const fn = obj[key];
    if (typeof fn !== 'function' || fn.length !== 0 || !/^(get|is|has|can)[A-Z]/.test(key)) continue;
    called++;
    try {
      const r = fn.call(obj);
      if (r && typeof r.then === 'function') await r.catch(e => { if (e instanceof ReferenceError) throw e; });
    } catch (e) {
      if (e instanceof ReferenceError || e instanceof TypeError && /is not a function|is not defined/.test(e.message)) {
        failures.push(`${label}.${key}: ${e.message}`);
      }
    }
  }
}
assert.deepEqual(failures, [], 'Có phương thức tham chiếu tên chưa import:\n' + failures.join('\n'));
console.log(`  ✔ Đã gọi ${called} phương thức get*/is* của Storage & Auth — không có ReferenceError`);
console.log('\n🎉 smoke-getters.test.js: PASS');
process.exit(0);
