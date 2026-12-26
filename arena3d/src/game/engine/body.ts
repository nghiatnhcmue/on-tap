/** What the arena needs from a fighter's model, whether it is built from code or loaded from a file. */
import type * as THREE from 'three'
import type { Expression } from './face'

/** joints the effects follow, named as on the motion capture skeleton */
export type Joint = 'Head' | 'hand_r' | 'hand_l' | 'lowerarm_r' | 'lowerarm_l' | 'calf_r' | 'calf_l' | 'ball_r' | 'ball_l'

export interface Body {
  /** goes inside the actor's group */
  readonly root: THREE.Object3D
  /** cloth and hair simulated in world space, added to the scene itself */
  readonly loose?: THREE.Object3D
  /** the node the motion clips are played on */
  readonly mixRoot: THREE.Object3D
  readonly clips: Map<string, THREE.AnimationClip>
  /** height next to the motion capture mannequin, for cameras and effects */
  readonly scale: number
  /** which way something held in the right hand points, in the hand's own space */
  readonly aim: THREE.Vector3
  joint(name: Joint): THREE.Object3D | undefined
  face(expression: Expression): void
  /** tints the body after a blow, 0 to 1 */
  tint(amount: number): void
  update(dt: number): void
  dispose(): void
}
