import { useEffect, useState } from 'react'
import { useStore } from './store'
import { tower, type TowerFloor } from './game/logic/roster'
import { KI_START, PLAYER_HP } from './game/logic/battle'
import { isMuted, setMuted, sfx, unlockSfx } from './game/engine/sfx'
import { openStage, type ArenaProgress } from './game/progress'
import { createRetries, type Retries } from './game/retry'
import type { Stage } from './game/questions/bank'
import { Menu } from './ui/Menu'
import { Match, type Setup } from './ui/Match'
import { Versus } from './ui/Versus'
import { Pairs } from './ui/Pairs'
import type { Miss } from './ui/Result'
import { loadBank } from './ui/useQuestions'

/** one game in progress; `id` changes with every fight so the screen starts clean */
type Game = { id: number; misses: Miss[]; retries: Retries } & (Setup | { mode: 'versus'; seed: number } | { mode: 'pairs'; seed: number })

/** which floor or stage was asked for, in the modes that have them */
interface Pick { floor?: TowerFloor; stage?: number }

const saved = () => useStore.getState().arena

export function App() {
  const progress = useStore((s) => s.arena)
  const setArena = useStore((s) => s.setArena)
  const [bank, setBank] = useState<{ level: number; stages?: Stage[]; failed?: boolean }>({ level: 0 })
  const [attempt, setAttempt] = useState(0)
  const [game, setGame] = useState<Game | null>(null)
  const [muted, setMutedState] = useState(isMuted)

  useEffect(() => {
    const syncMute = () => setMutedState(isMuted())
    const unlock = () => { if (!isMuted()) unlockSfx() }
    window.addEventListener('arena:mute', syncMute)
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('touchend', unlock, true)
    window.addEventListener('keydown', unlock, true)
    return () => {
      window.removeEventListener('arena:mute', syncMute)
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('touchend', unlock, true)
      window.removeEventListener('keydown', unlock, true)
    }
  }, [])

  const level = progress.level
  useEffect(() => {
    let left = false
    setBank({ level })
    loadBank(level).then(({ stages }) => { if (!left) setBank({ level, stages }) }, () => { if (!left) setBank({ level, failed: true }) })
    return () => { left = true }
  }, [level, attempt])
  const stages = bank.level === level ? bank.stages : undefined

  const change = (patch: Partial<ArenaProgress>) => setArena({ ...saved(), ...patch })

  const start = (pick: Pick = {}) => {
    if (!stages) return
    if (!isMuted()) {
      unlockSfx()
      sfx.skill()
    }
    const p = saved()
    const id = Date.now()
    const base = { id, misses: [] as Miss[], retries: createRetries() }
    const seed = id % 1_000_003
    switch (p.mode) {
      case 'tower':
        if (pick.floor) setGame({ ...base, mode: 'tower', floor: pick.floor })
        return
      case 'journey': {
        const stage = pick.stage ?? Math.min(openStage(p, p.level), stages.length - 1)
        return setGame({ ...base, mode: 'journey', stage, name: stages[stage].name })
      }
      case 'survival': {
        const carry = { wave: 1, hp: PLAYER_HP, ki: KI_START, correct: 0, total: 0, bestCombo: 0 }
        return setGame({ ...base, mode: 'survival', carry, seed, record: p.survivalBest[p.level] ?? 0 })
      }
      case 'blitz':
        return setGame({ ...base, mode: 'blitz', seed, record: p.blitzBest[p.level] ?? 0 })
      case 'truefalse':
        return setGame({ ...base, mode: 'truefalse', seed, record: p.tfBest[p.level] ?? 0 })
      default:
        return setGame({ ...base, mode: p.mode, seed })
    }
  }

  const exit = () => setGame(null)
  const retry = () => start(game?.mode === 'tower' ? { floor: game.floor } : game?.mode === 'journey' ? { stage: game.stage } : {})
  /** what comes after a win: the floor above, or the next stage */
  const next: Pick | undefined =
    game?.mode === 'tower' && game.floor.rank < 5 ? { floor: tower(progress.hero, progress.draw)[game.floor.rank] }
    : game?.mode === 'journey' && game.stage + 1 < (stages?.length ?? 0) ? { stage: game.stage + 1 }
    : undefined

  return (
    <div className="absolute inset-0">
      {!game ? (
        <Menu
          progress={progress}
          onChange={change}
          onStart={start}
          stages={stages}
          failed={bank.failed}
          onReload={() => setAttempt((n) => n + 1)}
          muted={muted}
          onMute={() => {
            const next = !muted
            setMuted(next)
            setMutedState(next)
            if (!next) {
              unlockSfx()
              sfx.correct()
            }
          }}
        />
      ) : game.mode === 'pairs' ? (
        <Pairs key={game.id} heroId={progress.hero} seed={game.seed} level={level} rounds={progress.rounds} misses={game.misses} onExit={exit} onRetry={retry} />
      ) : game.mode === 'versus' ? (
        <Versus key={game.id} heroId={progress.hero} rivalId={progress.rival} seed={game.seed} level={level} rounds={progress.rounds} misses={game.misses} retries={game.retries} onExit={exit} onRetry={retry} />
      ) : (
        <Match
          key={game.id}
          setup={game}
          heroId={progress.hero}
          level={level}
         
          rounds={progress.rounds}
          misses={game.misses}
          retries={game.retries}
          onExit={exit}
          onRetry={retry}
          onNext={next ? () => start(next) : undefined}
          onWave={(carry) => setGame((g) => (g?.mode === 'survival' ? { ...g, id: Date.now(), carry } : g))}
        />
      )}
    </div>
  )
}
