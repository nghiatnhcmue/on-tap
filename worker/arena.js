/**
 * worker/arena.js — Chấm điểm Đấu trường phía MÁY CHỦ.
 *
 * - Đáp án nằm ở /arena_room_secrets/<pin>/answers (chỉ GV/Admin + Worker đọc được).
 * - Thời gian trả lời tính bằng giờ máy chủ: now − room.questionStartedAt.
 * - Mỗi câu chỉ trả lời 1 lần: khóa bằng ETag trên answers/<q>/<uid> (chống bấm 2 lần đồng thời).
 * - Máu boss ghi theo ETag + thử lại để nhiều học sinh không ghi đè nhau.
 * - Luật chơi dùng chung js/core/arena-engine.js (thuần, không import).
 *
 * Các hàm nhận `rtdb` (bộ truy cập RTDB quyền quản trị) để test được không cần mạng.
 */
import { GameSessionManager, answerToIndex, getQuestionTimeLimitSec } from '../js/core/arena-engine.js';
import { adminRtdbFetch } from './firebase-admin.js';

const GRACE_MS = 1500;               // bù độ trễ mạng sau khi hết giờ
const PIN_RE = /^[0-9A-Za-z_-]{3,32}$/;
const ENGINE_PLAYER_FIELDS = ['score', 'streak', 'correctCount', 'metadata', 'inventory',
  'lastAnsweredQ', 'answeredInCurrentQ', 'responseTime'];  // KHÔNG ghi currentAnswer: phòng công khai, lộ phương án

export class ArenaError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

/** Bộ truy cập RTDB bằng khóa quản trị Worker. */
export function createAdminRtdb(env, dbUrl) {
  const call = async (path, init = {}) => {
    const res = await adminRtdbFetch(env, dbUrl, path, init);
    if (!res) throw new ArenaError(503, 'ADMIN_NOT_CONFIGURED', 'Máy chủ chưa được cấu hình để chấm Đấu trường.');
    return res;
  };
  return {
    async get(path) {
      const res = await call(path, { method: 'GET' });
      if (!res.ok) throw new ArenaError(502, 'RTDB_READ', 'Không đọc được dữ liệu phòng.');
      return res.json();
    },
    async getWithEtag(path) {
      const res = await call(path, { method: 'GET', headers: { 'X-Firebase-ETag': 'true' } });
      if (!res.ok) throw new ArenaError(502, 'RTDB_READ', 'Không đọc được dữ liệu phòng.');
      return { value: await res.json(), etag: res.headers.get('ETag') };
    },
    /** PUT có điều kiện; trả false nếu ETag đã đổi (412). */
    async putIf(path, value, etag) {
      const res = await call(path, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'if-match': etag }, body: JSON.stringify(value)
      });
      if (res.status === 412) return false;
      if (!res.ok) throw new ArenaError(502, 'RTDB_WRITE', 'Không ghi được dữ liệu phòng.');
      return true;
    },
    async patch(path, obj) {
      const res = await call(path, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj)
      });
      if (!res.ok) throw new ArenaError(502, 'RTDB_WRITE', 'Không ghi được dữ liệu phòng.');
    }
  };
}

function normalizePin(pin) {
  const p = String(pin ?? '').trim();
  if (!PIN_RE.test(p)) throw new ArenaError(400, 'BAD_PIN', 'Mã phòng không hợp lệ.');
  return p;
}

function toArray(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    const out = [];
    Object.keys(v).forEach(k => { if (/^\d+$/.test(k)) out[Number(k)] = v[k]; });
    return out;
  }
  return [];
}

/** Ghép phòng công khai + đáp án bí mật thành session cho engine. */
async function loadSession(rtdb, pin) {
  const [room, secret] = await Promise.all([
    rtdb.get(`arena_rooms/${pin}`),
    rtdb.get(`arena_room_secrets/${pin}`)
  ]);
  if (!room || typeof room !== 'object') throw new ArenaError(404, 'ROOM_NOT_FOUND', 'Phòng không tồn tại hoặc đã đóng.');
  const answers = toArray(secret?.answers);
  const questions = toArray(room.questions).map((q, i) => ({ ...(q || {}), answer: answers[i] }));
  const players = {};
  Object.entries(room.players || {}).forEach(([uid, p]) => {
    if (!p || typeof p !== 'object') return;
    players[uid] = {
      ...p, id: uid,
      score: Number(p.score) || 0, streak: Number(p.streak) || 0, correctCount: Number(p.correctCount) || 0,
      metadata: (p.metadata && typeof p.metadata === 'object') ? { ...p.metadata } : {},
      inventory: toArray(p.inventory).filter(Boolean)
    };
  });
  return {
    ...room, id: pin, questions, players,
    currentQuestionIndex: Number(room.currentQuestionIndex) || 0,
    metadata: (room.metadata && typeof room.metadata === 'object') ? { ...room.metadata } : {},
    _answers: answers
  };
}

function playerPatch(player) {
  const out = {};
  ENGINE_PLAYER_FIELDS.forEach(k => { if (player[k] !== undefined) out[k] = player[k]; });
  if (!Array.isArray(out.inventory)) out.inventory = [];
  return out;
}

const COUNTER_PATHS = new Set(['score', 'metadata/gold', 'metadata/shields']);
const snapshotPlayer = p => JSON.parse(JSON.stringify(playerPatch(p)));

/**
 * Chỉ ghi phần THAY ĐỔI của người chơi. Số đếm (điểm, vàng, khiên) ghi bằng phép cộng dồn phía máy chủ,
 * để em đang trả lời không bị mất điểm khi cùng lúc bị cướp vàng / đóng băng.
 */
export function diffPlayer(before, after) {
  const out = {};
  const put = (path, a, b) => {
    if (b === undefined || JSON.stringify(a) === JSON.stringify(b)) return;
    out[path] = COUNTER_PATHS.has(path) ? { '.sv': { increment: (Number(b) || 0) - (Number(a) || 0) } } : b;
  };
  const next = playerPatch(after);
  Object.keys(next).forEach(k => {
    if (k !== 'metadata') { put(k, before[k], next[k]); return; }
    Object.keys(next.metadata || {}).forEach(m => put(`metadata/${m}`, before.metadata?.[m], next.metadata[m]));
  });
  return out;
}

/** Giành quyền dùng rương / quyền cướp / thẻ đúng MỘT lần, kể cả khi bấm 2 lần cùng lúc. */
async function claimOnce(rtdb, path, stillValid, nextValue) {
  const { value, etag } = await rtdb.getWithEtag(path);
  if (!stillValid(value) || !(await rtdb.putIf(path, nextValue, etag))) {
    throw new ArenaError(409, 'ALREADY_USED', 'Thao tác này đã được thực hiện rồi.');
  }
}

/** Trừ máu boss nguyên tử (ETag + thử lại). Trả máu còn lại. */
async function applyBossDamage(rtdb, pin, damage) {
  const path = `arena_rooms/${pin}/metadata/bossCurrentHp`;
  for (let i = 0; i < 8; i++) {
    const { value, etag } = await rtdb.getWithEtag(path);
    const next = Math.max(0, (Number(value) || 0) - damage);
    if (await rtdb.putIf(path, next, etag)) return next;
  }
  throw new ArenaError(409, 'BUSY', 'Máy chủ đang bận, vui lòng thử lại.');
}

/**
 * POST /api/arena/answer {pin, qIndex, answerIndex}
 */
export async function handleArenaAnswer({ rtdb, uid, body, now = Date.now(), engine = new GameSessionManager() }) {
  if (!uid) throw new ArenaError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tham gia Đấu trường.');
  const pin = normalizePin(body?.pin);
  const qIndex = Number(body?.qIndex);
  const answerIndex = Number(body?.answerIndex);
  if (!Number.isInteger(qIndex) || qIndex < 0) throw new ArenaError(400, 'BAD_QUESTION', 'Câu hỏi không hợp lệ.');
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex > 3) throw new ArenaError(400, 'BAD_ANSWER', 'Phương án không hợp lệ.');

  const session = await loadSession(rtdb, pin);
  if (session.isSoloPractice) throw new ArenaError(400, 'SOLO', 'Phòng tự luyện không chấm trên máy chủ.');
  if (session.status !== 'playing') throw new ArenaError(409, 'NOT_PLAYING', 'Câu hỏi này đã đóng.');
  if (qIndex !== session.currentQuestionIndex) throw new ArenaError(409, 'WRONG_QUESTION', 'Câu hỏi này đã đóng.');
  const player = session.players[uid];
  if (!player) throw new ArenaError(403, 'NOT_IN_ROOM', 'Bạn chưa tham gia phòng này.');
  if (session._answers[qIndex] === undefined || session._answers[qIndex] === null) {
    throw new ArenaError(409, 'NO_SECRET', 'Phòng chưa sẵn sàng chấm điểm.');
  }

  const startedAt = Number(session.questionStartedAt);
  if (!Number.isFinite(startedAt) || startedAt <= 0) throw new ArenaError(409, 'NOT_STARTED', 'Câu hỏi chưa bắt đầu.');
  const limitMs = getQuestionTimeLimitSec(session) * 1000;
  const responseTime = Math.max(0, now - startedAt);
  if (responseTime > limitMs + GRACE_MS) throw new ArenaError(409, 'TIME_UP', 'Đã hết thời gian trả lời câu này.');

  // Khóa "một câu một lần" — kể cả 2 request đồng thời
  // Bản ghi chi tiết (phương án, đúng/sai) ở nơi chỉ GV/Admin đọc; phòng công khai chỉ có dấu 'đã trả lời'
  const lockPath = `arena_room_secrets/${pin}/responses/${qIndex}/${uid}`;
  const lock = await rtdb.getWithEtag(lockPath);
  if (lock.value !== null && lock.value !== undefined) throw new ArenaError(409, 'ALREADY_ANSWERED', 'Bạn đã trả lời câu này rồi.');

  const before = snapshotPlayer(player);
  const hpBefore = Number(session.metadata.bossCurrentHp) || 0;
  let result;
  try {
    result = engine.submitAnswer(session, uid, answerIndex, Math.min(responseTime, limitMs), { now });
  } catch (e) {
    if (e.code === 'FROZEN') throw new ArenaError(409, 'FROZEN', 'Bạn đang bị đóng băng, chờ vài giây!');
    if (e.code === 'ALREADY_ANSWERED') throw new ArenaError(409, 'ALREADY_ANSWERED', 'Bạn đã trả lời câu này rồi.');
    throw e;
  }

  const record = { a: answerIndex, c: result.isCorrect, t: responseTime };
  if (!(await rtdb.putIf(lockPath, record, lock.etag))) {
    throw new ArenaError(409, 'ALREADY_ANSWERED', 'Bạn đã trả lời câu này rồi.');
  }

  const p = session.players[uid];
  const pub = {};
  Object.entries(diffPlayer(before, p)).forEach(([k, v]) => { pub[`players/${uid}/${k}`] = v; });
  pub[`answered/${qIndex}/${uid}`] = true;
  await rtdb.patch(`arena_rooms/${pin}`, pub);

  let bossCurrentHp;
  const damage = Number(result.rewardPayload?.metadata?.damageDealt) || 0;
  const isBoss = session.gameMode === 'boss_hunt' || session.gameMode === 'boss_raid';
  if (isBoss && damage > 0) {
    bossCurrentHp = await applyBossDamage(rtdb, pin, damage);
    if (bossCurrentHp <= 0) {
      await rtdb.patch(`arena_rooms/${pin}`, { status: 'game_over', endedAt: now, 'metadata/bossDefeated': true });
    }
  } else if (isBoss) {
    bossCurrentHp = hpBefore;
  }
  if (!isBoss && session.status === 'game_over') {
    await rtdb.patch(`arena_rooms/${pin}`, { status: 'game_over', endedAt: now });
  }

  const rp = result.rewardPayload || {};
  return {
    ok: true,
    isCorrect: result.isCorrect,
    scoreDelta: result.deltaUpdate.playerDeltas[uid].scoreDelta,
    responseTime,
    multiplier: rp.multiplier || 1,
    rewardOptions: Array.isArray(rp.rewardOptions) ? rp.rewardOptions : [],
    damageDealt: damage || 0,
    bossCurrentHp,
    player: playerPatch(p),
    serverNow: now
  };
}

/**
 * POST /api/arena/action {pin, type: CHEST_PICK|STEAL_EXECUTE|USE_POWERUP, chestIndex?, targetPlayerId?, powerupType?}
 * Mọi điều kiện (rương đang chờ, quyền cướp, thẻ trong túi) đọc từ RTDB, không tin client.
 */
export async function handleArenaAction({ rtdb, uid, body, now = Date.now(), engine = new GameSessionManager() }) {
  if (!uid) throw new ArenaError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tham gia Đấu trường.');
  const pin = normalizePin(body?.pin);
  const type = String(body?.type || '');
  if (!['CHEST_PICK', 'STEAL_EXECUTE', 'USE_POWERUP'].includes(type)) {
    throw new ArenaError(400, 'BAD_ACTION', 'Hành động không hợp lệ.');
  }
  const session = await loadSession(rtdb, pin);
  if (!['playing', 'question_result'].includes(session.status)) throw new ArenaError(409, 'NOT_PLAYING', 'Trận đấu đã kết thúc.');
  const player = session.players[uid];
  if (!player) throw new ArenaError(403, 'NOT_IN_ROOM', 'Bạn chưa tham gia phòng này.');

  const targetPlayerId = body?.targetPlayerId ? String(body.targetPlayerId) : undefined;
  if (type === 'CHEST_PICK') {
    if (!toArray(player.metadata.pendingChests).length) throw new ArenaError(409, 'NO_CHEST', 'Không có rương nào đang chờ mở.');
    player.metadata.pendingChests = toArray(player.metadata.pendingChests);
  }
  if (type === 'STEAL_EXECUTE') {
    if (!player.metadata.canSteal) throw new ArenaError(409, 'NO_STEAL', 'Bạn không có quyền cướp vàng.');
    if (!targetPlayerId || targetPlayerId === uid || !session.players[targetPlayerId]) {
      throw new ArenaError(400, 'BAD_TARGET', 'Mục tiêu không hợp lệ.');
    }
  }
  if (type === 'USE_POWERUP' && body?.powerupType === 'freeze') {
    if (!targetPlayerId || targetPlayerId === uid || !session.players[targetPlayerId]) {
      throw new ArenaError(400, 'BAD_TARGET', 'Mục tiêu không hợp lệ.');
    }
  }

  const chestIndex = Number.isInteger(Number(body?.chestIndex)) ? Number(body.chestIndex) : 0;
  const before = Object.fromEntries(Object.entries(session.players).map(([id, p]) => [id, snapshotPlayer(p)]));
  // payload.rate KHÔNG nhận từ client: engine dùng stealRate trong metadata
  const delta = engine.triggerAction(session, {
    type, playerId: uid, targetPlayerId,
    payload: { chestIndex, powerupType: body?.powerupType ? String(body.powerupType) : undefined }
  });
  if (/FAILED$/.test(delta.type || '')) throw new ArenaError(409, delta.type, delta.broadcastMessage || 'Không thực hiện được.');

  const mine = `arena_rooms/${pin}/players/${uid}`;
  if (type === 'CHEST_PICK') await claimOnce(rtdb, `${mine}/metadata/pendingChests`, v => toArray(v).length > 0, null);
  if (type === 'STEAL_EXECUTE') await claimOnce(rtdb, `${mine}/metadata/canSteal`, v => v === true, false);
  if (type === 'USE_POWERUP') {
    await claimOnce(rtdb, `${mine}/inventory`,
      v => JSON.stringify(toArray(v).filter(Boolean)) === JSON.stringify(before[uid].inventory), player.inventory);
  }

  // Ghi mọi người chơi bị ảnh hưởng trong MỘT lần PATCH nhiều đường dẫn
  const multi = {};
  Object.keys(delta.playerDeltas || {}).concat([uid]).forEach(id => {
    const p = session.players[id];
    if (!p) return;
    Object.entries(diffPlayer(before[id], p)).forEach(([k, v]) => { multi[`players/${id}/${k}`] = v; });
  });
  if (delta.sessionDelta?.status === 'game_over') { multi.status = 'game_over'; multi.endedAt = now; }
  await rtdb.patch(`arena_rooms/${pin}`, multi);

  return {
    ok: true,
    type: delta.type,
    reward: delta.reward || null,
    message: delta.broadcastMessage || '',
    player: playerPatch(session.players[uid]),
    serverNow: now
  };
}

/** Câu đáp án đúng (chỉ số) để công bố — tiện cho test. */
export function revealIndex(answer) { return answerToIndex(answer); }
