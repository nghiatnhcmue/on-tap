import { useCallback, useEffect, useRef, useState } from 'react'
import { Layers, Pause, RotateCcw } from 'lucide-react'
import { useStore } from '../store'
import { sfx } from '../game/engine/sfx'
import { STAGE_NAMES } from '../game/engine/stages'
import { PLAYER_HP, type Strike } from '../game/logic/battle'
import { PAIRS, overRounds, pairDamage, randomFoe } from '../game/logic/modes'
import { fighter, type Fighter } from '../game/logic/roster'
import { pairBoard, pairsOf, type Pair } from '../game/questions/bank'
import { recordTime } from '../game/progress'
import { mulberry32, shuffle, type Level } from '../game/types'
import { Callouts, Failed, Health, Loading, Paused } from './parts'
import { Result, type Miss } from './Result'
import { loadBank, useTicker } from './useQuestions'
import { useScene, wait } from './useScene'

interface Props {
  heroId: string
  seed: number
  level: Level
  /** pairs in the whole fight */
  rounds: number
  misses: Miss[]
  onExit: () => void
  onRetry: () => void
}

/** 0: the questions, 1: the answers */
type Side = 0 | 1
interface Card {
  side: Side
  id: string
}

const fresh = (foeHp: number) => ({ hp: PLAYER_HP, foeHp, combo: 0, best: 0, correct: 0, total: 0 })

/** matching game: join each question to its answer; every pair is a blow, every slip or late board is one taken */
export function Pairs({ heroId, seed, level, rounds, misses, onExit, onRetry }: Props) {
  const hero = fighter(heroId)
  const foe = randomFoe(hero.id, seed)

  const slip = overRounds({ hp: 0, attack: PAIRS.attack, timeFactor: 1 }, rounds)
  const late = overRounds({ hp: 0, attack: PAIRS.lateAttack, timeFactor: 1 }, rounds)
  const foeMax = slip.hp
  const battle = useRef(fresh(foeMax))
  const rng = useRef(mulberry32(seed))
  const all = useRef<Pair[]>([])
  const used = useRef(new Set<string>())
  const spent = useRef(0)
  const boardLeft = useRef<number>(PAIRS.boardMs)
  const locked = useRef(true)
  const done = useRef(new Set<string>())
  const noted = useRef(new Set<string>())
  /** blows are played one after another while the learner keeps matching */
  const chain = useRef(Promise.resolve())
  const waiting = useRef(0)
  const redeal = useRef<ReturnType<typeof setTimeout>>(undefined)
  const unflash = useRef<ReturnType<typeof setTimeout>>(undefined)

  const [board, setBoard] = useState<[Pair[], Pair[]] | null>(null)
  const [matched, setMatched] = useState<ReadonlySet<string>>(new Set())
  const [picked, setPicked] = useState<Card | null>(null)
  const [wrong, setWrong] = useState<[string, string] | null>(null)
  const [hp, setHp] = useState({ player: PLAYER_HP, foe: foeMax })
  const [left, setLeft] = useState(1)
  const [combo, setCombo] = useState(0)
  const [paused, setPaused] = useState(false)
  const [running, setRunning] = useState(false)
  const [over, setOver] = useState<{ won: boolean; seconds: number; isNew: boolean } | null>(null)

  const deal = useCallback(() => {
    clearTimeout(redeal.current)
    const missed = new Set(useStore.getState().wrong)
    // the last board holds what is left of the fight
    const pairs = pairBoard(all.current, Math.min(PAIRS.size, rounds - battle.current.correct), rng.current, used.current, missed)
    done.current = new Set()
    boardLeft.current = PAIRS.boardMs
    setMatched(new Set())
    setPicked(null)
    setWrong(null)
    setLeft(1)
    setBoard([shuffle(pairs, rng.current), shuffle(pairs, rng.current)])
  }, [rounds])

  const start = useCallback(() => {
    deal()
    locked.current = false
    setRunning(true)
  }, [deal])

  const prepare = useCallback(async () => {
    all.current = pairsOf((await loadBank(level)).choices)
    if (all.current.length < PAIRS.size) throw new Error('Không đủ cặp câu hỏi')
  }, [level])
  const scene = useScene({ hero, foe, stage: seed % STAGE_NAMES.length, title: 'NỐI CẶP', pace: 1.8, prepare, onStart: start })
  const { alive, perform, shout, setCinematic, clearHits } = scene

  useEffect(() => () => {
    clearTimeout(redeal.current)
    clearTimeout(unflash.current)
  }, [])

  const play = (strike: Strike, actor: Fighter, impact: string) => {
    const after = { player: battle.current.hp, foe: battle.current.foeHp }
    waiting.current++
    chain.current = chain.current.then(async () => {
      if (!alive.current) return
      // a fast learner is ahead of the animation: move the bars and skip to the newest blows
      if (waiting.current > 2 && strike.type !== 'finisher') setHp(after)
      else {
        await perform(strike, { actor, impact, onImpact: () => setHp(after) })
        if (alive.current && strike.type !== 'finisher') {
          setCinematic(false)
          clearHits()
        }
      }
      waiting.current--
    })
  }

  const finish = async (won: boolean) => {
    locked.current = true
    setRunning(false)
    clearTimeout(redeal.current)
    await chain.current
    if (!alive.current) return
    shout('K.O.', won ? '#fde047' : '#f43f5e')
    const b = battle.current
    let store = useStore.getState()
    let isNew = false
    const seconds = Math.max(1, Math.round(spent.current / 1000))
    if (won) {
      const record = recordTime(store.arena, 'pairs', level, rounds, seconds)
      isNew = record.isNew
      store.setArena(record.progress)
      store = useStore.getState()
    }
    if (b.best > store.arena.bestCombo) store.setArena({ ...store.arena, bestCombo: b.best })
    await wait(1200)
    if (alive.current) setOver({ won, seconds, isNew })
  }

  const hurt = (damage: number) => {
    const b = battle.current
    b.hp = Math.max(0, b.hp - damage)
    b.combo = 0
    setCombo(0)
    play({ by: 'foe', damage, type: b.hp === 0 ? 'finisher' : 'light' }, foe, `-${damage}`)
    if (b.hp === 0) void finish(false)
  }

  /** a wrong pair: the question is what has to be reviewed */
  const note = (id: string, taken: string) => {
    if (!board || noted.current.has(id)) return
    noted.current.add(id)
    const pair = board[0].find((p) => p.id === id)!
    const other = board[0].find((p) => p.id === taken)!
    misses.push({ q: { id, kind: 'pair', level, prompt: pair.question, options: [pair.answer, other.answer], answer: 0, explain: '', seconds: 0, item: pair.item }, chosen: 1 })
    useStore.getState().record(false, pair.item ?? null)
  }

  const choose = (side: Side, id: string) => {
    if (!board || locked.current || paused || done.current.has(id)) return
    if (!picked || picked.side === side) {
      setPicked(picked?.id === id && picked.side === side ? null : { side, id })
      return
    }
    const question = side === 0 ? id : picked.id
    const answer = side === 1 ? id : picked.id
    const b = battle.current
    b.total++
    setPicked(null)
    if (question !== answer) {
      sfx.wrong()
      setWrong([question, answer])
      clearTimeout(unflash.current)
      unflash.current = setTimeout(() => setWrong(null), 550)
      note(question, answer)
      return hurt(slip.attack)
    }
    sfx.correct()
    // the last pairs of a board are found by elimination, so a pair never counts as learned
    useStore.getState().record(true, null)
    done.current.add(question)
    setMatched(new Set(done.current))
    b.correct++
    b.combo++
    b.best = Math.max(b.best, b.combo)
    setCombo(b.combo)
    // the opponent stays on its feet until the last pair
    const last = b.correct >= rounds
    const damage = last ? b.foeHp : pairDamage(b.combo)
    b.foeHp = last ? 0 : Math.max(1, b.foeHp - damage)
    play({ by: 'player', damage, type: last ? 'finisher' : b.combo >= 3 ? 'heavy' : 'light' }, hero, `-${damage}`)
    if (last) void finish(true)
    else if (done.current.size === board[0].length) redeal.current = setTimeout(deal, 450)
  }

  useTicker(running && !paused, (ms) => {
    if (locked.current) return
    spent.current += ms
    // between two boards the clock of the board stands still
    if (board && done.current.size === board[0].length) return
    const before = Math.ceil(boardLeft.current / 1000)
    boardLeft.current = Math.max(0, boardLeft.current - ms)
    setLeft(boardLeft.current / PAIRS.boardMs)
    const s = Math.ceil(boardLeft.current / 1000)
    if (s < before && s <= 5 && s > 0) sfx.tick()
    if (boardLeft.current > 0) return
    sfx.wrong()
    shout('HẾT GIỜ!', '#fca5a5')
    hurt(late.attack)
    if (battle.current.hp > 0) deal()
  })

  useEffect(() => {
    const onHide = () => { if (document.hidden && running) setPaused(true) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && running) setPaused(true)
      const i = ['1', '2', '3', '4', '5'].indexOf(e.key)
      if (i < 0 || e.repeat || !board) return
      // the first digit picks a question, the next one its answer
      const side: Side = picked?.side === 0 ? 1 : 0
      const card = board[side][i]
      if (card) choose(side, card.id)
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('keydown', onKey)
    }
  })

  const playing = scene.status === 'intro' || scene.status === 'ready'
  const seconds = Math.ceil((left * PAIRS.boardMs) / 1000)
  const b = battle.current

  return (
    <div className="absolute inset-0">
      <div ref={scene.host} className="absolute inset-0" />

      {playing && (
        <div className="absolute inset-x-0 top-0 p-2.5 sm:p-4 bg-gradient-to-b from-black/65 to-transparent">
          <div className="mx-auto max-w-5xl flex items-start gap-2 sm:gap-4">
            <Health who={hero} hp={hp.player} max={PLAYER_HP} />
            <div className="w-14 sm:w-20 shrink-0 text-center">
              <p className={`arena-title text-[30px] sm:text-[42px] tabular-nums drop-shadow ${running && seconds <= 5 ? 'text-rose-400' : ''}`}>{running ? seconds : '∞'}</p>
              <p className="mb-1 whitespace-nowrap text-[11.5px] font-bold tabular-nums text-amber-200 drop-shadow">Cặp {b.correct}/{rounds}</p>
              <button type="button" aria-label="Tạm dừng" onClick={() => setPaused(true)} disabled={!running} className="mx-auto w-8 h-8 rounded-lg bg-black/45 flex items-center justify-center disabled:opacity-30"><Pause size={14} /></button>
            </div>
            <Health who={foe} hp={hp.foe} max={foeMax} right />
          </div>
          {combo >= 2 && <p className="arena-title mx-auto max-w-5xl mt-1 text-amber-300 text-[20px] drop-shadow">{combo} COMBO</p>}
        </div>
      )}

      <Callouts effects={scene.effects} />

      {board && running && !paused && !scene.cinematic && (
        <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-4">
          <div className="arena-panel mx-auto max-w-3xl rounded-2xl border border-white/15 bg-slate-950/80 backdrop-blur-md p-2.5 sm:p-4 shadow-2xl">
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden" aria-hidden>
              <div className={`h-full rounded-full ${left < 0.3 ? 'bg-rose-500' : 'bg-gradient-to-r from-amber-300 to-orange-500'}`} style={{ width: `${left * 100}%` }} />
            </div>
            <p className="mt-2 text-[11px] font-bold uppercase tracking-widest text-amber-300">Nối cặp · chọn câu hỏi rồi chọn đáp án</p>
            <div className="mt-2 grid grid-cols-[1.35fr_1fr] gap-1.5 sm:gap-2">
              {([0, 1] as const).map((side) => (
                <div key={side} className="flex flex-col gap-1.5" role="group" aria-label={side === 0 ? 'Câu hỏi' : 'Đáp án'}>
                  {board[side].map((pair, i) => {
                    const gone = matched.has(pair.id)
                    const on = picked?.side === side && picked.id === pair.id
                    const bad = wrong?.[side] === pair.id
                    return (
                      <button key={pair.id} type="button" data-done={gone || undefined} disabled={gone} aria-pressed={on} onClick={() => choose(side, pair.id)} className={`arena-card flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-xl border px-2 py-1 flex-1 text-left text-[12.5px] sm:text-[14.5px] font-medium leading-tight ${bad ? 'border-rose-300 bg-rose-600' : on ? 'border-amber-300 bg-amber-300/25' : 'border-white/15 bg-white/[0.07] hover:border-amber-300'}`}>
                        <kbd className="hidden sm:flex shrink-0 w-5 h-5 rounded bg-black/40 text-[11px] font-bold items-center justify-center">{i + 1}</kbd>
                        <span className="min-w-0 break-words">{side === 0 ? pair.question : pair.answer}</span>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {scene.status === 'loading' && <Loading left={hero} right={foe} caption={`Nối cặp · ${STAGE_NAMES[seed % STAGE_NAMES.length]}`} loaded={scene.loaded} onExit={onExit} />}
      {scene.status === 'error' && <Failed onRetry={onRetry} onExit={onExit} />}
      {paused && <Paused onResume={() => setPaused(false)} onExit={onExit} />}
      {over && (
        <Result
          title={over.won ? 'CHIẾN THẮNG' : 'THẤT BẠI'}
          tone={over.won ? 'win' : 'lose'}
          note={over.won ? `${over.isNew ? 'Kỷ lục mới' : 'Thời gian'}: ${over.seconds} giây` : undefined}
          stats={[['Cặp đúng', `${b.correct}/${b.total}`], ['Chuỗi dài nhất', String(b.best)]]}
          misses={misses}
          actions={[
            { label: 'Chơi lại', icon: <RotateCcw size={15} />, onClick: onRetry, primary: true },
            { label: 'Về sảnh', icon: <Layers size={15} />, onClick: onExit },
          ]}
        />
      )}
    </div>
  )
}
