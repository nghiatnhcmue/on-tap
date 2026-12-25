/**
 * test/helpers/mock-rtdb.js — Firebase Realtime Database REST tối giản trong bộ nhớ cho test Worker:
 * GET/PUT/PATCH/DELETE, ETag + if-match, orderBy="uid"/"roomId" & equalTo; kèm token RS256 thật.
 */
import { webcrypto } from 'node:crypto';

const PROJECT = 'on-tap-nghiaedu-tin-hoc';
const b64u = (buf) => Buffer.from(buf).toString('base64url');

export async function createTokenFactory(kid = 'test-kid') {
  const pair = await webcrypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await webcrypto.subtle.exportKey('jwk', pair.publicKey)), kid };
  const makeToken = async (uid, claims = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const head = b64u(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
    const body = b64u(JSON.stringify({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: uid, email: `${uid}@example.test`, iat: now - 10, exp: now + 3600, ...claims }));
    const sig = await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${b64u(sig)}`;
  };
  return { jwk, makeToken };
}

const clean = (v) => {   // RTDB không lưu null và đối tượng rỗng
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.length ? v.map(clean) : null;
  const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]).filter(([, x]) => x !== null && x !== undefined));
  return Object.keys(out).length ? out : null;
};
const etagOf = (v) => (v === null || v === undefined ? 'null_etag' : 'e' + Buffer.from(JSON.stringify(v)).toString('base64').slice(-24) + JSON.stringify(v).length);

/** db.data là dữ liệu; db.fail(method, path) trả true để giả lập lỗi máy chủ; db.log ghi các lần ghi. */
export function createMockRtdb(data = {}) {
  const db = { data, fail: () => false, log: [] };
  const read = (segs) => segs.reduce((cur, s) => (cur && typeof cur === 'object' ? cur[s] : undefined), db.data) ?? null;
  const write = (segs, val) => {
    let cur = db.data;
    segs.slice(0, -1).forEach(s => { if (!cur[s] || typeof cur[s] !== 'object') cur[s] = {}; cur = cur[s]; });
    if (val === null || val === undefined) delete cur[segs.at(-1)]; else cur[segs.at(-1)] = val;
  };
  db.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (!u.hostname.endsWith('.firebasedatabase.app')) return new Response('not found', { status: 404 });
    const method = (init.method || 'GET').toUpperCase();
    const path = decodeURIComponent(u.pathname).replace(/^\/+/, '').replace(/\.json$/, '');
    const segs = path.split('/').filter(Boolean);
    if (db.fail(method, path)) return new Response('{"error":"unavailable"}', { status: 503 });
    const cur = read(segs);
    if (method === 'GET') {
      const orderBy = u.searchParams.get('orderBy');
      let out = cur;
      if (orderBy) {
        const field = JSON.parse(orderBy), val = JSON.parse(u.searchParams.get('equalTo'));
        out = Object.fromEntries(Object.entries(cur || {}).filter(([, v]) => v && v[field] === val));
      }
      return new Response(JSON.stringify(out), { status: 200, headers: { ETag: etagOf(cur) } });
    }
    const ifMatch = new Headers(init.headers).get('if-match');
    if (ifMatch && ifMatch !== etagOf(cur)) return new Response('{"error":"etag"}', { status: 412 });
    const body = init.body ? JSON.parse(init.body) : null;
    db.log.push(`${method} ${path}`);
    write(segs, clean(method === 'DELETE' ? null : method === 'PATCH' ? { ...(cur || {}), ...body } : body));
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return db;
}
