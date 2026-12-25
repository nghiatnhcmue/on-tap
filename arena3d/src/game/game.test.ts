import { describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { allowedMistakes, canCast, castSkill, newBattle, resolve, timeLimitMs, HEAL, KI_MAX, KI_START, PLAYER_HP, SKILLS } from './logic/battle'
import { FIGHTERS, HEROES, tower } from './logic/roster'
import { type Duel } from './engine/moves'
import { MOVES } from './engine/combos'
import { AVATARS } from './logic/avatars'
import { KICK_CLIPS } from './engine/rig'
import type { Actor } from './engine/actor'
import type { Vfx } from './engine/vfx'
import * as THREE from 'three'
import { BLITZ_MS, BUILD_STATS, DEFAULT_LENGTH, DUMMY, LENGTHS, MODES, bossFoe, bossPhase, bossStats, decide, duelAnswer, duelHp, duelPenalty, journeyStats, livesLeft, newDuel, newRound, nextWave, overRounds, randomFoe, starsFor, survivalDifficulty, survivalStats, trueFalseStats } from './logic/modes'
import type { Question } from './types'
import { challenge, createRetries } from './retry'
import { emptyArena, openStage, recordBest, recordBossWin, recordMatch, recordStars, recordTime } from './progress'

const DUEL_HP = duelHp(DEFAULT_LENGTH)
const DUEL_PENALTY = duelPenalty(DEFAULT_LENGTH)
const foe = { hp: 40, attack: 60, timeFactor: 1 }
const right = { correct: true, elapsedMs: 0, limitMs: 10_000 }
const wrong = { correct: false, elapsedMs: 10_000, limitMs: 10_000 }

describe('battle', () => {
  it('rewards speed and fires a special on every third correct answer in a row', () => {
    const big = { ...foe, hp: 500 }
    const slow = resolve(newBattle(big), big, { ...right, elapsedMs: 10_000 }).strike
    const fast = resolve(newBattle(big), big, right).strike
    expect(fast.damage).toBeGreaterThan(slow.damage)
    let s = newBattle(big)
    const types = [1, 2, 3].map(() => {
      const r = resolve(s, big, right)
      s = r.state
      return r.strike.type
    })
    expect(types[2]).toBe('special')
    expect(resolve(s, big, wrong).state.combo).toBe(0)
  })

  it('turns the lethal blow into a finisher, for either side', () => {
    let s = newBattle(foe)
    let last = resolve(s, foe, right)
    while (last.state.phase === 'play') {
      s = last.state
      last = resolve(s, foe, right)
    }
    expect(last.state.phase).toBe('won')
    expect(last.strike.type).toBe('finisher')
    expect(last.state.foeHp).toBe(0)

    const first = resolve(newBattle(foe), foe, wrong)
    const second = resolve(first.state, foe, wrong)
    expect(second.strike).toMatchObject({ by: 'foe', type: 'finisher' })
    expect(second.state).toMatchObject({ phase: 'lost', playerHp: 0 })
    expect(first.state.playerHp).toBe(PLAYER_HP - 60)
    expect(() => resolve(second.state, foe, right)).toThrow()
  })

  it('fills the gauge with correct answers and spends it on skills', () => {
    const big = { ...foe, hp: 5000 }
    let s = newBattle(big)
    expect(s.ki).toBe(KI_START)
    expect(canCast(s, 'rage')).toBe(false)
    expect(castSkill(s, 'rage')).toBe(s)
    for (let i = 0; i < 8; i++) s = resolve(s, big, right).state
    expect(s.ki).toBe(KI_MAX)
    expect(canCast(s, 'heal')).toBe(false) // already at full health
    s = castSkill(s, 'rage')
    expect(s).toMatchObject({ rage: true, ki: KI_MAX - SKILLS.rage.cost })
    expect(canCast(s, 'rage')).toBe(false)
  })

  it('doubles the next correct blow only, and keeps the rage through a mistake', () => {
    const big = { ...foe, hp: 5000, attack: 10 }
    const plain = resolve(newBattle(big), big, right).strike.damage
    const raged = castSkill({ ...newBattle(big), ki: KI_MAX }, 'rage')
    const missed = resolve(raged, big, wrong).state
    expect(missed.rage).toBe(true)
    const landed = resolve(missed, big, right)
    expect(landed.strike.damage).toBe(plain * 2)
    expect(landed.state.rage).toBe(false)
  })

  it('blocks one blow with the guard and heals without overflowing', () => {
    const guarded = castSkill(newBattle(foe), 'guard')
    const first = resolve(guarded, foe, wrong)
    expect(first.strike).toMatchObject({ by: 'foe', damage: 0, blocked: true })
    expect(first.state).toMatchObject({ playerHp: PLAYER_HP, guard: false })
    const second = resolve(first.state, foe, wrong)
    expect(second.strike.blocked).toBeUndefined()
    const healed = castSkill({ ...second.state, ki: KI_MAX }, 'heal')
    expect(healed.playerHp).toBe(Math.min(PLAYER_HP, second.state.playerHp + HEAL))
  })

  it('lets the opponent use its special on every third blow it lands', () => {
    const soft = { ...foe, attack: 5 }
    let s = newBattle(soft)
    const types = [1, 2, 3, 4].map(() => {
      const r = resolve(s, soft, wrong)
      s = r.state
      return r.strike.type
    })
    expect(types).toEqual(['light', 'light', 'special', 'light'])
  })

  it('gives less time against a faster opponent', () => {
    expect(timeLimitMs({ seconds: 12 }, { ...foe, timeFactor: 0.85 })).toBeLessThan(timeLimitMs({ seconds: 12 }, foe))
  })
})

describe('roster', () => {
  it('builds a five floor tower that never includes the chosen hero', () => {
    for (const hero of HEROES) {
      const floors = tower(hero)
      expect(floors).toHaveLength(5)
      expect(floors.map((f) => f.foe.id)).not.toContain(hero)
      expect(new Set(floors.map((f) => f.foe.id)).size).toBe(5)
    }
    expect(new Set(FIGHTERS.map((f) => f.id)).size).toBe(FIGHTERS.length)
  })
})

describe('avatars', () => {
  it('has a model, a portrait and a finisher of its own for every one', () => {
    for (const a of AVATARS) {
      expect(existsSync(new URL(`../../../assets/arena3d/models/${a.id}.vrm`, import.meta.url)), a.id).toBe(true)
      expect(existsSync(new URL(`../../../assets/arena3d/portraits/${a.id}.jpg`, import.meta.url)), a.id).toBe(true)
    }
    expect(new Set(AVATARS.map((a) => a.recipe.finish.join())).size).toBe(AVATARS.length)
    for (const key of ['special', 'finisher'] as const) expect(new Set(AVATARS.map((a) => a[key])).size).toBe(AVATARS.length)
  })

  it('draws other opponents when asked', () => {
    const foes = (draw: number) => tower('cooltiger', draw).map((f) => f.foe.id)
    expect(foes(0)).toEqual(foes(0))
    expect(foes(1)).not.toEqual(foes(0))
    expect(new Set(foes(0)).size).toBe(5)
  })
})

describe('moves', () => {
  // the motions shipped with the game, read from the model file's own header
  const glb = readFileSync(new URL('../../../assets/arena3d/fight.glb', import.meta.url))
  const header = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()) as { animations: { name: string }[] }
  const clips = new Set([...header.animations.map((a) => a.name), 'Stance', ...KICK_CLIPS])

  // muted, so the moves do not reach for Web Audio
  vi.stubGlobal('localStorage', { getItem: () => '1', setItem: () => {} })

  /** a duel where nothing is drawn and no time passes; it records what the move asked for */
  async function play(run: (m: Duel) => Promise<void>) {
    const seen = { clips: [] as string[], hits: 0, lands: 0, slow: 1 }
    const actor = (side: -1 | 1) => {
      const root = new THREE.Group()
      root.position.x = side * 1.2
      return {
        root, home: side * 1.2, facing: -side, color: '#fff', size: 1,
        play: (name: string) => { seen.clips.push(name) },
        idle: () => {}, express: () => {}, grip: () => {},
        chest: () => new THREE.Vector3(root.position.x, 1.05, 0),
        limb: () => {},
        hand: () => new THREE.Vector3(root.position.x, 1.2, 0),
      } as unknown as Actor
    }
    const a = actor(-1)
    const d = actor(1)
    // anything that flies calls its arrival callback at once
    const vfx = new Proxy({}, { get: () => (...args: unknown[]) => { const last = args.findLast((x) => typeof x === 'function' && x.length === 0); if (last) (last as () => void)() } }) as unknown as Vfx
    await run({
      a, d, vfx,
      wait: () => Promise.resolve(),
      move: (who, x, _s, _hop, y = 0) => { who.root.position.set(x, y, 0); return Promise.resolve() },
      hit: () => { seen.hits++ },
      land: () => { seen.lands++ },
      shake: () => {}, flash: () => {}, camera: () => {},
      slow: (scale) => { seen.slow = scale },
      spin: () => Promise.resolve(),
      crash: () => {},
    })
    return { ...seen, a, d }
  }

  it('gives every fighter its own special and finisher and two of each basic blow', () => {
    expect(Object.keys(MOVES).sort()).toEqual(FIGHTERS.map((f) => f.id).sort())
    for (const set of Object.values(MOVES)) {
      expect(new Set(set.light).size).toBe(2)
      expect(new Set(set.heavy).size).toBe(2)
    }
    for (const kind of ['special', 'finisher'] as const) expect(new Set(Object.values(MOVES).map((s) => s[kind])).size).toBe(FIGHTERS.length)
  })

  it.each(FIGHTERS.map((f) => f.id))('%s lands every blow using only motions the game has', async (id) => {
    const set = MOVES[id]
    for (const run of [...set.light, ...set.heavy].map((m) => m.run).concat(set.special)) {
      const out = await play(run)
      expect(out.hits).toBeGreaterThan(0)
      expect(out.clips.filter((c) => !clips.has(c))).toEqual([])
      // both fighters are back on their marks for the next question
      expect([out.a.root.position.x, out.a.root.position.y, out.d.root.position.x, out.d.root.position.y]).toEqual([-1.2, 0, 1.2, 0])
    }
    const end = await play(set.finisher)
    expect(end.lands).toBe(1)
    expect(end.slow).toBe(1)
    expect(end.clips).toContain('Death01')
    expect(end.clips.filter((c) => !clips.has(c))).toEqual([])
  })
})

describe('missed questions come back', () => {
  const choice: Question = { id: 'q_12_1', kind: 'l2', level: 12, prompt: 'Thiết bị nào nối hai mạng?', options: ['Router', 'Chuột', 'Loa', 'Máy in'], answer: 0, explain: '', seconds: 9 }
  const word: Question = { ...choice, spell: 'router' }

  it('turns a missed keyword into one to spell', () => {
    expect(challenge(word)).toMatchObject({ id: word.id, kind: 'build', letters: 'router', options: ['router'], answer: 0, prompt: word.prompt })
  })

  it('asks the others again as choices, in a new order, keeping the key', () => {
    for (let i = 0; i < 10; i++) {
      const back = challenge(choice)
      expect(back.letters).toBeUndefined()
      expect(back.options[back.answer]).toBe('Router')
      expect([...back.options].sort()).toEqual([...choice.options].sort())
    }
  })

  it('brings one back after a couple of questions, or at once when nothing else is left', () => {
    const retries = createRetries()
    retries.miss(word)
    expect(retries.next(true)).toBeNull()
    expect(retries.next(true)).toBeNull()
    const back = retries.next(true)!
    expect(back.id).toBe(word.id)
    expect(retries.size).toBe(0)
    // missed again: the question as first asked is kept, and every serving is told apart
    retries.miss(back)
    const again = retries.next(false)!
    expect(again.again!.of).toBe(word)
    expect(again.again!.n).not.toBe(back.again!.n)
    retries.miss(again)
    retries.miss(word)
    expect(retries.size).toBe(1)
  })
})
describe('modes', () => {
  it('makes survival harder wave by wave, within limits, and heals between fights', () => {
    for (let wave = 1; wave < 30; wave++) {
      const a = survivalStats(wave)
      const b = survivalStats(wave + 1)
      expect(b.hp).toBeGreaterThanOrEqual(a.hp)
      expect(b.attack).toBeGreaterThanOrEqual(a.attack)
      expect(b.timeFactor).toBeLessThanOrEqual(a.timeFactor)
      expect(b.timeFactor).toBeGreaterThanOrEqual(0.7)
    }
    const done = { wave: 3, hp: 95, ki: 4, correct: 20, total: 25, bestCombo: 6 }
    expect(nextWave(done)).toEqual({ ...done, wave: 4, hp: PLAYER_HP })
    expect(nextWave({ ...done, hp: 10 }).hp).toBe(30)
    for (let n = 1; n < 100; n++) expect(randomFoe('cooltiger', 42, n).id).not.toBe('cooltiger')
  })

  it('never lets a dummy fight end by itself', () => {
    let state = newBattle(DUMMY)
    for (let i = 0; i < 300; i++) state = resolve(state, DUMMY, i % 2 ? right : wrong).state
    expect(state.phase).toBe('play')
    expect(state.playerHp).toBe(PLAYER_HP)
    expect(BLITZ_MS).toBe(90_000)
  })

  it('gives the duel to the first right answer and punishes a wrong one', () => {
    const miss = duelAnswer(newDuel(), 0, false, 1)
    expect(miss.penalty).toBe(DUEL_PENALTY)
    expect(miss.over).toBe(false)
    expect(miss.state.sides[0].hp).toBe(DUEL_HP - DUEL_PENALTY)
    // locked for this question
    expect(duelAnswer(miss.state, 0, true, 1).state).toBe(miss.state)
    const hit = duelAnswer(miss.state, 1, true, 1)
    expect(hit.over).toBe(true)
    expect(hit.strike).toMatchObject({ by: 'foe', damage: 18, type: 'heavy' })
    expect(hit.state.sides[0].hp).toBe(DUEL_HP - DUEL_PENALTY - 18)
    expect(newRound(hit.state).locked).toEqual([false, false])
    const both = duelAnswer(duelAnswer(newDuel(), 0, false, 1).state, 1, false, 1)
    expect(both.over).toBe(true)
    expect(both.state.winner).toBeNull()
  })

  it('ends a duel by a knock-out, from a right answer or from one\'s own mistake', () => {
    let state = newDuel()
    let last = duelAnswer(state, 0, true, 0)
    while (last.state.winner === null) {
      state = newRound(last.state)
      last = duelAnswer(state, 0, true, 0)
    }
    expect(last.state.winner).toBe(0)
    expect(last.strike?.type).toBe('finisher')
    expect(duelAnswer(newRound(last.state), 1, true, 1).state.sides[0].hp).toBe(DUEL_HP)

    let own = newDuel()
    for (let i = 0; i < 40 && own.winner === null; i++) own = duelAnswer(newRound(own), 1, false, 1).state
    expect(own.winner).toBe(0)
    expect(own.sides[1].hp).toBe(0)
  })
})

describe('new modes', () => {
  it('lists ten modes', () => {
    expect(Object.keys(MODES)).toHaveLength(10)
  })

  it('pays double for a golden answer and fills the gauge twice as fast', () => {
    const plain = resolve(newBattle({ ...foe, hp: 500 }), foe, right)
    const gold = resolve(newBattle({ ...foe, hp: 500 }), foe, { ...right, golden: true })
    expect(gold.strike.damage).toBe(plain.strike.damage * 2)
    expect(gold.state.ki).toBe(plain.state.ki + 1)
    expect(resolve(newBattle(foe), foe, { ...wrong, golden: true }).strike.damage).toBe(foe.attack)
  })

  it('asks harder questions the longer a survival run lasts', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 20].map(survivalDifficulty)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 5])
  })

  it('makes the boss angrier by thirds and picks it from the modelled fighters', () => {
    expect([0, 6, 7, 13, 14, 20].map((asked) => bossPhase(asked, 20))).toEqual([1, 1, 2, 2, 3, 3])
    expect(bossStats(3).attack).toBeGreaterThan(bossStats(1).attack)
    expect(bossStats(3).timeFactor).toBeLessThan(bossStats(1).timeFactor)
    for (let seed = 0; seed < 60; seed++) {
      const boss = bossFoe('cooltiger', seed)
      expect(boss.model).toBeTruthy()
      expect(boss.id).not.toBe('cooltiger')
    }
  })

  it('makes later journey stages tougher and gives stars by health left', () => {
    expect(journeyStats(23).attack).toBeGreaterThan(journeyStats(0).attack)
    expect(journeyStats(23).timeFactor).toBeLessThan(journeyStats(0).timeFactor)
    expect([100, 70, 69, 35, 34, 1].map(starsFor)).toEqual([3, 3, 2, 2, 1, 1])
    let p = recordStars(emptyArena(), 11, 0, 2)
    expect(openStage(p, 11)).toBe(1)
    p = recordStars(recordStars(p, 11, 1, 3), 11, 0, 1)
    expect(p.journey[11]).toEqual([2, 3])
    expect(openStage(p, 11)).toBe(2)
    expect(openStage(p, 10)).toBe(0)
  })

  it('gives three lives in true or false, less time as the score grows', () => {
    let state = newBattle(trueFalseStats(0))
    const lives = [livesLeft(state.playerHp)]
    while (state.phase === 'play') {
      state = resolve(state, trueFalseStats(state.correct), wrong).state
      lives.push(livesLeft(state.playerHp))
    }
    expect(lives).toEqual([3, 2, 1, 0])
    expect(trueFalseStats(10).timeFactor).toBeLessThan(1)
    expect(trueFalseStats(500).timeFactor).toBe(0.6)
  })

  it('lasts exactly the chosen number of questions, however fast or strong the learner is', () => {
    for (const rounds of LENGTHS) {
      for (const base of [journeyStats(0), journeyStats(23), BUILD_STATS]) {
        const stats = overRounds(base, rounds)
        let state = { ...newBattle(stats), ki: KI_MAX }
        while (state.phase === 'play') {
          // the hardest hitting there is: instant, golden and raging
          state = resolve(castSkill(state, 'rage'), stats, { ...right, golden: true }).state
          state = { ...state, ki: KI_MAX }
        }
        expect(state).toMatchObject({ phase: 'won', total: rounds, foeHp: 0 })
      }
    }
  })

  it('ends a fight of set length on a right answer, once nothing is left to ask', () => {
    for (const rounds of LENGTHS) {
      const stats = overRounds(journeyStats(5), rounds)
      const spare = allowedMistakes(stats)
      expect(spare / rounds).toBeGreaterThanOrEqual(0.4)
      expect(spare / rounds).toBeLessThanOrEqual(0.6)

      // as many mistakes as allowed, each of them asked again and then answered
      let state = newBattle(stats)
      let owed = 0
      for (let asked = 0; state.phase === 'play'; ) {
        const again = owed > 0 && asked >= rounds
        if (again) owed--
        else asked++
        const missed = !again && asked > rounds - spare
        if (missed) owed++
        state = resolve(state, stats, { ...(missed ? wrong : right), last: asked >= rounds && owed === 0 }).state
      }
      expect(state).toMatchObject({ phase: 'won', total: rounds + spare, correct: rounds, foeHp: 0 })

      // one mistake more and the learner falls, as soon as it happens
      let lost = newBattle(stats)
      for (let i = 0; lost.phase === 'play'; i++) lost = resolve(lost, stats, wrong).state
      expect(lost).toMatchObject({ phase: 'lost', total: spare + 1 })
    }
  })

  it('gives a duel to the healthier side after the last question, and plays on while level', () => {
    let state = newDuel(10)
    for (let round = 1; round <= 10; round++) {
      state = newRound(state)
      // six questions to the first player, four to the second: nobody falls
      state = duelAnswer(state, round <= 6 ? 0 : 1, true, 0).state
      expect(state.winner).toBeNull()
      expect(decide(state).state.winner).toBe(round < 10 ? null : 0)
    }
    expect(decide(state).coup).toMatchObject({ by: 'player', type: 'finisher' })
    expect(decide(state).state.sides[1].hp).toBe(0)

    let level = newDuel(10)
    for (let round = 1; round <= 10; round++) level = newRound(level)
    expect(decide(level).state.winner).toBeNull()
    level = duelAnswer(newRound(level), 1, true, 0).state
    expect(decide(level).state.winner).toBe(1)
  })

  it('keeps the faster time and the higher score', () => {
    const quick = recordTime(emptyArena(), 'pairs', 11, 20, 150).progress
    expect(recordTime(quick, 'pairs', 11, 20, 170).isNew).toBe(false)
    expect(recordTime(quick, 'pairs', 11, 20, 141.4).progress.pairsTime['11:20']).toBe(141)
    // another length keeps a record of its own
    expect(recordTime(quick, 'pairs', 11, 10, 90).isNew).toBe(true)
    const best = recordBest(quick, 'truefalse', 10, 12).progress
    expect(recordBest(best, 'truefalse', 10, 12).isNew).toBe(false)
    expect(recordBest(best, 'truefalse', 10, 13).progress.tfBest).toEqual({ 10: 13 })
    expect(recordBossWin(recordBossWin(best, 12), 12).bossWins).toEqual({ 12: 2 })
  })

  it('unlocks tower floors per grade and only on a win', () => {
    const lost = recordMatch(emptyArena(), { won: false, level: 11, rank: 1, bestCombo: 2 })
    expect(lost.cleared).toEqual({})
    const won = recordMatch(lost, { won: true, level: 11, rank: 1, bestCombo: 1 })
    expect(won).toMatchObject({ cleared: { 11: 1 }, wins: 1, losses: 1, bestCombo: 2 })
  })
})
