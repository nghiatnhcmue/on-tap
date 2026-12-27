/**
 * js/core/progress-merge.js — Gộp tiến trình học trên máy với bản trên Cloud (hàm thuần).
 *
 * Chỉ dùng khi máy có thay đổi CHƯA đẩy lên được (học lúc mất mạng). Khi không có thay đổi chờ đẩy,
 * bản trên Cloud là bản đúng, nên những gì đã xóa ở máy khác không bị dựng lại.
 */

import { mergeArena3D } from './arena3d-progress.js?v=20261226_350';
import { mergeStudyPlan } from './study-core.js?v=20261226_350';

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
const time = (v) => { const t = new Date(v || 0).getTime(); return Number.isNaN(t) ? 0 : t; };

export const EMPTY_PROGRESS = {
  practiceStats: { total: 0, correct: 0, wrong: 0 },
  bookmarks: [],
  wrongQuestions: [],
  masteredQuestions: {},
  studyStreak: { streak: 0, lastDate: null, todayCount: 0 },
  userNotes: {},
  videoProgress: {},
  arena3d: {},
  studyPlan: {}
};

/** Bản đầy đủ mọi trường (Cloud không lưu mảng/đối tượng rỗng nên trường thiếu nghĩa là rỗng). */
export function normalizeProgress(snap) {
  const s = obj(snap);
  return {
    ...EMPTY_PROGRESS,
    ...s,
    practiceStats: { ...EMPTY_PROGRESS.practiceStats, ...obj(s.practiceStats) },
    bookmarks: list(s.bookmarks),
    wrongQuestions: list(s.wrongQuestions),
    masteredQuestions: obj(s.masteredQuestions),
    studyStreak: { ...EMPTY_PROGRESS.studyStreak, ...obj(s.studyStreak) },
    userNotes: obj(s.userNotes),
    videoProgress: obj(s.videoProgress),
    arena3d: obj(s.arena3d),
    studyPlan: obj(s.studyPlan)
  };
}

function unionById(localList, remoteList, pick) {
  const map = new Map(remoteList.map(item => [item.id, item]));
  localList.forEach(item => map.set(item.id, map.has(item.id) ? pick(item, map.get(item.id)) : item));
  return [...map.values()];
}

function mergeStreak(a, b) {
  const [ta, tb] = [time(a.lastDate), time(b.lastDate)];
  if (ta !== tb) return ta > tb ? a : b;
  return { ...a, streak: Math.max(a.streak || 0, b.streak || 0), todayCount: Math.max(a.todayCount || 0, b.todayCount || 0) };
}

function mergeVideo(a, b) {
  const newer = time(a.lastAttemptDate) >= time(b.lastAttemptDate) ? a : b;
  return {
    ...newer,
    attempts: Math.max(a.attempts || 0, b.attempts || 0),
    highestScore: Math.max(a.highestScore || 0, b.highestScore || 0),
    completed: Boolean(a.completed || b.completed)
  };
}

export function mergeProgress(localSnap, remoteSnap) {
  const l = normalizeProgress(localSnap);
  const r = normalizeProgress(remoteSnap);

  const mastered = { ...r.masteredQuestions };
  Object.entries(l.masteredQuestions).forEach(([id, meta]) => {
    if (!mastered[id] || time(meta?.masteredAt) >= time(mastered[id]?.masteredAt)) mastered[id] = meta;
  });
  let wrong = unionById(l.wrongQuestions, r.wrongQuestions, (a, b) => ({
    ...(time(a.lastWrongAt) >= time(b.lastWrongAt) ? a : b),
    wrongCount: Math.max(a.wrongCount || 1, b.wrongCount || 1)
  }));
  // Một câu không thể vừa "đã thành thạo" vừa "hay sai": lần làm gần nhất quyết định
  wrong = wrong.filter(item => {
    const m = mastered[item.id];
    if (!m) return true;
    if (time(m.masteredAt) >= time(item.lastWrongAt)) return false;
    delete mastered[item.id];
    return true;
  }).sort((a, b) => time(b.lastWrongAt) - time(a.lastWrongAt)).slice(0, 200);

  const video = { ...r.videoProgress };
  Object.entries(l.videoProgress).forEach(([file, p]) => { video[file] = video[file] ? mergeVideo(obj(p), obj(video[file])) : p; });

  return {
    ...r,
    ...l,
    practiceStats: (l.practiceStats.total || 0) >= (r.practiceStats.total || 0) ? l.practiceStats : r.practiceStats,
    bookmarks: unionById(l.bookmarks, r.bookmarks, (a, b) => (time(a.savedAt) >= time(b.savedAt) ? a : b))
      .sort((a, b) => time(b.savedAt) - time(a.savedAt)),
    wrongQuestions: wrong,
    masteredQuestions: mastered,
    studyStreak: mergeStreak(l.studyStreak, r.studyStreak),
    userNotes: { ...r.userNotes, ...l.userNotes },
    videoProgress: video,
    arena3d: mergeArena3D(l.arena3d, r.arena3d),
    studyPlan: mergeStudyPlan(l.studyPlan, r.studyPlan)
  };
}
