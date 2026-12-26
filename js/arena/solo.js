/**
 * js/arena/solo.js — phần `ArenaSolo` của Arena (ghép tại js/arena.js).
 * Phương thức dùng `this` = Arena, gọi chéo được sang các phần khác.
 */
import defaultGameEngine from '../game-engine.js?v=20261226_349';
import { Storage } from '../storage.js?v=20261226_349';
import { Auth } from '../auth.js?v=20261226_349';
import { shuffle } from '../utils.js?v=20261226_349';
import { loadGrade } from '../core/grade-data.js?v=20261226_349';
import { filterIndependentQuestions } from '../core/question.js?v=20261226_349';
import { alertDialog } from '../ui/dialog.js?v=20261226_349';

export const ArenaSolo = {
  // ==========================================
  // 2B. CHẾ ĐỘ CHƠI THỬ / TỰ LUYỆN SOLO CÙNG AI BLOOKS
  // ==========================================
  // Khóa chống bấm nhanh chỉ đặt ở đây: nút gọi hàm này mà giữ cùng khóa thì tự chặn chính nó.
  async startSoloArenaGame(mode = 'resource_quest', blookId = null, customName = '') {
    if (!this.debounceAction('tim_tran', 500)) {
      return;
    }
    const grade = (typeof window !== 'undefined' && window.AppInstance?.currentGrade) || '12';
    let questions = [];
    try {
      questions = await (this.loadGradeFn || loadGrade)(grade);
    } catch (e) {
      console.warn('Không tải được câu hỏi cho chế độ tự luyện:', e);
    }

    const mcqQuestions = filterIndependentQuestions(questions).filter(q => Array.isArray(q.options) && q.options.length >= 2);
    if (mcqQuestions.length === 0) {
      alertDialog('Đang tải ngân hàng câu hỏi, vui lòng thử lại sau giây lát!');
      return;
    }

    const shuffled = shuffle(mcqQuestions).slice(0, 15);
    const pin = `SOLO${Math.floor(10 + Math.random() * 89)}`;
    const currentUser = typeof Auth !== 'undefined' ? Auth.getCurrentUser() : null;
    const savedPlayer = Storage.getArenaPlayer() || {};
    const finalName = customName || currentUser?.fullName || savedPlayer.name || 'Chiến Binh Tin Học';
    const finalBlook = blookId || savedPlayer.blookId || this.BLOOKS[0].id;
    const uid = (currentUser?.email || currentUser?.username || 'solo_player').replace(/[.#$\[\]\/]/g, '_');

    const session = defaultGameEngine.createSession({
      pin,
      hostId: uid,
      quizId: `grade_${grade}`,
      gameMode: mode,
      questions: shuffled,
      timerSec: 20,
      goalCap: 0,
      powerUpFrequency: 'normal',
      title: `Tự Luyện: ${this.getModeTitle(mode)} (Khối ${grade})`,
      targetClass: 'all',
      hostName: finalName,
      hostEmail: currentUser?.email || ''
    });

    session.pin = pin;
    session.title = `Tự Luyện: ${this.getModeTitle(mode)} (Khối ${grade})`;
    session.isSoloPractice = true;
    session.status = 'lobby';
    session.currentQuestionIndex = 0;

    // Thêm người chơi chính
    const playerState = defaultGameEngine.joinPlayer(session, {
      id: uid,
      uid,
      name: finalName,
      blookId: finalBlook
    });
    playerState.uid = uid;
    playerState.email = currentUser?.email || '';
    playerState.school = currentUser?.school || '';
    playerState.className = currentUser?.className || '';

    // Thêm 3 đối thủ / đồng đội AI Blooks để cướp vàng, đua top và hợp sức đánh Boss
    const aiCompanions = [
      { id: 'ai_bot_1', uid: 'ai_bot_1', name: 'Minh Khôi AI 🤖', blookId: 'cyber_dragon', isAi: true },
      { id: 'ai_bot_2', uid: 'ai_bot_2', name: 'Bảo An AI ⚡', blookId: 'kitsune_nine', isAi: true },
      { id: 'ai_bot_3', uid: 'ai_bot_3', name: 'Quỳnh Anh AI 🌟', blookId: 'astronaut_cat', isAi: true }
    ];
    aiCompanions.forEach(ai => {
      const p = defaultGameEngine.joinPlayer(session, ai);
      p.uid = ai.uid;
      p.isAi = true;
      if (this.isGoldMode(mode)) {
        p.metadata = p.metadata || {};
        p.metadata.gold = 50;
      }
    });
    defaultGameEngine.prepareStart(session); // máu boss theo số người chơi (kể cả AI)

    this.playerInfo = playerState;
    this.activeRoom = session;
    this.activeRole = 'player';
    this.cleanupRoomListener();
    this.renderPlayerLobby();
  },

  simulateSoloAiTurn(room) {
    if (!room || !room.isSoloPractice) return;
    const q = room.questions[room.currentQuestionIndex || 0];
    if (!q) return;

    Object.values(room.players || {}).forEach(p => {
      if (!p.isAi) return;
      const aiUid = p.id || p.uid;
      if (p.lastSimulatedQ === room.currentQuestionIndex) return;
      p.lastSimulatedQ = room.currentQuestionIndex;

      // Xác suất AI trả lời đúng ~68%
      const willBeCorrect = Math.random() < 0.68;
      let ansIdx = 0;
      const opts = q.options || ['A', 'B', 'C', 'D'];
      const rawAns = String(q.answer ?? '0').trim().toUpperCase();
      const letterMap = { A: 0, B: 1, C: 2, D: 3 };
      let correctIdx = letterMap[rawAns] !== undefined ? letterMap[rawAns] : parseInt(rawAns, 10);
      if (isNaN(correctIdx) || correctIdx < 0 || correctIdx >= opts.length) {
        correctIdx = opts.findIndex(o => String(o).trim().toUpperCase() === rawAns);
        if (correctIdx < 0) correctIdx = 0;
      }

      if (willBeCorrect) {
        ansIdx = correctIdx;
      } else {
        ansIdx = (correctIdx + 1 + Math.floor(Math.random() * Math.max(1, opts.length - 1))) % opts.length;
      }

      const simTime = 2500 + Math.floor(Math.random() * 8000);
      try {
        defaultGameEngine.submitAnswer(room, aiUid, ansIdx, simTime);
        if (willBeCorrect && this.isGoldMode(room.gameMode)) {
          p.metadata = p.metadata || {};
          const bonusGold = [20, 35, 50, 75][Math.floor(Math.random() * 4)];
          p.metadata.gold = (p.metadata.gold || 0) + bonusGold;
          p.score = p.metadata.gold;
        }
      } catch {}
    });
  },
};
