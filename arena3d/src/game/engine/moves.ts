/** Choreography: what each fighter does for every kind of blow. Timings come from the motion capture clips. */
import * as THREE from 'three'
import type { Actor, Limb } from './actor'
import type { Vfx } from './vfx'
import { sfx } from './sfx'

export type Reaction = 'Hit_Chest' | 'Hit_Head' | 'Hit_Knockback'
export type Shot = 'fight' | 'close' | 'low' | 'air' | 'victory'

/** everything a move may do, provided by the arena */
export interface Duel {
  a: Actor
  d: Actor
  vfx: Vfx
  wait: (seconds: number) => Promise<void>
  /** glide to x (and height y), with an extra hop on the way */
  move: (actor: Actor, x: number, seconds: number, hop?: number, y?: number) => Promise<void>
  /** a blow from `a` lands on `d` */
  hit: (reaction: Reaction, strength: number) => void
  /** the health bar drops now; only the finishers have to say when */
  land: () => void
  shake: (amount: number) => void
  flash: (color: string) => void
  camera: (shot: Shot, on?: Actor) => void
  slow: (scale: number) => void
  /** one full turn on the spot */
  spin: (actor: Actor, seconds: number) => Promise<void>
  /** something heavy meets the floor at x */
  crash: (x: number, size: number) => void
}

export interface Move {
  name: string
  run: (m: Duel) => Promise<void>
}

export interface Moveset {
  light: Move[]
  heavy: Move[]
  special: Move['run']
  finisher: Move['run']
}

export const point = (x: number, y = 1.05) => new THREE.Vector3(x, y, 0)
export const floor = (actor: Actor) => point(actor.root.position.x, 0.03)
/** the x just in front of the defender */
export const front = (m: Duel, gap = 0.72) => m.d.root.position.x - m.a.facing * gap * Math.max(1, (m.a.size + m.d.size) / 2)
export const grip = (actor: Actor) => (position: THREE.Vector3, direction: THREE.Vector3) => actor.grip(position, direction)

/** waits for something that flies; never leaves the turn hanging if the arena is torn down mid flight */
export const fly = (m: Duel, launch: (arrived: () => void) => void, limit = 1.2) =>
  new Promise<void>((arrived) => {
    launch(arrived)
    void m.wait(limit).then(arrived)
  })

/** light trailing a fist or a foot while it swings */
export const trail = (m: Duel, limb: Limb, seconds: number) => m.vfx.trail((inner, outer) => m.a.limb(limb, inner, outer), m.a.color, seconds)

/** which part a clip strikes with */
const STRIKES: Record<string, Limb> = { Punch_Jab: 'offFist', Punch_Cross: 'fist', Melee_Hook: 'fist', Kick_Front: 'foot', Kick_High: 'foot', Kick_Axe: 'foot', Kick_Fly: 'foot' }

/** the arc a blade cuts through the air */
export const edge = (m: Duel, seconds: number) =>
  m.vfx.trail((inner, outer) => {
    const direction = new THREE.Vector3()
    m.a.grip(inner, direction)
    outer.copy(inner).addScaledVector(direction, 1)
    inner.addScaledVector(direction, 0.25)
  }, m.a.color, seconds)

export async function dash(m: Duel, gap = 0.72) {
  m.a.play('Jog_Fwd_Loop', { fade: 0.06, speed: 2 })
  sfx.whoosh()
  m.vfx.ring(floor(m.a), m.a.color, 0.8, true)
  m.vfx.dust(m.a.root.position.x, 6, 0.45)
  await m.move(m.a, front(m, gap), 0.2, 0.12)
  m.a.express('angry')
}

/** plays a clip and lands the blow `at` seconds into it */
export async function swing(m: Duel, clip: string, speed: number, at: number, reaction: Reaction, strength: number, fade = 0.06) {
  if (STRIKES[clip]) trail(m, STRIKES[clip], at / speed + 0.18)
  else if (clip.startsWith('Sword')) edge(m, at / speed + 0.2)
  m.a.play(clip, { once: true, fade, speed })
  await m.wait(at / speed)
  m.hit(reaction, strength)
}

/** both fighters go back to their marks */
export async function settle(m: Duel) {
  const away = Math.abs(m.a.root.position.x - m.a.home) > 0.05 || m.a.root.position.y > 0.05
  if (away) {
    m.a.play('Jog_Fwd_Loop', { fade: 0.1, speed: -1.5 })
    await m.move(m.a, m.a.home, 0.26, 0.25)
  }
  m.a.idle()
  if (m.d.downed) {
    // gets back up instead of snapping upright
    m.d.play('LayToIdle', { once: true, fade: 0.15, speed: 2.4 })
    await m.move(m.d, m.d.home, 0.55)
  } else if (Math.abs(m.d.root.position.x - m.d.home) > 0.05 || m.d.root.position.y > 0.05) await m.move(m.d, m.d.home, 0.2)
  await m.wait(0.14)
  m.d.idle()
}

/** gather energy, with the camera on the caster */
export async function charge(m: Duel, seconds = 0.6, scale = 1) {
  m.a.express('angry')
  m.a.play('Spell_Simple_Enter', { once: true, speed: 1.2 })
  m.vfx.aura(m.a.root, m.a.color, seconds + 0.6, scale)
  sfx.charge()
  m.camera('close', m.a)
  await m.wait(seconds)
  m.camera('fight')
}

// ---------------------------------------------------------------- light

export const jab: Move = {
  name: 'Trực Quyền',
  async run(m) {
    await dash(m)
    await swing(m, 'Punch_Jab', 1.5, 0.18, 'Hit_Chest', 1)
    await m.wait(0.3)
    await settle(m)
  },
}

export const oneTwo: Move = {
  name: 'Liên Hoàn Quyền',
  async run(m) {
    await dash(m)
    await swing(m, 'Punch_Jab', 1.6, 0.17, 'Hit_Chest', 0.7)
    await m.wait(0.08)
    await swing(m, 'Punch_Cross', 1.8, 0.2, 'Hit_Head', 0.95)
    await m.wait(0.3)
    await settle(m)
  },
}

export const slide: Move = {
  name: 'Tảo Địa Cước',
  async run(m) {
    m.a.express('angry')
    m.a.play('Slide_Start', { once: true, fade: 0.08, speed: 1.4 })
    sfx.whoosh()
    m.vfx.ring(floor(m.a), m.a.color, 1, true)
    await m.move(m.a, front(m, 0.58), 0.34)
    m.hit('Hit_Chest', 1.1)
    m.vfx.ring(floor(m.d), m.a.color, 1.4, true)
    await m.wait(0.28)
    await settle(m)
  },
}

export const twinSlash: Move = {
  name: 'Song Kiếm Trảm',
  async run(m) {
    m.vfx.blade(grip(m.a), m.a.color, 1.15)
    await dash(m, 0.95)
    sfx.slash()
    await swing(m, 'Sword_Regular_A', 1.1, 0.26, 'Hit_Chest', 0.7)
    await m.wait(0.06)
    sfx.slash()
    await swing(m, 'Sword_Regular_B', 1.1, 0.26, 'Hit_Head', 0.95)
    await m.wait(0.28)
    await settle(m)
  },
}

export const shieldRush: Move = {
  name: 'Hộ Thân Xung',
  async run(m) {
    m.a.express('angry')
    m.vfx.shield(m.a.root, m.a.color, 0.6)
    m.a.play('Shield_Dash', { once: true, fade: 0.06, speed: 1.4 })
    sfx.whoosh()
    await m.move(m.a, front(m, 0.62), 0.3, 0.1)
    m.hit('Hit_Knockback', 1.1)
    void m.move(m.d, m.d.home - m.d.facing * 0.3, 0.25)
    await m.wait(0.4)
    await settle(m)
  },
}

export const starToss: Move = {
  name: 'Phi Tinh',
  async run(m) {
    m.a.express('angry')
    m.a.play('OverhandThrow', { once: true, fade: 0.08, speed: 1.6 })
    await m.wait(0.4 / 1.6)
    sfx.whoosh()
    await fly(m, (arrived) => m.vfx.projectile(m.a.hand(), m.d.chest(), m.a.color, 0.22, arrived))
    m.hit('Hit_Head', 1)
    await m.wait(0.32)
    await settle(m)
  },
}

// ---------------------------------------------------------------- heavy

export const hook: Move = {
  name: 'Phá Sơn Quyền',
  async run(m) {
    await dash(m)
    await swing(m, 'Melee_Hook', 1.25, 0.27, 'Hit_Head', 1.45)
    m.vfx.sparks(m.d.chest(), '#ffffff', 30, 7)
    await m.wait(0.4)
    await settle(m)
  },
}

export const uppercut: Move = {
  name: 'Thăng Thiên Quyền',
  async run(m) {
    await dash(m, 0.66)
    await swing(m, 'Melee_Hook', 1.3, 0.27, 'Hit_Knockback', 1.4)
    m.camera('air')
    await m.move(m.d, m.d.root.position.x + m.a.facing * 0.2, 0.26, 0, 1)
    await m.move(m.d, m.d.root.position.x + m.a.facing * 0.12, 0.22, 0, 0)
    m.crash(m.d.root.position.x, 1.8)
    m.vfx.ring(floor(m.d), m.a.color, 1.7, true)
    sfx.hit()
    await m.wait(0.2)
    m.camera('fight')
    await settle(m)
  },
}

export const skyDrop: Move = {
  name: 'Thiên Giáng',
  async run(m) {
    m.a.express('angry')
    m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.5 })
    sfx.whoosh()
    m.camera('air')
    await m.move(m.a, front(m, 0.8), 0.36, 0, 1.15)
    m.a.play('Melee_Hook', { once: true, fade: 0.06, speed: 1.1 })
    await m.move(m.a, front(m, 0.62), 0.22, 0, 0)
    m.hit('Hit_Knockback', 1.6)
    m.crash(m.d.root.position.x, 2.6)
    m.vfx.ring(floor(m.d), m.a.color, 2.3, true, 0.55)
    m.vfx.spikes(m.d.root.position.x, m.a.color, 0.55, 7, 0.5)
    await m.wait(0.42)
    m.camera('fight')
    await settle(m)
  },
}

export const cleave: Move = {
  name: 'Đoạn Nguyệt Trảm',
  async run(m) {
    m.vfx.blade(grip(m.a), m.a.color, 1.2)
    await dash(m, 0.95)
    sfx.slash()
    await swing(m, 'Sword_Attack', 1.35, 0.4, 'Hit_Knockback', 1.5)
    m.vfx.crescent(m.d.chest(), m.d.chest().setX(m.d.root.position.x + m.a.facing * 0.5), m.a.color, 0.22, () => {}, 1.7)
    await m.wait(0.45)
    await settle(m)
  },
}

export const flashCut: Move = {
  name: 'Tật Phong Trảm',
  async run(m) {
    m.vfx.blade(grip(m.a), m.a.color, 0.95)
    m.a.express('angry')
    edge(m, 0.6)
    m.a.play('Sword_Dash', { once: true, fade: 0.05, speed: 1.2 })
    sfx.slash()
    // straight through the opponent and out the other side
    const through = m.move(m.a, m.d.root.position.x + m.a.facing * 0.7, 0.3)
    await m.wait(0.16)
    m.hit('Hit_Knockback', 1.5)
    m.vfx.crescent(m.d.chest(), m.d.chest().setY(1.4), m.a.color, 0.2, () => {}, 1.3)
    await through
    await m.wait(0.3)
    m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.8 })
    await m.move(m.a, m.a.home, 0.38, 0.7)
    await settle(m)
  },
}

// ---------------------------------------------------------------- kicks

export const kickCombo: Move = {
  name: 'Liên Hoàn Cước',
  async run(m) {
    await dash(m, 0.8)
    await swing(m, 'Kick_Front', 1.4, 0.26, 'Hit_Chest', 0.8)
    await m.wait(0.1)
    await swing(m, 'Kick_High', 1.6, 0.32, 'Hit_Head', 1.1)
    await m.wait(0.28)
    await settle(m)
  },
}

export const frontKick: Move = {
  name: 'Xung Thiên Cước',
  async run(m) {
    await dash(m, 0.82)
    await swing(m, 'Kick_Front', 1.25, 0.26, 'Hit_Chest', 1.15)
    void m.move(m.d, m.d.home - m.d.facing * 0.3, 0.25)
    await m.wait(0.42)
    await settle(m)
  },
}

export const flyKick: Move = {
  name: 'Phi Thiên Cước',
  async run(m) {
    m.a.express('angry')
    m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 2 })
    m.vfx.dust(m.a.root.position.x, 8, 0.6)
    sfx.whoosh()
    m.camera('air')
    await m.move(m.a, m.a.root.position.x + m.a.facing * 0.2, 0.24, 0, 0.75)
    m.a.play('Kick_Fly', { once: true, fade: 0.08 })
    trail(m, 'foot', 0.5)
    await m.move(m.a, front(m, 0.75), 0.24, 0.1, 0.35)
    m.hit('Hit_Knockback', 1.6)
    await m.move(m.a, front(m, 1.05), 0.22, 0.25, 0)
    m.a.play('NinjaJump_Land', { once: true, fade: 0.1, speed: 1.8 })
    m.vfx.dust(m.a.root.position.x, 7, 0.5)
    await m.wait(0.35)
    m.camera('fight')
    await settle(m)
  },
}

export const spinKick: Move = {
  name: 'Toàn Phong Cước',
  async run(m) {
    await dash(m, 0.78)
    trail(m, 'foot', 0.75)
    m.a.play('Kick_High', { once: true, fade: 0.06, speed: 1.15 })
    sfx.whoosh()
    const turning = m.spin(m.a, 0.42)
    m.vfx.ring(m.a.chest(), m.a.color, 1.4, true, 0.4)
    await m.wait(0.36)
    m.hit('Hit_Knockback', 1.5)
    await turning
    await m.wait(0.34)
    await settle(m)
  },
}

export const axeKick: Move = {
  name: 'Phủ Đầu Cước',
  async run(m) {
    await dash(m, 0.76)
    await swing(m, 'Kick_Axe', 1.1, 0.46, 'Hit_Knockback', 1.6)
    m.crash(m.d.root.position.x, 2)
    await m.wait(0.42)
    await settle(m)
  },
}

// ---------------------------------------------------------------- special

/** Kai: three strikes of lightning out of a clear sky */
export async function thunderPalm(m: Duel) {
  await charge(m)
  m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08 })
  for (const [i, strength] of [0.8, 0.8, 1.7].entries()) {
    const x = m.d.root.position.x
    m.vfx.bolt(point(x + (i - 1) * 0.6, 4.2), m.d.chest(), m.a.color, 0.28)
    sfx.zap()
    m.hit(i < 2 ? 'Hit_Chest' : 'Hit_Knockback', strength)
    await m.wait(0.24)
  }
  m.flash(m.a.color)
  m.vfx.ring(floor(m.d), m.a.color, 2.4, true, 0.6)
  await m.wait(0.5)
  await settle(m)
}

/** Mira: three blades of wind, then a swirl of petals */
async function petalBlades(m: Duel) {
  m.vfx.blade(grip(m.a), m.a.color, 2.1)
  await charge(m, 0.45)
  for (const [clip, at, strength] of [['Sword_Regular_A', 0.26, 0.8], ['Sword_Regular_B', 0.26, 0.8], ['Sword_Attack', 0.4, 1.6]] as const) {
    edge(m, at / 1.6 + 0.2)
    m.a.play(clip, { once: true, fade: 0.05, speed: 1.6 })
    await m.wait(at / 1.6)
    sfx.slash()
    await fly(m, (arrived) => m.vfx.crescent(m.a.chest(), m.d.chest(), m.a.color, 0.2, arrived, strength > 1 ? 1.6 : 1))
    m.hit(strength > 1 ? 'Hit_Knockback' : 'Hit_Chest', strength)
  }
  m.vfx.petals(m.d.root.position.x, m.a.color, 1.1)
  await m.wait(0.55)
  await settle(m)
}

/** Ren: a serpent of fire that ends in a burning pillar */
export async function fireSerpent(m: Duel) {
  await charge(m, 0.65, 1.15)
  m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08 })
  await m.wait(0.14)
  sfx.fire()
  await fly(m, (arrived) => m.vfx.serpent(m.a.hand(), m.d.chest(), m.a.color, 0.6, arrived))
  m.flash(m.a.color)
  m.hit('Hit_Knockback', 1.9)
  m.vfx.pillar(m.d.root.position.x, m.a.color, 0.8, 0.45)
  sfx.blast()
  await m.wait(0.7)
  await settle(m)
}

/** Sora: leaps and hurls a sphere of wind down */
export async function skyOrb(m: Duel) {
  m.a.express('angry')
  m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.4 })
  sfx.charge()
  m.camera('air')
  await m.move(m.a, m.a.home, 0.35, 0, 0.95)
  const above = (out: THREE.Vector3) => out.set(m.a.root.position.x, m.a.root.position.y + 2, 0)
  m.a.play('OverhandThrow', { once: true, fade: 0.1, speed: 0.75 })
  m.vfx.orb(above, m.a.color, 0.52, 1.5)
  await m.wait(0.4 / 0.75)
  const start = new THREE.Vector3()
  above(start)
  sfx.whoosh()
  await fly(m, (arrived) => m.vfx.meteor(start, m.d.chest(), m.a.color, 0.3, arrived))
  sfx.blast()
  m.flash(m.a.color)
  m.hit('Hit_Knockback', 1.9)
  for (const [delay, radius] of [[0, 1.4], [0.1, 2.2], [0.2, 3]] as const) void m.wait(delay).then(() => m.vfx.ring(m.d.chest(), m.a.color, radius))
  m.a.play('NinjaJump_Land', { once: true, fade: 0.1, speed: 1.5 })
  await m.move(m.a, m.a.home, 0.4, 0, 0)
  m.camera('fight')
  await m.wait(0.25)
  await settle(m)
}

/** Vera: a volley of crystal shards, then crystals bursting from the floor */
export async function rubyVolley(m: Duel) {
  await charge(m, 0.5)
  m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08 })
  await m.wait(0.12)
  const volley: Promise<void>[] = []
  for (let i = 0; i < 6; i++) {
    const to = m.d.chest().add(new THREE.Vector3(0, (Math.random() - 0.5) * 0.6, 0))
    sfx.whoosh()
    volley.push(
      fly(m, (arrived) => m.vfx.meteor(m.a.hand().add(new THREE.Vector3(0, (i % 3) * 0.18, 0)), to, m.a.color, 0.22, arrived)).then(() => m.hit('Hit_Chest', 0.5)),
    )
    await m.wait(0.08)
  }
  await Promise.all(volley)
  m.vfx.spikes(m.d.root.position.x, m.a.color, 0.9)
  sfx.heavy()
  m.hit('Hit_Knockback', 1.6)
  await m.wait(0.65)
  await settle(m)
}

/** Yuna: five stars circle her, then dive one after another */
export async function starOrbit(m: Duel) {
  m.vfx.orbit(m.a.root, m.a.color, 1.7)
  await charge(m, 0.6)
  m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08 })
  const stars: Promise<void>[] = []
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2
    const from = m.a.chest().add(new THREE.Vector3(Math.cos(angle) * 0.6, Math.sin(angle) * 0.6, 0))
    sfx.whoosh()
    stars.push(
      fly(m, (arrived) => m.vfx.projectile(from, m.d.chest(), m.a.color, 0.24, arrived)).then(() => m.hit(i < 4 ? 'Hit_Chest' : 'Hit_Knockback', i < 4 ? 0.6 : 1.7)),
    )
    await m.wait(0.14)
  }
  await Promise.all(stars)
  m.flash(m.a.color)
  await m.wait(0.55)
  await settle(m)
}

// ---------------------------------------------------------------- finishers

/** the last blow of every finisher: time slows and the loser stays down */
export async function knockOut(m: Duel, blast: () => void) {
  m.slow(0.5)
  blast()
  m.flash('#ffffff')
  m.hit('Hit_Knockback', 2.2)
  m.land()
  m.shake(0.24)
  m.vfx.ring(floor(m.d), '#ffffff', 3.4, true, 0.8)
  m.crash(m.d.root.position.x, 3.4)
  await m.wait(0.35)
  m.flash(m.a.color)
  m.d.play('Death01', { once: true, fade: 0.15 })
  sfx.ko()
  // close enough to the middle that the whole body stays in the winning shot
  await m.move(m.d, m.d.home + m.d.facing * 0.15, 0.35, 0, 0)
  await m.wait(0.4)
  m.slow(1)
  if (m.a.root.position.y > 0.05 || Math.abs(m.a.root.position.x - m.a.home) > 0.05) {
    m.a.play('Jog_Fwd_Loop', { fade: 0.1, speed: -1.5 })
    await m.move(m.a, m.a.home, 0.3, 0.3, 0)
  }
  m.a.express('happy')
  m.a.play(Math.random() < 0.5 ? 'Dance_Loop' : 'Yes', { fade: 0.35 })
  m.camera('victory', m.a)
  await m.wait(1)
}

/** Kai: vanishes and reappears all around, then calls down the sky */
async function heavensWrath(m: Duel) {
  await charge(m, 0.9, 1.25)
  const clips = ['Punch_Jab', 'Kick_Front', 'Melee_Hook', 'Kick_High', 'Punch_Cross', 'Kick_High']
  for (const [i, clip] of clips.entries()) {
    m.vfx.flash(m.a.chest(), m.a.color, 1.8, 0.2)
    await m.move(m.a, front(m, 0.55 + (i % 2) * 0.24), 0.05, 0, i % 3 === 2 ? 0.45 : 0)
    sfx.zap()
    await swing(m, clip, 2.4, clip === 'Melee_Hook' ? 0.27 : clip === 'Kick_High' ? 0.32 : clip === 'Kick_Front' ? 0.26 : 0.19, i % 2 ? 'Hit_Head' : 'Hit_Chest', 0.85, 0.03)
    m.vfx.bolt(m.a.chest(), m.d.chest(), m.a.color, 0.16)
    await m.wait(0.08)
  }
  m.a.play('Spell_Simple_Enter', { once: true, speed: 1.6 })
  await m.move(m.a, m.a.home, 0.28, 0.6, 0)
  m.camera('air')
  m.vfx.aura(m.a.root, m.a.color, 1.4, 1.5)
  sfx.charge()
  await m.wait(0.55)
  m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08, speed: 0.8 })
  const x = m.d.root.position.x
  await knockOut(m, () => {
    m.vfx.pillar(x, m.a.color, 1, 0.5)
    for (const dx of [-0.9, 0, 0.9]) m.vfx.bolt(point(x + dx, 5), point(x, 0.1), m.a.color, 0.7)
    sfx.zap()
    sfx.blast()
  })
}

/** Mira: a storm of petals lifts the opponent for a flurry in mid air */
async function hundredBlossoms(m: Duel) {
  m.vfx.blade(grip(m.a), m.a.color, 3.4)
  await charge(m, 0.8, 1.2)
  m.camera('air')
  m.vfx.petals(m.d.root.position.x, m.a.color, 3.1, 2.7)
  sfx.fire()
  m.d.play('Hit_Knockback', { once: true, fade: 0.05 })
  await m.move(m.d, m.d.root.position.x, 0.5, 0, 1.05)
  m.a.play('NinjaJump_Start', { once: true, fade: 0.06, speed: 1.8 })
  await m.move(m.a, front(m, 0.9), 0.3, 0.25, 0.95)
  for (const [clip, at] of [['Sword_Regular_A', 0.26], ['Sword_Regular_B', 0.26], ['Sword_Regular_A', 0.26], ['Sword_Regular_B', 0.26], ['Sword_Attack', 0.4]] as const) {
    sfx.slash()
    await swing(m, clip, 1.9, at, 'Hit_Chest', 0.8, 0.03)
    m.vfx.crescent(m.d.chest(), m.d.chest().add(new THREE.Vector3(m.a.facing * 0.35, (Math.random() - 0.5) * 0.6, 0)), m.a.color, 0.16, () => {}, 1.2)
    await m.wait(0.06)
  }
  m.a.play('Melee_Hook', { once: true, fade: 0.05 })
  await m.wait(0.2)
  await m.move(m.d, m.d.root.position.x + m.a.facing * 0.15, 0.18, 0, 0)
  const x = m.d.root.position.x
  await knockOut(m, () => {
    m.vfx.petals(x, m.a.color, 1.8, 3.2)
    m.vfx.pillar(x, m.a.color, 0.9, 0.5)
    sfx.blast()
  })
}

/** Ren: a burning rush of fists, then the ground erupts */
async function hellChain(m: Duel) {
  await charge(m, 0.8, 1.35)
  await dash(m)
  const clips = ['Punch_Jab', 'Punch_Cross', 'Punch_Jab', 'Punch_Cross', 'Kick_Front', 'Punch_Jab', 'Punch_Cross', 'Melee_Hook']
  for (const [i, clip] of clips.entries()) {
    await swing(m, clip, 2.6, clip === 'Melee_Hook' || clip === 'Kick_Front' ? 0.27 : 0.19, i % 2 ? 'Hit_Head' : 'Hit_Chest', 0.75, 0.03)
    m.vfx.flash(m.d.chest(), m.a.color, 1.4, 0.18)
    if (i % 3 === 0) sfx.fire()
    await m.wait(0.06)
  }
  m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.8 })
  await m.move(m.a, m.a.home, 0.34, 0.65)
  m.camera('air')
  m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08 })
  const x = m.d.root.position.x
  for (const dx of [-0.75, 0.75]) {
    m.vfx.pillar(x + dx, m.a.color, 0.7, 0.3)
    sfx.fire()
    m.shake(0.12)
    await m.wait(0.22)
  }
  await knockOut(m, () => {
    m.vfx.pillar(x, m.a.color, 1.1, 0.6)
    m.vfx.aura(m.d.root, '#ffb020', 1.6, 1.5)
    sfx.blast()
  })
}

/** Sora: launches the opponent, rises above and crushes them with the sky */
async function skyBreaker(m: Duel) {
  await charge(m, 0.8, 1.2)
  await dash(m, 0.8)
  await swing(m, 'Kick_High', 1.4, 0.32, 'Hit_Knockback', 1.3)
  m.camera('air')
  await m.move(m.d, m.d.root.position.x, 0.34, 0, 1.15)
  m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.6 })
  sfx.whoosh()
  await m.move(m.a, front(m, 1.3), 0.34, 0, 1.55)
  const above = (out: THREE.Vector3) => out.set(m.a.root.position.x + m.a.facing * 0.3, m.a.root.position.y + 1.85, 0)
  m.a.play('OverhandThrow', { once: true, fade: 0.1, speed: 0.55 })
  m.vfx.orb(above, m.a.color, 0.75, 2.2)
  sfx.charge()
  await m.wait(0.4 / 0.55)
  const start = new THREE.Vector3()
  above(start)
  await fly(m, (arrived) => m.vfx.meteor(start, m.d.chest(), m.a.color, 0.28, arrived))
  await m.move(m.d, m.d.root.position.x + m.a.facing * 0.2, 0.16, 0, 0)
  const x = m.d.root.position.x
  await knockOut(m, () => {
    m.vfx.pillar(x, m.a.color, 0.8, 0.5)
    for (const radius of [1.6, 2.6, 3.6]) m.vfx.ring(point(x, 0.6), m.a.color, radius, false, 0.7)
    sfx.blast()
    // drops back to the floor while the light fades
    m.a.play('NinjaJump_Land', { once: true, fade: 0.2, speed: 1.3 })
    void m.move(m.a, m.a.home, 0.6, 0, 0)
  })
}

/** Vera: a red moon rises and the crystals close in */
async function bloodMoon(m: Duel) {
  m.vfx.moon(0, m.a.color, 3.8)
  m.camera('low', m.a)
  m.vfx.blade(grip(m.a), m.a.color, 3.2)
  m.a.express('angry')
  m.a.play('Spell_Simple_Enter', { once: true })
  m.vfx.aura(m.a.root, m.a.color, 1.4, 1.2)
  sfx.charge()
  await m.wait(0.9)
  m.camera('fight')
  m.vfx.spikes(m.d.root.position.x, m.a.color, 2.6, 6, 1)
  sfx.heavy()
  await dash(m, 0.95)
  const speed = 1.6
  edge(m, 1.9)
  m.a.play('Sword_Heavy_Combo', { once: true, fade: 0.05, speed })
  let played = 0
  for (const at of [0.4, 1.17, 1.83, 2.57]) {
    await m.wait((at - played) / speed)
    played = at
    sfx.slash()
    m.hit(at > 2 ? 'Hit_Knockback' : 'Hit_Chest', 1)
    m.vfx.crescent(m.d.chest(), m.d.chest().add(new THREE.Vector3(m.a.facing * 0.3, (Math.random() - 0.5) * 0.7, 0)), m.a.color, 0.18, () => {}, 1.6)
  }
  await m.wait(0.2)
  const x = m.d.root.position.x
  await knockOut(m, () => {
    m.vfx.spikes(x, m.a.color, 1.6, 15, 1.2)
    m.vfx.crescent(point(x - 0.8 * m.a.facing), point(x + 0.8 * m.a.facing), m.a.color, 0.22, () => {}, 2.4)
    sfx.blast()
  })
}

/** Yuna: a shower of meteors and then the whole galaxy at once */
async function galaxyBurst(m: Duel) {
  m.vfx.orbit(m.a.root, m.a.color, 2.6, 8)
  await charge(m, 1, 1.3)
  m.camera('air')
  m.a.play('Spell_Simple_Idle_Loop', { fade: 0.15 })
  const rain: Promise<void>[] = []
  for (let i = 0; i < 9; i++) {
    const to = m.d.chest().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.7, 0))
    const from = point(to.x - m.a.facing * (1.6 + Math.random()), 2.7 + Math.random() * 0.5)
    rain.push(
      fly(m, (arrived) => m.vfx.meteor(from, to, i % 3 === 0 ? '#60a5fa' : m.a.color, 0.45, arrived)).then(() => {
        sfx.hit()
        m.hit(i % 2 ? 'Hit_Head' : 'Hit_Chest', 0.7)
      }),
    )
    await m.wait(0.14)
  }
  await Promise.all(rain)
  m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08, speed: 0.8 })
  await m.wait(0.2)
  await knockOut(m, () => {
    m.vfx.beam(m.a.hand(), m.d.chest(), m.a.color, 0.9)
    sfx.blast()
  })
}

/** the six fighters built from code have their choreography written out; see combos.ts for the rest */
export const HANDMADE: Record<string, Moveset> = {
  kai: { light: [oneTwo, kickCombo], heavy: [uppercut, flyKick], special: thunderPalm, finisher: heavensWrath },
  mira: { light: [twinSlash, slide], heavy: [flashCut, spinKick], special: petalBlades, finisher: hundredBlossoms },
  ren: { light: [oneTwo, frontKick], heavy: [hook, axeKick], special: fireSerpent, finisher: hellChain },
  sora: { light: [kickCombo, shieldRush], heavy: [flyKick, spinKick], special: skyOrb, finisher: skyBreaker },
  vera: { light: [twinSlash, frontKick], heavy: [cleave, axeKick], special: rubyVolley, finisher: bloodMoon },
  yuna: { light: [starToss, jab], heavy: [spinKick, skyDrop], special: starOrbit, finisher: galaxyBurst },
}
