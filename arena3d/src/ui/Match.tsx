import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Eye, Flag, Flame, HeartPulse, Layers, Pause, RotateCcw, Shield, Swords } from 'lucide-react'
import { useStore } from '../store'
import { sfx } from '../game/engine/sfx'
import { STAGE_NAMES } from '../game/engine/stages'
import { GOLDEN_CHANCE, PLAYER_HP, SKILLS, canCast, castSkill, newBattle, resolve, timeLimitMs, type BattleState, type SkillId, type Stats } from '../game/logic/battle'
import { BLITZ_MS, BLITZ_PENALTY_MS, BOSS_SCALE, BUILD_STATS, DUMMY, bossFoe, bossPhase, bossStats, journeyStats, livesLeft, nextWave, overRounds, randomFoe, starsFor, survivalDifficulty, survivalStats, trueFalseStats, type Carry } from '../game/logic/modes'
import { fighter, type TowerFloor } from '../game/logic/roster'
import type { Retries } from '../game/retry'
import { recordBest, recordBossWin, recordMatch, recordStars, recordTime } from '../game/progress'
import { shuffle, type Level, type Question } from '../game/types'
import { Callouts, Failed, Health, Loading, MuteToggle, Paused, QuestionCard, optionGrid, optionLook } from './parts'
import { Result, type Action, type Miss } from './Result'
import { Speller } from './Speller'
import { useQuestions, useTicker } from './useQuestions'
import { useScene, wait } from './useScene'

/** one single-player fight */
export type Setup =
  | { mode: 'journey'; stage: number; name: string }
  | { mode: 'tower'; floor: TowerFloor }
  | { mode: 'boss'; seed: number }
  | { mode: 'survival'; carry: Carry; seed: number; record: number }
  | { mode: 'blitz'; seed: number; record: number }
  | { mode: 'truefalse'; seed: number; record: number }
  | { mode: 'build'; seed: number }
  | { mode: 'training'; seed: number }

type Phase = 'waiting' | 'ask' | 'act' | 'next' | 'over'

interface Props {
  setup: Setup
  heroId: string
  level: Level
  /** questions in a fight of set length */
  rounds: number
  /** collects the wrong answers; survival keeps one list across its fights */
  misses: Miss[]
  /** missed questions waiting to be asked again; kept across the fights of a survival run */
  retries: Retries
  onExit: () => void
  onRetry: () => void
  /** tower: the floor above; journey: the next stage */
  onNext?: () => void
  /** survival: the opponent fell, on to the next */
  onWave: (carry: Carry) => void
}

const SKILL_IDS = Object.keys(SKILLS) as SkillId[]
const SKILL_LOOK: Record<SkillId, { icon: typeof Eye; color: string }> = {
  eye: { icon: Eye, color: '#fde047' },
  guard: { icon: Shield, color: '#7dd3fc' },
  heal: { icon: HeartPulse, color: '#4ade80' },
  rage: { icon: Flame, color: '#f87171' },
}

function startingBattle(setup: Setup, stats: Stats): BattleState {
  const fresh = newBattle(stats)
  if (setup.mode !== 'survival') return fresh
  const { hp, ki, correct, total, bestCombo } = setup.carry
  return { ...fresh, playerHp: hp, ki, correct, total, bestCombo }
}

/** who stands on the other side, where, and how strong */
function scenario(setup: Setup, heroId: string, rounds: number): { foe: ReturnType<typeof fighter>; stats: Stats; stage: number; title: string; caption: string } {
  const last = STAGE_NAMES.length
  switch (setup.mode) {
    case 'journey':
      return { foe: randomFoe(heroId, 4242, setup.stage), stats: overRounds(journeyStats(setup.stage), rounds), stage: setup.stage % last, title: `ẢI ${setup.stage + 1}`, caption: `Ải ${setup.stage + 1} · ${setup.name}` }
    case 'tower':
      return { foe: setup.floor.foe, stats: overRounds(setup.floor, rounds), stage: setup.floor.rank - 1, title: `TẦNG ${setup.floor.rank}`, caption: `Tầng ${setup.floor.rank}` }
    case 'boss':
      return { foe: bossFoe(heroId, setup.seed), stats: overRounds(bossStats(1), rounds), stage: last - 1, title: 'TRÙM CUỐI', caption: 'Trùm cuối' }
    case 'survival':
      return { foe: randomFoe(heroId, setup.seed, setup.carry.wave), stats: survivalStats(setup.carry.wave), stage: (setup.carry.wave - 1) % last, title: `ĐỐI THỦ ${setup.carry.wave}`, caption: `Đối thủ ${setup.carry.wave} · còn ${setup.carry.hp} máu` }
    default: {
      const title = { blitz: 'TỐC CHIẾN', truefalse: 'ĐÚNG HAY SAI', build: 'GHÉP CHỮ', training: 'LUYỆN TẬP' }[setup.mode]
      const caption = { blitz: 'Tốc chiến 90 giây', truefalse: 'Đúng hay sai · 3 mạng', build: 'Ghép chữ', training: 'Luyện tập' }[setup.mode]
      const stats = setup.mode === 'build' ? overRounds(BUILD_STATS, rounds) : setup.mode === 'truefalse' ? trueFalseStats(0) : DUMMY
      return { foe: randomFoe(heroId, setup.seed, 0), stats, stage: setup.seed % last, title, caption }
    }
  }
}

export function Match({ setup, heroId, level, rounds, misses, retries, onExit, onRetry, onNext, onWave }: Props) {
  const { mode } = setup
  const stageName = setup.mode === 'journey' ? setup.name : ''
  const hero = fighter(heroId)
  const { foe, stats, stage, title, caption } = scenario(setup, hero.id, rounds)
  /** blitz, training and true-or-false fight a dummy: the opponent never falls */
  const dummy = mode === 'blitz' || mode === 'training' || mode === 'truefalse'
  const skills = mode === 'journey' || mode === 'tower' || mode === 'boss' || mode === 'survival'
  /** these last exactly the chosen number of questions, unless the learner falls first */
  const fixed = mode === 'journey' || mode === 'tower' || mode === 'boss' || mode === 'build' || mode === 'training'
  /** in a fight of set length the outcome hangs on mistakes, so hitting harder would buy nothing */
  const skillIds = mode === 'survival' ? SKILL_IDS : SKILL_IDS.filter((id) => id !== 'rage')
  /** blitz and true-or-false are all about tempo, so their blows play at double speed */
  const quick = mode === 'blitz' || mode === 'truefalse'
  const canBeGolden = skills || mode === 'blitz' || mode === 'build'
  const [review] = useState(() => mode === 'training' && useStore.getState().arena.review && useStore.getState().wrong.length > 0)
  const toReview = useStore((s) => (review ? s.wrong.length : 0))

  const battle = useRef<BattleState>(startingBattle(setup, stats))
  const elapsed = useRef(0)
  const used = useRef(0)
  const score = useRef(0)
  const locked = useRef(true)
  /** new questions asked in this fight; the missed ones coming back are not counted */
  const asked = useRef(0)
  /** seconds-ms spent on the answered questions: the time of a spelling game */
  const thinking = useRef(0)
  const gold = useRef(false)
  const hinted = useRef(false)

  const [phase, setPhase] = useState<Phase>('waiting')
  /** the parts of the battle the screen shows between blows: gauge and waiting skills */
  const [view, setView] = useState<BattleState>(() => startingBattle(setup, stats))
  const [hp, setHp] = useState(() => ({ player: startingBattle(setup, stats).playerHp, foe: stats.hp }))
  const [hidden, setHidden] = useState<number[]>([])
  const [question, setQuestion] = useState<Question | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [left, setLeft] = useState(1)
  const [clock, setClock] = useState(BLITZ_MS)
  const [points, setPoints] = useState(0)
  const [paused, setPaused] = useState(false)
  const [golden, setGolden] = useState(false)
  const [outcome, setOutcome] = useState<{ isNew: boolean; seconds?: number; stars?: number } | null>(null)

  /** the opponent as it is now: a boss gets angrier, true-or-false gets faster */
  const current = useCallback((state: BattleState): Stats => (mode === 'boss' ? overRounds(bossStats(bossPhase(state.total, rounds)), rounds) : mode === 'truefalse' ? trueFalseStats(state.correct) : stats), [mode, rounds, stats])

  const source = setup.mode === 'journey' ? 'stage' : mode === 'truefalse' || mode === 'build' ? mode : review ? 'review' : mode === 'blitz' ? 'short' : 'mixed'
  const questions = useQuestions(level, source, setup.mode === 'journey' ? setup.stage : 0)
  /** how hard the new questions are, 1 to 5, in the modes that get harder */
  const difficulty = useCallback((state: BattleState) => (setup.mode === 'tower' ? setup.floor.rank : setup.mode === 'boss' ? 2 + bossPhase(state.total, rounds) : setup.mode === 'survival' ? survivalDifficulty(setup.carry.wave) : undefined), [rounds, setup])
  const limitOf = useCallback((q: Question) => timeLimitMs(q, current(battle.current)), [current])
  const limit = question ? limitOf(question) : 1

  const ask = useCallback(() => {
    const newLeft = !fixed || asked.current < rounds
    // in the reflex modes a missed one comes back as it was: there is no time to spell
    const back = retries.next(newLeft, quick)
    const q = back ?? (newLeft ? questions.draw(difficulty(battle.current)) : undefined)
    if (!q) return
    if (!back) asked.current++
    elapsed.current = 0
    locked.current = false
    setQuestion(q)
    setChosen(null)
    setHidden([])
    setLeft(1)
    hinted.current = false
    gold.current = canBeGolden && battle.current.total > 0 && Math.random() < GOLDEN_CHANCE
    setGolden(gold.current)
    setPhase('ask')
  }, [canBeGolden, difficulty, fixed, questions.draw, quick, retries, rounds])

  const scene = useScene({ hero, foe, stage, title, pace: quick ? 2 : 1, foeSize: mode === 'boss' ? BOSS_SCALE : 1, prepare: questions.prepare, onStart: ask })
  const { alive, engine, perform, shout, setCinematic, clearHits } = scene

  const end = useCallback((extra: { isNew?: boolean; seconds?: number; stars?: number } = {}) => {
    setOutcome({ ...extra, isNew: extra.isNew ?? false })
    setPhase('over')
  }, [])

  const keepCombo = useCallback((best: number) => {
    const store = useStore.getState()
    if (best > store.arena.bestCombo) store.setArena({ ...store.arena, bestCombo: best })
  }, [])

  /** blitz: the clock ran out */
  const finishBlitz = useCallback(async () => {
    locked.current = true
    setPhase('act')
    shout('HẾT GIỜ!', '#fde047')
    if (score.current > 0) await perform({ by: 'player', damage: 0, type: 'finisher' }, { actor: hero, impact: `${score.current} điểm` })
    else await wait(900)
    if (!alive.current) return
    const store = useStore.getState()
    const record = recordBest(store.arena, 'blitz', level, score.current)
    store.setArena(record.progress)
    keepCombo(battle.current.bestCombo)
    end({ isNew: record.isNew })
  }, [alive, end, hero, keepCombo, level, perform, shout])

  /** somebody fell */
  const finish = useCallback(async (state: BattleState) => {
    const won = state.phase === 'won'
    shout('K.O.', won ? '#fde047' : '#f43f5e')
    const store = useStore.getState()
    if (setup.mode !== 'survival') {
      let extra: { isNew?: boolean; seconds?: number; stars?: number } = {}
      if (setup.mode === 'tower') {
        store.setArena(recordMatch(store.arena, { won, level, rank: setup.floor.rank, bestCombo: state.bestCombo }))
      } else {
        if (setup.mode === 'journey' && won) {
          const stars = starsFor(state.playerHp)
          store.setArena(recordStars(store.arena, level, setup.stage, stars))
          extra = { stars }
        }
        if (setup.mode === 'boss' && won) {
          store.setArena(recordBossWin(store.arena, level))
        }
        if (setup.mode === 'build' && won) {
          const seconds = Math.max(1, Math.round(thinking.current / 1000))
          const record = recordTime(store.arena, 'build', level, rounds, seconds)
          store.setArena(record.progress)
          extra = { seconds, isNew: record.isNew }
        }
        if (setup.mode === 'truefalse') {
          const record = recordBest(store.arena, 'truefalse', level, state.correct)
          store.setArena(record.progress)
          extra = { isNew: record.isNew }
        }
        keepCombo(state.bestCombo)
      }
      await wait(1200)
      if (alive.current) end(extra)
      return
    }
    const { wave } = setup.carry
    if (won) store.setArena(recordBest(store.arena, 'survival', level, wave).progress)
    keepCombo(state.bestCombo)
    await wait(1400)
    if (!alive.current) return
    if (won) return onWave(nextWave({ wave, hp: state.playerHp, ki: state.ki, correct: state.correct, total: state.total, bestCombo: state.bestCombo }))
    setOutcome({ isNew: wave - 1 > setup.record })
    setPhase('over')
  }, [alive, end, keepCombo, level, onWave, rounds, setup, shout])

  const answer = useCallback(async (index: number | null) => {
    const q = question
    const arena = engine.current
    if (!q || !arena || locked.current) return
    locked.current = true
    const correct = index === q.answer
    const before = battle.current
    if (!correct) retries.miss(q)
    // a fight of set length is over once every question, missed ones included, has been answered right
    const last = fixed ? asked.current >= rounds && retries.size === 0 : undefined
    const turn = resolve(before, current(before), { correct, elapsedMs: elapsed.current, limitMs: limitOf(q), golden: gold.current, last })
    const state = turn.state
    thinking.current += elapsed.current
    // a dummy has no special moves of its own, but the last miss of true-or-false still knocks out
    const strike = dummy && !correct && turn.strike.type !== 'finisher' ? { ...turn.strike, type: 'light' as const } : turn.strike
    battle.current = state
    setView(state)
    setChosen(index)
    setPhase('act')
    if (correct) {
      sfx.correct()
      if (gold.current) shout('CÂU VÀNG!', '#fde047')
    } else {
      sfx.wrong()
      if (!q.again) misses.push({ q, chosen: index })
    }
    // a right answer counts as learned only if nothing was given away, it was not a coin toss, and the learner had not
    // just been shown it (training is there to clear misses, so there it counts)
    const given = correct && (hidden.length > 0 || hinted.current || q.kind === 'truefalse' || (q.again && mode !== 'training'))
    useStore.getState().record(correct, given ? null : q.item ?? null)
    if (mode === 'blitz') {
      if (correct) setPoints((score.current += strike.damage))
      else {
        used.current += BLITZ_PENALTY_MS
        setClock(Math.max(0, BLITZ_MS - used.current))
      }
    }

    // a moment to see which answer was right
    await wait(quick ? (correct ? 200 : 900) : correct ? (mode === 'build' ? 700 : 420) : mode === 'training' ? 250 : mode === 'build' ? 1500 : 1100)
    if (!alive.current) return
    const byFoe = strike.by === 'foe'
    // training has no clock: there null means the learner asked to see the answer
    if (index === null && strike.type !== 'finisher' && strike.type !== 'special') shout(mode === 'training' ? 'XEM ĐÁP ÁN' : 'HẾT GIỜ!', '#fca5a5')
    arena.setBuffs({ guard: state.guard, rage: state.rage })
    const impact = strike.blocked ? 'ĐỠ!' : byFoe && mode === 'blitz' ? `-${BLITZ_PENALTY_MS / 1000}s` : byFoe && mode === 'training' ? 'SAI' : byFoe && mode === 'truefalse' ? '-1 MẠNG' : `-${strike.damage}`
    await perform(strike, { actor: byFoe ? foe : hero, impact, onImpact: () => setHp({ player: state.playerHp, foe: state.foeHp }) })
    if (!alive.current) return
    if (state.phase !== 'play') return finish(state)
    setCinematic(false)
    clearHits()
    if (mode === 'boss') {
      const phaseNow = bossPhase(state.total, rounds)
      if (phaseNow !== bossPhase(before.total, rounds)) {
        arena.enrage(phaseNow === 2 ? '#f97316' : '#ef4444')
        shout(phaseNow === 2 ? 'NỔI GIẬN!' : 'CUỒNG BẠO!', '#f87171')
        await wait(1100)
        if (!alive.current) return
      }
    }
    if (mode === 'training') return setPhase('next')
    if (mode === 'blitz' && used.current >= BLITZ_MS) return finishBlitz()
    ask()
  }, [alive, ask, clearHits, current, dummy, engine, finish, finishBlitz, fixed, foe, hero, hidden, limitOf, misses, mode, perform, question, quick, retries, rounds, setCinematic, shout])

  const open = phase === 'ask' && !paused

  const cast = useCallback((id: SkillId) => {
    const arena = engine.current
    if (!skills || !skillIds.includes(id) || !arena || !question || !open || locked.current || !canCast(battle.current, id)) return
    if (id === 'eye') {
      if (hidden.length || question.options.length < 4) return
      const wrong = question.options.map((_, i) => i).filter((i) => i !== question.answer)
      setHidden(shuffle(wrong, Math.random).slice(0, 2))
    }
    const next = castSkill(battle.current, id)
    battle.current = next
    setView(next)
    setHp((h) => ({ ...h, player: next.playerHp }))
    arena.setBuffs({ guard: next.guard, rage: next.rage })
    arena.cast(SKILL_LOOK[id].color)
  }, [engine, hidden, open, question, skillIds, skills])

  // the clock only runs while a question is open and the match is not paused
  useTicker(phase === 'ask' && !paused && mode !== 'training', (ms) => {
    if (locked.current) return
    elapsed.current += ms
    if (mode === 'blitz') {
      const before = Math.ceil((BLITZ_MS - used.current) / 1000)
      used.current += ms
      const remaining = Math.max(0, BLITZ_MS - used.current)
      setClock(remaining)
      const s = Math.ceil(remaining / 1000)
      if (s < before && s <= 5 && s > 0) sfx.tick()
      if (remaining <= 0) void finishBlitz()
      return
    }
    const remaining = Math.max(0, limit - elapsed.current)
    const before = Math.ceil((limit - elapsed.current + ms) / 1000)
    setLeft(remaining / limit)
    const s = Math.ceil(remaining / 1000)
    if (s < before && s <= 3 && s > 0) sfx.tick()
    if (remaining <= 0) void answer(null)
  })

  const pause = useCallback(() => setPaused(true), [])
  const resume = () => setPaused(false)

  const stopTraining = () => {
    locked.current = true
    // with nothing left to review, the next session is an ordinary one again
    const store = useStore.getState()
    if (review && !store.wrong.length) store.setArena({ ...store.arena, review: false })
    if (battle.current.total === 0) return onExit()
    keepCombo(battle.current.bestCombo)
    end()
  }

  /** training: the chosen number of questions is done, or there is nothing left to review */
  const trained = mode === 'training' && ((asked.current >= rounds && retries.size === 0) || (review && toReview === 0))
  const carryOn = () => (trained ? stopTraining() : ask())

  useEffect(() => {
    const timed = mode !== 'training'
    const onHide = () => { if (timed && document.hidden && phase === 'ask') pause() }
    const onKey = (e: KeyboardEvent) => {
      if (timed && e.key === 'Escape' && phase === 'ask') pause()
      if (e.key === 'Enter' && phase === 'next' && !e.repeat) {
        e.preventDefault()
        carryOn()
      }
      const i = ['1', '2', '3', '4'].indexOf(e.key)
      if (i >= 0 && i < (question?.options.length ?? 0) && !question?.letters && phase === 'ask' && !paused && !e.repeat && !hidden.includes(i)) void answer(i)
      // by physical key, so a Vietnamese input method cannot swallow W
      // in the spelling game the letters are for spelling
      const skill = SKILL_IDS.find((id) => e.code === `Key${SKILLS[id].key.toUpperCase()}`)
      if (skill && !question?.letters && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) cast(skill)
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('keydown', onKey)
    }
  }, [mode, phase, paused, question, answer, ask, pause, cast, hidden, trained])

  const seconds = mode === 'blitz' ? Math.ceil(clock / 1000) : Math.ceil((left * limit) / 1000)
  const counting = mode === 'blitz' || (mode !== 'training' && phase === 'ask')
  const showPanel = question && !scene.cinematic && !paused && phase !== 'waiting' && phase !== 'over'
  const revealed = phase === 'act' || phase === 'next'
  const playing = scene.status === 'intro' || scene.status === 'ready'
  const b = battle.current
  /** the number of the newest question */
  const number = Math.min(rounds, Math.max(1, asked.current))

  const result = () => {
    const retry: Action = { label: mode === 'tower' ? 'Đấu lại' : 'Chơi lại', icon: <RotateCcw size={15} />, onClick: onRetry }
    const back: Action = { label: 'Về sảnh', icon: <Layers size={15} />, onClick: onExit }
    const answered: [string, string] = ['Câu đúng', `${b.correct}/${b.total}`]
    const chain: [string, string] = ['Chuỗi dài nhất', String(b.bestCombo)]
    const record = outcome!.isNew ? 'Kỷ lục mới!' : undefined
    if (setup.mode === 'survival') {
      return { title: 'HẾT LƯỢT', tone: 'lose' as const, note: record, stats: [['Đã hạ', String(setup.carry.wave - 1)], answered, chain] as [string, string][], actions: [{ ...retry, primary: true }, back] }
    }
    if (mode === 'blitz') {
      return { title: `${score.current} ĐIỂM`, tone: 'win' as const, note: record, stats: [answered, chain], actions: [{ ...retry, primary: true }, back] }
    }
    if (mode === 'truefalse') {
      return { title: `${b.correct} CÂU ĐÚNG`, tone: 'win' as const, note: record, stats: [answered, chain], actions: [{ ...retry, primary: true }, back] }
    }
    if (mode === 'training') {
      return { title: 'XONG BUỔI LUYỆN', tone: 'win' as const, stats: [answered, chain], actions: [{ ...retry, label: 'Luyện tiếp', primary: true }, back] }
    }
    const won = b.phase === 'won'
    const tone = won ? ('win' as const) : ('lose' as const)
    const up: Action[] = won && onNext ? [{ label: setup.mode === 'journey' ? 'Ải tiếp theo' : 'Tầng tiếp theo', icon: <Swords size={16} />, onClick: onNext, primary: true }] : []
    const actions = [...up, retry, back]
    if (setup.mode === 'journey') {
      const stars = outcome!.stars ?? 0
      return { title: won ? 'QUA ẢI!' : 'THẤT BẠI', tone, note: won ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} · ${stageName}` : stageName, stats: [answered, chain], actions }
    }
    if (setup.mode === 'boss') {
      return { title: won ? 'HẠ ĐƯỢC TRÙM!' : 'TRÙM THẮNG', tone, note: won ? `Đã hạ trùm ${useStore.getState().arena.bossWins?.[level] ?? 1} lần ở Khối ${level}` : undefined, stats: [answered, chain], actions }
    }
    if (setup.mode === 'build') {
      return { title: won ? 'CHIẾN THẮNG' : 'THẤT BẠI', tone, note: won ? `${outcome!.isNew ? 'Kỷ lục mới' : 'Thời gian'}: ${outcome!.seconds} giây` : undefined, stats: [answered, chain], actions }
    }
    return { title: won ? 'CHIẾN THẮNG' : 'THẤT BẠI', tone, stats: [answered, chain], actions }
  }

  return (
    <div className="absolute inset-0">
      <div ref={scene.host} className="absolute inset-0" />

      {playing && (
        <div className="absolute inset-x-0 top-0 p-2.5 sm:p-4 bg-gradient-to-b from-black/65 to-transparent">
          <div className="mx-auto max-w-5xl flex items-start gap-2 sm:gap-4">
            <Health who={hero} hp={hp.player} max={dummy ? undefined : PLAYER_HP} ki={skills ? view.ki : undefined} note={mode === 'blitz' ? `${points} điểm` : mode === 'training' ? `Đúng ${view.correct}/${view.total}` : mode === 'truefalse' ? <span className="text-rose-400 text-[18px]" aria-label={`Còn ${livesLeft(hp.player)} mạng`}>{'♥'.repeat(livesLeft(hp.player))}<span className="text-white/25">{'♥'.repeat(3 - livesLeft(hp.player))}</span></span> : undefined} />
            <div className="w-14 sm:w-20 shrink-0 text-center">
              <p className={`arena-title text-[30px] sm:text-[42px] tabular-nums drop-shadow ${counting && seconds <= (mode === 'blitz' ? 10 : 3) ? 'text-rose-400' : ''}`}>{counting ? seconds : '∞'}</p>
              {fixed && <p className="mb-1 whitespace-nowrap text-[11.5px] font-bold tabular-nums text-amber-200 drop-shadow">{question?.again ? `Làm lại ${retries.size + 1}` : `Câu ${number}/${rounds}`}</p>}
              {mode === 'training' ? (
                <div className="-mx-6 flex items-center justify-center gap-1">
                  <button type="button" aria-label="Xong, kết thúc buổi luyện" onClick={stopTraining} disabled={phase === 'act' || phase === 'over'} className="flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-black/55 px-2 text-[11.5px] font-bold disabled:opacity-30"><Flag size={13} />Xong</button>
                  <MuteToggle />
                </div>
              ) : (
                <div className="flex items-center justify-center gap-1">
                  <button type="button" aria-label="Tạm dừng" onClick={pause} disabled={!open} className="w-8 h-8 rounded-lg bg-black/45 flex items-center justify-center disabled:opacity-30"><Pause size={14} /></button>
                  <MuteToggle />
                </div>
              )}
            </div>
            <Health who={foe} hp={hp.foe} max={dummy ? undefined : stats.hp} right tag={mode === 'boss' ? 'TRÙM' : undefined} note={setup.mode === 'survival' ? `Đã hạ ${setup.carry.wave - 1}` : setup.mode === 'journey' ? stageName : mode === 'boss' ? `Giai đoạn ${bossPhase(view.total, rounds)}/3` : mode === 'truefalse' ? `Đúng ${view.correct}` : review ? `Còn ${toReview} câu cần ôn` : undefined} />
          </div>
          {view.combo >= 2 && <p className="arena-title mx-auto max-w-5xl mt-1 text-amber-300 text-[20px] drop-shadow">{view.combo} COMBO{view.combo % 3 === 2 && <span className="text-[12px] not-italic font-semibold text-white/80"> · thêm 1 câu đúng để tung chiêu</span>}</p>}
        </div>
      )}

      <Callouts effects={scene.effects} />

      {showPanel && (
        <QuestionCard question={question} left={mode === 'blitz' || mode === 'training' ? undefined : left} golden={golden}>
          {question.letters ? (
            <Speller key={`${question.id}:${question.again?.n ?? 0}`} word={question.letters} open={phase === 'ask'} revealed={revealed} onSolved={() => void answer(question.answer)} onHint={() => { hinted.current = true }} />
          ) : (
            <div className={`mt-2.5 grid gap-1.5 sm:gap-2 ${optionGrid(question)}`}>
              {question.options.map((option, i) => (
                <button key={i} type="button" disabled={phase !== 'ask' || hidden.includes(i)} onClick={() => void answer(i)} className={`flex items-center gap-2 min-h-10 sm:min-h-12 rounded-xl border px-2.5 py-1.5 sm:py-2 text-left text-[13px] sm:text-[15px] font-medium enabled:hover:bg-white/15 enabled:hover:border-amber-300 ${optionLook(question, i, revealed, chosen)} ${hidden.includes(i) && !revealed ? 'opacity-20 line-through' : ''}`}>
                  <kbd className="shrink-0 w-6 h-6 rounded-md bg-black/40 text-white text-[12px] font-bold flex items-center justify-center">{i + 1}</kbd>
                  <span className="min-w-0 break-words">{option}</span>
                </button>
              ))}
            </div>
          )}
          {revealed && question.explain && (chosen !== question.answer || mode === 'training') && <p className="mt-2 text-[12.5px] sm:text-[13.5px] text-slate-300">{question.explain}</p>}
          {/* without a clock there has to be a way out of a word that will not come */}
          {mode === 'training' && question.letters && phase === 'ask' && (
            <button type="button" onClick={() => void answer(null)} className="mt-2 flex w-full h-9 items-center justify-center rounded-xl border border-white/20 text-[12.5px] font-semibold text-slate-300">Chưa nhớ ra, xem đáp án</button>
          )}
          {mode === 'training' && revealed && (
            <button type="button" onClick={carryOn} disabled={phase !== 'next'} className="mt-2 flex w-full h-10 items-center justify-center gap-2 rounded-xl bg-amber-300 text-slate-950 font-bold disabled:opacity-40">
              {trained ? 'Xem kết quả' : 'Câu tiếp'}<ArrowRight size={16} />
            </button>
          )}
          {skills && !revealed && (
            <div className={`arena-skills mt-2 grid ${skillIds.length === 3 ? 'grid-cols-3' : 'grid-cols-4'} gap-1.5`} role="group" aria-label="Kỹ năng">
              {skillIds.map((id) => {
                const skill = SKILLS[id]
                const { icon: Icon, color } = SKILL_LOOK[id]
                const armed = (id === 'guard' && view.guard) || (id === 'rage' && view.rage) || (id === 'eye' && hidden.length > 0)
                const ready = open && !armed && canCast(view, id) && !(id === 'eye' && question.options.length < 4)
                return (
                  <button key={id} type="button" onClick={() => cast(id)} disabled={!ready} title={`${skill.hint} (phím ${skill.key.toUpperCase()})`} aria-label={`${skill.name}: ${skill.hint}, tốn ${skill.cost} khí`} className="arena-skill" style={{ '--c': color } as CSSProperties} data-armed={armed || undefined}>
                    <span className="flex items-center justify-center gap-1 text-[11.5px] sm:text-[13px] font-bold whitespace-nowrap"><Icon size={14} className="hidden sm:block" />{skill.name}</span>
                    <span className="block text-[10px] sm:text-[11px] leading-tight text-white/70">{armed ? 'Đang chờ' : skill.hint}</span>
                    <span className="mt-0.5 flex justify-center gap-1" aria-hidden>{Array.from({ length: skill.cost }, (_, i) => <span key={i} className="arena-ki is-full !w-1.5 !h-1.5" />)}</span>
                  </button>
                )
              })}
            </div>
          )}
        </QuestionCard>
      )}

      {scene.status === 'loading' && (
        <Loading left={hero} right={foe} caption={`${caption} · ${STAGE_NAMES[stage]}`} loaded={scene.loaded} onExit={onExit} />
      )}
      {scene.status === 'error' && <Failed onRetry={onRetry} onExit={onExit} />}
      {paused && <Paused onResume={resume} onExit={onExit} />}
      {phase === 'over' && outcome && <Result {...result()} misses={misses} />}
    </div>
  )
}
