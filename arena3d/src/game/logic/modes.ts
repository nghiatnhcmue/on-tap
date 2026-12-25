import { mulberry32 } from '../types'
import { COMBO_SPECIAL, PLAYER_HP, type Stats, type Strike } from './battle'
import { FIGHTERS, fighter, type Fighter } from './roster'

export type ModeId = 'journey' | 'tower' | 'boss' | 'survival' | 'blitz' | 'truefalse' | 'build' | 'pairs' | 'versus' | 'training'

export const MODES: Record<ModeId, { name: string; hint: string }> = {
  journey: { name: 'Hành trình', hint: 'Mỗi bài học là một ải, gom sao' },
  tower: { name: 'Leo tháp', hint: '5 đối thủ, khó dần' },
  boss: { name: 'Trùm cuối', hint: 'Một trùm khổng lồ, ba giai đoạn' },
  survival: { name: 'Sinh tồn', hint: 'Đối thủ nối tiếp, máu không hồi đầy' },
  blitz: { name: 'Tốc chiến', hint: '90 giây suy nghĩ, ghi thật nhiều điểm' },
  truefalse: { name: 'Đúng hay sai', hint: 'Chớp nhoáng, 3 mạng' },
  build: { name: 'Ghép chữ', hint: 'Xếp chữ cái thành thuật ngữ' },
  pairs: { name: 'Nối cặp', hint: 'Ghép câu hỏi với đáp án' },
  versus: { name: 'Đấu đôi', hint: '2 người một máy, ai nhanh hơn' },
  training: { name: 'Luyện tập', hint: 'Không đồng hồ, ôn câu sai' },
}

/** a different opponent from the hero, the same for the same seed and number */
export function randomFoe(heroId: string, seed: number, n = 0): Fighter {
  const others = FIGHTERS.filter((f) => f.id !== fighter(heroId).id)
  const random = mulberry32(seed + n * 977)
  random()
  return others[Math.floor(random() * others.length)]
}

/** a boss is one of the fighters with a full model, the only ones that look right at giant size */
export function bossFoe(heroId: string, seed: number): Fighter {
  const others = FIGHTERS.filter((f) => f.model && f.id !== fighter(heroId).id)
  const random = mulberry32(seed + 31)
  random()
  return others[Math.floor(random() * others.length)]
}

// ---------- length of a fight ----------

/** the number of questions a learner can choose for a fight */
export const LENGTHS = [10, 20, 30, 50]
export const DEFAULT_LENGTH = 20
/** about what a quick, flawless fighter deals per question, so the opponent's bar empties as the questions run out */
const HP_PER_QUESTION = 22

/**
 * `stats` says how hard an opponent hits over DEFAULT_LENGTH questions; this stretches or shrinks it to `rounds`, so
 * a learner may get about the same share of the questions wrong whatever the length.
 */
export const overRounds = (stats: Stats, rounds: number): Stats => ({
  hp: rounds * HP_PER_QUESTION,
  attack: Math.max(1, Math.round((stats.attack * DEFAULT_LENGTH) / rounds)),
  timeFactor: stats.timeFactor,
  rounds,
})

// ---------- survival ----------

export const SURVIVAL_HEAL = 20

/** opponent number `wave`, counted from 1: tougher and quicker every time, up to a ceiling */
export const survivalStats = (wave: number): Stats => ({
  hp: Math.min(320, 120 + wave * 20),
  attack: Math.min(18, 7 + wave),
  timeFactor: Math.max(0.7, Math.round((1.2 - wave * 0.05) * 100) / 100),
})

/** what is carried from one survival fight into the next */
export interface Carry {
  wave: number
  hp: number
  ki: number
  correct: number
  total: number
  bestCombo: number
}

export const nextWave = (done: Carry): Carry => ({ ...done, wave: done.wave + 1, hp: Math.min(PLAYER_HP, done.hp + SURVIVAL_HEAL) })

// ---------- blitz ----------

export const BLITZ_MS = 90_000
/** a wrong answer costs time, not health */
export const BLITZ_PENALTY_MS = 4_000
/** blitz and training use an opponent that cannot fall and does no harm: only the clock or the learner ends them */
export const DUMMY: Stats = { hp: 1_000_000, attack: 0, timeFactor: 1 }

// ---------- boss ----------

export const BOSS_SCALE = 1.4

/** how hard the questions of a survival fight are, 1 to 5 */
export const survivalDifficulty = (wave: number) => Math.min(5, 1 + Math.ceil(wave / 2))

/** the boss gets angrier after each third of the questions */
export const bossPhase = (asked: number, rounds: number) => (1 + Math.min(2, Math.floor((asked * 3) / rounds))) as 1 | 2 | 3

export const bossStats = (phase: 1 | 2 | 3): Stats => ({ hp: DEFAULT_LENGTH * HP_PER_QUESTION, attack: [11, 14, 17][phase - 1], timeFactor: [1, 0.85, 0.75][phase - 1] })

// ---------- journey ----------

/** stage `index`, counted from 0 */
export const journeyStats = (index: number): Stats => ({
  hp: DEFAULT_LENGTH * HP_PER_QUESTION,
  attack: 9 + Math.floor(index / 6),
  timeFactor: Math.round((1.15 - index * 0.01) * 100) / 100,
})

export const starsFor = (playerHp: number) => (playerHp >= 70 ? 3 : playerHp >= 35 ? 2 : 1)

// ---------- true or false ----------

/** three wrong answers end it */
export const TRUEFALSE_ATTACK = 34
export const livesLeft = (hp: number) => Math.ceil(hp / TRUEFALSE_ATTACK)
/** less time for every right answer, down to a floor */
export const trueFalseStats = (correct: number): Stats => ({
  hp: DUMMY.hp,
  attack: TRUEFALSE_ATTACK,
  timeFactor: Math.max(0.6, Math.round((1 - correct * 0.012) * 100) / 100),
})

// ---------- spelling game ----------

export const BUILD_STATS: Stats = { hp: DEFAULT_LENGTH * HP_PER_QUESTION, attack: 12, timeFactor: 1 }

// ---------- matching pairs ----------

/** `attack` and `lateAttack` are for a fight of DEFAULT_LENGTH pairs; `size` is the most pairs on one board, whose questions take a while to read */
export const PAIRS = { size: 5, boardMs: 75_000, attack: 6, lateAttack: 15 }
export const pairDamage = (combo: number) => Math.min(17, 9 + combo * 2)

// ---------- two players on one device ----------

export type Side = 0 | 1

export interface Duelist {
  hp: number
  combo: number
  correct: number
  total: number
}

export interface DuelState {
  sides: [Duelist, Duelist]
  /** who has already answered the open question wrongly */
  locked: [boolean, boolean]
  winner: Side | null
  /** the question being played, counted from 1, and how many the duel has */
  round: number
  rounds: number
}

/** each duellist's health grows with the length of the duel */
export const duelHp = (rounds: number) => rounds * 16
/** health lost by answering first and wrongly, in a duel of `rounds` questions */
export const duelPenalty = (rounds: number) => Math.max(1, Math.round((9 * DEFAULT_LENGTH) / rounds))

export const newDuel = (rounds = DEFAULT_LENGTH): DuelState => {
  const rested = (): Duelist => ({ hp: duelHp(rounds), combo: 0, correct: 0, total: 0 })
  return { sides: [rested(), rested()], locked: [false, false], winner: null, round: 0, rounds }
}
export const newRound = (s: DuelState): DuelState => ({ ...s, locked: [false, false], round: s.round + 1 })

/**
 * After the last question the healthier side wins, then the one with more right answers. Level on both, the duel
 * goes on one question at a time until somebody leads.
 */
export function decide(state: DuelState): { state: DuelState; coup?: Strike } {
  if (state.winner !== null || state.round < state.rounds) return { state }
  const [a, b] = state.sides
  const lead = a.hp - b.hp || a.correct - b.correct
  if (!lead) return { state }
  const winner: Side = lead > 0 ? 0 : 1
  const loser: Side = winner === 0 ? 1 : 0
  const sides: [Duelist, Duelist] = [{ ...a }, { ...b }]
  sides[loser].hp = 0
  return { state: { ...state, sides, winner }, coup: { by: winner === 0 ? 'player' : 'foe', damage: state.sides[loser].hp, type: 'finisher' } }
}

export interface DuelTurn {
  state: DuelState
  /** the blow to play: after a right answer, or a wrong one that knocks its author out */
  strike?: Strike
  /** health the answering player lost for a wrong answer */
  penalty: number
  /** the question is over: show the key and move on */
  over: boolean
}

/** one buzz. `speed` is the share of the clock still left, 0 to 1. */
export function duelAnswer(state: DuelState, side: Side, correct: boolean, speed: number): DuelTurn {
  if (state.winner !== null || state.locked[side]) return { state, penalty: 0, over: false }
  const other: Side = side === 0 ? 1 : 0
  const sides: [Duelist, Duelist] = [{ ...state.sides[0] }, { ...state.sides[1] }]
  const locked: [boolean, boolean] = [...state.locked]
  const me = sides[side]
  me.total++
  // nobody falls before the last question
  const floor = state.round < state.rounds ? 1 : 0
  if (correct) {
    me.correct++
    me.combo++
    let damage = 11 + Math.round(7 * Math.max(0, Math.min(1, speed)))
    let type: Strike['type'] = speed >= 0.55 ? 'heavy' : 'light'
    if (me.combo % COMBO_SPECIAL === 0) {
      damage = Math.round(damage * 1.6)
      type = 'special'
    }
    const left = Math.max(floor, sides[other].hp - damage)
    if (left === 0) type = 'finisher'
    sides[other].hp = left
    sides[other].combo = 0
    const winner = left === 0 ? side : null
    return { state: { ...state, sides, locked, winner }, strike: { by: side === 0 ? 'player' : 'foe', damage, type }, penalty: 0, over: true }
  }
  me.combo = 0
  locked[side] = true
  const penalty = Math.min(duelPenalty(state.rounds), me.hp - floor)
  me.hp -= penalty
  const winner = me.hp === 0 ? other : null
  const strike: Strike | undefined = winner === null ? undefined : { by: other === 0 ? 'player' : 'foe', damage: penalty, type: 'finisher' }
  return { state: { ...state, sides, locked, winner }, strike, penalty, over: winner !== null || (locked[0] && locked[1]) }
}
