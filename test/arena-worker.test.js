/**
 * test/arena-worker.test.js — Chấm Đấu trường phía máy chủ (worker/arena.js) với RTDB giả lập có ETag.
 */
import assert from 'node:assert';
import { handleArenaAnswer, handleArenaAction, ArenaError } from '../worker/arena.js';

function fakeRtdb(initial) {
  const db = JSON.parse(JSON.stringify(initial));
  let ver = 0;
  const etags = new Map();
  const parts = p => p.split('/').filter(Boolean);
  const read = p => parts(p).reduce((o, k) => (o == null ? null : (o[k] === undefined ? null : o[k])), db);
  const write = (p, v) => {
    const ks = parts(p); let o = db;
    ks.slice(0, -1).forEach(k => { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
    const last = ks[ks.length - 1];
    o[last] = v?.['.sv']?.increment !== undefined ? (Number(o[last]) || 0) + v['.sv'].increment : JSON.parse(JSON.stringify(v));
    etags.set(p, String(++ver));
  };
  return {
    db,
    writes: 0,
    async get(p) { return JSON.parse(JSON.stringify(read(p))); },
    async getWithEtag(p) { return { value: JSON.parse(JSON.stringify(read(p))), etag: etags.get(p) || 'null_etag' }; },
    async putIf(p, v, etag) { if ((etags.get(p) || 'null_etag') !== etag) return false; write(p, v); this.writes++; return true; },
    async patch(p, obj) { Object.entries(obj).forEach(([k, v]) => write(`${p}/${k}`, v)); this.writes++; }
  };
}

const T0 = 1_000_000;
function room(mode, extra = {}) {
  return {
    arena_rooms: {
      '123456': {
        pin: '123456', gameMode: mode, status: 'playing', currentQuestionIndex: 0, questionStartedAt: T0,
        settings: { timeLimitPerQuestion: 20 }, totalQuestions: 3,
        questions: [{ question: 'q0', options: ['a', 'b', 'c', 'd'] }, { question: 'q1', options: ['a', 'b', 'c', 'd'] }, { question: 'q2', options: ['a', 'b', 'c', 'd'] }],
        metadata: mode === 'boss_hunt' ? { bossMaxHp: 1000, bossCurrentHp: 1000 } : {},
        players: {
          u1: { name: 'An', score: 0, metadata: mode === 'resource_quest' ? { gold: 0, shields: 0 } : {} },
          u2: { name: 'Bình', score: 0, metadata: mode === 'resource_quest' ? { gold: 100, shields: 0 } : {} }
        },
        ...extra
      }
    },
    arena_room_secrets: { '123456': { answers: [1, 2, 0] } }
  };
}
const expectErr = async (p, code) => {
  await assert.rejects(p, e => e instanceof ArenaError && e.code === code, `phải lỗi ${code}`);
};

// 1. Chấm đúng theo đáp án bí mật + thời gian theo giờ máy chủ
{
  const rtdb = fakeRtdb(room('classic'));
  const r = await handleArenaAnswer({ rtdb, uid: 'u1', body: { pin: '123456', qIndex: 0, answerIndex: 1 }, now: T0 + 5000 });
  assert.strictEqual(r.isCorrect, true);
  assert.strictEqual(r.responseTime, 5000, 'thời gian tính bằng giờ máy chủ');
  assert.ok(r.scoreDelta > 0);
  assert.strictEqual(rtdb.db.arena_rooms['123456'].players.u1.score, r.scoreDelta);
  assert.strictEqual(rtdb.db.arena_rooms['123456'].players.u1.name, 'An', 'không ghi đè tên');
  assert.deepStrictEqual(rtdb.db.arena_room_secrets['123456'].responses[0].u1, { a: 1, c: true, t: 5000 });
  assert.deepStrictEqual(rtdb.db.arena_rooms['123456'].answered[0], { u1: true }, 'phòng công khai chỉ có dấu đã trả lời');
  assert.ok(!('currentAnswer' in rtdb.db.arena_rooms['123456'].players.u1), 'không lộ phương án đã chọn');
  assert.ok(!('answer' in rtdb.db.arena_rooms['123456'].questions[0]), 'không ghi đáp án vào phòng công khai');
  // 2. Trả lời lần 2 bị chặn
  await expectErr(handleArenaAnswer({ rtdb, uid: 'u1', body: { pin: '123456', qIndex: 0, answerIndex: 0 }, now: T0 + 6000 }), 'ALREADY_ANSWERED');
  // 3. Sai câu / hết giờ / không ở trong phòng / chưa đăng nhập
  await expectErr(handleArenaAnswer({ rtdb, uid: 'u2', body: { pin: '123456', qIndex: 1, answerIndex: 2 }, now: T0 + 1000 }), 'WRONG_QUESTION');
  await expectErr(handleArenaAnswer({ rtdb, uid: 'u2', body: { pin: '123456', qIndex: 0, answerIndex: 1 }, now: T0 + 30000 }), 'TIME_UP');
  await expectErr(handleArenaAnswer({ rtdb, uid: 'x9', body: { pin: '123456', qIndex: 0, answerIndex: 1 }, now: T0 + 1000 }), 'NOT_IN_ROOM');
  await expectErr(handleArenaAnswer({ rtdb, uid: null, body: { pin: '123456', qIndex: 0, answerIndex: 1 } }), 'UNAUTHORIZED');
  await expectErr(handleArenaAnswer({ rtdb, uid: 'u2', body: { pin: '../x', qIndex: 0, answerIndex: 1 } }), 'BAD_PIN');
  console.log('  ✔ Chấm phía máy chủ, chặn trả lời lại/sai câu/hết giờ');
}

// 4. Hai request đồng thời của cùng một học sinh: chỉ một được tính
{
  const rtdb = fakeRtdb(room('classic'));
  const body = { pin: '123456', qIndex: 0, answerIndex: 1 };
  const res = await Promise.allSettled([
    handleArenaAnswer({ rtdb, uid: 'u1', body, now: T0 + 1000 }),
    handleArenaAnswer({ rtdb, uid: 'u1', body, now: T0 + 1000 })
  ]);
  assert.strictEqual(res.filter(r => r.status === 'fulfilled').length, 1, 'chỉ 1 lần trả lời được tính');
  console.log('  ✔ Khóa ETag chống bấm đồng thời');
}

// 5. Boss: nhiều học sinh trừ máu đồng thời không ghi đè nhau; hạ boss -> game_over
{
  const rtdb = fakeRtdb(room('boss_hunt'));
  const [a, b] = await Promise.all([
    handleArenaAnswer({ rtdb, uid: 'u1', body: { pin: '123456', qIndex: 0, answerIndex: 1 }, now: T0 }),
    handleArenaAnswer({ rtdb, uid: 'u2', body: { pin: '123456', qIndex: 0, answerIndex: 1 }, now: T0 })
  ]);
  assert.strictEqual(a.damageDealt, 200);
  assert.strictEqual(rtdb.db.arena_rooms['123456'].metadata.bossCurrentHp, 1000 - a.damageDealt - b.damageDealt);
  rtdb.db.arena_rooms['123456'].metadata.bossCurrentHp = 50;
  rtdb.db.arena_rooms['123456'].currentQuestionIndex = 1;
  await handleArenaAnswer({ rtdb, uid: 'u1', body: { pin: '123456', qIndex: 1, answerIndex: 2 }, now: T0 });
  assert.strictEqual(rtdb.db.arena_rooms['123456'].status, 'game_over');
  assert.strictEqual(rtdb.db.arena_rooms['123456'].metadata.bossCurrentHp, 0);
  console.log('  ✔ Máu boss nguyên tử, hạ boss kết thúc trận');
}

// 6. Đào vàng: rương do máy chủ cấp; không tin chỉ số rương/tỉ lệ cướp từ client
{
  const rtdb = fakeRtdb(room('resource_quest'));
  await expectErr(handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'CHEST_PICK', chestIndex: 0 } }), 'NO_CHEST');
  await expectErr(handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'STEAL_EXECUTE', targetPlayerId: 'u2' } }), 'NO_STEAL');
  const r = await handleArenaAnswer({ rtdb, uid: 'u1', body: { pin: '123456', qIndex: 0, answerIndex: 1 }, now: T0 + 1000 });
  assert.ok(r.rewardOptions.length > 0, 'trả lời đúng -> có rương');
  // Ép rương cướp để kiểm tra giao dịch 2 người
  rtdb.db.arena_rooms['123456'].players.u1.metadata.pendingChests = [{ id: 's', type: 'steal', value: 0.2, label: 'Cướp' }];
  await handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'CHEST_PICK', chestIndex: 0 } });
  assert.strictEqual(rtdb.db.arena_rooms['123456'].players.u1.metadata.canSteal, true);
  await expectErr(handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'CHEST_PICK', chestIndex: 0 } }), 'NO_CHEST');
  const goldBefore = rtdb.db.arena_rooms['123456'].players.u1.metadata.gold;
  await handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'STEAL_EXECUTE', targetPlayerId: 'u2', rate: 1 } });
  assert.strictEqual(rtdb.db.arena_rooms['123456'].players.u2.metadata.gold, 80, 'cướp 20% (bỏ qua rate=1 của client)');
  assert.strictEqual(rtdb.db.arena_rooms['123456'].players.u1.metadata.gold, goldBefore + 20);
  assert.strictEqual(rtdb.db.arena_rooms['123456'].players.u1.metadata.canSteal, false);
  await expectErr(handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'STEAL_EXECUTE', targetPlayerId: 'u2' } }), 'NO_STEAL');
  console.log('  ✔ Rương/cướp vàng kiểm tra trên dữ liệu máy chủ');
}

// 7. Đua tốc độ: thẻ đóng băng phải có trong túi; người bị đóng băng không trả lời được
{
  const rtdb = fakeRtdb(room('speed_race'));
  await expectErr(handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'USE_POWERUP', powerupType: 'freeze', targetPlayerId: 'u2' } }), 'POWERUP_FAILED');
  rtdb.db.arena_rooms['123456'].players.u1.inventory = [{ id: 'f1', type: 'freeze', name: 'Băng' }];
  await handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'USE_POWERUP', powerupType: 'freeze', targetPlayerId: 'u2' } });
  assert.deepStrictEqual(rtdb.db.arena_rooms['123456'].players.u1.inventory, []);
  assert.strictEqual(rtdb.db.arena_rooms['123456'].players.u2.metadata.isFrozen, true);
  rtdb.db.arena_rooms['123456'].questionStartedAt = Date.now();
  await expectErr(handleArenaAnswer({ rtdb, uid: 'u2', body: { pin: '123456', qIndex: 0, answerIndex: 1 }, now: Date.now() }), 'FROZEN');
  console.log('  ✔ Thẻ trợ giúp kiểm tra trên máy chủ');
}

// Ghi đồng thời: bị cướp vàng đúng lúc đang được cộng điểm; bấm mở rương 2 lần
{
  const rtdb = fakeRtdb(room('resource_quest'));
  const me = rtdb.db.arena_rooms['123456'].players;
  me.u1.metadata.canSteal = true;
  const orig = rtdb.getWithEtag.bind(rtdb);
  rtdb.getWithEtag = async p => { if (p.endsWith('canSteal')) { me.u2.score = 900; me.u2.metadata.gold = 150; } return orig(p); };
  await handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'STEAL_EXECUTE', targetPlayerId: 'u2' } });
  assert.strictEqual(me.u2.score, 900, 'nạn nhân không mất điểm vừa ghi');
  assert.strictEqual(me.u2.metadata.gold, 130, 'vàng vừa nhận được giữ, chỉ trừ 20');
  assert.strictEqual(me.u1.metadata.gold, 20);
  me.u1.metadata.pendingChests = [{ id: 'g', type: 'resource', label: '+50', value: 50 }];
  const pick = () => handleArenaAction({ rtdb, uid: 'u1', body: { pin: '123456', type: 'CHEST_PICK', chestIndex: 0 } });
  const rs = await Promise.allSettled([pick(), pick()]);
  assert.strictEqual(rs.filter(r => r.status === 'fulfilled').length, 1, 'mở rương đúng 1 lần');
  assert.strictEqual(me.u1.metadata.gold, 70);
  console.log('  ✔ Ghi đồng thời không mất điểm; rương mở đúng một lần');
}

// Tần suất rương / thẻ do GV chọn có tác dụng thật
{
  const { GameSessionManager } = await import('../js/core/arena-engine.js');
  const eng = new GameSessionManager();
  const special = r => ['multiplier', 'steal'].includes(r.type) || r.id === 'gold_200';
  const run = (mode, freq, streak) => {
    const st = { gameMode: mode, settings: { powerUpFrequency: freq, timeLimitPerQuestion: 20 }, players: {
      a: { id: 'a', streak, metadata: {}, inventory: [] }, b: { id: 'b', metadata: { gold: 50 } } } };
    return eng.getModeHandler(mode).onAnswerEvaluated('a', true, 3000, st).rewardOptions;
  };
  for (let i = 0; i < 200; i++) {
    assert.ok(!run('resource_quest', 'low', 1).some(special));
    const hi = run('resource_quest', 'high', 1);
    assert.ok(hi.some(special) && hi.length === 3);
  }
  assert.strictEqual(run('speed_race', 'high', 2).length, 1);
  assert.strictEqual(run('speed_race', 'normal', 2).length, 0);
  assert.strictEqual(run('speed_race', 'low', 3).length, 0);
  assert.strictEqual(run('speed_race', 'low', 4).length, 1);
  console.log('  ✔ Tần suất rương/thẻ theo lựa chọn của giáo viên');
}

console.log('\n🎉 arena-worker: tất cả test đã qua');

// 8. Áp sự kiện SSE (client) & gỡ đáp án khỏi phòng công khai
{
  const { applyStreamEvent, stripArenaQuestion } = await import('../js/arena/sync.js').catch(() => ({}));
  if (applyStreamEvent) {
    let s = applyStreamEvent(null, 'put', '/', { status: 'lobby', players: { a: { name: 'A' } } });
    s = applyStreamEvent(s, 'patch', '/', { status: 'playing', 'answered/0/a': true });
    s = applyStreamEvent(s, 'put', '/players/a/score', 900);
    s = applyStreamEvent(s, 'put', '/players/b', { name: 'B' });
    s = applyStreamEvent(s, 'put', '/players/b', null);
    assert.deepStrictEqual(s, { status: 'playing', players: { a: { name: 'A', score: 900 } }, answered: { 0: { a: true } } });
    assert.deepStrictEqual(stripArenaQuestion({ question: 'x', options: ['a'], answer: 2, explanation: 'lộ' }), { question: 'x', options: ['a'] });
    console.log('  ✔ Áp SSE đúng; câu hỏi công khai không có đáp án');
  } else {
    console.log('  (bỏ qua test SSE: sync.js cần môi trường trình duyệt)');
  }
}
