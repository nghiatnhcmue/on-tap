/**
 * test/rules/arena-live.rules.test.mjs — Kiểm tra database.rules.json (Đấu trường + Live Video)
 * trên Firebase Database Emulator, đủ 4 vai: học sinh, giáo viên, admin, không đăng nhập (AGENTS.md D5).
 * KHÔNG chạy cùng `node test/*.test.js` vì cần emulator (Java 17+). Cách chạy (thư mục tạm, không thêm dependency vào dự án):
 *
 *   mkdir rules-test && cd rules-test && npm init -y
 *   npm i firebase-tools@13 @firebase/rules-unit-testing@3 firebase@10
 *   cp <repo>/database.rules.json . && cp <repo>/test/rules/arena-live.rules.test.mjs .
 *   echo '{"database":{"rules":"database.rules.json"},"emulators":{"database":{"port":9000},"ui":{"enabled":false}}}' > firebase.json
 *   npx firebase emulators:exec --only database --project demo-tinhoc "node arena-live.rules.test.mjs"
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { ref, set, update, get, remove } from 'firebase/database';

const RULES = readFileSync(process.env.RULES_PATH || 'database.rules.json', 'utf8');
const env = await initializeTestEnvironment({
  projectId: 'demo-tinhoc',
  database: { rules: RULES, host: '127.0.0.1', port: 9000 }
});

let passed = 0, failed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log('  ✔', name); }
  catch (e) { failed++; console.log('  ✘', name, '\n     ', String(e && e.message || e).split('\n')[0]); }
}

const db = uid => env.authenticatedContext(uid).database();
const anon = () => env.unauthenticatedContext().database();

async function seed() {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async ctx => {
    const d = ctx.database();
    await set(ref(d, 'roles'), { gv1: { role: 'teacher' }, ad1: { role: 'admin' } });
    await set(ref(d, 'arena_rooms/123456'), {
      pin: '123456', status: 'lobby', gameMode: 'gold_quest', title: 'Trận thử',
      metadata: { bossCurrentHp: 500, bossMaxHp: 1000 },
      players: {
        hsA: { uid: 'hsA', name: 'A', score: 10, metadata: { gold: 100, shields: 1, canSteal: true } },
        hsB: { uid: 'hsB', name: 'B', score: 20, metadata: { gold: 80, shields: 0, canSteal: false } }
      }
    });
    await set(ref(d, 'arena_room_secrets/123456'), { answers: [1, 2, 0], hostUid: 'gv1' });
    await set(ref(d, 'live_video_rooms/LV1'), {
      roomId: 'LV1', state: 'waiting', requireApproval: true, hostEmail: 'gv1@example.test',
      students: { hsK: { uid: 'hsK', queueStatus: 'kicked', score: 0 } }
    });
    await set(ref(d, 'live_video_rooms/LV2'), { roomId: 'LV2', state: 'waiting', requireApproval: false });
  });
}

// ---------------- ĐẤU TRƯỜNG ----------------
console.log('Đấu trường (arena_rooms)');
await seed();
await check('không token: không đọc được phòng', () => assertFails(get(ref(anon(), 'arena_rooms/123456'))));
await check('không token: không ghi được người chơi', () => assertFails(set(ref(anon(), 'arena_rooms/123456/players/x'), { name: 'x' })));
await check('học sinh: đọc được phòng', () => assertSucceeds(get(ref(db('hsC'), 'arena_rooms/123456'))));
await check('giáo viên: tạo phòng mới', () => assertSucceeds(set(ref(db('gv1'), 'arena_rooms/999999'), { pin: '999999', status: 'lobby' })));
await check('admin: ghi đè cả phòng (đồng bộ lượt chơi)', () => assertSucceeds(update(ref(db('ad1'), 'arena_rooms/123456'), { status: 'playing' })));
await check('học sinh: KHÔNG tạo được phòng', () => assertFails(set(ref(db('hsA'), 'arena_rooms/555555'), { pin: '555555' })));
await check('học sinh: KHÔNG đổi trạng thái phòng', () => assertFails(update(ref(db('hsA'), 'arena_rooms/123456'), { status: 'game_over' })));
await check('học sinh: KHÔNG xóa phòng', () => assertFails(remove(ref(db('hsA'), 'arena_rooms/123456'))));
await check('học sinh mới: vào phòng (chỉ tên/nhân vật)', () => assertSucceeds(update(ref(db('hsC'), 'arena_rooms/123456/players/hsC'), { name: 'C', blookId: 'bot', isReady: false, joinedAt: 1 })));
await check('học sinh: đổi nhân vật / sẵn sàng', () => assertSucceeds(update(ref(db('hsA'), 'arena_rooms/123456/players/hsA'), { blookId: 'cat', isReady: true })));
await check('học sinh: KHÔNG vào phòng không tồn tại', () => assertFails(update(ref(db('hsC'), 'arena_rooms/000000/players/hsC'), { name: 'C' })));
await check('học sinh: KHÔNG ghi players/<uid người khác>', () => assertFails(update(ref(db('hsC'), 'arena_rooms/123456/players/hsA'), { name: 'X' })));
await check('học sinh: KHÔNG tự ghi điểm', () => assertFails(update(ref(db('hsA'), 'arena_rooms/123456/players/hsA'), { score: 9999 })));
await check('học sinh: KHÔNG tự ghi vàng/metadata', () => assertFails(update(ref(db('hsA'), 'arena_rooms/123456/players/hsA/metadata'), { gold: 5000 })));
await check('học sinh: KHÔNG tạo người chơi kèm điểm', () => assertFails(set(ref(db('hsC'), 'arena_rooms/123456/players/hsC'), { name: 'C', score: 100 })));
await check('học sinh: KHÔNG ghi dấu đã trả lời', () => assertFails(set(ref(db('hsA'), 'arena_rooms/123456/answered/0/hsA'), true)));
await check('học sinh: KHÔNG trừ vàng người khác (cướp do máy chủ làm)', () => assertFails(update(ref(db('hsA'), 'arena_rooms/123456/players/hsB/metadata'), { gold: 60 })));
await check('học sinh: KHÔNG ghi máu boss', () => assertFails(set(ref(db('hsA'), 'arena_rooms/123456/metadata/bossCurrentHp'), 450)));
await check('học sinh: tên quá dài bị từ chối', () => assertFails(update(ref(db('hsA'), 'arena_rooms/123456/players/hsA'), { name: 'x'.repeat(61) })));
await check('giáo viên: ghi điểm người chơi (chỉnh tay)', () => assertSucceeds(update(ref(db('gv1'), 'arena_rooms/123456/players/hsA'), { score: 50 })));
await check('học sinh: KHÔNG đọc đáp án bí mật', () => assertFails(get(ref(db('hsA'), 'arena_room_secrets/123456'))));
await check('không token: KHÔNG đọc đáp án bí mật', () => assertFails(get(ref(anon(), 'arena_room_secrets/123456'))));
await check('học sinh: KHÔNG ghi đáp án bí mật', () => assertFails(set(ref(db('hsA'), 'arena_room_secrets/123456/answers/0'), 2)));
await check('giáo viên: tạo & đọc đáp án bí mật', () => assertSucceeds(set(ref(db('gv1'), 'arena_room_secrets/999999'), { answers: [0, 1], hostUid: 'gv1' })));
await check('admin: đọc đáp án bí mật', () => assertSucceeds(get(ref(db('ad1'), 'arena_room_secrets/123456'))));
await check('học sinh: rời phòng (xóa players/<uid mình>)', () => assertSucceeds(remove(ref(db('hsC'), 'arena_rooms/123456/players/hsC'))));

// ---------------- LIVE VIDEO ----------------
console.log('Live Video (live_video_rooms)');
await seed();
await check('không token: không đọc được phòng', () => assertFails(get(ref(anon(), 'live_video_rooms/LV1'))));
await check('giáo viên: tạo phòng', () => assertSucceeds(set(ref(db('gv1'), 'live_video_rooms/LV9'), { roomId: 'LV9', state: 'waiting' })));
await check('giáo viên: điều khiển phòng (state/currentTime)', () => assertSucceeds(update(ref(db('gv1'), 'live_video_rooms/LV1'), { state: 'playing', currentTime: 12 })));
await check('học sinh: KHÔNG tạo phòng', () => assertFails(set(ref(db('hsA'), 'live_video_rooms/LV8'), { roomId: 'LV8' })));
await check('học sinh: KHÔNG điều khiển phòng', () => assertFails(update(ref(db('hsA'), 'live_video_rooms/LV1'), { state: 'finished' })));
await check('học sinh: KHÔNG tắt chế độ duyệt', () => assertFails(set(ref(db('hsA'), 'live_video_rooms/LV1/requireApproval'), false)));
await check('học sinh: vào hàng chờ (pending) ở phòng cần duyệt', () => assertSucceeds(set(ref(db('hsA'), 'live_video_rooms/LV1/students/hsA'), { uid: 'hsA', queueStatus: 'pending', score: 0 })));
await check('học sinh: KHÔNG tự duyệt mình ở phòng cần duyệt', () => assertFails(update(ref(db('hsA'), 'live_video_rooms/LV1/students/hsA'), { queueStatus: 'admitted' })));
await check('giáo viên: duyệt học sinh', () => assertSucceeds(set(ref(db('gv1'), 'live_video_rooms/LV1/students/hsA/queueStatus'), 'admitted')));
await check('học sinh đã duyệt: vào lại vẫn giữ admitted', () => assertSucceeds(set(ref(db('hsA'), 'live_video_rooms/LV1/students/hsA'), { uid: 'hsA', queueStatus: 'admitted', score: 0 })));
await check('học sinh: vào thẳng (admitted) ở phòng không cần duyệt', () => assertSucceeds(set(ref(db('hsB'), 'live_video_rooms/LV2/students/hsB'), { uid: 'hsB', queueStatus: 'admitted' })));
await check('học sinh bị mời ra: KHÔNG tự gỡ trạng thái kicked', () => assertFails(set(ref(db('hsK'), 'live_video_rooms/LV1/students/hsK'), { uid: 'hsK', queueStatus: 'pending' })));
await check('học sinh: KHÔNG ghi bản ghi của bạn khác', () => assertFails(update(ref(db('hsB'), 'live_video_rooms/LV1/students/hsA'), { score: 99 })));
await check('học sinh: cập nhật lastSeen/ready/score của mình', () => assertSucceeds(update(ref(db('hsA'), 'live_video_rooms/LV1/students/hsA'), { lastSeen: Date.now(), ready: true, score: 3 })));
await check('học sinh: trả lời câu hỏi (responses/<câu>/<uid mình>)', () => assertSucceeds(set(ref(db('hsA'), 'live_video_rooms/LV1/responses/q1/hsA'), { selected: 'A', isCorrect: true })));
await check('học sinh: KHÔNG ghi câu trả lời thay bạn', () => assertFails(set(ref(db('hsA'), 'live_video_rooms/LV1/responses/q1/hsB'), { selected: 'A' })));
await check('giáo viên: mời học sinh ra (xóa bản ghi)', () => assertSucceeds(remove(ref(db('gv1'), 'live_video_rooms/LV1/students/hsA'))));
await check('học sinh: KHÔNG xóa bạn khác', () => assertFails(remove(ref(db('hsB'), 'live_video_rooms/LV1/students/hsK'))));

await env.cleanup();
console.log(`\n${failed ? '❌' : '🎉'} ${passed} đạt, ${failed} lỗi`);
process.exit(failed ? 1 : 0);
