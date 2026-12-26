import { useCallback, useEffect, useRef, useState } from 'react'
import { Layers, Pause, RotateCcw } from 'lucide-react'
import { sfx } from '../game/engine/sfx'
import { STAGE_NAMES } from '../game/engine/stages'
import { PLAYER_HP, timeLimitMs } from '../game/logic/battle'
import { decide, duelAnswer, duelHp, newDuel, newRound, randomFoe, type DuelState, type Side } from '../game/logic/modes'
import { fighter } from '../game/logic/roster'
import type { Level, Question } from '../game/types'
import type { Retries } from '../game/retry'
import { Callouts, Failed, Health, Loading, Paused, QuestionCard, optionLook } from './parts'
import { Result, type Miss } from './Result'
import { useQuestions, useTicker } from './useQuestions'
import { useScene, wait } from './useScene'

type Phase = 'waiting' | 'ask' | 'act' | 'over'

interface Props {
  heroId: string
  rivalId: string
  seed: number
  level: Level
  rounds: number
  misses: Miss[]
  retries: Retries
  onExit: () => void
  onRetry: () => void
}

/** a little more time than in a fight against the machine: two people have to read the same screen */
const PACE = { hp: PLAYER_HP, attack: 0, timeFactor: 1.2 }
const TAG = ['P1', 'P2'] as const
const NAME = ['NGƯỜI CHƠI 1', 'NGƯỜI CHƠI 2'] as const
/** by physical key, so an input method cannot interfere: player 1 on the left of the number row, player 2 on the right */
const KEYS: [string[], string[]] = [['1', '2', '3', '4'], ['7', '8', '9', '0']]
const BUZZ = ['bg-sky-400 text-slate-950', 'bg-rose-400 text-slate-950'] as const

export function Versus({ heroId, rivalId, seed, level, rounds, misses, retries, onExit, onRetry }: Props) {
  const first = fighter(heroId)
  const second = rivalId === first.id ? randomFoe(first.id, seed) : fighter(rivalId)
  const duel = useRef<DuelState>(newDuel(rounds))
  const elapsed = useRef(0)
  const locked = useRef(true)
  const missed = useRef(false)

  const [phase, setPhase] = useState<Phase>('waiting')
  const [view, setView] = useState<DuelState>(() => newDuel(rounds))
  const [hp, setHp] = useState<[number, number]>([duelHp(rounds), duelHp(rounds)])
  const [question, setQuestion] = useState<Question | null>(null)
  const [left, setLeft] = useState(1)
  const [paused, setPaused] = useState(false)

  const questions = useQuestions(level, 'mixed')
  const limit = question ? timeLimitMs(question, PACE) : 1

  const ask = useCallback(() => {
    // two people share the screen, so a question nobody got right comes back as it was, within the same rounds
    const q = retries.next(true, true) ?? questions.draw()
    duel.current = newRound(duel.current)
    setView(duel.current)
    elapsed.current = 0
    locked.current = false
    missed.current = false
    setQuestion(q)
    setLeft(1)
    setPhase('ask')
  }, [questions.draw, retries])

  const scene = useScene({ hero: first, foe: second, stage: seed % STAGE_NAMES.length, title: 'ĐẤU ĐÔI', prepare: questions.prepare, onStart: ask })
  const { alive, perform, shout, popup, setCinematic, clearHits } = scene

  /** note a question nobody should forget: someone got it wrong or ran out of time */
  const remember = useCallback((q: Question, chosen: number | null) => {
    if (missed.current || q.again) return
    missed.current = true
    misses.push({ q, chosen })
  }, [misses])

  const showHp = (s: DuelState) => setHp([s.sides[0].hp, s.sides[1].hp])

  /** the question is over: somebody has won, or on to the next one */
  const settle = useCallback(async () => {
    const { state, coup } = decide(duel.current)
    duel.current = state
    setView(state)
    if (coup) {
      shout('HẾT CÂU!', '#fde047')
      await wait(900)
      if (!alive.current) return
      await perform(coup, { actor: coup.by === 'player' ? first : second, impact: 'K.O.', onImpact: () => showHp(state) })
      if (!alive.current) return
    }
    if (state.winner === null) {
      setCinematic(false)
      clearHits()
      return ask()
    }
    shout('K.O.', '#fde047')
    await wait(1200)
    if (alive.current) setPhase('over')
  }, [alive, ask, clearHits, first, perform, second, setCinematic, shout])

  const timeout = useCallback(async () => {
    if (!question || locked.current) return
    locked.current = true
    remember(question, null)
    retries.miss(question)
    setPhase('act')
    shout('HẾT GIỜ!', '#fca5a5')
    await wait(1800)
    if (alive.current) await settle()
  }, [alive, question, remember, retries, settle, shout])

  const buzz = useCallback(async (side: Side, index: number) => {
    if (!question || locked.current || duel.current.winner !== null || duel.current.locked[side]) return
    const correct = index === question.answer
    const turn = duelAnswer(duel.current, side, correct, 1 - elapsed.current / limit)
    duel.current = turn.state
    setView(turn.state)
    if (correct) sfx.correct()
    else {
      sfx.wrong()
      remember(question, index)
    }
    if (!turn.over) {
      // the other player may still answer
      showHp(turn.state)
      popup(`-${turn.penalty}`, side === 1)
      return
    }
    locked.current = true
    setPhase('act')
    if (!correct) retries.miss(question)
    if (turn.strike) {
      await wait(350)
      if (!alive.current) return
      const actor = turn.strike.by === 'player' ? first : second
      // a knock-out by one's own wrong answer: the health is already gone
      if (!correct) showHp(turn.state)
      await perform(turn.strike, { actor, impact: `-${turn.strike.damage}`, onImpact: () => showHp(turn.state) })
    } else {
      showHp(turn.state)
      await wait(1800)
    }
    if (alive.current) await settle()
  }, [alive, first, limit, perform, popup, question, remember, retries, second, settle])

  useTicker(phase === 'ask' && !paused, (ms) => {
    if (locked.current) return
    const before = Math.ceil((limit - elapsed.current) / 1000)
    elapsed.current += ms
    const remaining = Math.max(0, limit - elapsed.current)
    setLeft(remaining / limit)
    const s = Math.ceil(remaining / 1000)
    if (s < before && s <= 3 && s > 0) sfx.tick()
    if (remaining <= 0) void timeout()
  })

  const open = phase === 'ask' && !paused
  const pause = useCallback(() => setPaused(true), [])
  const resume = () => setPaused(false)

  useEffect(() => {
    const running = phase === 'ask'
    const onHide = () => { if (running && document.hidden) pause() }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && running) pause()
      if (phase !== 'ask' || paused || e.repeat) return
      const digit = e.code.match(/^(?:Digit|Numpad)(\d)$/)?.[1]
      if (!digit) return
      for (const side of [0, 1] as const) {
        const i = KEYS[side].indexOf(digit)
        if (i >= 0) void buzz(side, i)
      }
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('keydown', onKey)
    }
  }, [phase, paused, buzz, pause])

  const seconds = Math.ceil((left * limit) / 1000)
  const revealed = phase === 'act'
  const showPanel = question && !scene.cinematic && !paused && (phase === 'ask' || phase === 'act')
  const playing = scene.status === 'intro' || scene.status === 'ready'
  const winner = view.winner ?? 0

  return (
    <div className="absolute inset-0">
      <div ref={scene.host} className="absolute inset-0" />

      {playing && (
        <div className="absolute inset-x-0 top-0 p-2.5 sm:p-4 bg-gradient-to-b from-black/65 to-transparent">
          <div className="mx-auto max-w-5xl flex items-start gap-2 sm:gap-4">
            <Health who={first} tag="P1" hp={hp[0]} max={duelHp(rounds)} note={`Đúng ${view.sides[0].correct}/${view.sides[0].total}`} />
            <div className="w-14 sm:w-20 shrink-0 text-center">
              <p className={`arena-title text-[30px] sm:text-[42px] tabular-nums drop-shadow ${seconds <= 3 && phase === 'ask' ? 'text-rose-400' : ''}`}>{phase === 'ask' ? seconds : '∞'}</p>
              <p className="mb-1 whitespace-nowrap text-[11.5px] font-bold tabular-nums text-amber-200 drop-shadow">{view.round > rounds ? 'Câu phụ' : `Câu ${Math.max(1, view.round)}/${rounds}`}</p>
              <button type="button" aria-label="Tạm dừng" onClick={pause} disabled={!open} className="mx-auto w-8 h-8 rounded-lg bg-black/45 flex items-center justify-center disabled:opacity-30"><Pause size={14} /></button>
            </div>
            <Health who={second} tag="P2" hp={hp[1]} max={duelHp(rounds)} right note={`Đúng ${view.sides[1].correct}/${view.sides[1].total}`} />
          </div>
        </div>
      )}

      <Callouts effects={scene.effects} />

      {showPanel && (
        <QuestionCard question={question} left={left}>
          {([0, 1] as const).some((side) => view.locked[side]) && !revealed && (
            <p className="mt-1 text-[12px] font-semibold text-amber-300" role="status">{([0, 1] as const).filter((s) => view.locked[s]).map((s) => TAG[s]).join(', ')} trả lời sai, hết lượt ở câu này.</p>
          )}
          <div className="mt-2.5 grid sm:grid-cols-2 gap-1.5 sm:gap-2">
            {question.options.map((option, i) => (
              <div key={i} className={`flex items-center gap-2 min-h-11 rounded-xl border px-1.5 py-1 text-[13.5px] sm:text-[15px] font-medium ${optionLook(question, i, revealed, null)}`}>
                {([0, 1] as const).map((side) => (
                  <button key={side} type="button" onClick={() => void buzz(side, i)} disabled={phase !== 'ask' || view.locked[side]} aria-label={`${NAME[side]} chọn: ${option}`} className={`${side === 1 ? 'order-3' : ''} flex shrink-0 h-10 w-11 flex-col items-center justify-center rounded-lg leading-none disabled:opacity-25 ${BUZZ[side]}`}>
                    <span className="text-[9px] font-bold opacity-75">{TAG[side]}</span>
                    <span className="mt-0.5 text-[16px] font-extrabold">{KEYS[side][i]}</span>
                  </button>
                ))}
                <span className="order-2 flex-1 min-w-0 text-center break-words">{option}</span>
              </div>
            ))}
          </div>
          {revealed && question.explain && <p className="mt-2 text-[12.5px] text-slate-300">{question.explain}</p>}
        </QuestionCard>
      )}

      {scene.status === 'loading' && <Loading left={first} right={second} caption={`Đấu đôi · ${STAGE_NAMES[seed % STAGE_NAMES.length]} · P1 phím 1–4, P2 phím 7–0`} loaded={scene.loaded} onExit={onExit} />}
      {scene.status === 'error' && <Failed onRetry={onRetry} onExit={onExit} />}
      {paused && <Paused onResume={resume} onExit={onExit} />}
      {phase === 'over' && (
        <Result
          title={`${NAME[winner]} THẮNG`}
          tone="win"
          note={winner === 0 ? first.name : second.name}
          stats={[0, 1].map((s) => [`${TAG[s]} đúng`, `${view.sides[s].correct}/${view.sides[s].total}`] as [string, string])}
          misses={misses}
          filed={false}
          actions={[
            { label: 'Đấu lại', icon: <RotateCcw size={15} />, onClick: onRetry, primary: true },
            { label: 'Về sảnh', icon: <Layers size={15} />, onClick: onExit },
          ]}
        />
      )}
    </div>
  )
}
