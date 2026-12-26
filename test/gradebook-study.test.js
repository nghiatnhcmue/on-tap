/**
 * test/gradebook-study.test.js — Tab "Tự học theo bài" của Sổ điểm (giáo viên xem mức từng bài của cả lớp).
 * Chạy: node test/gradebook-study.test.js
 */
import assert from 'node:assert/strict';

process.env.TZ = 'Asia/Ho_Chi_Minh';
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
globalThis.window = { location: { origin: 'https://example.test', pathname: '/' }, addEventListener() {}, dispatchEvent() {} };
globalThis.document = { getElementById: () => null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, activeElement: null };
globalThis.CustomEvent = class { constructor(n, o) { this.type = n; this.detail = o?.detail; } };

const { BUILD } = await import('../js/version.js');   // cùng bản nạp với mã của app, để dùng chung Auth
const { buildClasses, readableUid, loadClassProgress, summarizeClass, GradebookStudy } = await import('../js/gradebook-study.js');
const { lessonKey } = await import('../js/core/study-core.js');
const { Storage } = await import('../js/storage.js?v=' + BUILD);
const { Auth } = await import('../js/auth.js?v=' + BUILD);
const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

// ---------- 1. Uid để đọc tiến trình ----------
assert.equal(readableUid({ uid: 'google_123', firebaseUid: 'Fb1' }), 'Fb1');
assert.equal(readableUid({ uid: 'EmailUid9' }), 'EmailUid9', 'tài khoản email: uid chính là uid Firebase');
assert.equal(readableUid({ uid: 'google_123' }), '');
assert.equal(readableUid({ uid: 'user_1700000000' }), '');
assert.equal(readableUid({ uid: 'google_123', firebaseUid: 'google_123' }), '', 'khóa cũ không phải uid Firebase');
assert.equal(readableUid({}), '');

// ---------- 2. Gộp lớp ----------
const acc = (fullName, className, extra = {}) => ({ uid: `u_${fullName}`, email: `${fullName}@x.vn`, fullName, grade: '10', className, school: 'THPT A', ...extra });
const accounts = [
  acc('An', '10A1'),
  acc('Bình', ' 10a1 ', { school: 'thpt a' }),
  acc('Chi', '10A2'),
  acc('Dung', '11A1', { grade: '11' }),
  acc('Cô Giáo', '10A1', { role: 'teacher' }),
  acc('Quản Trị', '10A1', { role: 'admin' }),
  acc('Thầy Tin', 'Tổ Tin học'),           // Cloud không lưu vai trò: nhận ra qua lớp mặc định của giáo viên
  acc('Thiếu Lớp', ''),
  acc('Thiếu Trường', '10A1', { school: '' }),
  acc('Khối Lạ', '10A1', { grade: 'all' }),
  { uid: 'google_7', email: 'GG@x.vn', fullName: 'Giang', grade: '10', className: '10A1', school: 'THPT A' },
  { uid: 'google_7', email: 'gg@x.vn', firebaseUid: 'FbGiang', fullName: 'Giang', grade: '10', className: '10A1', school: 'THPT A' },
  { uid: 'FbGiang', fullName: 'Giang', grade: '10', className: '10A1', school: 'THPT A' }
];
{
  const classes = buildClasses(accounts);
  assert.deepEqual(classes.map(c => [c.school, c.grade, c.className, c.students.length]), [['THPT A', '10', '10A1', 3], ['THPT A', '10', '10A2', 1], ['THPT A', '11', '11A1', 1]]);
  assert.deepEqual(classes[0].students.map(s => [s.name, s.uid]), [['An', 'u_An'], ['Bình', 'u_Bình'], ['Giang', 'FbGiang']], 'mỗi em một lần, xếp theo tên');
  const mine = buildClasses(accounts, (school, grade, className) => className === '10A2');
  assert.deepEqual(mine.map(c => c.className), ['10A2'], 'chỉ thấy lớp được phân công');
  console.log('  ✔ gộp lớp, bỏ trùng tài khoản, bỏ giáo viên, theo phân công');
}

// ---------- 3. Tải: tối đa 6 em cùng lúc, phân loại đúng ----------
const row = (due, wrong = 0) => ({ due, wrong });
const L1 = 'Bài 1. A/B';
const L2 = 'Bài 2: C';
{
  let running = 0;
  let peak = 0;
  const seen = [];
  const get = async (path) => {
    running++; peak = Math.max(peak, running);
    await tick(2);
    running--;
    seen.push(path);
    if (path.includes('/s3/')) return undefined;                    // bị từ chối
    if (path.includes('/s4/')) throw new Error('offline');          // mất mạng
    if (path.includes('/s5/')) return null;                         // chưa có gì
    return { 10: { [lessonKey(L1)]: row({ '2027-01-05': 15 }) } };
  };
  const students = Array.from({ length: 20 }, (_, i) => ({ name: `Em ${i}`, uid: `s${i}` }));
  students.push({ name: 'Không uid', uid: '' });
  const progress = [];
  const out = await loadClassProgress(students, { grade: '10', get, onProgress: (n) => progress.push(n) });
  assert.equal(peak, 6);
  assert.equal(seen.length, 20, 'em không có uid thì không gửi yêu cầu');
  assert.ok(seen.every(p => /^user_progress\/s\d+\/lessons$/.test(p)), 'chỉ tải bản tóm tắt, không tải cả tiến trình');
  assert.equal(progress.at(-1), 21);
  const by = (status) => out.filter(s => s.status === status).map(s => s.name);
  assert.deepEqual(by('error'), ['Em 3', 'Em 4']);
  assert.deepEqual(by('none'), ['Em 5', 'Không uid']);
  assert.equal(by('ok').length, 17);
  assert.equal(await loadClassProgress(students, { grade: '10', get, isCurrent: () => false }), null, 'đổi lớp giữa chừng thì bỏ');
  console.log('  ✔ 6 em cùng lúc; không đọc được và chưa có số liệu tách riêng');
}

// ---------- 4. Tổng hợp theo bài ----------
const lessons = [{ topic: 'T1', name: L1, total: 40 }, { topic: 'T1', name: L2, total: 40 }];
{
  const students = [
    { name: 'An', status: 'ok', lessons: { [lessonKey(L1)]: row({ '2027-01-05': 15 }), [lessonKey(L2)]: row({}, 3) } },
    { name: 'Bình', status: 'ok', lessons: { [lessonKey(L1)]: row({ '2027-01-05': 2 }) } },
    { name: 'Chi', status: 'ok', lessons: { [lessonKey(L1)]: row({ '2026-10-01': 15 }) } },
    { name: 'Dung', status: 'none', lessons: null },
    { name: 'Em', status: 'error', lessons: null }
  ];
  const sum = summarizeClass(students, lessons, '2026-12-26');
  assert.deepEqual(sum[0].counts, { review: 1, learning: 1, strong: 1, new: 0 });
  assert.deepEqual(sum[0].reviewNames, ['Chi'], 'học xong rồi bỏ lâu ngày thì cần ôn lại');
  assert.deepEqual(sum[1].counts, { review: 1, learning: 0, strong: 0, new: 2 }, 'em không có số liệu không bị tính là chưa học');
  console.log('  ✔ đếm mức từng bài, chỉ tính em có số liệu');
}

// ---------- 5. Giao diện: trạng thái giữ qua các lần vẽ lại, đổi lớp giữa chừng, XSS ----------
const manifest = { grades: { 10: { topics: { T: { name: '<b>Chủ đề</b>', lessons: { a: { name: L1, total: 40 }, b: { name: '<img src=x onerror=alert(1)>', total: 40 } } } } }, 11: { topics: {} } } };
const newArea = () => ({ innerHTML: '', isConnected: true, querySelector: () => null, querySelectorAll: () => [], contains: () => false });
{
  const evil = '<script>alert(1)</script>';
  store.set('tinhoc_user', JSON.stringify({ email: 'gv@x.vn', role: 'teacher', uid: 'gv' }));
  store.set('tinhoc_user_accounts', JSON.stringify([
    acc(evil, '10A1', { uid: 'evil' }), acc('An', '10A1', { uid: 'an' }), acc('Cấm', '10A1', { uid: 'cam' }),
    acc('Lan', '"><i>10A2', { uid: 'lan', school: 'THPT <u>B</u>' })
  ]));
  let calls = 0;
  let gate = Promise.resolve();
  GradebookStudy.loadManifest = async () => manifest;
  GradebookStudy.get = async (path) => {
    calls++;
    await gate;
    if (path.includes('/cam/')) return undefined;
    if (path.includes('/an/')) return null;
    return { 10: { [lessonKey(L1)]: row({}, 4), [lessonKey('<img src=x onerror=alert(1)>')]: row({}, 4) } };
  };
  const area = newArea();
  GradebookStudy.mount(area);
  assert.equal(calls, 0, 'chưa bấm xem thì không tải gì');
  assert.match(area.innerHTML, /10A1/);
  const keyOf = (name) => GradebookStudy.classes().find(c => c.className === name).key;
  const [k1, k2] = [keyOf('10A1'), keyOf('"><I>10A2')];

  GradebookStudy.selectClass(k1);
  assert.equal(calls, 0, 'chọn lớp chưa tải, bấm xem mới tải');
  await GradebookStudy.view();
  assert.equal(calls, 3);
  assert.match(area.innerHTML, /1\/3 em có số liệu/);
  assert.match(area.innerHTML, /Chưa có số liệu \(1 em\)/);
  assert.match(area.innerHTML, /Không đọc được \(1 em\)/);
  assert.match(area.innerHTML, /không phải điểm/);
  assert.ok(!/<script>|<img src=x|<u>B|<i>10A2|<b>Chủ đề/.test(area.innerHTML), 'mọi tên đều được làm sạch');
  assert.match(area.innerHTML, /&lt;script&gt;/);

  // Đồng bộ làm Sổ điểm vẽ lại: vẫn lớp đó, hàng đang mở vẫn mở, không tải lại
  GradebookStudy.toggleLesson(L1);
  const again = newArea();
  GradebookStudy.mount(again);
  assert.equal(calls, 3);
  assert.match(again.innerHTML, /aria-expanded="true"/);
  assert.match(again.innerHTML, /1\/3 em có số liệu/);
  await GradebookStudy.view();
  assert.equal(calls, 6, 'lần trước có em không đọc được thì bấm xem là thử lại');

  // Đổi lớp khi đang tải
  let open;
  gate = new Promise(r => { open = r; });
  const pending = GradebookStudy.view({ force: true });
  await tick();
  assert.match(again.innerHTML, /Đang tải/);
  GradebookStudy.selectClass(k2);
  open();
  await pending;
  assert.ok(!/em có số liệu/.test(again.innerHTML), 'kết quả của lớp cũ không hiện vào lớp mới');
  await GradebookStudy.view();
  assert.match(again.innerHTML, /1\/1 em có số liệu/);
  calls = 0;
  await GradebookStudy.view();
  assert.equal(calls, 0, 'xem lại trong vài phút dùng số liệu vừa tải');
  await GradebookStudy.view({ force: true });
  assert.equal(calls, 1, 'nút tải lại thì tải thật');

  // Cả lớp không đọc được: báo rõ, không hiện bảng rỗng
  GradebookStudy.get = async () => { throw new Error('offline'); };
  await GradebookStudy.view({ force: true });
  assert.match(again.innerHTML, /Chưa đọc được số liệu của lớp này/);
  assert.ok(!/data-study-lesson/.test(again.innerHTML));
  // Lần trước lỗi thì bấm xem là thử lại, không dùng kết quả lỗi đã nhớ
  GradebookStudy.get = async () => null;
  await GradebookStudy.view();
  assert.match(again.innerHTML, /Lớp này chưa có em nào có số liệu/);

  // Người khác đăng nhập trên cùng máy và không được phân công lớp này
  Storage.saveTeacherAssignments('gv2@x.vn', [{ school: 'THPT A', grade: '10', className: '10A1' }]);
  Auth.currentUser = { email: 'gv2@x.vn', role: 'teacher', uid: 'gv2' };
  GradebookStudy.mount(again);
  assert.deepEqual(GradebookStudy.classes().map(c => c.className), ['10A1']);
  assert.ok(!/em có số liệu|Lan/.test(again.innerHTML), 'không thấy lớp ngoài phân công');
  console.log('  ✔ giữ trạng thái khi vẽ lại, đổi lớp giữa chừng, báo lỗi rõ, không chèn được mã lạ');
}

// ---------- 6. Nối vào Sổ điểm ----------
{
  const { Gradebook } = await import('../js/gradebook.js');
  const area = newArea();
  const container = { innerHTML: '', querySelectorAll: () => [], querySelector: (s) => (s === '#gb-tab-content-area' ? area : null), contains: () => false };
  Gradebook.activeTab = 'students';
  Gradebook.init(container);
  assert.match(container.innerHTML, /Chưa có kết quả thi nào/);
  assert.match(container.innerHTML, /data-gb-tab="study"/, 'sổ điểm trống vẫn vào được phần tự học');
  Gradebook.activeTab = 'study';
  Gradebook.render();
  assert.match(container.innerHTML, /data-gb-tab="study"/);
  assert.ok(!/id="gb-select-room"|id="gb-input-search"/.test(container.innerHTML), 'bộ lọc của bảng điểm được ẩn');
  assert.match(area.innerHTML, /10A1/);
  console.log('  ✔ tab mới trong Sổ điểm, kể cả khi chưa có bài thi');
}

console.log('\n🎉 gradebook-study.test.js: PASS');
process.exit(0);
