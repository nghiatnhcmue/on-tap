/**
 * test/rules/exam-teacher.rules.test.mjs — Rules của Sổ điểm (/exam_history), lượt làm bài (/exam_attempts)
 * và nội dung giáo viên (/teacher_contributions, /teacher_videos, /custom_questions, /user_progress).
 * Cách chạy: xem đầu file arena-live.rules.test.mjs (cần Firebase Emulator, Java 17+).
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { ref, set, update, get, remove, query, orderByChild, equalTo } from 'firebase/database';

const env = await initializeTestEnvironment({
  projectId: 'demo-tinhoc',
  database: { rules: readFileSync(process.env.RULES_PATH || 'database.rules.json', 'utf8'), host: '127.0.0.1', port: 9000 }
});
let passed = 0, failed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log('  ✔', name); }
  catch (e) { failed++; console.log('  ✘', name, '\n     ', String(e && e.message || e).split('\n')[0]); }
}
const db = uid => env.authenticatedContext(uid).database();
const anon = () => env.unauthenticatedContext().database();
const rec = (uid, over = {}) => ({ id: 'x', uid, title: 'Đề', date: '2026-12-26T00:00:00Z', score: 5, status: 'completed', ...over });

async function seed() {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.database();
    await set(ref(d, 'roles'), { gv1: { role: 'teacher' }, gv2: { role: 'teacher' }, ad1: { role: 'admin' } });
    await set(ref(d, 'exam_history'), {
      phong: rec('hsA', { roomId: 'P1', studentName: 'Tên cũ' }),
      luyen: rec('hsA'),
      nhap: rec('hsA', { status: 'in_progress' }),
      cuaB: rec('hsB')
    });
    await set(ref(d, 'exam_attempts/P1/hsA'), { enteredAt: 1, submissionId: 'phong' });
    await set(ref(d, 'teacher_contributions/c1'), { id: 'c1', status: 'pending' });
    await set(ref(d, 'teacher_videos/v1'), { id: 'v1' });
  });
}

console.log('Sổ điểm (/exam_history)');
await seed();
await check('không token: không đọc, không ghi', async () => {
  await assertFails(get(ref(anon(), 'exam_history/phong')));
  await assertFails(set(ref(anon(), 'exam_history/m'), rec('hsA')));
});
await check('học sinh: lưu được bài tự luyện của mình', () => assertSucceeds(set(ref(db('hsA'), 'exam_history/moi'), rec('hsA', { score: 9 }))));
await check('học sinh: KHÔNG tự tạo điểm cho phòng thi', () => assertFails(set(ref(db('hsA'), 'exam_history/gian'), rec('hsA', { roomId: 'P1', score: 10 }))));
await check('học sinh: KHÔNG gắn bài tự luyện vào phòng thi', () => assertFails(update(ref(db('hsA'), 'exam_history/luyen'), { roomId: 'P1' })));
await check('học sinh: KHÔNG gắn bài đang làm dở vào phòng thi', () => assertFails(update(ref(db('hsA'), 'exam_history/nhap'), { roomId: 'P1', score: 10, status: 'completed' })));
await check('học sinh: KHÔNG gỡ mã phòng khỏi bài thi', () => assertFails(update(ref(db('hsA'), 'exam_history/phong'), { roomId: null })));
await check('học sinh: KHÔNG sửa điểm bài thi', () => assertFails(update(ref(db('hsA'), 'exam_history/phong'), { score: 10 })));
await check('học sinh: cập nhật tên/lớp trên bài thi của mình (đổi hồ sơ)', () => assertSucceeds(update(ref(db('hsA'), 'exam_history/phong'), { studentName: 'Tên mới', studentClass: '12A2' })));
await check('học sinh: hoàn tất bài tự luyện đang dở', () => assertSucceeds(update(ref(db('hsA'), 'exam_history/nhap'), { score: 8, status: 'completed' })));
await check('học sinh: KHÔNG xóa, KHÔNG ghi bài của bạn', async () => {
  await assertFails(remove(ref(db('hsA'), 'exam_history/phong')));
  await assertFails(set(ref(db('hsA'), 'exam_history/phong'), { isDeleted: true }));
  await assertFails(update(ref(db('hsA'), 'exam_history/cuaB'), { score: 1 }));
});
await check('học sinh: chỉ truy vấn được bài của chính mình', async () => {
  await assertSucceeds(get(query(ref(db('hsA'), 'exam_history'), orderByChild('uid'), equalTo('hsA'))));
  await assertFails(get(query(ref(db('hsA'), 'exam_history'), orderByChild('uid'), equalTo('hsB'))));
});
await check('giáo viên: sửa điểm, ghi chú, xóa mềm', async () => {
  await assertSucceeds(update(ref(db('gv1'), 'exam_history/phong'), { score: 7, teacherNote: 'Chấm lại câu 3' }));
  await assertSucceeds(set(ref(db('gv1'), 'exam_history/phong'), { isDeleted: true, id: 'phong' }));
});
await check('học sinh: KHÔNG dựng lại bài giáo viên đã xóa', () => assertFails(set(ref(db('hsA'), 'exam_history/phong'), rec('hsA', { score: 10 }))));

const mark = id => ({ isDeleted: true, deletedAt: 1, id, updatedAt: '2026-12-26T00:00:00Z' });
await check('xóa và phục hồi hàng loạt: admin được, học sinh và không token thì không', async () => {
  for (const d of [db('hsA'), anon()]) await assertFails(update(ref(d, 'exam_history'), { luyen: mark('luyen'), nhap: mark('nhap') }));
  await assertSucceeds(update(ref(db('ad1'), 'exam_history'), { luyen: mark('luyen'), nhap: mark('nhap'), cuaB: mark('cuaB') }));
  await assertFails(update(ref(db('hsA'), 'exam_history'), { luyen: rec('hsA'), nhap: rec('hsA') }));
  await assertSucceeds(update(ref(db('ad1'), 'exam_history'), { luyen: rec('hsA', { roomId: 'P1' }), cuaB: rec('hsB') }));
});

console.log('Lượt làm bài (/exam_attempts): chỉ Worker dùng khóa quản trị');
await check('học sinh, giáo viên, không token: không đọc, không ghi', async () => {
  for (const d of [db('hsA'), db('gv1'), anon()]) {
    await assertFails(get(ref(d, 'exam_attempts/P1/hsA')));
    await assertFails(remove(ref(d, 'exam_attempts/P1/hsA')));
  }
});

console.log('Nội dung giáo viên');
await seed();
for (const [node, id] of [['teacher_contributions', 'c1'], ['teacher_videos', 'v1']]) {
  await check(`${node}: ghi cả nhánh bị từ chối (vì vậy phải ghi từng mục)`, () => assertFails(set(ref(db('gv1'), node), { [id]: { id } })));
  await check(`${node}: giáo viên ghi, sửa, xóa từng mục`, async () => {
    await assertSucceeds(set(ref(db('gv1'), `${node}/moi`), { id: 'moi' }));
    await assertSucceeds(update(ref(db('gv2'), node), { [id]: { id, title: 'sửa' }, moi: null }));
  });
  await check(`${node}: học sinh và khách không ghi được`, async () => {
    await assertFails(set(ref(db('hsA'), `${node}/x`), { id: 'x' }));
    await assertFails(set(ref(anon(), `${node}/x`), { id: 'x' }));
  });
}
await check('custom_questions: giáo viên ghi từng nhánh, học sinh chỉ đọc', async () => {
  await assertSucceeds(update(ref(db('gv1'), 'custom_questions'), { 'modified/q_10_1': { id: 'q_10_1' }, updatedAt: 'x' }));
  await assertSucceeds(get(ref(db('hsA'), 'custom_questions')));
  await assertFails(update(ref(db('hsA'), 'custom_questions'), { updatedAt: 'y' }));
});
await check('user_progress: chỉ chủ tài khoản ghi (kèm tiến trình đấu trường 3D)', async () => {
  await assertSucceeds(set(ref(db('hsA'), 'user_progress/hsA'), { arena3d: { xp: 1 }, updatedAt: 'x' }));
  await assertFails(set(ref(db('hsB'), 'user_progress/hsA'), { arena3d: { xp: 1 } }));
});
await check('user_progress/<uid>/lessons: chủ tài khoản, giáo viên, admin đọc được; học sinh khác và khách thì không; giáo viên không sửa được', async () => {
  await assertSucceeds(set(ref(db('hsA'), 'user_progress/hsA'), { lessons: { 10: { 'Bài 1': { due: { '2026-12-29': 2 }, wrong: 1 } } } }));
  const path = 'user_progress/hsA/lessons';
  for (const uid of ['hsA', 'gv1', 'ad1']) await assertSucceeds(get(ref(db(uid), path)));
  await assertFails(get(ref(db('hsB'), path)));
  await assertFails(get(ref(anon(), path)));
  await assertFails(set(ref(db('gv1'), path), { 10: null }));
  await assertFails(get(ref(db('gv1'), 'user_progress')));   // giáo viên đọc từng em, không tải cả trường một lần
});

await env.cleanup();
console.log(`\n${failed ? '❌' : '🎉'} ${passed} đạt, ${failed} lỗi`);
process.exit(failed ? 1 : 0);
