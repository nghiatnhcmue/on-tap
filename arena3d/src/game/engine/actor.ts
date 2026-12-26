import * as THREE from 'three'
import type { Fighter } from '../logic/roster'
import type { Body, Joint } from './body'
import type { Expression } from './face'

export const HOME = 1.2

/** the points a swoosh can follow: the two ends of the part that is swinging */
export type Limb = 'fist' | 'offFist' | 'foot' | 'offFoot'
const ENDS: Record<Limb, [Joint, Joint]> = { fist: ['lowerarm_r', 'hand_r'], offFist: ['lowerarm_l', 'hand_l'], foot: ['calf_r', 'ball_r'], offFoot: ['calf_l', 'ball_l'] }

export class Actor {
  readonly root = new THREE.Group()
  readonly home: number
  /** +1 looks right, -1 looks left */
  readonly facing: number
  private mixer: THREE.AnimationMixer
  private current?: THREE.AnimationAction
  private hurt = 0
  /** lying on the floor after a blow */
  downed = false
  private blink = 1 + Math.random() * 3
  private mood: Exclude<Expression, 'blink'> = 'neutral'
  private readonly turn = new THREE.Quaternion()

  constructor(
    readonly body: Body,
    readonly fighter: Fighter,
    side: -1 | 1,
    /** 1 is normal; a boss is bigger */
    readonly size = 1,
  ) {
    // a big body stands a step further back
    this.home = side * (HOME + (size - 1) * 0.5)
    this.facing = -side
    this.root.scale.setScalar(size)
    this.root.add(body.root)
    this.root.position.x = this.home
    // turned a little towards the camera so faces stay readable in a side view
    this.root.rotation.y = this.facing * (Math.PI / 2 - 0.28)
    this.mixer = new THREE.AnimationMixer(body.mixRoot)
    this.idle(0)
  }

  get color() {
    return this.fighter.color
  }

  duration(name: string, speed = 1) {
    return (this.body.clips.get(name)?.duration ?? 0.5) / speed
  }

  play(name: string, { once = false, fade = 0.12, speed = 1 } = {}) {
    const clip = this.body.clips.get(name)
    if (!clip) return
    const action = this.mixer.clipAction(clip)
    action.reset()
    action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity)
    action.clampWhenFinished = once
    action.timeScale = speed
    action.enabled = true
    if (this.current && this.current !== action) action.crossFadeFrom(this.current, fade, false)
    action.play()
    this.current = action
    this.downed = name === 'Hit_Knockback' || name === 'Death01'
  }

  idle(fade = 0.2) {
    this.express('neutral')
    this.play('Stance', { fade })
  }

  express(mood: Actor['mood']) {
    this.mood = mood
    this.body.face(mood)
  }

  flashHurt() {
    this.hurt = 0.22
  }

  chest(out = new THREE.Vector3()) {
    return out.set(this.root.position.x, this.root.position.y + 1.27 * this.body.scale * this.size, this.root.position.z)
  }

  bone(name: Joint, out = new THREE.Vector3()) {
    const node = this.body.joint(name)
    if (!node) return this.chest(out)
    node.updateWorldMatrix(true, false)
    return out.setFromMatrixPosition(node.matrixWorld)
  }

  hand(out = new THREE.Vector3()) {
    return this.bone('hand_r', out)
  }

  limb(limb: Limb, inner: THREE.Vector3, outer: THREE.Vector3) {
    const [from, to] = ENDS[limb]
    this.bone(from, inner)
    this.bone(to, outer)
    // the middle of the forearm or shin, out to a little past the knuckles or toes
    inner.lerp(outer, 0.45)
    outer.addScaledVector(outer.clone().sub(inner).normalize(), 0.1)
  }

  /** where a weapon held in the right hand sits and which way it points */
  grip(position: THREE.Vector3, direction: THREE.Vector3) {
    this.hand(position)
    const hand = this.body.joint('hand_r')
    direction.copy(this.body.aim)
    if (hand) direction.applyQuaternion(hand.getWorldQuaternion(this.turn))
  }

  update(dt: number) {
    this.mixer.update(dt)
    this.blink -= dt
    this.body.face(this.blink < 0.12 && this.mood === 'neutral' ? 'blink' : this.mood)
    if (this.blink < 0) this.blink = 2 + Math.random() * 3
    this.hurt = Math.max(0, this.hurt - dt)
    this.body.tint(this.hurt / 0.22)
    this.root.updateMatrixWorld()
    this.body.update(dt)
  }
}
