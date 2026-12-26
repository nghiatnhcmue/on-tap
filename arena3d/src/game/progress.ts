import type { ModeId } from './logic/modes'
import type { Level, QKind } from './types'

type PerGrade<T = number> = Partial<Record<Level, T>>

/** Tiến trình đấu trường 3D. App chính lưu, đồng bộ và gộp giữa các máy: js/core/arena3d-progress.js. */
export interface ArenaProgress {
  hero: string
  /** bộ đối thủ của tháp; tăng lên để gặp đối thủ mới */
  draw: number
  level: Level
  /** tầng cao nhất đã thắng */
  cleared: PerGrade
  wins: number
  losses: number
  bestCombo: number
  mode: ModeId
  /** số câu mỗi trận (số cặp ở chế độ Nối cặp) */
  rounds: number
  /** mức độ câu hỏi đã tắt */
  off: QKind[]
  /** nhân vật của người chơi thứ hai */
  rival: string
  survivalBest: PerGrade
  blitzBest: PerGrade
  tfBest: PerGrade
  bossWins: PerGrade
  /** thời gian thắng nhanh nhất (giây), khóa là "khối:số câu" */
  buildTime: Record<string, number>
  pairsTime: Record<string, number>
  /** số sao (1 đến 3) của từng ải; 0 hoặc thiếu là chưa qua */
  journey: PerGrade<number[]>
  /** luyện tập chỉ hỏi các câu trong mục "Câu hay sai" */
  review: boolean
}

export const emptyArena = (level: Level = 10): ArenaProgress => ({
  hero: 'cooltiger', draw: 0, level, cleared: {}, wins: 0, losses: 0, bestCombo: 0,
  mode: 'journey', rounds: 10, off: [], rival: 'kai', survivalBest: {}, blitzBest: {}, tfBest: {}, bossWins: {}, buildTime: {}, pairsTime: {}, journey: {}, review: false,
})

export function recordMatch(p: ArenaProgress, m: { won: boolean; level: Level; rank: number; bestCombo: number }): ArenaProgress {
  return {
    ...p,
    wins: p.wins + (m.won ? 1 : 0),
    losses: p.losses + (m.won ? 0 : 1),
    bestCombo: Math.max(p.bestCombo, m.bestCombo),
    cleared: m.won ? { ...p.cleared, [m.level]: Math.max(p.cleared[m.level] ?? 0, m.rank) } : p.cleared,
  }
}

const SCORE_KEY = { survival: 'survivalBest', blitz: 'blitzBest', truefalse: 'tfBest' } as const
const TIME_KEY = { build: 'buildTime', pairs: 'pairsTime' } as const

/** giữ điểm cao hơn; `isNew` để màn kết quả báo kỷ lục */
export function recordBest(p: ArenaProgress, mode: keyof typeof SCORE_KEY, level: Level, score: number): { progress: ArenaProgress; isNew: boolean } {
  const key = SCORE_KEY[mode]
  const isNew = score > (p[key][level] ?? 0)
  return { isNew, progress: isNew ? { ...p, [key]: { ...p[key], [level]: score } } : p }
}

export const timeKey = (level: Level, rounds: number) => `${level}:${rounds}`

/** giữ lần thắng nhanh hơn; trận dài ngắn khác nhau không so với nhau */
export function recordTime(p: ArenaProgress, mode: keyof typeof TIME_KEY, level: Level, rounds: number, seconds: number): { progress: ArenaProgress; isNew: boolean } {
  const key = TIME_KEY[mode]
  const slot = timeKey(level, rounds)
  const time = Math.max(1, Math.round(seconds))
  const old = p[key][slot]
  const isNew = !old || time < old
  return { isNew, progress: isNew ? { ...p, [key]: { ...p[key], [slot]: time } } : p }
}

export function recordBossWin(p: ArenaProgress, level: Level): ArenaProgress {
  return { ...p, bossWins: { ...p.bossWins, [level]: (p.bossWins[level] ?? 0) + 1 } }
}

/** giữ số sao nhiều hơn */
export function recordStars(p: ArenaProgress, level: Level, stage: number, stars: number): ArenaProgress {
  const row = [...(p.journey[level] ?? [])]
  for (let i = 0; i <= stage; i++) row[i] = row[i] ?? 0
  row[stage] = Math.max(row[stage], stars)
  return { ...p, journey: { ...p.journey, [level]: row } }
}

/** ải đầu tiên chưa qua: chơi được mọi ải tới đó */
export function openStage(p: ArenaProgress, level: Level): number {
  const row = p.journey[level] ?? []
  let i = 0
  while (row[i] > 0) i++
  return i
}
