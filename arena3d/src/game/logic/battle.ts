export const PLAYER_HP = 100
export const COMBO_SPECIAL = 3
/** khí: the gauge that pays for skills; one point per correct answer */
export const KI_MAX = 5
export const KI_START = 2
export const HEAL = 25
/** now and then a question is golden: a right answer hits twice as hard and fills the gauge faster */
export const GOLDEN_CHANCE = 1 / 6

export type SkillId = 'eye' | 'guard' | 'heal' | 'rage'
export const SKILLS: Record<SkillId, { name: string; hint: string; cost: number; key: string }> = {
  eye: { name: 'Thiên Nhãn', hint: 'Bỏ 2 đáp án sai', cost: 2, key: 'q' },
  guard: { name: 'Hộ Thể', hint: 'Đỡ đòn kế tiếp', cost: 2, key: 'w' },
  heal: { name: 'Hồi Khí', hint: `+${HEAL} máu`, cost: 3, key: 'e' },
  rage: { name: 'Cuồng Nộ', hint: 'Đòn kế mạnh gấp đôi', cost: 3, key: 'r' },
}

export interface Stats {
  hp: number
  attack: number
  /** < 1 gives the learner less time */
  timeFactor: number
  /** a fight of a set length: it lasts this many questions unless the learner falls first */
  rounds?: number
}

/** wrong answers the learner survives against this opponent, skills not counted */
export const allowedMistakes = (foe: Stats) => Math.ceil(PLAYER_HP / foe.attack) - 1

export type StrikeType = 'light' | 'heavy' | 'special' | 'finisher'

export interface Strike {
  by: 'player' | 'foe'
  damage: number
  type: StrikeType
  /** the guard skill swallowed it */
  blocked?: boolean
}

export interface BattleState {
  playerHp: number
  foeHp: number
  foeMax: number
  combo: number
  bestCombo: number
  correct: number
  total: number
  phase: 'play' | 'won' | 'lost'
  ki: number
  /** skills waiting to take effect */
  guard: boolean
  rage: boolean
  /** blows the opponent has landed: every third one is its special move */
  foeHits: number
}

export const newBattle = (foe: Stats): BattleState => ({
  playerHp: PLAYER_HP,
  foeHp: foe.hp,
  foeMax: foe.hp,
  combo: 0,
  bestCombo: 0,
  correct: 0,
  total: 0,
  phase: 'play',
  ki: KI_START,
  guard: false,
  rage: false,
  foeHits: 0,
})

export function canCast(state: BattleState, id: SkillId) {
  if (state.phase !== 'play' || state.ki < SKILLS[id].cost) return false
  if (id === 'guard') return !state.guard
  if (id === 'rage') return !state.rage
  if (id === 'heal') return state.playerHp < PLAYER_HP
  return true
}

/** pays for a skill; `eye` changes nothing here, the screen removes the two options */
export function castSkill(state: BattleState, id: SkillId): BattleState {
  if (!canCast(state, id)) return state
  return {
    ...state,
    ki: state.ki - SKILLS[id].cost,
    guard: state.guard || id === 'guard',
    rage: state.rage || id === 'rage',
    playerHp: id === 'heal' ? Math.min(PLAYER_HP, state.playerHp + HEAL) : state.playerHp,
  }
}

/** the longer a question is to read, the more seconds it brings */
export const timeLimitMs = (q: { seconds: number }, foe: Stats) => Math.round(q.seconds * foe.timeFactor * 1000)

/**
 * One answered (or timed out) question -> the blow that follows. In a fight of a set length the opponent stays on its
 * feet until the last right answer. `last` says that nothing is left to ask after this one; without it the questions
 * answered are counted, which is wrong once missed ones are being asked again.
 */
export function resolve(state: BattleState, foe: Stats, turn: { correct: boolean; elapsedMs: number; limitMs: number; golden?: boolean; last?: boolean }): { state: BattleState; strike: Strike } {
  if (state.phase !== 'play') throw new Error('battle is over')
  const combo = turn.correct ? state.combo + 1 : 0
  const blocked = !turn.correct && state.guard
  const foeHits = turn.correct || blocked ? state.foeHits : state.foeHits + 1
  let damage = blocked ? 0 : foe.attack
  let type: StrikeType = !turn.correct && !blocked && foeHits % COMBO_SPECIAL === 0 ? 'special' : 'light'
  if (turn.correct) {
    const speed = Math.max(0, Math.min(1, 1 - turn.elapsedMs / turn.limitMs))
    damage = 11 + Math.round(7 * speed)
    if (speed >= 0.55) type = 'heavy'
    if (combo % COMBO_SPECIAL === 0) {
      damage = Math.round(damage * 1.6)
      type = 'special'
    }
    if (state.rage) damage *= 2
    if (turn.golden) damage *= 2
  }
  const target = turn.correct ? state.foeHp : state.playerHp
  const last = turn.correct && (turn.last ?? state.total + 1 >= (foe.rounds ?? Infinity))
  let left = Math.max(0, target - damage)
  if (turn.correct && foe.rounds !== undefined) {
    if (last) damage = Math.max(damage, target)
    left = last ? 0 : Math.max(1, left)
  }
  if (left === 0) type = 'finisher'
  const next: BattleState = {
    ...state,
    combo,
    bestCombo: Math.max(state.bestCombo, combo),
    correct: state.correct + (turn.correct ? 1 : 0),
    total: state.total + 1,
    foeHp: turn.correct ? left : state.foeHp,
    playerHp: turn.correct ? state.playerHp : left,
    ki: turn.correct ? Math.min(KI_MAX, state.ki + (turn.golden ? 2 : 1)) : state.ki,
    guard: turn.correct && state.guard,
    rage: !turn.correct && state.rage,
    foeHits,
  }
  next.phase = next.foeHp === 0 ? 'won' : next.playerHp === 0 ? 'lost' : 'play'
  return { state: next, strike: { by: turn.correct ? 'player' : 'foe', damage, type, ...(blocked && { blocked }) } }
}
