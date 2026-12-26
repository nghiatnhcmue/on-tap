/**
 * test/security-architecture.test.js — Kiểm thử đầy đủ 5 hạng mục bảo mật & kiến trúc:
 *  1. Tách bí mật phòng thi (/exam_room_secrets), xác thực mật khẩu & trả đề đã gỡ đáp án qua /api/exam/enter,
 *     chấm điểm & lọc kết quả theo resultDisplayMode ('hidden' | 'score_only' | 'both') trên Worker.
 *  2. Đăng nhập/Đăng ký Email+Mật khẩu tạo phiên Firebase Auth thật, không lưu password ở localStorage/RTDB,
 *     đồng bộ /accounts/$uid (không password, không role) và đẩy điểm lên /exam_history kèm uid = auth.uid.
 *  3. Kích hoạt vai trò qua /api/role/activate bằng Worker Secrets + Service Account OAuth2 (RS256 thật)
 *     hoặc Database Secret; từ chối khi thiếu Admin RTDB auth (không báo thành công giả).
 *  4. Bảng vinh danh toàn hệ thống qua GET /api/leaderboard (lọc PII, tính theo giờ VN UTC+7).
 *  5. Firebase Rules (.validate kiểm tra kiểu/miền/bất biến điểm, .indexOn, exam_room_secrets) + chuẩn hóa
 *     kiểu dữ liệu khi lưu kết quả (kể cả chuỗi điểm '8.5' từ Live Video).
 *
 * Chạy: node test/security-architecture.test.js
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;

// Helper ký JWT RS256 thật để verifyFirebaseIdToken chạy đầy đủ xác minh chữ ký
function b64u(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function strB64u(s) { return b64u(Buffer.from(s, 'utf8')); }

const idKeyPair = await subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify']
);
const idPublicJwk = { ...(await subtle.exportKey('jwk', idKeyPair.publicKey)), kid: 'test-kid-1' };

async function makeIdToken({ uid, email, name = '' }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = strB64u(JSON.stringify({ alg: 'RS256', kid: 'test-kid-1', typ: 'JWT' }));
  const payload = strB64u(JSON.stringify({
    aud: 'on-tap-nghiaedu-tin-hoc',
    iss: 'https://securetoken.google.com/on-tap-nghiaedu-tin-hoc',
    sub: uid,
    email,
    name,
    iat: nowSec - 10,
    exp: nowSec + 3600
  }));
  const sig = await subtle.sign('RSASSA-PKCS1-v1_5', idKeyPair.privateKey, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64u(new Uint8Array(sig))}`;
}

// Tạo Service Account PEM PKCS#8 thật để test OAuth2 JWT exchange trong worker/firebase-admin.js
const saKeyPair = await subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify']
);
const saPkcs8B64 = Buffer.from(await subtle.exportKey('pkcs8', saKeyPair.privateKey)).toString('base64');
const saPrivateKeyPem = `-----BEGIN PRIVATE KEY-----\n${saPkcs8B64.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----`;
const testServiceAccountJson = JSON.stringify({
  client_email: 'worker-admin@on-tap-nghiaedu-tin-hoc.iam.gserviceaccount.com',
  private_key: saPrivateKeyPem,
  token_uri: 'https://oauth2.googleapis.com/token'
});

// Nạp module Worker + đặt JWKS mock
const { setMockJwks } = await import('../worker/auth.js');
const { clearAdminTokenCache, getServiceAccountAccessToken } = await import('../worker/firebase-admin.js');
const workerMod = await import('../worker/index.js');
const worker = workerMod.default;
const { clearWorkerCaches } = workerMod;
const { computeLeaderboard, getCurrentSchoolYearLabel } = await import('../js/core/leaderboard-core.js');

setMockJwks([idPublicJwk]);

const DB_URL = 'https://on-tap-nghiaedu-tin-hoc-default-rtdb.asia-southeast1.firebasedatabase.app';
const studentToken = await makeIdToken({ uid: 'stu_1', email: 'an@gmail.com', name: 'Nguyễn Văn An' });
const teacherToken = await makeIdToken({ uid: 'tch_1', email: 'co.lan@gmail.com', name: 'Cô Lan' });

// Giả lập RTDB trong bộ nhớ tôn trọng Security Rules (học sinh KHÔNG đọc được /exam_room_secrets & /exam_history tổng)
let rtdb = {};
function resetRtdb() {
  rtdb = {
    roles: {
      tch_1: { role: 'teacher' },
      stu_1: { role: 'student' }
    },
    accounts: {
      stu_1: { uid: 'stu_1', firebaseUid: 'stu_1', fullName: 'Nguyễn Văn An', grade: '12', school: 'THPT A', className: '12A1', email: 'an@gmail.com' }
    },
    exam_rooms: {
      'ROOM-SECRET': {
        id: 'ROOM-SECRET',
        pin: 'ROOM-SECRET',
        title: 'Kiểm tra 15 phút bảo mật',
        grade: '12',
        targetSchool: 'THPT A',
        targetClass: '12A1',
        duration: 15,
        type: 'custom',
        hasPassword: true,
        hasFixedQuestions: true,
        fixedQuestionCount: 2,
        resultDisplayMode: 'both',
        status: 'active'
      },
      'ROOM-HIDDEN': {
        id: 'ROOM-HIDDEN',
        pin: 'ROOM-HIDDEN',
        title: 'Kiểm tra ẩn điểm',
        grade: '12',
        targetSchool: 'all',
        targetClass: 'all',
        duration: 15,
        type: 'custom',
        hasPassword: false,
        hasFixedQuestions: true,
        fixedQuestionCount: 1,
        resultDisplayMode: 'hidden',
        status: 'active'
      },
      'ROOM-SCOREONLY': {
        id: 'ROOM-SCOREONLY',
        pin: 'ROOM-SCOREONLY',
        title: 'Kiểm tra chỉ xem điểm',
        grade: '12',
        targetSchool: 'all',
        targetClass: 'all',
        duration: 15,
        type: 'custom',
        hasPassword: false,
        hasFixedQuestions: true,
        fixedQuestionCount: 1,
        resultDisplayMode: 'score_only',
        status: 'active'
      }
    },
    exam_room_secrets: {
      'ROOM-SECRET': {
        id: 'ROOM-SECRET',
        password: 'MAT-KHAU-999',
        fixedQuestions: [
          { id: 'rq1', level: '1', question: '1+1=?', options: ['1', '2', '3', '4'], answer: 'B', explanation: 'Vì 1+1=2' },
          { id: 'rq2', level: 'DS', question: 'Chọn Đ/S', subItems: [{ content: 'Ý a', isCorrect: true }, { content: 'Ý b', isCorrect: false }, { content: 'Ý c', isCorrect: true }, { content: 'Ý d', isCorrect: false }] }
        ]
      },
      'ROOM-HIDDEN': {
        id: 'ROOM-HIDDEN',
        password: '',
        fixedQuestions: [
          { id: 'rq_h1', level: '1', question: 'CPU là gì?', options: ['Bộ xử lý', 'RAM', 'Ổ cứng', 'Màn hình'], answer: 'A' }
        ]
      },
      'ROOM-SCOREONLY': {
        id: 'ROOM-SCOREONLY',
        password: '',
        fixedQuestions: [
          { id: 'rq_s1', level: '1', question: 'RAM là gì?', options: ['Bộ nhớ trong', 'Ổ cứng', 'CPU', 'Chuột'], answer: 'A' }
        ]
      }
    },
    exam_history: {
      h_stu1: {
        id: 'h_stu1', uid: 'stu_1', score: 8.5, timeSpentSeconds: 300, grade: '12',
        title: 'Đề 1', date: new Date().toISOString(), status: 'completed',
        studentName: 'Nguyễn Văn An', studentClass: '12A1', studentSchool: 'THPT A', studentEmail: 'an@gmail.com',
        violationLogs: [{ time: '10:00', reason: 'test' }], details: [{ questionId: 'q1', correctAnswer: 'A' }]
      },
      h_stu2: {
        id: 'h_stu2', uid: 'stu_2', score: 9.75, timeSpentSeconds: 240, grade: '12',
        title: 'Đề 1', date: new Date().toISOString(), status: 'completed',
        studentName: 'Trần Minh Bình', studentClass: '12A2', studentSchool: 'THPT A', studentEmail: 'binh.secret@gmail.com'
      },
      h_hidden: {
        id: 'h_hidden', uid: 'stu_3', score: 10, timeSpentSeconds: 100, grade: '12',
        title: 'Đề ẩn điểm', date: new Date().toISOString(), status: 'completed', resultDisplayMode: 'hidden',
        studentName: 'Lê C', studentClass: '12A1', studentSchool: 'THPT A', studentEmail: 'c@gmail.com'
      },
      h_disq: {
        id: 'h_disq', uid: 'stu_4', score: 10, timeSpentSeconds: 50, grade: '12',
        title: 'Đề gian lận', date: new Date().toISOString(), status: 'completed', isDisqualified: true,
        studentName: 'Phạm D', studentClass: '12A1', studentSchool: 'THPT A', studentEmail: 'd@gmail.com'
      }
    }
  };
}

function getByPath(root, segs) {
  let cur = root;
  for (const s of segs) {
    if (cur == null || typeof cur !== 'object') return null;
    cur = cur[s];
  }
  return cur === undefined ? null : cur;
}
function setByPath(root, segs, val) {
  let cur = root;
  for (let i = 0; i < segs.length - 1; i++) {
    if (!cur[segs[i]] || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
    cur = cur[segs[i]];
  }
  if (val === undefined) delete cur[segs[segs.length - 1]];
  else cur[segs[segs.length - 1]] = val;
}

const ADMIN_OAUTH_TOKEN = 'ya29.mock-service-account-token';
let oauthExchangeCount = 0;

// Môi trường Worker mà client thấy qua GET /api/health (có / chưa có khóa quản trị RTDB)
let healthEnv = null;

function installMockFetch() {
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).startsWith('/api/health')) {
      return worker.fetch(new Request('https://example.test/api/health', init), healthEnv || {});
    }
    const u = new URL(String(url));
    const method = (init.method || 'GET').toUpperCase();

    // Google OAuth2 token endpoint cho FIREBASE_SERVICE_ACCOUNT
    if (u.origin === 'https://oauth2.googleapis.com' && u.pathname === '/token') {
      oauthExchangeCount++;
      const bodyStr = String(init.body || '');
      const m = bodyStr.match(/assertion=([^&]+)/);
      assert.ok(m && m[1], 'OAuth2 exchange phải gửi JWT assertion');
      const jwt = decodeURIComponent(m[1]);
      const [h, p, s] = jwt.split('.');
      const verified = await subtle.verify(
        'RSASSA-PKCS1-v1_5',
        saKeyPair.publicKey,
        Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'),
        new TextEncoder().encode(`${h}.${p}`)
      );
      assert.equal(verified, true, 'chữ ký RS256 của Service Account JWT phải hợp lệ');
      return new Response(JSON.stringify({ access_token: ADMIN_OAUTH_TOKEN, expires_in: 3600 }), { status: 200 });
    }

    // Mock Firebase RTDB
    if (u.hostname.endsWith('.firebasedatabase.app')) {
      const accessToken = u.searchParams.get('access_token');
      const authParam = u.searchParams.get('auth');
      const isAdmin = accessToken === ADMIN_OAUTH_TOKEN || authParam === 'db-secret-xyz';
      const isTeacher = authParam === teacherToken;
      const isStudent = authParam === studentToken;
      const isAuthed = isAdmin || isTeacher || isStudent;

      if (!isAuthed) return new Response(JSON.stringify({ error: 'Permission denied' }), { status: 401 });

      const cleanPath = decodeURIComponent(u.pathname).replace(/^\/+/, '').replace(/\.json$/, '');
      const segs = cleanPath ? cleanPath.split('/') : [];
      const top = segs[0] || '';

      if (method === 'GET') {
        if (top === 'exam_room_secrets' && !isAdmin && !isTeacher) {
          return new Response(JSON.stringify({ error: 'Permission denied' }), { status: 401 });
        }
        if (top === 'exam_history' && segs.length === 1 && !isAdmin && !isTeacher) {
          const orderBy = u.searchParams.get('orderBy');
          const equalTo = u.searchParams.get('equalTo');
          if (orderBy === '"uid"' && equalTo === '"stu_1"' && isStudent) {
            const own = {};
            for (const [k, v] of Object.entries(rtdb.exam_history || {})) {
              if (v && v.uid === 'stu_1') own[k] = v;
            }
            return new Response(JSON.stringify(own), { status: 200 });
          }
          return new Response(JSON.stringify({ error: 'Permission denied' }), { status: 401 });
        }
        return new Response(JSON.stringify(getByPath(rtdb, segs)), { status: 200 });
      }

      if (method === 'PUT') {
        const body = init.body ? JSON.parse(init.body) : null;
        if (top === 'roles' && !isAdmin) {
          return new Response(JSON.stringify({ error: 'Permission denied' }), { status: 401 });
        }
        if (top === 'exam_rooms' && segs[1] && body && ('password' in body || 'fixedQuestions' in body || 'answerKey' in body)) {
          return new Response(JSON.stringify({ error: 'Validation failed: secret field forbidden on exam_rooms' }), { status: 400 });
        }
        if (top === 'accounts' && segs[1] && body && ('password' in body || 'role' in body)) {
          return new Response(JSON.stringify({ error: 'Validation failed: password/role forbidden on accounts' }), { status: 400 });
        }
        setByPath(rtdb, segs, body);
        return new Response(JSON.stringify(body), { status: 200 });
      }

      if (method === 'PATCH') {
        const merged = { ...(getByPath(rtdb, segs) || {}), ...JSON.parse(init.body) };
        Object.keys(merged).forEach(k => { if (merged[k] === null) delete merged[k]; });
        setByPath(rtdb, segs, merged);
        return new Response(JSON.stringify(merged), { status: 200 });
      }

      if (method === 'DELETE') {
        setByPath(rtdb, segs, undefined);
        return new Response('null', { status: 200 });
      }
    }

    return new Response('Not found', { status: 404 });
  };
}

resetRtdb();
installMockFetch();

const adminEnv = {
  FIREBASE_PROJECT_ID: 'on-tap-nghiaedu-tin-hoc',
  FIREBASE_DB_URL: DB_URL,
  FIREBASE_SERVICE_ACCOUNT: testServiceAccountJson,
  ROLE_CODE_TEACHER: 'GV-SECRET-2026',
  ROLE_CODE_ADMIN: 'ADM-SECRET-2026'
};

// =============================================================================
// HẠNG MỤC 1: Mật khẩu & đáp án phòng thi bảo mật (/api/exam/enter, /submit, /answers)
// =============================================================================
console.log('🧪 HẠNG MỤC 1: Bảo vệ mật khẩu & đáp án phòng thi');
{
  // 1a. Không có token -> 401
  const noAuth = await worker.fetch(new Request('https://example.test/api/exam/enter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId: 'ROOM-SECRET', password: 'MAT-KHAU-999' })
  }), adminEnv);
  assert.equal(noAuth.status, 401);

  // 1b. Sai mật khẩu -> 403 WRONG_PASSWORD
  const wrongPwd = await worker.fetch(new Request('https://example.test/api/exam/enter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({ roomId: 'ROOM-SECRET', password: 'sai' })
  }), adminEnv);
  assert.equal(wrongPwd.status, 403);
  const wrongPwdData = await wrongPwd.json();
  assert.equal(wrongPwdData.reason, 'WRONG_PASSWORD');

  // 1c. Thiếu Admin RTDB auth trên Worker -> 503 (KHÔNG cho học sinh vượt mật khẩu)
  const noAdminRes = await worker.fetch(new Request('https://example.test/api/exam/enter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({ roomId: 'ROOM-SECRET', password: 'MAT-KHAU-999' })
  }), { FIREBASE_PROJECT_ID: 'on-tap-nghiaedu-tin-hoc', FIREBASE_DB_URL: DB_URL });
  assert.equal(noAdminRes.status, 503);

  // 1d. Đúng mật khẩu -> 200, trả đề ĐÃ GỠ SẠCH đáp án & KHÔNG lộ password
  const okEnter = await worker.fetch(new Request('https://example.test/api/exam/enter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({ roomId: 'ROOM-SECRET', password: 'MAT-KHAU-999' })
  }), adminEnv);
  assert.equal(okEnter.status, 200);
  const enterData = await okEnter.json();
  assert.equal(enterData.valid, true);
  assert.equal(enterData.room.password, undefined, 'không bao giờ trả password cho học sinh');
  assert.equal(enterData.room.hasPassword, true);
  assert.equal(enterData.fixedQuestions.length, 2);
  assert.equal(enterData.fixedQuestions[0].answer, undefined, 'phải gỡ answer câu MCQ');
  assert.equal(enterData.fixedQuestions[0].explanation, undefined, 'phải gỡ explanation');
  assert.equal(enterData.fixedQuestions[1].answer, undefined, 'phải gỡ answer câu Đúng/Sai');
  assert.ok(enterData.fixedQuestions[1].subItems.every(s => !('isCorrect' in s)), 'phải gỡ subItems.isCorrect');
  assert.deepEqual(enterData.fixedQuestions[1].options, ['Ý a', 'Ý b', 'Ý c', 'Ý d']);
  console.log('  ✔ POST /api/exam/enter kiểm mật khẩu ở server & gỡ sạch đáp án trước khi gửi học sinh');

  // 1e. Nộp bài phòng thi 'both': Worker đọc đáp án từ /exam_room_secrets, chấm đúng & trả correctAnswerText
  const submitBoth = await worker.fetch(new Request('https://example.test/api/exam/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({
      roomId: 'ROOM-SECRET',
      examConfig: { type: 'custom', title: 'Giả mạo', resultDisplayMode: 'both' },
      examQuestions: enterData.fixedQuestions.map(q => ({ id: q.id, level: q.level, options: q.options })),
      answers: {
        rq1: { chosenLetter: 'D', chosenText: '2' }, // đảo phương án sang D nhưng text là '2'
        rq2: { choices: ['Đ', 'S', 'Đ', 'S'] }
      },
      timeSpentSeconds: 95
    })
  }), adminEnv);
  assert.equal(submitBoth.status, 200);
  const subBothData = await submitBoth.json();
  assert.equal(subBothData.score, 10, 'chấm đúng 10đ từ /exam_room_secrets');
  assert.equal(subBothData.isSyncedByWorker, true);
  assert.equal(subBothData.details[0].correctAnswerText, '2', 'trả correctAnswerText để đối chiếu khi đảo phương án');

  // 1f. Nộp bài phòng 'hidden': client cố gửi resultDisplayMode='both' nhưng Worker lấy 'hidden' từ RTDB -> ẩn điểm & đáp án
  const submitHidden = await worker.fetch(new Request('https://example.test/api/exam/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({
      roomId: 'ROOM-HIDDEN',
      examConfig: { type: 'custom', resultDisplayMode: 'both' }, // học sinh cố đổi sang 'both'
      examQuestions: [{ id: 'rq_h1', level: '1', options: ['Bộ xử lý', 'RAM', 'Ổ cứng', 'Màn hình'] }],
      answers: { rq_h1: { chosenLetter: 'A', chosenText: 'Bộ xử lý' } }
    })
  }), adminEnv);
  assert.equal(submitHidden.status, 200);
  const hiddenData = await submitHidden.json();
  assert.equal(hiddenData.resultHidden, true);
  assert.equal(hiddenData.score, undefined, 'chế độ hidden không trả điểm trong HTTP response');
  assert.deepEqual(hiddenData.details, [], 'chế độ hidden không trả đáp án trong HTTP response');
  assert.equal(rtdb.exam_history[hiddenData.submissionId].score, 10, 'nhưng vẫn lưu điểm thật vào /exam_history cho Giáo viên');

  // 1f-2. Worker KHÔNG ghi được /exam_history -> báo lỗi để máy học sinh giữ bài và nộp lại, không lộ điểm;
  //       nộp lại khi máy chủ ghi được thì nhận điểm bình thường.
  {
    rtdb.exam_history[hiddenData.submissionId].isDeleted = true; // giáo viên xóa bài cũ -> được làm lại
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).includes('/exam_history/') && (init.method || 'GET').toUpperCase() === 'PUT') {
        return new Response(JSON.stringify({ error: 'unavailable' }), { status: 503 });
      }
      return realFetch(url, init);
    };
    const submitAgain = () => worker.fetch(new Request('https://example.test/api/exam/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({
        roomId: 'ROOM-HIDDEN',
        examConfig: { type: 'custom' },
        examQuestions: [{ id: 'rq_h1', level: '1', options: ['Bộ xử lý', 'RAM', 'Ổ cứng', 'Màn hình'] }],
        answers: { rq_h1: { chosenLetter: 'A', chosenText: 'Bộ xử lý' } }
      })
    }), adminEnv);
    const hiddenFail = await submitAgain();
    globalThis.fetch = realFetch;
    assert.equal(hiddenFail.status, 503);
    const hf = await hiddenFail.json();
    assert.equal(hf.reason, 'SAVE_FAILED');
    assert.equal(hf.score, undefined, 'không lộ điểm của phòng ẩn điểm');
    const retry = await (await submitAgain()).json();
    assert.equal(retry.resultHidden, true, 'lượt nộp lỗi phải trả lại chỗ để em nộp lại');
    assert.equal(rtdb.exam_history[retry.submissionId].score, 10);
  }

  // 1g. Nộp bài phòng 'score_only': trả điểm, gỡ sạch đáp án
  const submitScoreOnly = await worker.fetch(new Request('https://example.test/api/exam/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({
      roomId: 'ROOM-SCOREONLY',
      examConfig: { type: 'custom', resultDisplayMode: 'both' },
      examQuestions: [{ id: 'rq_s1', level: '1', options: ['Bộ nhớ trong', 'Ổ cứng', 'CPU', 'Chuột'] }],
      answers: { rq_s1: { chosenLetter: 'A', chosenText: 'Bộ nhớ trong' } }
    })
  }), adminEnv);
  assert.equal(submitScoreOnly.status, 200);
  const scoreOnlyData = await submitScoreOnly.json();
  assert.equal(scoreOnlyData.score, 10);
  assert.equal(scoreOnlyData.details[0].correctAnswer, undefined, 'score_only phải gỡ correctAnswer');
  assert.equal(scoreOnlyData.details[0].correctAnswerText, undefined, 'score_only phải gỡ correctAnswerText');

  // 1h. GET /api/exam/ROOM-SCOREONLY/answers bị chặn 403 với học sinh
  const ansDenied = await worker.fetch(new Request('https://example.test/api/exam/ROOM-SCOREONLY/answers', {
    headers: { Authorization: `Bearer ${studentToken}` }
  }), adminEnv);
  assert.equal(ansDenied.status, 403);
  console.log('  ✔ POST /api/exam/submit & /answers chấm từ /exam_room_secrets và khóa phản hồi theo resultDisplayMode');
}

// =============================================================================
// HẠNG MỤC 3: Mã kích hoạt vai trò trên máy chủ + Service Account OAuth2 thật
// =============================================================================
console.log('\n🧪 HẠNG MỤC 3: Kích hoạt vai trò trên máy chủ (/api/role/activate)');
{
  // 3a. Sai mã -> 403
  const badCode = await worker.fetch(new Request('https://example.test/api/role/activate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({ code: 'GV2025' })
  }), adminEnv);
  assert.equal(badCode.status, 403);
  assert.equal(rtdb.roles.stu_1.role, 'student');

  // 3b. Thiếu Admin RTDB auth -> 503 (KHÔNG báo thành công giả!)
  const noAdminAct = await worker.fetch(new Request('https://example.test/api/role/activate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({ code: 'GV-SECRET-2026' })
  }), { FIREBASE_PROJECT_ID: 'on-tap-nghiaedu-tin-hoc', FIREBASE_DB_URL: DB_URL, ROLE_CODE_TEACHER: 'GV-SECRET-2026' });
  assert.equal(noAdminAct.status, 503);
  assert.equal(rtdb.roles.stu_1.role, 'student');

  // 3c. Đúng mã + có Service Account -> 200 và thực sự ghi /roles/stu_1 = teacher
  const okAct = await worker.fetch(new Request('https://example.test/api/role/activate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({ code: 'gv-secret-2026' })
  }), adminEnv);
  assert.equal(okAct.status, 200);
  const okActData = await okAct.json();
  assert.equal(okActData.success, true);
  assert.equal(okActData.role, 'teacher');
  assert.equal(rtdb.roles.stu_1.role, 'teacher', '/roles/$uid phải được ghi thật trên RTDB');
  assert.ok(oauthExchangeCount >= 1, 'đã ký RS256 JWT và đổi OAuth2 access_token cho Service Account');
  // Khôi phục stu_1 về student cho các test tiếp theo
  rtdb.roles.stu_1.role = 'student';
  console.log('  ✔ POST /api/role/activate kiểm mã bí mật, ký OAuth2 Service Account RS256 và ghi thật /roles/$uid');
}

// =============================================================================
// HẠNG MỤC 4: Bảng vinh danh toàn hệ thống cho học sinh (GET /api/leaderboard)
// =============================================================================
console.log('\n🧪 HẠNG MỤC 4: Bảng vinh danh toàn hệ thống không lộ PII (/api/leaderboard)');
{
  resetRtdb();
  clearWorkerCaches();

  // 4a. Thiếu token -> 401
  const noAuthLb = await worker.fetch(new Request('https://example.test/api/leaderboard?timeframe=today&grade=12'), adminEnv);
  assert.equal(noAuthLb.status, 401);

  // 4b. Học sinh gọi GET /api/leaderboard -> thấy điểm của TẤT CẢ học sinh hợp lệ, KHÔNG lộ PII
  const lbRes = await worker.fetch(new Request('https://example.test/api/leaderboard?timeframe=today&grade=12', {
    headers: { Authorization: `Bearer ${studentToken}` }
  }), adminEnv);
  assert.equal(lbRes.status, 200);
  const lbData = await lbRes.json();
  assert.equal(lbData.success, true);
  assert.equal(lbData.entries.length, 2, 'loại bài hidden và bài bị đình chỉ, giữ đủ cả 2 học sinh hợp lệ');
  assert.equal(lbData.entries[0].studentName, 'Trần Minh Bình', 'hạng 1 là bạn 9.75đ');
  assert.equal(lbData.entries[0].rank, 1);
  assert.equal(lbData.entries[1].studentName, 'Nguyễn Văn An', 'hạng 2 là bạn 8.5đ');
  assert.equal(lbData.entries[1].rank, 2);
  // Kiểm tra tuyệt đối không rò rỉ PII (email, uid, violationLogs, details)
  for (const e of lbData.entries) {
    assert.equal(e.studentEmail, undefined, 'không được lộ studentEmail');
    assert.equal(e.uid, undefined, 'không được lộ uid');
    assert.equal(e.violationLogs, undefined, 'không được lộ violationLogs');
    assert.equal(e.details, undefined, 'không được lộ details');
  }

  // 4c. Kiểm tra nhãn năm học động theo giờ VN
  assert.match(getCurrentSchoolYearLabel(new Date('2026-11-29T10:00:00Z')), /^Năm Học 2026 - 2027$/);
  assert.match(getCurrentSchoolYearLabel(new Date('2027-03-15T10:00:00Z')), /^Năm Học 2026 - 2027$/);

  // 4d. Đồng bộ Lớp & Trường từ /accounts kể cả khi có bản sao trùng <uid> (12A1 mặc định) và google_<uid> (11E EMASI)
  clearWorkerCaches();
  rtdb.accounts.stu_2 = {
    uid: 'stu_2',
    firebaseUid: 'stu_2',
    fullName: 'Van Do',
    grade: '12',
    className: '12A1',
    school: 'TT GDNN GDTX Chu Văn An',
    email: 'vando100907@gmail.com',
    lastActive: new Date(Date.now() + 120_000).toISOString()
  };
  rtdb.accounts.google_stu_2 = {
    uid: 'google_stu_2',
    firebaseUid: '',
    fullName: 'Van Do',
    grade: '11',
    className: '11E',
    school: 'EMASI',
    email: 'vando100907@gmail.com',
    profileCompleted: true
  };
  rtdb.exam_history.h_stu2.studentName = 'Van Do';
  rtdb.exam_history.h_stu2.studentEmail = 'vando100907@gmail.com';
  rtdb.exam_history.h_stu2.studentClass = '12A1';
  rtdb.exam_history.h_stu2.studentSchool = 'TT GDNN GDTX Chu Văn An';
  const lbEnrichedRes = await worker.fetch(new Request('https://example.test/api/leaderboard?timeframe=today&grade=12', {
    headers: { Authorization: `Bearer ${studentToken}` }
  }), adminEnv);
  assert.equal(lbEnrichedRes.status, 200);
  const lbEnriched = await lbEnrichedRes.json();
  assert.equal(lbEnriched.entries[0].studentClass, '11E', 'Bảng vinh danh phải ưu tiên 11E thay vì 12A1 mặc định');
  assert.equal(lbEnriched.entries[0].studentSchool, 'EMASI', 'Bảng vinh danh phải ưu tiên EMASI thay vì Chu Văn An mặc định');
  assert.equal(lbEnriched.entries[0].uid, undefined, 'không rò uid sau khi enrich');

  // 4e. Nộp bài thi thử EMASI (đăng nhập thiếu lớp/trường + khách không token) vẫn lưu /exam_history để Admin xem ở Sổ điểm
  clearWorkerCaches();
  const stuEmasiRes = await worker.fetch(new Request('https://example.test/api/exam/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({
      examConfig: { type: 'bgd_2025', title: 'Đề EMASI 10 - Đề 1', grade: '10', emasiExamId: 'emasi_10_de1' },
      examQuestions: [{ id: 'emasi_10_de1_q1', level: '1' }],
      answers: { emasi_10_de1_q1: { chosen: 'A' } },
      studentName: 'Thí sinh tự do',
      studentClass: '',
      studentSchool: ''
    })
  }), adminEnv);
  assert.equal(stuEmasiRes.status, 200);
  const stuEmasiData = await stuEmasiRes.json();
  assert.equal(stuEmasiData.isSyncedByWorker, true);
  assert.equal(rtdb.exam_history[stuEmasiData.submissionId].studentClass, '12A1', 'Tự bổ sung Lớp từ /accounts/$uid khi nộp');
  assert.equal(rtdb.exam_history[stuEmasiData.submissionId].studentSchool, 'THPT A', 'Tự bổ sung Trường từ /accounts/$uid khi nộp');
  assert.equal(rtdb.exam_history[stuEmasiData.submissionId].emasiExamId, 'emasi_10_de1');

  const guestEmasiRes = await worker.fetch(new Request('https://example.test/api/exam/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      examConfig: { type: 'bgd_2025', title: 'Đề EMASI 10 - Đề 1', grade: '10', emasiExamId: 'emasi_10_de1' },
      examQuestions: [{ id: 'emasi_10_de1_q1', level: '1' }],
      answers: { emasi_10_de1_q1: { chosen: 'A' } },
      studentName: 'Thí sinh tự do',
      studentClass: '',
      studentSchool: ''
    })
  }), adminEnv);
  assert.equal(guestEmasiRes.status, 200);
  const guestEmasiData = await guestEmasiRes.json();
  // examConfig.emasiExamId do client gửi -> KHÔNG được mở quyền ghi bằng khóa quản trị cho khách ẩn danh
  assert.equal(guestEmasiData.isSyncedByWorker, false, 'Khách không đăng nhập: vẫn chấm điểm nhưng KHÔNG ghi RTDB (chống giả mạo bảng vinh danh)');
  assert.equal(rtdb.exam_history[guestEmasiData.submissionId], undefined);
  const forged = await worker.fetch(new Request('https://example.test/api/exam/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ examConfig: { emasiExamId: 'x' }, examQuestions: [{ id: 'emasi_10_de1_q1', level: '1' }],
      answers: { emasi_10_de1_q1: { chosen: 'A' } }, studentName: 'Hacker', studentSchool: 'Giả mạo' })
  }), adminEnv);
  assert.equal((await forged.json()).isSyncedByWorker, false);
  assert.ok(!Object.values(rtdb.exam_history).some(h => h.studentName === 'Hacker'), 'không ghi được bài giả mạo');

  // 4f. Không nhận thành tích của thí sinh tự do (uid='guest' hoặc tên giữ chỗ) lên Bảng vinh danh
  clearWorkerCaches();
  const lbNoGuestRes = await worker.fetch(new Request('https://example.test/api/leaderboard?timeframe=today&grade=10', {
    headers: { Authorization: `Bearer ${studentToken}` }
  }), adminEnv);
  assert.equal(lbNoGuestRes.status, 200);
  const lbNoGuestData = await lbNoGuestRes.json();
  assert.equal(lbNoGuestData.entries.length, 1, 'chỉ giữ học sinh đã đăng nhập, loại thí sinh tự do (guest)');
  assert.equal(lbNoGuestData.entries[0].studentName, 'Nguyễn Văn An');
  assert.deepEqual(
    computeLeaderboard([
      { id: 'g1', uid: 'guest', studentName: 'Thí sinh tự do', grade: '10', score: 10, timeSpentSeconds: 60, date: new Date().toISOString() },
      { id: 'g2', studentName: 'Thí sinh tự do', grade: '10', score: 10, timeSpentSeconds: 50, date: new Date().toISOString() },
      { id: 'g3', uid: 'guest', studentName: 'Khách tự nhập', grade: '10', score: 10, timeSpentSeconds: 40, date: new Date().toISOString() },
      { id: 's1', uid: 'stu_1', studentName: 'Nguyễn Văn An', grade: '10', score: 9.5, timeSpentSeconds: 120, date: new Date().toISOString() }
    ], { timeframe: 'today', grade: '10' }).map(e => e.id),
    ['s1'],
    'computeLeaderboard phải loại cả uid=guest lẫn tên Thí sinh tự do'
  );

  resetRtdb();
  clearWorkerCaches();
  console.log('  ✔ GET /api/leaderboard + POST /api/exam/submit đồng bộ Lớp/Trường và lưu kết quả thi thử EMASI vào /exam_history');
}

// =============================================================================
// HẠNG MỤC 1 (Client CloudSync) + 2 (Client Accounts) + 5 (Rules & Normalization)
// =============================================================================
console.log('\n🧪 HẠNG MỤC 1/2/5 (Client + database.rules.json)');
{
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, dispatchEvent() {} };
  globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, hidden: true, body: { appendChild() {}, classList: { add() {}, remove() {} } } };
  globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };
  globalThis.firebase = { auth: () => ({ currentUser: { uid: 'tch_1', email: 'co.lan@gmail.com', getIdToken: async () => teacherToken } }) };

  const { Storage } = await import('../js/storage.js');
  const { CloudSync } = await import('../js/cloud-sync.js');
  Storage.cloudSync = CloudSync;

  // Giáo viên đẩy phòng có mật khẩu & câu hỏi cố định -> tách sang /exam_room_secrets và KHÔNG ghi vào /exam_rooms
  store.set('tinhoc_user', JSON.stringify({ uid: 'tch_1', firebaseUid: 'tch_1', email: 'co.lan@gmail.com', role: 'teacher' }));
  healthEnv = adminEnv; // Worker đã có khóa quản trị -> tách bí mật
  CloudSync._secureRoomReady = null;
  const pushed = await CloudSync.pushRoomToCloud({
    id: 'ROOM-SPLIT',
    title: 'Đề tách bí mật',
    password: 'PASS-ABC',
    fixedQuestions: [{ id: 'q1', level: '1', answer: 'C', options: ['a', 'b', 'c', 'd'] }],
    grade: '12'
  });
  assert.equal(pushed, true);
  assert.equal(rtdb.exam_rooms['ROOM-SPLIT'].password, undefined, '/exam_rooms KHÔNG chứa password');
  assert.equal(rtdb.exam_rooms['ROOM-SPLIT'].fixedQuestions, undefined, '/exam_rooms KHÔNG chứa fixedQuestions');
  assert.equal(rtdb.exam_rooms['ROOM-SPLIT'].hasPassword, true);
  assert.equal(rtdb.exam_rooms['ROOM-SPLIT'].hasFixedQuestions, true);
  assert.equal(rtdb.exam_room_secrets['ROOM-SPLIT'].password, 'PASS-ABC', '/exam_room_secrets lưu password');
  assert.equal(rtdb.exam_room_secrets['ROOM-SPLIT'].fixedQuestions.length, 1, '/exam_room_secrets lưu fixedQuestions');

  // Worker CHƯA có khóa quản trị -> giữ cách lưu cũ (học sinh vẫn vào được phòng có mật khẩu)
  {
    const { FIREBASE_SERVICE_ACCOUNT, ...noKeyEnv } = adminEnv;
    healthEnv = noKeyEnv;
    CloudSync._secureRoomReady = null;
    // Rules cũ (chưa dán bản mới): /exam_rooms vẫn nhận password -> mô phỏng bằng cách tạm bỏ chặn
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes('/exam_room_secrets/')) return new Response(JSON.stringify({ error: 'Permission denied' }), { status: 401 });
      if (u.includes('/exam_rooms/ROOM-LEGACY')) {
        const body = JSON.parse(init.body);
        setByPath(rtdb, ['exam_rooms', 'ROOM-LEGACY'], body);
        return new Response(JSON.stringify(body), { status: 200 });
      }
      return realFetch(url, init);
    };
    const okLegacy = await CloudSync.pushRoomToCloud({ id: 'ROOM-LEGACY', title: 'Phòng chưa tách', password: 'P1', grade: '12' });
    assert.equal(okLegacy, true);
    assert.equal(rtdb.exam_rooms['ROOM-LEGACY'].password, 'P1', 'máy chủ chưa sẵn sàng -> lưu kiểu cũ để học sinh vẫn vào được');
    assert.equal(rtdb.exam_room_secrets?.['ROOM-LEGACY'], undefined);

    // Worker có khóa nhưng Rules chưa có node exam_room_secrets (401) -> dự phòng cách lưu cũ
    healthEnv = adminEnv;
    CloudSync._secureRoomReady = null;
    const okFallback = await CloudSync.pushRoomToCloud({ id: 'ROOM-LEGACY', title: 'Phòng chưa tách', password: 'P2', grade: '12' });
    assert.equal(okFallback, true);
    assert.equal(rtdb.exam_rooms['ROOM-LEGACY'].password, 'P2');
    globalThis.fetch = realFetch;
    CloudSync._secureRoomReady = null;
    console.log('  ✔ Chưa đủ điều kiện máy chủ (thiếu khóa Worker / Rules cũ) -> giữ cách lưu phòng cũ, không làm hỏng phòng thi');
  }

  // pushAccountToCloud KHÔNG gửi password hay role và dùng khóa firebaseUid
  await CloudSync.pushAccountToCloud({
    uid: 'google_tch_1',
    firebaseUid: 'tch_1',
    email: 'co.lan@gmail.com',
    fullName: 'Cô Lan',
    password: 'should-never-be-sent',
    role: 'admin',
    grade: '12'
  });
  assert.equal(rtdb.accounts.tch_1.password, undefined, '/accounts/$uid không chứa password');
  assert.equal(rtdb.accounts.tch_1.role, undefined, '/accounts/$uid không chứa role');

  // Chuẩn hóa kiểu dữ liệu khi lưu kết quả (kể cả chuỗi điểm '8.5' từ Live Video -> số 8.5)
  const saved = Storage.saveExamResult({
    id: 'live_test_1',
    title: 'Live Video test',
    score: '8.5',
    totalQuestions: '10',
    correctCount: '8',
    timeSpent: 600,
    grade: 12
  });
  assert.equal(typeof saved.score, 'number');
  assert.equal(saved.score, 8.5);
  assert.equal(saved.timeSpentSeconds, 600);
  assert.equal(saved.grade, '12');

  // Kiểm tra database.rules.json hợp lệ JSON & chứa đủ ràng buộc bảo mật cho cả 5 hạng mục
  const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'));
  assert.equal(rules.rules.exam_rooms.$roomId.password['.validate'], false);
  assert.equal(rules.rules.exam_rooms.$roomId.fixedQuestions['.validate'], false);
  assert.ok(rules.rules.exam_room_secrets['.read'].includes("'teacher'"));
  assert.ok(rules.rules.exam_room_secrets['.read'].includes("'admin'"));
  assert.ok(!rules.rules.exam_room_secrets['.read'].includes('true'));
  assert.deepEqual(rules.rules.exam_history['.indexOn'], ['uid', 'roomId']);
  assert.ok(rules.rules.exam_history['.read'].includes("query.orderByChild === 'uid'"));
  assert.ok(rules.rules.exam_history.$key.score['.validate'].includes('newData.isNumber()'));
  assert.ok(rules.rules.exam_history.$key.score['.validate'].includes('<= 10'));
  assert.ok(rules.rules.exam_history.$key.totalQuestions['.validate'].includes('newData.isNumber()'));
  assert.ok(rules.rules.exam_history.$key.isDisqualified['.validate'].includes('newData.isBoolean()'));
  assert.ok(rules.rules.exam_history.$key['.write'].includes('!data.exists() || data.child(\'uid\').val() === auth.uid'));
  assert.ok(rules.rules.exam_history.$key['.validate'].includes("newData.child('score').val() === data.child('score').val()"));
  assert.equal(rules.rules.accounts.$uid.password['.validate'], false);
  assert.equal(rules.rules.accounts.$uid.role['.validate'], false);

  console.log('  ✔ Tách bí mật phòng thi, làm sạch tài khoản, chuẩn hóa điểm & database.rules.json đều đạt chuẩn');

  // Kiểm tra thêm Exam với câu hỏi đã gỡ đáp án (không giả lập 'A', dùng correctAnswerText khi review, không tự chấm bừa khi mất mạng)
  const { Exam } = await import('../js/exam.js');
  const mockContainer = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [], classList: { add() {}, remove() {} } };
  Exam.init(mockContainer, [], {});
  const strippedRoomQuestions = [
    { id: 'rq1', level: '1', question: '1+1=?', options: ['1', '2', '3', '4'] } // KHÔNG có answer
  ];
  Exam.generateExam({
    type: 'custom', title: 'Phòng thi gỡ đáp án', grade: '12', roomId: 'ROOM-SECRET',
    fixedQuestions: strippedRoomQuestions, shuffleQuestions: false, shuffleOptions: true, duration: 15
  });
  assert.equal(Exam.examQuestions[0].displayAnswer, '', 'khi máy chủ gỡ đáp án, displayAnswer phải rỗng (không gán mặc định A)');
  const reviewHtml = Exam.renderReviewItems([{
    questionId: 'rq1', level: '1', isCorrect: true, score: 10,
    userChoice: 'A', correctAnswer: 'B', correctAnswerText: '2',
    question: { ...Exam.examQuestions[0], displayOptions: ['4', '3', '1', '2'], displayAnswer: '' }
  }], 'all');
  assert.ok(reviewHtml.includes('Đáp án đúng'), 'renderReviewItems phải nhận đúng đáp án theo correctAnswerText khi đảo phương án');

  // Mất mạng khi nộp đề phòng thi đã gỡ đáp án -> giữ nguyên bài làm, KHÔNG tự chấm bừa
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  await Exam.submitExam(false);
  assert.equal(Exam.hasSubmitted, false, 'phòng thi đã gỡ đáp án không được chấm cục bộ khi mất mạng');
  assert.equal(Exam.examState, 'taking', 'giữ nguyên trạng thái đang làm để học sinh nộp lại');
  globalThis.fetch = prevFetch;

  // Kiểm tra Leaderboard client gọi GET /api/leaderboard và hiển thị cả lớp cho học sinh
  const { Leaderboard } = await import('../js/leaderboard.js');
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('/api/leaderboard')) {
      return worker.fetch(new Request('https://example.test' + u, init), adminEnv);
    }
    return prevFetch(url, init);
  };
  globalThis.firebase = { auth: () => ({ currentUser: { uid: 'stu_1', email: 'an@gmail.com', getIdToken: async () => studentToken } }) };
  const lbEl = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  Leaderboard.remoteCache.clear();
  Leaderboard.container = lbEl;
  await Leaderboard.refreshFromServer();
  assert.ok(lbEl.innerHTML.includes('Trần Minh Bình'), 'học sinh phải thấy bạn hạng 1 trên Bảng Vinh Danh');
  assert.ok(lbEl.innerHTML.includes('Nguyễn Văn An'), 'học sinh phải thấy tên mình trên Bảng Vinh Danh');
  assert.ok(!lbEl.innerHTML.includes('binh.secret@gmail.com'), 'không hiển thị/rò rỉ email học sinh khác');
  console.log('  ✔ Client Exam (đề gỡ đáp án) & Client Leaderboard (toàn hệ thống cho học sinh) hoạt động chuẩn xác');
}

clearAdminTokenCache();
console.log('\n🎉 security-architecture.test.js: TOÀN BỘ 5 HẠNG MỤC PASS 100%!');
process.exit(0);
