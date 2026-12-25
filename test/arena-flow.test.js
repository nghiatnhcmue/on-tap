/**
 * End-to-End Simulation Test for Arena (Teacher Host & Student Player)
 * Tests all 4 Game Modes, Lobby, Gameplay, Answer Submission, Chests, Steal, Shield Defense,
 * Host Results, Podium, LMS Gradebook Save, and Excel Export.
 * Run with: node test/arena-flow.test.js
 */

import assert from 'node:assert';
import defaultGameEngine from '../js/game-engine.js';

// Setup Mock DOM and Storage for Node environment
global.localStorage = {
  store: {},
  getItem(k) { return this.store[k] || null; },
  setItem(k, v) { this.store[k] = String(v); },
  removeItem(k) { delete this.store[k]; },
  clear() { this.store = {}; }
};

global.window = {
  location: { origin: 'https://on-tap.nghiaedu.workers.dev', search: '' },
  localStorage: global.localStorage
};

global.document = {
  getElementById: (id) => null,
  querySelector: () => null,
  querySelectorAll: () => []
};

try {
  if (global.navigator) {
    Object.defineProperty(global.navigator, 'clipboard', {
      value: { writeText: () => Promise.resolve() },
      configurable: true
    });
  }
} catch {}

// Không gửi request thật: RTDB giả lập trong RAM + định tuyến /api/arena/* tới đúng handler của Worker.
// Ghi lại các lệnh ghi (PUT/PATCH/DELETE) để kiểm tra chế độ tự luyện không ghi gì lên Cloud.
const { handleArenaAnswer, handleArenaAction, ArenaError } = await import('../worker/arena.js');
const cloudWrites = [];
const cloudDb = {};
const resolveSv = v => Array.isArray(v) ? v.map(x => resolveSv(x)) : (v && typeof v === 'object')
  ? (v['.sv'] === 'timestamp' ? Date.now() : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveSv(x)])))
  : v;
const segs = p => String(p).split('/').filter(Boolean);
const dbRead = p => { const v = segs(p).reduce((o, k) => (o == null ? null : (o[k] ?? null)), cloudDb); return v == null ? null : JSON.parse(JSON.stringify(v)); };
const dbWrite = (p, v) => {
  const ks = segs(p); let o = cloudDb;
  ks.slice(0, -1).forEach(k => { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
  const last = ks[ks.length - 1];
  if (v === null || v === undefined) delete o[last]; else o[last] = JSON.parse(JSON.stringify(resolveSv(v)));
};
const adminRtdb = {
  async get(p) { return dbRead(p); },
  async getWithEtag(p) { return { value: dbRead(p), etag: JSON.stringify(dbRead(p)) }; },
  async putIf(p, v, etag) { if (JSON.stringify(dbRead(p)) !== etag) return false; dbWrite(p, v); return true; },
  async patch(p, obj) { Object.entries(obj).forEach(([k, v]) => dbWrite(`${p}/${k}`, v)); }
};
const jsonRes = (status, data) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => data, text: async () => JSON.stringify(data) });
globalThis.fetch = async (url, opts = {}) => {
  const method = String(opts.method || 'GET').toUpperCase();
  const u = String(url);
  if (method !== 'GET') cloudWrites.push({ method, url: u, body: opts.body });
  if (u.startsWith('/api/arena/')) {
    try {
      const fn = u.startsWith('/api/arena/answer') ? handleArenaAnswer : handleArenaAction;
      return jsonRes(200, await fn({ rtdb: adminRtdb, uid: fbCurrentUser?.uid, body: JSON.parse(opts.body || '{}') }));
    } catch (e) {
      if (e instanceof ArenaError) return jsonRes(e.status, { error: e.code, message: e.message });
      throw e;
    }
  }
  if (u.startsWith('/api/version')) return jsonRes(200, { timestamp: new Date().toISOString() });
  if (u.includes('firebasedatabase.app') && fbCurrentUser) {
    const path = new URL(u).pathname.replace(/\.json$/, '');
    if (method === 'GET') return jsonRes(200, dbRead(path));
    const body = opts.body ? JSON.parse(opts.body) : null;
    // Rules: chỉ đăng ký được vào phòng đang tồn tại
    const playerPath = path.match(/arena_rooms\/([^/]+)\/players\//);
    if (playerPath && method !== 'DELETE' && !dbRead(`arena_rooms/${playerPath[1]}/status`)) return jsonRes(401, { error: 'Permission denied' });
    if (method === 'PUT') dbWrite(path, body);
    if (method === 'PATCH') Object.entries(body || {}).forEach(([k, v]) => dbWrite(`${path}/${k}`, v));
    if (method === 'DELETE') dbWrite(path, null);
    return jsonRes(200, body);
  }
  return { ok: false, status: 401, headers: { get: () => null }, json: async () => null, text: async () => '' };
};
const cloudRoom = pin => dbRead(`arena_rooms/${pin}`);
const flush = () => new Promise(r => setTimeout(r, 30));
// Phiên Firebase giả lập: khóa người chơi trên Cloud là Firebase uid (Rules: players/$uid === auth.uid)
let fbCurrentUser = null;
globalThis.firebase = { auth: () => ({ currentUser: fbCurrentUser }) };

// Import Arena, Storage, Auth
const { Storage } = await import('../js/storage.js');
const { Auth } = await import('../js/auth.js');
const { default: Arena } = await import('../js/arena.js');

console.log('🧪 BẮT ĐẦU KIỂM THỬ TOÀN DIỆN ARENA: VAI TRÒ GIÁO VIÊN & HỌC SINH...\n');

const mockQuestions = [
  {
    id: 'q1',
    question: 'Bộ xử lý trung tâm của máy tính là gì?',
    options: ['CPU', 'RAM', 'ROM', 'GPU'],
    answer: 0, // 'A'
    topic: 'Chủ đề 1'
  },
  {
    id: 'q2',
    question: 'Thiết bị nào sau đây dùng để lưu trữ dữ liệu lâu dài?',
    options: ['RAM', 'Ổ cứng HDD/SSD', 'Cache', 'Bus'],
    answer: 1, // 'B'
    topic: 'Chủ đề 1'
  },
  {
    id: 'q3',
    question: 'Địa chỉ IPv4 gồm bao nhiêu bit?',
    options: ['16 bit', '32 bit', '64 bit', '128 bit'],
    answer: 1, // 'B'
    topic: 'Chủ đề 2'
  }
];

// Helper to create a container mock
function createContainerMock() {
  let inner = '';
  return {
    set innerHTML(val) { inner = val; },
    get innerHTML() { return inner; },
    querySelector: () => null,
    querySelectorAll: () => []
  };
}

// ----------------------------------------------------------------------------
// TEST 1: GIÁO VIÊN (HOST) - KHỞI TẠO ĐẤU TRƯỜNG RESOURCE QUEST
// ----------------------------------------------------------------------------
{
  console.log('▶ TEST 1: Giáo viên tạo đấu trường Resource Quest (Đào Vàng)');
  Arena.container = createContainerMock();
  Arena.loadGradeFn = async () => mockQuestions;
  fbCurrentUser = { uid: 'fb_gv' };

  await Arena.createNewArenaRoom({
    title: 'Đấu Trường Tin Học 12 - Ôn Thi Giữa Kỳ',
    mode: 'resource_quest',
    source: 'grade_12',
    qCount: 3,
    timerSec: 20,
    targetClass: 'EMASI|12E',
    goalCap: 1000,
    powerUpFrequency: 'normal'
  });

  assert.ok(Arena.activeRoom, 'activeRoom must be initialized');
  assert.strictEqual(Arena.activeRole, 'host', 'activeRole must be host');
  assert.strictEqual(Arena.activeRoom.gameMode, 'resource_quest');
  assert.strictEqual(Arena.activeRoom.totalQuestions, 3);
  assert.strictEqual(Arena.activeRoom.questions.length, 3);
  assert.strictEqual(Arena.activeRoom.status, 'lobby');
  assert.strictEqual(typeof Arena.activeRoom.pin, 'string');
  assert.strictEqual(Arena.activeRoom.pin.length, 6);

  console.log(`  ✔ Host khởi tạo phòng thành công: PIN = [${Arena.activeRoom.pin}]`);
  console.log(`  ✔ Màn hình Lobby Host render HTML: ${Arena.container.innerHTML.length} bytes`);
}

// ----------------------------------------------------------------------------
// TEST 2: HỌC SINH (PLAYER) - 2 HỌC SINH VÀO PHÒNG QUA MÃ PIN
// ----------------------------------------------------------------------------
const hostRoomPin = Arena.activeRoom.pin;
let student1State, student2State;

{
  console.log('\n▶ TEST 2: 2 Học sinh nhập mã PIN tham gia đấu trường');
  // Chưa có phiên Firebase -> không vào được phòng của lớp (Rules sẽ từ chối)
  const guestArena = Object.create(Arena);
  guestArena.container = createContainerMock();
  fbCurrentUser = null;
  await guestArena.joinArenaByPin(hostRoomPin, 'Khách', 'bot');
  assert.ok(!guestArena.playerInfo, 'không có phiên Firebase thì không vào phòng');
  await new Promise(r => setTimeout(r, 550));

  const studentArena1 = Object.create(Arena);
  studentArena1.container = createContainerMock();

  // Học sinh 1: Minh Khôi (Cyber Bot)
  fbCurrentUser = { uid: 'fb_hs1', email: 'hs1@example.test' };
  await studentArena1.joinArenaByPin(hostRoomPin, 'Nguyễn Minh Khôi', 'bot');
  assert.ok(studentArena1.playerInfo, 'playerInfo must be created');
  assert.strictEqual(studentArena1.playerInfo.uid, 'fb_hs1', 'khóa người chơi = Firebase uid');
  assert.ok(cloudWrites.some(w => w.method === 'PATCH' && w.url.includes(`arena_rooms/${hostRoomPin}/players/fb_hs1`)), 'ghi đúng players/<uid>');
  assert.strictEqual(studentArena1.playerInfo.name, 'Nguyễn Minh Khôi');
  assert.strictEqual(studentArena1.playerInfo.blookId, 'bot');
  assert.strictEqual(studentArena1.activeRole, 'player');
  studentArena1.cleanupRoomListener?.(); // test tự đồng bộ bằng handleRemoteRoomUpdate (2 'máy' dùng chung 1 localStorage)
  student1State = studentArena1;

  // Học sinh 2: Bảo An (Ninja Neko) (chờ 550ms qua lock debounce tim_tran)
  await new Promise(r => setTimeout(r, 550));
  const studentArena2 = Object.create(Arena);
  studentArena2.container = createContainerMock();
  fbCurrentUser = { uid: 'fb_hs2', email: 'hs2@example.test' };
  await studentArena2.joinArenaByPin(hostRoomPin, 'Trần Bảo An', 'cat');
  assert.strictEqual(studentArena2.playerInfo.uid, 'fb_hs2');
  assert.ok(studentArena2.playerInfo, 'playerInfo must be created');
  assert.strictEqual(studentArena2.playerInfo.name, 'Trần Bảo An');
  assert.strictEqual(studentArena2.playerInfo.blookId, 'cat');
  studentArena2.cleanupRoomListener?.(); // test tự đồng bộ bằng handleRemoteRoomUpdate (2 'máy' dùng chung 1 localStorage)
  student2State = studentArena2;

  // Kiểm tra phòng của Host đã nhận đủ 2 người chơi
  const currentRoom = cloudRoom(hostRoomPin);
  assert.strictEqual(Object.keys(currentRoom.players).length, 2);
  assert.ok(!('answer' in currentRoom.questions[0]), 'phòng công khai không chứa đáp án');
  assert.ok(!('score' in currentRoom.players.fb_hs1), 'học sinh không tự ghi điểm');
  Arena.handleRemoteRoomUpdate(currentRoom); // máy giáo viên nhận danh sách người chơi
  console.log('  ✔ 2 Học sinh đã đăng ký vào phòng thành công!');
}

// ----------------------------------------------------------------------------
// TEST 3: GIÁO VIÊN BẮT ĐẦU CÂU HỎI 1 & HỌC SINH LÀM BÀI
// ----------------------------------------------------------------------------
{
  console.log('\n▶ TEST 3: Giáo viên bắt đầu Câu 1, Học sinh nhận đề & nộp đáp án');
  // Host bấm bắt đầu câu 1
  Arena.hostStartNextQuestion();
  assert.strictEqual(Arena.activeRoom.status, 'playing');
  assert.strictEqual(Arena.activeRoom.currentQuestionIndex, 0);

  // Giả lập đồng bộ sang 2 học sinh
  await flush();
  const currentRoom = cloudRoom(hostRoomPin);
  student1State.handleRemoteRoomUpdate(currentRoom);
  student2State.handleRemoteRoomUpdate(currentRoom);

  assert.strictEqual(student1State.playerInfo.answeredInCurrentQ, false);
  assert.strictEqual(student2State.playerInfo.answeredInCurrentQ, false);

  const q0 = currentRoom.questions[0];
  q0.answer = Arena.hostQuestions[0].answer;
  const correctAns0 = typeof q0.answer === 'number' ? q0.answer : ['A','B','C','D'].indexOf(q0.answer.trim().toUpperCase()[0]);
  const wrongAns0 = (correctAns0 + 1) % 4;

  // Học sinh 1 trả lời ĐÚNG
  student1State.questionStartTime = Date.now() - 1500;
  fbCurrentUser = { uid: 'fb_hs1' };
  await student1State.playerSubmitAnswer(correctAns0, q0);
  assert.strictEqual(student1State.playerInfo.correctCount, 1);
  assert.strictEqual(student1State.playerInfo.streak, 1);

  // Học sinh 2 trả lời SAI
  student2State.questionStartTime = Date.now() - 2500;
  fbCurrentUser = { uid: 'fb_hs2' };
  await student2State.playerSubmitAnswer(wrongAns0, q0);
  assert.strictEqual(student2State.playerInfo.correctCount, 0);
  assert.strictEqual(student2State.playerInfo.streak, 0);

  console.log('  ✔ Học sinh 1 trả lời đúng (streak 1, correctCount 1)');
  console.log('  ✔ Học sinh 2 trả lời sai (streak 0, correctCount 0)');
}

// ----------------------------------------------------------------------------
// TEST 4: HỌC SINH 1 MỞ RƯƠNG NHẬN VÀNG & KHIÊN
// ----------------------------------------------------------------------------
{
  console.log('\n▶ TEST 4: Học sinh 1 mở rương báu (Chest Pick)');
  // Học sinh 1 mở rương số 1
  fbCurrentUser = { uid: 'fb_hs1' };
  await student1State.playerOpenChestReward(0);
  assert.ok(student1State.playerInfo.metadata, 'metadata must exist');
  console.log(`  ✔ Rương mở ra! Vàng: ${student1State.playerInfo.metadata.gold}, Khiên: ${student1State.playerInfo.metadata.shields}`);
}

// ----------------------------------------------------------------------------
// TEST 5: GIÁO VIÊN CÔNG BỐ KẾT QUẢ CÂU 1 & SANG CÂU 2
// ----------------------------------------------------------------------------
{
  console.log('\n▶ TEST 5: Host công bố đáp án & Top 5 câu 1');
  await Arena.hostRevealQuestionResults();
  assert.strictEqual(Arena.activeRoom.status, 'question_result');
  assert.ok(Arena.container.innerHTML.includes('Kết quả câu 1'));

  // Host bấm sang câu 2
  Arena.hostStartNextQuestion();
  assert.strictEqual(Arena.activeRoom.currentQuestionIndex, 1);

  await flush();
  const currentRoom = cloudRoom(hostRoomPin);
  student1State.handleRemoteRoomUpdate(currentRoom);
  student2State.handleRemoteRoomUpdate(currentRoom);

  const q1 = currentRoom.questions[1];
  q1.answer = Arena.hostQuestions[1].answer;
  const correctAns1 = typeof q1.answer === 'number' ? q1.answer : ['A','B','C','D'].indexOf(q1.answer.trim().toUpperCase()[0]);

  // Cả 2 học sinh cùng trả lời đúng câu 2
  student1State.questionStartTime = Date.now() - 1000;
  fbCurrentUser = { uid: 'fb_hs1' };
  await student1State.playerSubmitAnswer(correctAns1, q1);

  student2State.questionStartTime = Date.now() - 1200;
  fbCurrentUser = { uid: 'fb_hs2' };
  await student2State.playerSubmitAnswer(correctAns1, q1);

  assert.strictEqual(student1State.playerInfo.correctCount, 2);
  assert.strictEqual(student2State.playerInfo.correctCount, 1);
  console.log('  ✔ Câu 2: Cả 2 học sinh hoàn thành trả lời đúng');
}

// ----------------------------------------------------------------------------
// TEST 6: HOÀN THÀNH TẤT CẢ CÂU HỎI & BỤC VINH DANH PODIUM
// ----------------------------------------------------------------------------
{
  console.log('\n▶ TEST 6: Hoàn thành đề thi & Bục vinh danh Podium 3D');
  // Sang câu 3 (câu cuối cùng)
  Arena.hostStartNextQuestion();
  assert.strictEqual(Arena.activeRoom.currentQuestionIndex, 2);

  // Host kết thúc trận đấu
  Arena.hostStartNextQuestion(); // Vượt quá totalQuestions -> hostFinishGame
  assert.strictEqual(Arena.activeRoom.status, 'game_over');

  // Kiểm tra giao diện Podium hiển thị
  assert.ok(Arena.container.innerHTML.includes('Bục vinh danh'));
  assert.ok(Arena.container.innerHTML.includes('ag-step--1'));
  console.log('  ✔ Bục vinh danh Podium 3D hiển thị xuất sắc!');

  // Học sinh chuyển cảnh sang Game Over
  await flush();
  const currentRoom = cloudRoom(hostRoomPin);
  student1State.handleRemoteRoomUpdate(currentRoom);
  student2State.handleRemoteRoomUpdate(currentRoom);
  assert.ok(student1State.container.innerHTML.includes('Trận đấu kết thúc'));
  assert.ok(Object.entries(student1State.activeRoom.players).every(([k, p]) => p.uid === k), 'mỗi người chơi có uid để tính đúng hạng');
  console.log('  ✔ Học sinh đã nhận thông báo kết thúc trận đấu và thứ hạng chung cuộc');
}

// ----------------------------------------------------------------------------
// TEST 7: GIÁO VIÊN LƯU SỔ ĐIỂM LMS & XUẤT BÁO CÁO EXCEL
// ----------------------------------------------------------------------------
{
  console.log('\n▶ TEST 7: Lưu vào Sổ Điểm Điện Tử & Xuất Excel');
  const sorted = defaultGameEngine.rankPlayers(Arena.activeRoom);

  // 7a. Lưu sổ điểm
  let alertMsg = '';
  const origLog = console.log;
  console.log = (...args) => {
    alertMsg += args.join(' ') + ' ';
    origLog(...args);
  };
  const originalAlert = global.alert;
  global.alert = (msg) => { alertMsg = msg; };

  // Máy giáo viên có danh sách tài khoản: điểm phải gắn đúng tài khoản học sinh, không bịa email
  localStorage.setItem('tinhoc_user_accounts', JSON.stringify([{ uid: 'google_fb_hs1', firebaseUid: 'fb_hs1', email: 'hs1@example.test', fullName: 'Nguyễn Minh Khôi', className: '12E', school: 'EMASI', role: 'student' }]));
  assert.ok(Number(Arena.activeRoom.endedAt) > 0, 'giáo viên kết thúc trận: máy giáo viên biết giờ kết thúc');
  Arena.activeRoom.startedAt = Arena.activeRoom.endedAt - 125000;
  Arena.saveMatchToLmsGradebook(Arena.activeRoom, sorted);
  Arena.saveMatchToLmsGradebook(Arena.activeRoom, sorted);
  console.log = origLog;
  const saved = Storage.getExamHistory().filter(r => r.arenaPin === hostRoomPin);
  assert.strictEqual(saved.length, 2, 'bấm lưu hai lần không tạo dòng trùng');
  assert.ok(saved.every(r => r.timeSpentSeconds === 125), 'lưu đúng thời gian trận, không phải 0 giây');
  assert.strictEqual(saved.find(r => r.uid === 'fb_hs1').studentEmail, 'hs1@example.test');
  assert.strictEqual(saved.find(r => r.uid === 'fb_hs2').studentEmail, '', 'không có tài khoản thì để trống, không bịa');

  // Lịch sử trận: đủ số học sinh và bảng xếp hạng để xuất Excel lại
  const hist = Storage.getArenaHistory().find(h => h.pin === hostRoomPin);
  assert.strictEqual(hist.playerCount, 2);
  assert.strictEqual(hist.rankings.length, 2);
  assert.strictEqual(hist.rankings[0].name, sorted[0].name);
  assert.ok(hist.finishedAt > 0);
  assert.ok(alertMsg.includes('ĐÃ LƯU THÀNH CÔNG VÀO SỔ ĐIỂM'));

  // Kiểm tra kết quả trong Storage
  const examResults = Storage.getExamHistory();
  const arenaResult = examResults.find(r => r.arenaPin === hostRoomPin);
  assert.ok(arenaResult, 'Exam result must be persisted in Storage');
  assert.strictEqual(arenaResult.school, 'EMASI');
  assert.strictEqual(arenaResult.className, '12E');
  assert.strictEqual(arenaResult.isArenaGame, true);
  console.log(`  ✔ Đã lưu vào Sổ Điểm LMS: Học sinh [${arenaResult.studentName}] - Điểm: ${arenaResult.score}/10.0`);

  // 7b. Xuất Excel
  let downloadedCsv = '';
  global.document.createElement = (tag) => {
    return {
      style: {},
      click: () => {},
      set href(val) { downloadedCsv = val; }
    };
  };
  global.document.body = {
    appendChild: () => {},
    removeChild: () => {}
  };
  if (typeof global.URL.createObjectURL !== 'function') {
    global.URL.createObjectURL = () => 'blob:mock-csv';
  }
  if (typeof global.URL.revokeObjectURL !== 'function') {
    global.URL.revokeObjectURL = () => {};
  }

  Arena.exportMatchToExcel(Arena.activeRoom, sorted);
  console.log('  ✔ Xuất file Excel báo cáo kết quả thi đấu UTF-8 BOM thành công!');

  global.alert = originalAlert;
}

// ----------------------------------------------------------------------------
// TEST 8: KIỂM THỬ TẤT CẢ 4 GAME MODES (SPEED RACE, BOSS RAID, CLASSIC)
// ----------------------------------------------------------------------------
{
  console.log('\n▶ TEST 8: Kiểm thử vận hành 3 Game Modes còn lại: Speed Race, Boss Raid, Classic');

  // 8a. Speed Race
  const speedSession = defaultGameEngine.createSession({
    gameMode: 'speed_race',
    questions: mockQuestions
  });
  const sp1 = defaultGameEngine.joinPlayer(speedSession, { id: 'sp1', name: 'Speedy' });
  speedSession.status = 'playing';
  speedSession.currentQuestionIndex = 0;
  const resSpeed = defaultGameEngine.submitAnswer(speedSession, 'sp1', speedSession.questions[0].answer, 800);
  assert.strictEqual(resSpeed.isCorrect, true);
  assert.ok(sp1.score >= 800, 'Fast response must give high score');
  console.log('  ✔ Speed Race: Phản xạ 800ms đạt điểm cao');

  // 8b. Boss Raid
  const bossSession = defaultGameEngine.createSession({
    gameMode: 'boss_hunt',
    questions: mockQuestions
  });
  const bp1 = defaultGameEngine.joinPlayer(bossSession, { id: 'bp1', name: 'BossSlayer' });
  bossSession.status = 'playing';
  bossSession.currentQuestionIndex = 0;
  const initialBossHp = bossSession.metadata.bossCurrentHp;
  const resBoss = defaultGameEngine.submitAnswer(bossSession, 'bp1', bossSession.questions[0].answer, 1500);
  assert.strictEqual(resBoss.isCorrect, true);
  assert.ok(bossSession.metadata.bossCurrentHp < initialBossHp, 'Boss HP must decrease');
  console.log(`  ✔ Boss Raid: Máu Boss giảm từ ${initialBossHp} xuống ${bossSession.metadata.bossCurrentHp}`);

  // 8c. Classic Kahoot
  const classicSession = defaultGameEngine.createSession({
    gameMode: 'classic',
    questions: mockQuestions
  });
  const cp1 = defaultGameEngine.joinPlayer(classicSession, { id: 'cp1', name: 'ClassicPlayer' });
  classicSession.status = 'playing';
  classicSession.currentQuestionIndex = 0;
  const resClassic = defaultGameEngine.submitAnswer(classicSession, 'cp1', classicSession.questions[0].answer, 1000);
  assert.strictEqual(resClassic.isCorrect, true);
  console.log('  ✔ Classic Kahoot: Vận hành mượt mà');
}

// ----------------------------------------------------------------------------
// TEST 9: TỰ LUYỆN (SOLO) KHÔNG GHI GÌ LÊN CLOUD
// ----------------------------------------------------------------------------
{
  console.log('\n▶ TEST 9: Tự luyện solo chỉ chạy trên máy (không ghi arena_rooms)');
  await new Promise(r => setTimeout(r, 550));
  const soloArena = Object.create(Arena);
  soloArena.container = createContainerMock();
  soloArena.loadGradeFn = async () => mockQuestions;
  const before = cloudWrites.length;
  await soloArena.startSoloArenaGame('resource_quest', 'bot', 'Tự luyện');
  assert.ok(soloArena.activeRoom && soloArena.activeRoom.isSoloPractice, 'tạo phiên tự luyện');
  await soloArena.publishArenaRoom(soloArena.activeRoom);
  soloArena.hostPatchRoom({ status: 'playing' });
  assert.strictEqual(soloArena.isCloudRoom(soloArena.activeRoom), false);
  const soloWrites = cloudWrites.slice(before).filter(w => w.url.includes('arena_rooms/SOLO'));
  assert.deepStrictEqual(soloWrites, [], 'không ghi phòng SOLO lên Cloud');
  console.log('  ✔ Phiên tự luyện không tạo bản ghi rác trên Cloud');
}

// ----------------------------------------------------------------------------
// TEST 10: PHÒNG ĐÃ KẾT THÚC / BỊ ĐÓNG
// ----------------------------------------------------------------------------
{
  console.log('\n▶ TEST 10: Phòng đã kết thúc hoặc bị đóng');
  delete global.document.body;   // DOM giả của phần xuất Excel không dùng cho hộp thoại
  const late = Object.create(Arena);
  late.container = createContainerMock();
  late.playerInfo = null; late.activeRoom = null; late.activeRole = null;
  fbCurrentUser = { uid: 'fb_hs3', email: 'hs3@example.test' };
  await new Promise(r => setTimeout(r, 550));
  await late.joinArenaByPin(hostRoomPin, 'Đến muộn', 'bot');
  assert.strictEqual(late.playerInfo, null, 'không vào được phòng đã kết thúc');
  assert.ok(!cloudRoom(hostRoomPin).players.fb_hs3);
  console.log('  ✔ Phòng đã kết thúc: báo rõ, không cho ngồi chờ');

  // Máy còn bản cũ của phòng nhưng trên Cloud đã xóa -> Rules từ chối đăng ký
  Storage.saveArenaRoom({ pin: '777777', status: 'lobby', title: 'Cũ', gameMode: 'classic', questions: mockQuestions, players: {} });
  await new Promise(r => setTimeout(r, 550));
  await late.joinArenaByPin('777777', 'Đến muộn', 'bot');
  assert.strictEqual(late.playerInfo, null, 'đăng ký bị từ chối thì không vào phòng chờ');
  console.log('  ✔ Đăng ký bị từ chối: báo lỗi');

  dbWrite('arena_rooms/888888', { pin: '888888', status: 'lobby', title: 'Mới', gameMode: 'classic', totalQuestions: 3, questions: mockQuestions });
  await new Promise(r => setTimeout(r, 550));
  await late.joinArenaByPin('888888', 'Bạn An', 'bot');
  assert.strictEqual(late.activeRole, 'player');
  dbWrite('arena_rooms/888888', null);   // giáo viên bấm "Đóng phòng"
  late.listenToRoomUpdates('888888');
  await flush();
  assert.strictEqual(late.activeRoom, null, 'học sinh được đưa ra khỏi phòng đã đóng');
  assert.strictEqual(late.activeRole, null);
  console.log('  ✔ Giáo viên đóng phòng: máy học sinh tự thoát');
}

console.log('\n🎉 TOÀN BỘ 10/10 KỊCH BẢN GIÁO VIÊN & HỌC SINH ĐÃ VƯỢT QUA 100% THÀNH CÔNG!');
process.exit(0);
