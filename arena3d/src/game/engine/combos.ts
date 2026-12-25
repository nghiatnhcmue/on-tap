/** Puts together the moves of the loaded avatars from shared pieces, following each one's recipe. */
import * as THREE from 'three'
import { AVATARS, type Cast, type Ending, type Heavy, type Light, type Opener, type Recipe, type Rush } from '../logic/avatars'
import * as k from './moves'
import type { Duel, Move, Moveset } from './moves'
import { sfx } from './sfx'

type Step = (m: Duel) => Promise<void>

const LIGHT: Record<Light, Move> = { J: k.jab, O: k.oneTwo, F: k.frontKick, K: k.kickCombo, S: k.slide, R: k.shieldRush, T: k.starToss, W: k.twinSlash }
const HEAVY: Record<Heavy, Move> = { H: k.hook, U: k.uppercut, D: k.skyDrop, Y: k.flyKick, P: k.spinKick, A: k.axeKick, C: k.cleave, X: k.flashCut }

/** a little above or below the chest, so that a volley does not land on one spot */
const near = (m: Duel, spread = 0.6) => m.d.chest().add(new THREE.Vector3(0, (Math.random() - 0.5) * spread, 0))

/** where the clip of a punch or kick connects, in seconds at normal speed */
const CONTACT: Record<string, number> = { Punch_Jab: 0.19, Punch_Cross: 0.19, Melee_Hook: 0.27, Kick_Front: 0.26, Kick_High: 0.32, Kick_Axe: 0.46 }

/** waves of force thrown with punches and kicks */
async function volleyOfWaves(m: Duel, clips: string[], speed: number, last: number) {
  for (const [i, clip] of clips.entries()) {
    const final = i === clips.length - 1
    m.a.play(clip, { once: true, fade: 0.05, speed })
    await m.wait(CONTACT[clip] / speed)
    sfx.slash()
    await k.fly(m, (arrived) => m.vfx.crescent(m.a.chest(), near(m), m.a.color, 0.17, arrived, final ? 1.7 : 1))
    m.hit(final ? 'Hit_Knockback' : i % 2 ? 'Hit_Head' : 'Hit_Chest', final ? last : 0.7)
  }
}

/** back to the own mark in one leap, when the last step ended elsewhere */
async function retreat(m: Duel) {
  if (Math.abs(m.a.root.position.x - m.a.home) < 0.05 && m.a.root.position.y < 0.05) return
  m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.8 })
  sfx.whoosh()
  await m.move(m.a, m.a.home, 0.34, 0.65, 0)
}

// ---------------------------------------------------------------- special

const CASTS: Record<Cast, Step> = {
  bolt: k.thunderPalm,
  serpent: k.fireSerpent,
  orb: k.skyOrb,
  volley: k.rubyVolley,
  stars: k.starOrbit,

  async wave(m) {
    await k.charge(m, 0.45)
    await volleyOfWaves(m, ['Punch_Cross', 'Melee_Hook', 'Kick_High'], 1.6, 1.8)
    m.vfx.ring(m.d.chest(), m.a.color, 2)
    await m.wait(0.5)
    await k.settle(m)
  },

  async beam(m) {
    await k.charge(m, 0.6, 1.2)
    m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08, speed: 0.8 })
    await m.wait(0.18)
    m.vfx.beam(m.a.hand(), m.d.chest(), m.a.color, 0.75)
    sfx.blast()
    for (const strength of [0.6, 0.6, 1.8]) {
      m.hit(strength > 1 ? 'Hit_Knockback' : 'Hit_Chest', strength)
      await m.wait(0.2)
    }
    m.vfx.sparks(m.d.chest(), m.a.color, 40, 8)
    await m.wait(0.4)
    await k.settle(m)
  },

  /** the ground bursts open in a line that runs to the opponent */
  async march(m) {
    await k.charge(m, 0.5)
    m.a.play('Melee_Hook', { once: true, fade: 0.06, speed: 1.4 })
    await m.wait(0.19)
    const from = m.a.root.position.x
    const to = m.d.root.position.x
    for (let i = 1; i <= 5; i++) {
      m.vfx.spikes(from + ((to - from) * i) / 5, m.a.color, 0.5, 5, 0.2)
      m.shake(0.05)
      sfx.hit()
      await m.wait(0.08)
    }
    m.vfx.pillar(to, m.a.color, 0.7, 0.4)
    sfx.heavy()
    m.hit('Hit_Knockback', 1.9)
    m.crash(to, 2.4)
    await m.wait(0.6)
    await k.settle(m)
  },
}

// ---------------------------------------------------------------- finisher, first part: the wind up

const OPENERS: Record<Opener, Step> = {
  async aura(m) {
    await k.charge(m, 0.85, 1.35)
  },

  async moon(m) {
    m.vfx.moon(0, m.a.color, 3.4)
    m.camera('low', m.a)
    m.a.express('angry')
    m.a.play('Spell_Simple_Enter', { once: true })
    m.vfx.aura(m.a.root, m.a.color, 1.4, 1.2)
    sfx.charge()
    await m.wait(0.9)
    m.camera('fight')
  },

  async orbit(m) {
    m.vfx.orbit(m.a.root, m.a.color, 2.4, 8)
    await k.charge(m, 0.85, 1.1)
  },

  async storm(m) {
    m.vfx.petals(m.a.root.position.x, m.a.color, 1.6, 2.4)
    m.vfx.ring(k.floor(m.a), m.a.color, 1.8, true, 0.6)
    sfx.fire()
    await k.charge(m, 0.8, 1.2)
    m.vfx.petals(m.d.root.position.x, m.a.color, 2.2, 2.4)
  },

  async quake(m) {
    m.a.express('angry')
    m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.6 })
    sfx.whoosh()
    m.camera('low', m.a)
    await m.move(m.a, m.a.home, 0.26, 0, 0.95)
    await m.move(m.a, m.a.home, 0.18, 0, 0)
    m.crash(m.a.root.position.x, 2.6)
    m.vfx.spikes(m.a.root.position.x, m.a.color, 0.8, 9, 0.8)
    m.vfx.aura(m.a.root, m.a.color, 1.2, 1.35)
    sfx.heavy()
    m.a.play('Spell_Simple_Enter', { once: true, speed: 1.3 })
    await m.wait(0.55)
    m.camera('fight')
  },
}

// ---------------------------------------------------------------- finisher, second part: the onslaught

const RUSHES: Record<Rush, Step> = {
  /** vanishes and strikes from all sides */
  async blink(m) {
    const clips = ['Punch_Jab', 'Kick_Front', 'Melee_Hook', 'Kick_High', 'Punch_Cross', 'Kick_High']
    for (const [i, clip] of clips.entries()) {
      m.vfx.flash(m.a.chest(), m.a.color, 1.8, 0.2)
      await m.move(m.a, k.front(m, 0.55 + (i % 2) * 0.24), 0.05, 0, i % 3 === 2 ? 0.45 : 0)
      sfx.zap()
      await k.swing(m, clip, 2.4, CONTACT[clip], i % 2 ? 'Hit_Head' : 'Hit_Chest', 0.85, 0.03)
      m.vfx.sparks(m.d.chest(), m.a.color, 14, 6)
      await m.wait(0.08)
    }
  },

  async fists(m) {
    await k.dash(m)
    const clips = ['Punch_Jab', 'Punch_Cross', 'Punch_Jab', 'Punch_Cross', 'Kick_Front', 'Punch_Jab', 'Punch_Cross', 'Melee_Hook']
    for (const [i, clip] of clips.entries()) {
      await k.swing(m, clip, 2.6, CONTACT[clip], i % 2 ? 'Hit_Head' : 'Hit_Chest', 0.75, 0.03)
      m.vfx.flash(m.d.chest(), m.a.color, 1.4, 0.18)
      await m.wait(0.06)
    }
  },

  async kicks(m) {
    await k.dash(m, 0.8)
    for (const [clip, strength] of [['Kick_Front', 0.8], ['Kick_High', 0.9], ['Kick_Front', 0.8]] as const) {
      await k.swing(m, clip, 2, CONTACT[clip], 'Hit_Chest', strength, 0.04)
      await m.wait(0.08)
    }
    k.trail(m, 'foot', 0.7)
    m.a.play('Kick_High', { once: true, fade: 0.05, speed: 1.3 })
    sfx.whoosh()
    const turning = m.spin(m.a, 0.38)
    m.vfx.ring(m.a.chest(), m.a.color, 1.5, true, 0.4)
    await m.wait(0.3)
    m.hit('Hit_Head', 1.2)
    await turning
    await k.swing(m, 'Kick_Axe', 1.5, CONTACT.Kick_Axe, 'Hit_Knockback', 1.4, 0.05)
    m.crash(m.d.root.position.x, 2)
    await m.wait(0.15)
  },

  /** launches the opponent and keeps them in the air */
  async juggle(m) {
    await k.dash(m, 0.8)
    await k.swing(m, 'Kick_High', 1.5, CONTACT.Kick_High, 'Hit_Knockback', 1.2)
    m.camera('air')
    await m.move(m.d, m.d.root.position.x, 0.32, 0, 1.1)
    m.a.play('NinjaJump_Start', { once: true, fade: 0.06, speed: 1.8 })
    await m.move(m.a, k.front(m, 0.72), 0.26, 0.2, 0.95)
    for (const [i, clip] of ['Punch_Jab', 'Punch_Cross', 'Kick_Front', 'Punch_Jab', 'Melee_Hook'].entries()) {
      await k.swing(m, clip, 2.2, CONTACT[clip], 'Hit_Chest', 0.75, 0.03)
      m.vfx.flash(m.d.chest(), m.a.color, 1.5, 0.18)
      if (i < 4) await m.wait(0.05)
    }
    await m.move(m.d, m.d.root.position.x + m.a.facing * 0.15, 0.18, 0, 0)
    m.crash(m.d.root.position.x, 2.4)
    sfx.heavy()
    await m.move(m.a, k.front(m, 1.1), 0.22, 0.2, 0)
  },

  /** stands back and lets it rain */
  async rain(m) {
    m.camera('air')
    m.a.play('Spell_Simple_Idle_Loop', { fade: 0.15 })
    const falling: Promise<void>[] = []
    for (let i = 0; i < 9; i++) {
      const to = near(m, 0.7)
      const from = k.point(to.x - m.a.facing * (1.6 + Math.random()), 2.7 + Math.random() * 0.5)
      falling.push(
        k.fly(m, (arrived) => m.vfx.meteor(from, to, m.a.color, 0.45, arrived)).then(() => {
          sfx.hit()
          m.hit(i % 2 ? 'Hit_Head' : 'Hit_Chest', 0.7)
        }),
      )
      await m.wait(0.13)
    }
    await Promise.all(falling)
    m.camera('fight')
  },

  /** shoots back and forth straight through the opponent */
  async dashes(m) {
    for (let i = 0; i < 4; i++) {
      const behind = i % 2 === 0
      const x = m.d.root.position.x + m.a.facing * (behind ? 0.75 : -0.75)
      m.a.play('Shield_Dash', { once: true, fade: 0.04, speed: 1.8 })
      k.trail(m, 'fist', 0.3)
      k.trail(m, 'foot', 0.3)
      sfx.slash()
      const through = m.move(m.a, x, 0.18, 0, i > 1 ? 0.3 : 0)
      await m.wait(0.09)
      m.hit(i < 3 ? 'Hit_Chest' : 'Hit_Knockback', 0.9)
      m.vfx.crescent(k.point(m.d.root.position.x - 0.6, 0.6 + i * 0.3), k.point(m.d.root.position.x + 0.6, 1.5 - i * 0.2), m.a.color, 0.18, () => {}, 1.4)
      await through
      await m.wait(0.08)
    }
  },

  async waves(m) {
    await volleyOfWaves(m, ['Punch_Jab', 'Punch_Cross', 'Kick_Front', 'Melee_Hook', 'Kick_High'], 2.3, 1.3)
  },
}

// ---------------------------------------------------------------- finisher, last part: the end of it

const ENDINGS: Record<Ending, Step> = {
  async thunder(m) {
    await retreat(m)
    m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08, speed: 0.8 })
    await m.wait(0.16)
    const x = m.d.root.position.x
    await k.knockOut(m, () => {
      m.vfx.pillar(x, m.a.color, 1, 0.5)
      for (const dx of [-0.9, 0, 0.9]) m.vfx.bolt(k.point(x + dx, 5), k.point(x, 0.1), m.a.color, 0.7)
      sfx.zap()
      sfx.blast()
    })
  },

  async meteor(m) {
    m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.5 })
    sfx.whoosh()
    m.camera('air')
    await m.move(m.a, m.a.home, 0.36, 0, 1.3)
    const above = (out: THREE.Vector3) => out.set(m.a.root.position.x + m.a.facing * 0.3, m.a.root.position.y + 1.85, 0)
    m.a.play('OverhandThrow', { once: true, fade: 0.1, speed: 0.6 })
    m.vfx.orb(above, m.a.color, 0.7, 2.1)
    sfx.charge()
    await m.wait(0.4 / 0.6)
    const start = new THREE.Vector3()
    above(start)
    await k.fly(m, (arrived) => m.vfx.meteor(start, m.d.chest(), m.a.color, 0.3, arrived))
    const x = m.d.root.position.x
    await k.knockOut(m, () => {
      m.vfx.pillar(x, m.a.color, 0.8, 0.5)
      for (const radius of [1.6, 2.6, 3.6]) m.vfx.ring(k.point(x, 0.6), m.a.color, radius, false, 0.7)
      sfx.blast()
      // drops back to the floor while the light fades
      m.a.play('NinjaJump_Land', { once: true, fade: 0.2, speed: 1.3 })
      void m.move(m.a, m.a.home, 0.6, 0, 0)
    })
  },

  async beam(m) {
    await retreat(m)
    m.vfx.aura(m.a.root, m.a.color, 1.2, 1.4)
    m.a.play('Spell_Simple_Enter', { once: true, speed: 1.4 })
    sfx.charge()
    m.camera('close', m.a)
    await m.wait(0.5)
    m.camera('fight')
    m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08, speed: 0.8 })
    await m.wait(0.16)
    await k.knockOut(m, () => {
      m.vfx.beam(m.a.hand(), m.d.chest(), m.a.color, 0.95)
      sfx.blast()
    })
  },

  async spikes(m) {
    await retreat(m)
    m.a.play('Melee_Hook', { once: true, fade: 0.06, speed: 0.9 })
    const x = m.d.root.position.x
    m.vfx.spikes(x, m.a.color, 1.4, 6, 1)
    sfx.heavy()
    await m.wait(0.3)
    await k.knockOut(m, () => {
      m.vfx.spikes(x, m.a.color, 1.7, 15, 1.2)
      m.vfx.crescent(k.point(x - 0.8 * m.a.facing), k.point(x + 0.8 * m.a.facing), m.a.color, 0.22, () => {}, 2.4)
      sfx.blast()
    })
  },

  async inferno(m) {
    await retreat(m)
    m.camera('air')
    m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08 })
    const x = m.d.root.position.x
    for (const dx of [-0.75, 0.75]) {
      m.vfx.pillar(x + dx, m.a.color, 0.7, 0.3)
      sfx.fire()
      m.shake(0.12)
      await m.wait(0.22)
    }
    await k.knockOut(m, () => {
      m.vfx.pillar(x, m.a.color, 1.1, 0.6)
      m.vfx.aura(m.d.root, m.a.color, 1.6, 1.5)
      sfx.blast()
    })
  },

  async serpent(m) {
    await retreat(m)
    m.a.play('Spell_Simple_Shoot', { once: true, fade: 0.08, speed: 0.8 })
    await m.wait(0.16)
    sfx.fire()
    await k.fly(m, (arrived) => m.vfx.serpent(m.a.hand(), m.d.chest(), m.a.color, 0.7, arrived))
    const x = m.d.root.position.x
    await k.knockOut(m, () => {
      m.vfx.pillar(x, m.a.color, 0.9, 0.55)
      m.vfx.petals(x, m.a.color, 1.5, 2.8)
      sfx.blast()
    })
  },

  /** climbs high above and comes down on top */
  async slam(m) {
    m.a.play('NinjaJump_Start', { once: true, fade: 0.08, speed: 1.5 })
    sfx.whoosh()
    m.camera('air')
    await m.move(m.a, k.front(m, 0.8), 0.38, 0, 1.5)
    m.vfx.aura(m.a.root, m.a.color, 0.9, 1.3)
    sfx.charge()
    await m.wait(0.25)
    m.a.play('Kick_Axe', { once: true, fade: 0.06, speed: 1.5 })
    k.trail(m, 'foot', 0.45)
    await m.move(m.a, k.front(m, 0.55), 0.2, 0, 0)
    const x = m.d.root.position.x
    await k.knockOut(m, () => {
      m.vfx.spikes(x, m.a.color, 1, 9, 0.9)
      for (const radius of [1.8, 2.8]) m.vfx.ring(k.point(x, 0.04), m.a.color, radius, true, 0.6)
      m.vfx.debris(x, 18)
      sfx.blast()
    })
  },
}

export function compose(recipe: Recipe): Moveset {
  const [opener, rush, ending] = recipe.finish
  return {
    light: recipe.light.map((c) => LIGHT[c]),
    heavy: recipe.heavy.map((c) => HEAVY[c]),
    // every fighter gets a function of its own, even where two share a style
    special: (m) => CASTS[recipe.cast](m),
    async finisher(m) {
      await OPENERS[opener](m)
      await RUSHES[rush](m)
      await ENDINGS[ending](m)
    },
  }
}

export const MOVES: Record<string, Moveset> = { ...k.HANDMADE, ...Object.fromEntries(AVATARS.map((a) => [a.id, compose(a.recipe)])) }
