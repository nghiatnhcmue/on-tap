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

// --- utils ---
const { shuffle, shuffleInPlace, genId, formatMMSS, safeJsonParse, escapeHtml } = await import('../js/utils.js');
const src = [1, 2, 3, 4, 5, 6, 7, 8];
const out = shuffle(src);
assert.deepEqual(src, [1, 2, 3, 4, 5, 6, 7, 8], 'shuffle không đụng mảng gốc');
assert.deepEqual([...out].sort((a, b) => a - b), src, 'shuffle giữ đủ phần tử');
const inPlace = [1, 2, 3];
assert.equal(shuffleInPlace(inPlace), inPlace, 'shuffleInPlace trả về chính mảng');
assert.deepEqual(shuffle(null), []);
// Phân bố: vị trí đầu của [0..3] xuất hiện đều (Fisher–Yates không thiên lệch)
const counts = [0, 0, 0, 0];
for (let i = 0; i < 20000; i++) counts[shuffle([0, 1, 2, 3])[0]]++;
counts.forEach(c => assert.ok(c > 4500 && c < 5500, `phân bố lệch: ${counts}`));
console.log('  ✔ shuffle / shuffleInPlace');

assert.match(genId('exam', 4), /^exam_\d{13}_[a-z0-9]{4}$/);
assert.match(genId('cont_q'), /^cont_q_\d{13}_[a-z0-9]{5}$/);
assert.notEqual(genId('x'), genId('x'));
console.log('  ✔ genId');

assert.equal(formatMMSS(0), '00:00');
assert.equal(formatMMSS(65.9), '01:05');
assert.equal(formatMMSS(6000), '100:00');
assert.equal(formatMMSS(-3), '00:00');
assert.equal(formatMMSS('abc'), '00:00');
console.log('  ✔ formatMMSS');

assert.deepEqual(safeJsonParse('{"a":1}'), { a: 1 });
assert.equal(safeJsonParse('{hỏng', 'fb'), 'fb');
assert.equal(safeJsonParse(undefined, 'fb'), 'fb');
assert.deepEqual(safeJsonParse([1]), [1]);
assert.equal(escapeHtml('<b a="1">\'&'), '&lt;b a=&quot;1&quot;&gt;&#039;&amp;');
console.log('  ✔ safeJsonParse / escapeHtml');

// --- core/question ---
const Q = await import('../js/core/question.js');
{
  const r = Q.scoreTrueFalse(['Đ', 'S', 'Đ', 'Đ'], 'Đ,S,Đ,Đ');
  assert.deepEqual({ correctSub: r.correctSub, points: r.points, isCorrect: r.isCorrect, correctParts: r.correctParts },
    { correctSub: 4, points: 1, isCorrect: true, correctParts: ['Đ', 'S', 'Đ', 'Đ'] });
}
assert.equal(Q.scoreTrueFalse(['Đ', 'Đ', '', ''], 'Đ,S,Đ,Đ').points, 0.1);
assert.equal(Q.scoreTrueFalse(['Đ', 'S', 'Đ', 'S'], 'Đ,S,Đ,Đ').points, 0.5);
assert.equal(Q.scoreTrueFalse(null, 'Đ,S,Đ,Đ').points, 0);
assert.equal(Q.checkShortAnswer(' 1 0 ', '10'), true);
assert.equal(Q.checkShortAnswer('ABC', 'abc'), true);
assert.equal(Q.checkShortAnswer('', ''), false, 'bỏ trống không được tính đúng');
assert.equal(Q.answerToIndex('c'), 2);
assert.equal(Q.answerToIndex(3), 3);
assert.equal(Q.answerToIndex('Z'), 0);
assert.equal(Q.normalizeAnswerLetter('2'), 'B');
assert.equal(Q.normalizeAnswerLetter(' d '), 'D');
assert.equal(Q.getLevelLabel('3'), 'Mức 3: Vận dụng');
assert.equal(Q.getLevelLabel('DS'), 'Đúng / Sai');
assert.equal(Q.hasMathDelimiters('x = $a^2$'), true);
assert.equal(Q.hasMathDelimiters('không có toán'), false);
console.log('  ✔ core/question');

// --- core/roles: KHÔNG suy đoán theo email ---
const R = await import('../js/core/roles.js');
assert.equal(R.roleOf({ email: 'admin.hacker@gmail.com' }), 'student', 'email bắt đầu bằng admin KHÔNG được thành admin');
assert.equal(R.roleOf({ email: 'nguyengvan@gmail.com' }), 'student', 'email chứa "gv" KHÔNG được thành giáo viên');
assert.equal(R.roleOf({ email: 'nghiatnhcmue@gmail.com' }), 'student', 'không có email đặc quyền');
assert.equal(R.roleOf({ role: 'quantri' }), 'admin');
assert.equal(R.roleOf({ role: 'Giáo viên' }), 'teacher');
assert.equal(R.roleOf({ role: 'gv' }), 'teacher');
assert.equal(R.roleOf({ role: 'student', customClaims: { admin: true } }), 'admin');
assert.equal(R.roleOf(null), 'student');
assert.equal(R.isPrivilegedUser({ role: 'teacher' }), true);
assert.equal(R.isAdminUser({ role: 'teacher' }), false);
console.log('  ✔ core/roles');

// --- core/video-url: kho R2 qua /media/, tự bỏ cấu hình Archive.org cũ ---
const VU = await import('../js/core/video-url.js');
assert.equal(VU.normalizeVideoBaseUrl(''), '/media/');
assert.equal(VU.normalizeVideoBaseUrl('https://archive.org/cors/tinhoc-hub-thpt/'), '/media/', 'base archive.org cũ -> /media/');
assert.equal(VU.normalizeVideoBaseUrl('https://archive.org/download/tinhoc-hub-thpt'), '/media/');
assert.equal(VU.normalizeVideoBaseUrl('https://media.example.vn'), 'https://media.example.vn/');
assert.equal(VU.normalizeVideoBaseUrl('http://insecure.example/'), '/media/', 'không nhận http');
assert.equal(VU.normalizeVideoBaseUrl('javascript:alert(1)'), '/media/');
assert.equal(VU.resolveVideoUrl('K12Bai01.mp4'), '/media/K12Bai01.mp4');
assert.equal(VU.resolveVideoUrl('Bài 1 có dấu.mp4'), '/media/B%C3%A0i%201%20c%C3%B3%20d%E1%BA%A5u.mp4');
assert.equal(VU.resolveVideoUrl('TIN10-BAI1.mp4', { baseUrl: 'https://media.example.vn/' }), 'https://media.example.vn/TIN10-BAI1.mp4');
assert.equal(VU.resolveVideoUrl('a.mp4', { localVideoMap: { 'a.mp4': { url: 'blob:x' } } }), 'blob:x');
assert.equal(VU.resolveVideoUrl('a.mp4', { customUrl: 'https://drive.google.com/file/d/ABC123/view' }), 'https://lh3.googleusercontent.com/d/ABC123');
assert.equal(VU.resolveVideoUrl('a.mp4', { customUrl: 'https://archive.org/cors/tinhoc-hub-thpt/a.mp4' }), '/media/a.mp4', 'URL riêng trỏ item Archive cũ bị bỏ qua');
assert.equal(VU.resolveVideoUrl('a.mp4', { customUrl: 'https://cdn.example/x.mp4' }), 'https://cdn.example/x.mp4');
assert.equal(VU.resolveVideoUrl(''), '');
console.log('  ✔ core/video-url');

// --- Storage.getVideoConfig: cấu hình cũ trong localStorage được chuẩn hóa ---
const { Storage: S } = await import('../js/storage.js');
localStorage.setItem('tinhoc_video_config', JSON.stringify({ archiveIdentifier: 'tinhoc-hub-thpt', videoBaseUrl: 'https://archive.org/cors/tinhoc-hub-thpt/', archiveAccessKey: 'x', uploadedVideos: { 'a.mp4': {} } }));
const cfgV = S.getVideoConfig();
assert.equal(cfgV.videoBaseUrl, '/media/');
assert.equal('archiveIdentifier' in cfgV || 'archiveAccessKey' in cfgV, false);
assert.deepEqual(cfgV.uploadedVideos, { 'a.mp4': {} });
assert.equal(S.getVideoBaseUrl(), '/media/');
localStorage.clear();
console.log('  ✔ Storage video config chuyển sang R2');

// --- Chống XSS từ dữ liệu Cloud (29/11/2026) ---
{
  const U = await import('../js/utils.js');
  assert.equal(U.toNum('7.5'), 7.5);
  assert.equal(U.toNum('<img src=x onerror=alert(1)>'), 0);
  assert.equal(U.toNum(undefined, 28), 28);
  assert.equal(U.safeUrl('javascript:alert(1)'), '');
  assert.equal(U.safeUrl(' JavaScript:alert(1)'), '');
  assert.equal(U.safeUrl('data:text/html,<script>'), '');
  assert.equal(U.safeUrl('https://example.com/v.mp4'), 'https://example.com/v.mp4');
  assert.equal(U.safeUrl('/media/K12Bai01.mp4'), '/media/K12Bai01.mp4');

  const { sanitizeResultRecord } = await import('../js/storage/results.js');
  const r = sanitizeResultRecord({ id: 'x', score: '<b>9</b>', correctCount: '3', violationCount: '"><svg onload=1>', details: [{ score: 'x' }] });
  assert.equal(r.score, 0);
  assert.equal(r.correctCount, 3);
  assert.equal(r.violationCount, 0);
  assert.equal(r.details[0].score, 0);

  const { resolveAvatarSrc, getAvatarDataUrl } = await import('../js/avatars.js');
  assert.ok(resolveAvatarSrc('https://ui-avatars.com/api/?name=Nguyen%20Van%20A').startsWith('data:image/svg+xml'), 'không gọi ui-avatars.com');
  assert.equal(resolveAvatarSrc('https://lh3.googleusercontent.com/a/abc'), 'https://lh3.googleusercontent.com/a/abc');
  assert.ok(!getAvatarDataUrl('data:image/svg+xml" onerror="alert(1)').includes('"'), 'chuỗi giả data URL không được trả nguyên');
  console.log('  ✔ toNum / safeUrl / sanitizeResultRecord / resolveAvatarSrc chặn dữ liệu độc hại');
}

console.log('\n🎉 core.test.js: tất cả test PASS');
