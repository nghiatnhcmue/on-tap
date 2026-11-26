/**
 * test/helpers/mock-r2.js — Mô phỏng tối thiểu binding R2 (get/head/list/put) cho test Worker.
 * Dữ liệu: Map<key, Uint8Array> trong bộ nhớ, hoặc đọc từ một thư mục trên đĩa.
 * Mô phỏng đúng các phần Worker dùng: get(key, {range: Headers, onlyIf: Headers}).
 */
import { readdirSync, statSync, openSync, readSync, closeSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m) return undefined;
  if (m[1] === '' && m[2] !== '') return { suffix: Number(m[2]) };
  const offset = Number(m[1]);
  if (offset >= size) throw new RangeError('InvalidRange');
  if (m[2] === '') return { offset };
  const end = Math.min(Number(m[2]), size - 1);
  return { offset, length: end - offset + 1 };
}

function makeObject(key, size, etag, readBytes, range) {
  const obj = {
    key,
    size,
    etag,
    httpEtag: `"${etag}"`,
    httpMetadata: { contentType: 'video/mp4' },
    writeHttpMetadata(headers) { headers.set('Content-Type', 'video/mp4'); }
  };
  if (readBytes) {
    let start = 0;
    let end = size;
    if (range) {
      if (typeof range.suffix === 'number') start = Math.max(0, size - range.suffix);
      else {
        start = range.offset;
        end = typeof range.length === 'number' ? start + range.length : size;
      }
      obj.range = range;
    }
    obj.body = new Blob([readBytes(start, end)]).stream();
  }
  return obj;
}

export function createMockBucket({ dir = null, files = {} } = {}) {
  const mem = new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? new TextEncoder().encode(v) : v]));
  const etagOf = (key, size) => createHash('md5').update(`${key}:${size}`).digest('hex');
  const stat = (key) => {
    if (mem.has(key)) return { size: mem.get(key).length, read: (a, b) => mem.get(key).slice(a, b) };
    if (dir) {
      try {
        const p = join(dir, key);
        const st = statSync(p);
        if (!st.isFile()) return null;
        return {
          size: st.size,
          read: (a, b) => {
            const buf = Buffer.alloc(b - a);
            const fd = openSync(p, 'r');
            try { readSync(fd, buf, 0, b - a, a); } finally { closeSync(fd); }
            return buf;
          }
        };
      } catch { return null; }
    }
    return null;
  };
  const calls = [];
  return {
    calls,
    async head(key) {
      calls.push(['head', key]);
      const s = stat(key);
      return s ? makeObject(key, s.size, etagOf(key, s.size), null) : null;
    },
    async get(key, opts = {}) {
      calls.push(['get', key]);
      const s = stat(key);
      if (!s) return null;
      const etag = etagOf(key, s.size);
      const inm = opts.onlyIf?.get?.('If-None-Match');
      if (inm && inm.replace(/"/g, '') === etag) return makeObject(key, s.size, etag, null); // không body
      const range = opts.range?.get ? parseRange(opts.range.get('Range'), s.size) : undefined;
      return makeObject(key, s.size, etag, s.read, range);
    },
    async list({ cursor, limit = 1000 } = {}) {
      const keys = [...mem.keys(), ...(dir ? readdirSync(dir).filter(f => statSync(join(dir, f)).isFile()) : [])].sort();
      const start = cursor ? Number(cursor) : 0;
      const slice = keys.slice(start, start + limit);
      return {
        objects: slice.map(k => ({ key: k, size: stat(k).size })),
        truncated: start + limit < keys.length,
        cursor: String(start + limit)
      };
    },
    async put(key, body) {
      const buf = body ? new Uint8Array(await new Response(body).arrayBuffer()) : new Uint8Array();
      mem.set(key, buf);
      return { key, size: buf.length };
    }
  };
}

export { readFileSync };
