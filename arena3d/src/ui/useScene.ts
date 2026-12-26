import { useCallback, useEffect, useRef, useState } from 'react'
import { Arena } from '../game/engine/arena'
import type { Strike } from '../game/logic/battle'
import type { Fighter } from '../game/logic/roster'

/** a short lived callout over one side of the arena */
export interface Call {
  id: number
  text: string
  right: boolean
}

export interface Effects {
  flash: { id: number; color: string } | null
  lines: number
  cutin: { id: number; who: Fighter; name: string; right: boolean } | null
  label: Call | null
  pop: Call | null
  hits: (Call & { count: number }) | null
  banner: { id: number; text: string; color: string } | null
}

const NONE: Effects = { flash: null, lines: 0, cutin: null, label: null, pop: null, hits: null, banner: null }
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

interface Options {
  hero: Fighter
  foe: Fighter
  stage: number
  pace?: number
  /** above 1 for a boss */
  foeSize?: number
  /** shown while the fighters run in */
  title: string
  /** loaded next to the 3D scene: the question deck */
  prepare: () => Promise<void>
  onStart: () => void
}

/** the 3D scene of one fight and everything that flashes over it. The component is remounted for every fight. */
export function useScene(options: Options) {
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<Arena | null>(null)
  const alive = useRef(true)
  const latest = useRef(options)
  const [status, setStatus] = useState<'loading' | 'intro' | 'ready' | 'error'>('loading')
  const [loaded, setLoaded] = useState(0)
  const [effects, setEffects] = useState<Effects>(NONE)
  const [cinematic, setCinematic] = useState(false)

  useEffect(() => {
    latest.current = options
  })

  const shout = useCallback((text: string, color: string) => setEffects((e) => ({ ...e, banner: { id: Math.random(), text, color } })), [])
  const popup = useCallback((text: string, right: boolean) => setEffects((e) => ({ ...e, pop: { id: Math.random(), text, right } })), [])
  const clearHits = useCallback(() => setEffects((e) => ({ ...e, hits: null })), [])

  useEffect(() => {
    alive.current = true
    let arena: Arena | null = null
    let cancelled = false
    const { hero, foe, stage, pace, foeSize, title, prepare } = latest.current
    const prepared = prepare()
    // reported below, once the scene has loaded
    prepared.catch(() => {})
    Arena.create({
      host: host.current!,
      hero,
      foe,
      stage,
      pace,
      foeSize,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      onFlash: (color) => setEffects((e) => ({ ...e, flash: { id: Math.random(), color } })),
      onProgress: (r) => setLoaded(r),
    })
      .then(async (a) => {
        if (cancelled) return a.dispose()
        arena = a
        engine.current = a
        await prepared
        if (cancelled) return
        setStatus('intro')
        shout(title, '#fde68a')
        await a.intro()
        if (cancelled) return
        shout('CHIẾN!', '#fb923c')
        await wait(650)
        if (cancelled) return
        setStatus('ready')
        latest.current.onStart()
      })
      .catch((e) => {
        console.error(e)
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
      alive.current = false
      arena?.dispose()
      engine.current = null
    }
  }, [shout])

  /** play one blow with its callouts; `onImpact` moves the health bar at the moment it lands */
  const perform = useCallback(async (strike: Strike, o: { actor: Fighter; impact: string; onImpact?: () => void }) => {
    const arena = engine.current
    if (!arena) return
    const right = strike.by === 'foe'
    // the big moves get the whole screen; the opponent's special leaves the explanation up
    if (strike.type === 'finisher' || (strike.type === 'special' && !right)) setCinematic(true)
    if (strike.type === 'special' || strike.type === 'finisher') {
      const name = strike.type === 'finisher' ? o.actor.finisher : o.actor.special
      setEffects((e) => ({ ...e, cutin: { id: Math.random(), who: o.actor, name, right } }))
    }
    await arena.strike(strike, {
      onMove: (name) => setEffects((e) => ({ ...e, label: { id: Math.random(), text: name, right } })),
      onImpact: () => {
        o.onImpact?.()
        popup(o.impact, !right)
      },
      onHit: (count) => { if (count > 1) setEffects((e) => ({ ...e, hits: { id: Math.random(), count, text: 'HITS', right } })) },
      onHeavy: () => setEffects((e) => ({ ...e, lines: Math.random() })),
    })
  }, [popup])

  return { host, engine, alive, status, loaded, effects, cinematic, setCinematic, shout, popup, clearHits, perform }
}
