/**
 * test/version-guard.test.js
 * Kiểm thử cơ chế bắt buộc reload sang phiên bản mới nhất:
 * - Worker: GET /api/version, GET /api/health, X-App-Build, POST /api/exam/enter trả 426 cho bản cũ
 * - Client: VersionGuard tự reload kèm cache-buster, lưu bài thi đang làm dở + tự khôi phục, chống lặp vô hạn
 */

import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;
const b64u = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const strB64u = s => b64u(Buffer.from(s, 'utf8'));

const idKeyPair = await subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify']
);
const idPublicJwk = { ...(await subtle.exportKey('jwk', idKeyPair.publicKey)), kid: 'vg-kid-1' };

async function makeIdToken({ uid, email }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = strB64u(JSON.stringify({ alg: 'RSASSA-PKCS1-v1_5' === 'RSASSA-PKCS1-v1_5' ? 'RS256' : 'RS256', kid: 'vg-kid-1', typ: 'JWT' }));
  const payload = strB64u(JSON.stringify({
    aud: 'on-tap-nghiaedu-tin-hoc',
    iss: 'https://securetoken.google.com/on-tap-nghiaedu-tin-hoc',
    sub: uid,
    email,
    iat: nowSec - 10,
    exp: nowSec + 3600
  }));
  const sig = await subtle.sign('RSASSA-PKCS1-v1_5', idKeyPair.privateKey, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64u(new Uint8Array(sig))}`;
}

const { BUILD } = await import('../js/version.js');
const { setMockJwks } = await import('../worker/auth.js');
const workerMod = await import('../worker/index.js');
const worker = workerMod.default;
const { clearWorkerCaches } = workerMod;

setMockJwks([idPublicJwk]);
const DB_URL = 'https://on-tap-nghiaedu-tin-hoc-default-rtdb.asia-southeast1.firebasedatabase.app';
const studentToken = await makeIdToken({ uid: 'stu_vg', email: 'hs@gmail.com' });
const adminEnv = {
  FIREBASE_PROJECT_ID: 'on-tap-nghiaedu-tin-hoc',
  FIREBASE_DB_URL: DB_URL,
  FIREBASE_DATABASE_SECRET: 'vg-test-secret'
};

// Mock fetch RTDB cho Worker
const rtdbData = {
  roles: { stu_vg: { role: 'student' } },
  exam_rooms: {
    ROOM1: { id: 'ROOM1', title: 'Đề kiểm tra', grade: '12', type: 'bgd_2025', questionCount: 28, duration: 45, antiCheat: { enabled: true } }
  },
  exam_room_secrets: {
    ROOM1: { password: '', fixedQuestions: [{ id: 'q1', level: '1', question: '1+1=?', options: ['1', '2', '3', '4'], answer: 'B' }] }
  }
};

const origFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input.url;
  if (url.startsWith(DB_URL)) {
    const u = new URL(url);
    const parts = u.pathname.replace(/^\/|\.json$/g, '').split('/').filter(Boolean);
    let cur = rtdbData;
    for (const p of parts) {
      cur = cur && typeof cur === 'object' ? cur[decodeURIComponent(p)] : undefined;
    }
    return new Response(JSON.stringify(cur === undefined ? null : cur), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }
  return origFetch(input);
};

// -----------------------------------------------------------------------------
// 1. WORKER ENDPOINTS (/api/version, /api/health, /api/exam/enter 426)
// -----------------------------------------------------------------------------
clearWorkerCaches();

const verRes = await worker.fetch(new Request('https://example.test/api/version'), adminEnv);
assert.equal(verRes.status, 200);
assert.equal(verRes.headers.get('X-App-Build'), BUILD);
assert.match(verRes.headers.get('Cache-Control') || '', /no-store/);
const verJson = await verRes.json();
assert.equal(verJson.build, BUILD);

const healthRes = await worker.fetch(new Request('https://example.test/api/health'), adminEnv);
assert.equal(healthRes.status, 200);
assert.equal(healthRes.headers.get('X-App-Build'), BUILD);
const healthJson = await healthRes.json();
assert.equal(healthJson.build, BUILD);

// 1a. Trình duyệt mở bản cũ (không gửi clientBuild hoặc gửi clientBuild cũ) -> 426 OUTDATED_CLIENT
const outdatedNoBuild = await worker.fetch(new Request('https://example.test/api/exam/enter', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Origin': 'https://on-tap.nghiaedu.workers.dev',
    'Authorization': `Bearer ${studentToken}`
  },
  body: JSON.stringify({ roomId: 'ROOM1', password: '' })
}), adminEnv);
assert.equal(outdatedNoBuild.status, 426, 'Trình duyệt cũ không gửi clientBuild phải bị chặn 426');
const outdatedNoBuildData = await outdatedNoBuild.json();
assert.equal(outdatedNoBuildData.code, 'OUTDATED_CLIENT');
assert.equal(outdatedNoBuildData.serverBuild, BUILD);

const outdatedOldBuild = await worker.fetch(new Request('https://example.test/api/exam/enter', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Origin': 'https://on-tap.nghiaedu.workers.dev',
    'Authorization': `Bearer ${studentToken}`,
    'X-Client-Build': '20261130_323'
  },
  body: JSON.stringify({ roomId: 'ROOM1', password: '', clientBuild: '20261130_323' })
}), adminEnv);
assert.equal(outdatedOldBuild.status, 426, 'Trình duyệt gửi build cũ phải nhận 426');

// 1b. Trình duyệt gửi đúng BUILD mới nhất -> 200 vào phòng thi bình thường
const validEnter = await worker.fetch(new Request('https://example.test/api/exam/enter', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Origin': 'https://on-tap.nghiaedu.workers.dev',
    'Authorization': `Bearer ${studentToken}`,
    'X-Client-Build': BUILD
  },
  body: JSON.stringify({ roomId: 'ROOM1', password: '', clientBuild: BUILD })
}), adminEnv);
assert.equal(validEnter.status, 200);
const validEnterData = await validEnter.json();
assert.equal(validEnterData.valid, true);
console.log('  ✔ Worker /api/version, /api/health, X-App-Build & chặn 426 cho bản cũ hoạt động chuẩn');

// -----------------------------------------------------------------------------
// 2. CLIENT VERSION GUARD (Reload, Bảo toàn bài thi, Chống lặp, Offline)
// -----------------------------------------------------------------------------
const lsMap = new Map();
const ssMap = new Map();
const elements = new Map();
const deletedCaches = [];
const unregisteredSw = [];
let replacedUrl = null;
let replacedHistoryUrl = null;
let savedSessionCount = 0;

function resetClientMock({ href = 'https://on-tap.nghiaedu.workers.dev/?room=ABC#top', takingExam = false } = {}) {
  replacedUrl = null;
  replacedHistoryUrl = null;
  savedSessionCount = 0;
  elements.clear();

  globalThis.localStorage = {
    getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(k, String(v)),
    removeItem: k => lsMap.delete(k)
  };
  globalThis.sessionStorage = {
    getItem: k => (ssMap.has(k) ? ssMap.get(k) : null),
    setItem: (k, v) => ssMap.set(k, String(v)),
    removeItem: k => ssMap.delete(k)
  };
  globalThis.caches = {
    keys: async () => ['tinhoc-cache-v1'],
    delete: async k => { deletedCaches.push(k); return true; }
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      serviceWorker: {
        getRegistrations: async () => [{ unregister: async () => { unregisteredSw.push(true); return true; } }]
      }
    }
  });
  globalThis.document = {
    hidden: false,
    body: {
      appendChild(el) {
        if (el?.id) elements.set(el.id, el);
      }
    },
    getElementById: id => elements.get(id) || null,
    createElement: tag => ({
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      innerHTML: '',
      querySelector: () => ({ addEventListener() {} }),
      remove() {
        if (this.id) elements.delete(this.id);
      }
    }),
    addEventListener() {},
    removeEventListener() {}
  };

  const u = new URL(href);
  globalThis.window = {
    location: {
      href,
      protocol: u.protocol,
      pathname: u.pathname,
      search: u.search,
      hash: u.hash,
      replace(nextUrl) {
        replacedUrl = nextUrl;
      }
    },
    history: {
      replaceState(_s, _t, nextUrl) {
        replacedHistoryUrl = nextUrl;
      }
    },
    localStorage: globalThis.localStorage,
    sessionStorage: globalThis.sessionStorage,
    Exam: takingExam
      ? {
          examState: 'taking',
          saveCurrentSession(immediate) {
            if (immediate) savedSessionCount++;
          }
        }
      : { examState: 'idle' },
    addEventListener() {},
    removeEventListener() {}
  };
}

const { VersionGuard, AUTO_RESUME_KEY, RELOAD_META_KEY } = await import('../js/core/version-guard.js');

// 2a. Khi server trả BUILD giống nhau -> không reload
resetClientMock();
globalThis.fetch = async () => new Response(JSON.stringify({ build: BUILD }), {
  status: 200,
  headers: { 'Content-Type': 'application/json', 'X-App-Build': BUILD }
});
VersionGuard.isReloading = false;
let res = await VersionGuard.checkNow({ force: true });
assert.equal(res.outdated, false);
assert.equal(replacedUrl, null);

// 2b. Khi mất mạng -> không lỗi, không reload
globalThis.fetch = async () => { throw new Error('offline'); };
res = await VersionGuard.checkNow({ force: true });
assert.equal(res.outdated, false);
assert.equal(res.offline, true);
assert.equal(replacedUrl, null);

// 2c. Khi server có bản mới hơn & học sinh đang làm bài -> lưu bài, đặt AUTO_RESUME_KEY, dọn cache & reload giữ ?room=ABC#top
ssMap.clear();
resetClientMock({ href: 'https://on-tap.nghiaedu.workers.dev/?room=ABC#top', takingExam: true });
const NEXT_BUILD = '20991231_999';
globalThis.fetch = async () => new Response(JSON.stringify({ build: NEXT_BUILD }), {
  status: 200,
  headers: { 'Content-Type': 'application/json', 'X-App-Build': NEXT_BUILD }
});
VersionGuard.isReloading = false;
res = await VersionGuard.checkNow({ force: true });
assert.equal(res.outdated, true);
assert.equal(res.serverBuild, NEXT_BUILD);
assert.equal(savedSessionCount, 1, 'Phải lưu bài thi đồng bộ trước khi reload');
assert.equal(ssMap.get(AUTO_RESUME_KEY), '1', 'Phải đặt cờ tự khôi phục bài thi sau khi reload');
assert.ok(deletedCaches.includes('tinhoc-cache-v1'), 'Phải dọn Cache Storage');
assert.equal(unregisteredSw.length, 1, 'Phải gỡ Service Worker cũ nếu có');
assert.ok(replacedUrl, 'Phải gọi location.replace');
const parsedReload = new URL(replacedUrl);
assert.equal(parsedReload.searchParams.get('room'), 'ABC', 'Phải giữ nguyên query ?room=ABC');
assert.equal(parsedReload.searchParams.get('_v'), NEXT_BUILD, 'Phải gắn _v=<serverBuild>');
assert.equal(parsedReload.hash, '#top', 'Phải giữ nguyên hash');

// 2d. Chống vòng lặp vô hạn: nếu vừa reload cùng serverBuild trong 20s -> không tự reload nữa mà hiện nút thủ công
resetClientMock();
VersionGuard.isReloading = false;
res = await VersionGuard.checkNow({ force: true });
assert.equal(replacedUrl, null, 'Không được tự reload lặp lại trong cửa sổ chống lặp');
const overlay = globalThis.document.getElementById('version-update-overlay');
assert.ok(overlay, 'Phải hiển thị overlay bấm tải lại thủ công');
assert.ok(overlay.innerHTML.includes('btn-force-reload-now'));

// 2e. Dọn _v & _t khỏi thanh địa chỉ sau khi tải lại xong
ssMap.delete(RELOAD_META_KEY);
resetClientMock({ href: `https://on-tap.nghiaedu.workers.dev/?room=ABC&_v=${BUILD}&_t=123456#top` });
VersionGuard.cleanReloadParamsFromUrl();
assert.equal(replacedHistoryUrl, '/?room=ABC#top');

console.log('  ✔ Client VersionGuard tự reload, lưu/khôi phục bài thi, dọn cache & chống lặp đạt chuẩn');
console.log('\n🎉 version-guard.test.js: TOÀN BỘ TEST CASE PASS 100%!');
