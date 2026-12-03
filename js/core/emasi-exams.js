/**
 * js/core/emasi-exams.js — Nạp & tra cứu bộ 12 đề thi thử EMASI Nam Long (Cuối HK1 2026–2027).
 */
import { BUILD } from '../version.js?v=20261203_334';

let cachedData = null;
let inflightPromise = null;

export async function loadEmasiExams() {
  if (cachedData) return cachedData;
  if (inflightPromise) return inflightPromise;

  inflightPromise = (async () => {
    try {
      const res = await fetch(`data/emasi_hk1_exams.json?v=${BUILD}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data && Array.isArray(data.exams)) {
        cachedData = data;
        return data;
      }
      return { exams: [] };
    } catch (err) {
      console.error('Không thể nạp bộ đề thi thử EMASI:', err);
      return { exams: [] };
    } finally {
      inflightPromise = null;
    }
  })();

  return inflightPromise;
}

export async function getEmasiExamById(examId) {
  const data = await loadEmasiExams();
  return (data.exams || []).find(ex => ex.id === examId) || null;
}

export function getEmasiExamStats(examId, history = []) {
  const matches = (Array.isArray(history) ? history : []).filter(h => h && h.emasiExamId === examId && !h.isDisqualified);
  if (matches.length === 0) {
    return { attempts: 0, bestScore: null, lastScore: null };
  }
  const scores = matches.map(m => Number(m.score) || 0);
  return {
    attempts: matches.length,
    bestScore: Math.max(...scores),
    lastScore: scores[0]
  };
}

export function resolveUserGrade(user) {
  if (!user || typeof user !== 'object') return null;
  const g = String(user.grade || '').trim();
  if (['10', '11', '12'].includes(g)) return g;
  const cls = String(user.className || '').trim();
  const match = cls.match(/^(10|11|12)/);
  return match ? match[1] : null;
}
