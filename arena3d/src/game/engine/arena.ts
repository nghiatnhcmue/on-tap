import { asset } from '../../host'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import type { Fighter } from '../logic/roster'
import type { Strike } from '../logic/battle'
import { readMotions } from './rig'
import { Figure } from './figure'
import { DESIGNS } from './designs'
import { disposeShared } from './sculpt'
import { loadAvatar } from './avatar'
import { readSource } from './retarget'
import type { Body } from './body'
import { buildStage, type Stage } from './stages'
import { Vfx } from './vfx'
import { sfx } from './sfx'
import { Actor } from './actor'
import { type Duel, type Reaction, type Shot } from './moves'
import { MOVES } from './combos'

export interface ArenaOptions {
  /** the canvas is created inside this element and removed again on dispose */
  host: HTMLElement
  hero: Fighter
  foe: Fighter
  stage: number
  reducedMotion: boolean
  /** full screen colour flash, drawn by the HUD */
  onFlash: (color: string) => void
  onProgress?: (ratio: number) => void
  /** how fast the fight plays; 1 is normal */
  pace?: number
  /** how big the opponent is; above 1 for a boss */
  foeSize?: number
}

export interface StrikeEvents {
  /** the blow that is about to be played */
  onMove?: (name: string) => void
  /** the health bar should drop now */
  onImpact?: () => void
  /** running count of hits inside one move */
  onHit?: (count: number) => void
  /** a blow big enough for speed lines across the screen */
  onHeavy?: () => void
}

/** lasting effects of skills that are waiting to be used up */
export interface Buffs {
  guard: boolean
  rage: boolean
}

interface Job {
  t: number
  duration: number
  step: (k: number) => void
  done: () => void
}

export class Arena {
  private renderer: THREE.WebGLRenderer
  private composer?: EffectComposer
  private bloom?: UnrealBloomPass
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200)
  private stage: Stage
  private vfx = new Vfx()
  private clock = new THREE.Timer()
  private jobs: Job[] = []
  private actors!: { player: Actor; foe: Actor }
  private time = 0
  private freeze = 0
  private timeScale = 1
  private shake = 0
  private camPos = new THREE.Vector3(0, 1.3, 5.6)
  private camLook = new THREE.Vector3(0, 0.45, 0)
  private focus: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null
  private wide = { z: 5.6, lookY: 0.45 }
  private observer: ResizeObserver
  private disposed = false
  private canvas = document.createElement('canvas')
  private buffs: Buffs = { guard: false, rage: false }
  private buffTimer = 0
  private turns = { player: 0, foe: 0 }
  private punch = 0
  private lastWord = 0

  private constructor(private opts: ArenaOptions) {
    this.canvas.style.cssText = 'display:block;width:100%;height:100%'
    opts.host.appendChild(this.canvas)
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
    this.stage = buildStage(opts.stage)
    this.scene.add(this.stage.group, this.vfx.group)
    this.scene.fog = this.stage.fog
    const sun = new THREE.DirectionalLight(this.stage.sun, 1.7)
    sun.position.set(1.5, 3, 4)
    const rimLight = new THREE.DirectionalLight(this.stage.sun, 0.55)
    rimLight.position.set(-3, 2, -3)
    this.scene.add(sun, rimLight, new THREE.AmbientLight(this.stage.ambient, 1))

    if (window.innerWidth >= 900) {
      this.composer = new EffectComposer(this.renderer)
      this.composer.addPass(new RenderPass(this.scene, this.camera))
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 1.05)
      this.composer.addPass(this.bloom)
      this.composer.addPass(new OutputPass())
    }
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(opts.host)
    this.resize()
  }

  static async create(opts: ArenaOptions): Promise<Arena> {
    const arena = new Arena(opts)
    try {
      await arena.load()
    } catch (e) {
      arena.dispose()
      throw e
    }
    return arena
  }

  private async load() {
    const progress = [0, 0, 0]
    const report = (part: number, ratio: number) => {
      progress[part] = ratio
      this.opts.onProgress?.(progress[0] * 0.3 + progress[1] * 0.35 + progress[2] * 0.35)
    }
    const gltf = await new GLTFLoader().loadAsync(asset('fight.glb'), (e) => report(0, e.total ? e.loaded / e.total : 0))
    if (this.disposed) return
    const motions = readMotions(gltf)
    const fighters = [this.opts.hero, this.opts.foe]
    const source = fighters.some((f) => f.model) ? readSource(gltf, motions.raw) : undefined
    const bodies = await Promise.all(
      fighters.map(async (f, i): Promise<Body> => {
        if (f.model && source) return loadAvatar(f.model, source, (ratio) => report(i + 1, ratio))
        const figure = new Figure(motions, DESIGNS[f.id] ?? DESIGNS.kai)
        report(i + 1, 1)
        return figure
      }),
    )
    // the page may have been left while the models were still coming down
    if (this.disposed) {
      for (const body of bodies) body.dispose()
      return
    }
    const make = (body: Body, fighter: Fighter, side: -1 | 1) => {
      const actor = new Actor(body, fighter, side, side === 1 ? this.opts.foeSize : 1)
      this.scene.add(actor.root)
      if (body.loose) this.scene.add(body.loose)
      return actor
    }
    this.actors = { player: make(bodies[0], this.opts.hero, -1), foe: make(bodies[1], this.opts.foe, 1) }
    this.opts.onProgress?.(1)
    this.clock.reset()
    this.renderer.setAnimationLoop((now) => this.frame(now))
  }

  private resize() {
    const host = this.opts.host
    const w = Math.max(1, host.clientWidth)
    const h = Math.max(1, host.clientHeight)
    this.renderer.setSize(w, h, false)
    this.composer?.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    // keep both fighters in frame on narrow screens, and above the question panel
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    // a boss needs a step back and a higher eye line
    const extra = (this.opts.foeSize ?? 1) - 1
    const z = Math.max(5.6, 1.85 / (half * this.camera.aspect)) * (1 + extra * 0.7)
    this.wide = { z, lookY: (this.camera.aspect < 0.9 ? -0.15 * (z / 5.6) : 0.42) + extra * 0.3 }
  }

  private frame(now: number) {
    this.clock.update(now)
    const real = Math.min(0.05, this.clock.getDelta())
    const pace = this.opts.pace ?? 1
    let dt = real * this.timeScale * pace
    if (this.freeze > 0) {
      this.freeze -= real * pace
      dt = 0
    }
    this.time += dt

    for (let i = this.jobs.length - 1; i >= 0; i--) {
      const job = this.jobs[i]
      job.t += dt
      const k = Math.min(1, job.t / job.duration)
      job.step(k)
      if (k >= 1) {
        this.jobs.splice(i, 1)
        job.done()
      }
    }
    this.actors.player.update(dt)
    this.actors.foe.update(dt)
    this.showBuffs(dt)
    this.stage.update(this.time, dt)
    this.vfx.update(dt)

    const sway = this.opts.reducedMotion ? 0 : Math.sin(this.time * 0.35) * 0.09
    const pos = this.focus?.pos ?? new THREE.Vector3(sway, 1.3, this.wide.z)
    const look = this.focus?.look ?? new THREE.Vector3(0, this.wide.lookY, 0)
    const ease = 1 - Math.exp(-real * 7)
    this.camPos.lerp(pos, ease)
    this.camLook.lerp(look, ease)
    this.camera.position.copy(this.camPos)
    if (this.shake > 0.001 && !this.opts.reducedMotion) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake
      this.camera.position.y += (Math.random() - 0.5) * this.shake
    }
    this.shake *= Math.exp(-real * 9)
    // a quick push in of the lens on heavy blows
    this.camera.fov = 34 - (this.opts.reducedMotion ? 0 : this.punch * 3.5)
    this.camera.updateProjectionMatrix()
    this.punch *= Math.exp(-real * 10)
    this.camera.lookAt(this.camLook)
    if (this.composer) this.composer.render(real)
    else this.renderer.render(this.scene, this.camera)
  }

  private run(duration: number, step: (k: number) => void = () => {}) {
    return new Promise<void>((done) => {
      if (this.disposed) done()
      else this.jobs.push({ t: 0, duration: Math.max(0.001, duration), step, done })
    })
  }

  private move(actor: Actor, x: number, duration: number, hop = 0, y = 0) {
    const from = actor.root.position.x
    const fromY = actor.root.position.y
    return this.run(duration, (k) => {
      const e = 1 - (1 - k) ** 2
      actor.root.position.x = from + (x - from) * e
      actor.root.position.y = fromY + (y - fromY) * e + Math.sin(k * Math.PI) * hop
    })
  }

  private shot(shot: Shot, on?: Actor) {
    const actor = on ?? this.actors.player
    const x = actor.root.position.x
    const tall = actor.body.scale * actor.size
    const { z, lookY } = this.wide
    const shots: Record<Shot, { pos: THREE.Vector3; look: THREE.Vector3 } | null> = {
      fight: null,
      // far enough for the hair and hats to stay in frame
      close: { pos: new THREE.Vector3(x + actor.facing * 1.2, 1.4 * tall, 2.75 * actor.size), look: new THREE.Vector3(x, 1.2 * tall, 0) },
      low: { pos: new THREE.Vector3(x + actor.facing * 1.6, 0.45, 2.9), look: new THREE.Vector3(x * 0.6, 1.35, 0) },
      // pulled back and raised, for anything that leaves the ground
      air: { pos: new THREE.Vector3(0, 1.7, z * 1.18), look: new THREE.Vector3(0, lookY + 0.62, 0) },
      // closer to the winner, with the fallen opponent still in frame
      victory: { pos: new THREE.Vector3(x * 0.1, 1.3, z * 1.02), look: new THREE.Vector3(x * 0.04, lookY + 0.08, 0) },
    }
    this.focus = shots[shot]
  }

  private showBuffs(dt: number) {
    if (!this.buffs.guard && !this.buffs.rage) return
    this.buffTimer -= dt
    if (this.buffTimer > 0) return
    this.buffTimer = 1.1
    const hero = this.actors.player
    if (this.buffs.guard) this.vfx.shield(hero.root, '#7dd3fc', 1.2)
    if (this.buffs.rage) this.vfx.aura(hero.root, '#ef4444', 1.3, 1.05)
  }

  /** keeps the look of pending skills on the hero */
  setBuffs(buffs: Buffs) {
    const added = (buffs.guard && !this.buffs.guard) || (buffs.rage && !this.buffs.rage)
    this.buffs = buffs
    if (added) this.buffTimer = 0
  }

  /** the opponent flares up: a new phase of a boss fight */
  enrage(color: string) {
    if (this.disposed || !this.actors) return
    const foe = this.actors.foe
    sfx.skill()
    this.shake = Math.max(this.shake, 0.16)
    this.vfx.ring(new THREE.Vector3(foe.root.position.x, 0.03, 0), color, 3, true, 0.8)
    this.vfx.aura(foe.root, color, 1.6, 1.3)
  }

  /** the instant picture of a skill being cast */
  cast(color: string) {
    if (this.disposed || !this.actors) return
    const hero = this.actors.player
    sfx.skill()
    this.vfx.ring(new THREE.Vector3(hero.root.position.x, 0.03, 0), color, 1.6, true, 0.55)
    this.vfx.aura(hero.root, color, 0.8, 0.95)
  }

  async intro() {
    const { player, foe } = this.actors
    player.root.position.x = player.home - 1.4
    foe.root.position.x = foe.home + 1.4
    this.camPos.set(0, 2.6, this.wide.z + 3)
    player.play('Jog_Fwd_Loop', { speed: 1.2 })
    foe.play('Jog_Fwd_Loop', { speed: 1.2 })
    await Promise.all([this.move(player, player.home, 0.7), this.move(foe, foe.home, 0.7)])
    player.idle()
    foe.idle()
    this.vfx.aura(player.root, player.fighter.color, 0.9)
    this.vfx.aura(foe.root, foe.fighter.color, 0.9)
    sfx.bell()
    await this.run(0.5)
  }

  /** plays one blow from start to finish, both fighters ending back on their marks (unless it was the last) */
  async strike(strike: Strike, events: StrikeEvents = {}) {
    if (this.disposed) return
    const by = strike.by
    const a = by === 'player' ? this.actors.player : this.actors.foe
    const d = by === 'player' ? this.actors.foe : this.actors.player
    let landed = false
    let hits = 0
    const land = () => {
      if (landed) return
      landed = true
      events.onImpact?.()
    }
    const hit = (reaction: Reaction, strength: number) => {
      const at = d.chest()
      at.x += a.facing * -0.18
      at.y += reaction === 'Hit_Head' ? 0.3 : 0
      events.onHit?.(++hits)
      // the finishers choose their own moment for the health bar
      if (strike.type !== 'finisher') land()
      if (strike.blocked) {
        this.vfx.shield(d.root, '#7dd3fc', 0.6)
        this.vfx.impact(at, '#7dd3fc', 0.8)
        d.play('Sword_Block', { once: true, fade: 0.05, speed: 1.6 })
        this.shake = 0.05
        sfx.block()
        return
      }
      this.vfx.impact(at, a.color, strength)
      this.vfx.burst(at, a.color, 0.55 + Math.min(strength, 2) * 0.45)
      // one word at a time, or a flurry turns into soup
      if (this.time - this.lastWord > 0.32) {
        this.lastWord = this.time
        const words = strength > 1.2 ? ['RẦM!', 'ĐÙNG!', 'BÙM!'] : ['BỐP!', 'BỤP!', 'CHÁT!']
        this.vfx.word(at.clone().add(new THREE.Vector3(a.facing * 0.35, 0.42, 0.2)), words[Math.floor(Math.random() * words.length)], a.color)
      }
      this.punch = Math.max(this.punch, Math.min(1, strength * 0.5))
      if (strength > 1.2) {
        events.onHeavy?.()
        const x = d.root.position.x
        this.vfx.dust(x, 9, 0.8)
        this.vfx.debris(x, 10)
        if (d.root.position.y < 0.3) this.vfx.crack(x, 1.1 + strength * 0.6)
      }
      d.flashHurt()
      d.express('sad')
      d.play(reaction, { once: true, fade: 0.05 })
      this.freeze = Math.min(0.09, 0.04 + strength * 0.03)
      this.shake = Math.max(this.shake, 0.06 * strength)
      if (strength > 1.2) sfx.heavy()
      else sfx.hit()
    }
    const duel: Duel = {
      a,
      d,
      vfx: this.vfx,
      wait: (seconds) => this.run(seconds),
      move: (actor, x, seconds, hop, y) => this.move(actor, x, seconds, hop, y),
      hit,
      land,
      shake: (amount) => { this.shake = Math.max(this.shake, amount) },
      flash: (color) => this.opts.onFlash(color),
      camera: (shot, on) => this.shot(shot, on),
      spin: (actor, seconds) => {
        const home = actor.root.rotation.y
        return this.run(seconds, (k) => { actor.root.rotation.y = home + actor.facing * Math.PI * 2 * k }).then(() => { actor.root.rotation.y = home })
      },
      crash: (x, size) => {
        this.vfx.crack(x, size)
        this.vfx.dust(x, 12, 1)
        this.vfx.debris(x, 14)
        this.shake = Math.max(this.shake, 0.14)
        this.punch = 1
        events.onHeavy?.()
      },
      slow: (scale) => { this.timeScale = scale },
    }
    const set = MOVES[a.fighter.id] ?? MOVES.kai
    if (strike.type === 'special') await set.special(duel)
    else if (strike.type === 'finisher') await set.finisher(duel)
    else {
      // taking turns, so the same blow never comes twice in a row
      const list = set[strike.type]
      const move = list[this.turns[by]++ % list.length]
      events.onMove?.(move.name)
      await move.run(duel)
      this.focus = null
    }
    land()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.renderer.setAnimationLoop(null)
    this.observer.disconnect()
    for (const job of this.jobs.splice(0)) job.done()
    this.vfx.dispose()
    for (const actor of Object.values(this.actors ?? {})) {
      this.scene.remove(actor.root)
      if (actor.body.loose) this.scene.remove(actor.body.loose)
      actor.body.dispose()
    }
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      mesh.geometry?.dispose()
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
      for (const m of materials) {
        (m as THREE.MeshBasicMaterial).map?.dispose()
        m.dispose()
      }
    })
    disposeShared()
    this.bloom?.dispose()
    this.composer?.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.canvas.remove()
  }
}
