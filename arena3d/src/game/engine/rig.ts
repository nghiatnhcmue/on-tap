/** The skeleton the motion capture was recorded on, the fighting stance, and the kicks we write ourselves. */
import * as THREE from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'

export interface Motions {
  /** node tree of the skeleton, never drawn itself */
  template: THREE.Object3D
  tpose: THREE.AnimationClip
  /** refitted to the longer legs of the fighters built here */
  clips: Map<string, THREE.AnimationClip>
  /** as recorded, with the stance and kicks, for moving other skeletons */
  raw: THREE.AnimationClip[]
}

export interface Rig {
  root: THREE.Group
  bones: Map<string, THREE.Bone>
}

/** the mannequin's legs are short for a drawn fighter, so they are stretched; the feet then hang this far below the floor */
const LEG = 1.07
export const LIFT = 0.828 * (LEG - 1)
const HIPS = 0.917

/** a fresh copy of the skeleton, standing in the T pose. `tweak` may move joints before anything is built on them */
export function createRig(motions: Pick<Motions, 'template' | 'tpose'>, tweak?: (bones: Map<string, THREE.Bone>) => void): Rig {
  const bones = new Map<string, THREE.Bone>()
  const mirror = (node: THREE.Object3D): THREE.Bone => {
    const bone = new THREE.Bone()
    bone.name = node.name
    bone.position.copy(node.position)
    bone.quaternion.copy(node.quaternion)
    bone.scale.copy(node.scale)
    if (node.name) bones.set(node.name, bone)
    for (const child of node.children) bone.add(mirror(child))
    return bone
  }
  const root = new THREE.Group()
  root.add(mirror(motions.template))
  pose(bones, motions.tpose, 0)
  for (const side of ['l', 'r']) {
    bones.get(`calf_${side}`)?.position.multiplyScalar(LEG)
    bones.get(`foot_${side}`)?.position.multiplyScalar(LEG)
  }
  tweak?.(bones)
  root.updateMatrixWorld(true)
  return { root, bones }
}

/** writes one instant of a clip straight onto the bones */
function pose(bones: Map<string, THREE.Bone>, clip: THREE.AnimationClip, time: number) {
  for (const track of clip.tracks) {
    const [name, property] = track.name.split('.')
    const bone = bones.get(name)
    if (!bone) continue
    const size = track.getValueSize()
    let i = track.times.length - 1
    while (i > 0 && track.times[i] > time) i--
    const values = track.values.slice(i * size, i * size + size)
    if (property === 'quaternion') bone.quaternion.fromArray(values)
    else if (property === 'position') bone.position.fromArray(values)
  }
}

/** fighting stance: the guard pose that opens the jab, held with a slow breath */
export function stance(jab: THREE.AnimationClip): THREE.AnimationClip {
  const tracks = jab.tracks.map((track) => {
    const first = Array.from(track.values.slice(0, track.getValueSize()))
    if (!track.name.endsWith('.position')) return new THREE.QuaternionKeyframeTrack(track.name, [0, 1.6], [...first, ...first])
    const low = [first[0], first[1], first[2] - 0.014]
    return new THREE.VectorKeyframeTrack(track.name, [0, 0.8, 1.6], [...first, ...low, ...first])
  })
  return new THREE.AnimationClip('Stance', 1.6, tracks)
}

type Vec = [number, number, number]

/** one moment of a kick, described in the fighter's own space: x left, y up, z forward */
interface Key {
  at: number
  /** point a limb (bone -> its child) this way */
  aim?: Record<string, Vec>
  /** extra turn of a bone about the body axes, in radians */
  turn?: Record<string, Vec>
}

const CHILD: Record<string, string> = { thigh_r: 'calf_r', calf_r: 'foot_r', foot_r: 'ball_r', thigh_l: 'calf_l', calf_l: 'foot_l', foot_l: 'ball_l' }

const KICKS: Record<string, { length: number; keys: Key[] }> = {
  Kick_Front: {
    length: 0.75,
    keys: [
      { at: 0 },
      { at: 0.13, aim: { thigh_r: [0, -0.3, 0.95], calf_r: [0, -1, -0.15] }, turn: { spine_01: [-0.12, 0, 0] } },
      { at: 0.26, aim: { thigh_r: [0, 0.05, 1], calf_r: [0, 0.12, 1], foot_r: [0, 0.6, 0.8] }, turn: { spine_01: [-0.25, 0, 0] } },
      { at: 0.42, aim: { thigh_r: [0, 0.02, 1], calf_r: [0, 0.05, 1], foot_r: [0, 0.5, 0.86] }, turn: { spine_01: [-0.22, 0, 0] } },
      { at: 0.75 },
    ],
  },
  Kick_High: {
    length: 0.85,
    keys: [
      { at: 0 },
      { at: 0.16, aim: { thigh_r: [-0.45, -0.15, 0.88], calf_r: [-0.7, -0.7, -0.1] }, turn: { pelvis: [0, 0.35, 0], spine_01: [-0.15, 0, 0] } },
      { at: 0.32, aim: { thigh_r: [-0.08, 0.68, 0.73], calf_r: [0.02, 0.72, 0.69], foot_r: [0.05, 0.85, 0.52] }, turn: { pelvis: [0, 0.6, 0], spine_01: [-0.42, 0, 0.1] } },
      { at: 0.48, aim: { thigh_r: [0.12, 0.62, 0.77], calf_r: [0.3, 0.6, 0.74], foot_r: [0.3, 0.75, 0.59] }, turn: { pelvis: [0, 0.6, 0], spine_01: [-0.38, 0, 0.1] } },
      { at: 0.85 },
    ],
  },
  Kick_Axe: {
    length: 0.95,
    keys: [
      { at: 0 },
      { at: 0.24, aim: { thigh_r: [0, 0.96, 0.28], calf_r: [0, 0.99, 0.12], foot_r: [0, 0.6, 0.8] }, turn: { spine_01: [-0.3, 0, 0] } },
      { at: 0.34, aim: { thigh_r: [0, 0.8, 0.6], calf_r: [0, 0.8, 0.6] }, turn: { spine_01: [-0.2, 0, 0] } },
      { at: 0.46, aim: { thigh_r: [0, -0.4, 0.92], calf_r: [0, -0.55, 0.84], foot_r: [0, -0.1, 1] }, turn: { spine_01: [0.3, 0, 0] } },
      { at: 0.62, aim: { thigh_r: [0, -0.55, 0.84], calf_r: [0, -0.8, 0.6] }, turn: { spine_01: [0.25, 0, 0] } },
      { at: 0.95 },
    ],
  },
  Kick_Fly: {
    length: 0.6,
    keys: [
      { at: 0 },
      {
        at: 0.18,
        aim: { thigh_r: [0, -0.28, 0.96], calf_r: [0, -0.25, 0.97], foot_r: [0, 0.35, 0.94], thigh_l: [0.25, -0.55, 0.8], calf_l: [0.1, -0.35, -0.93] },
        turn: { spine_01: [-0.45, 0, 0] },
      },
      {
        at: 0.6,
        aim: { thigh_r: [0, -0.28, 0.96], calf_r: [0, -0.25, 0.97], foot_r: [0, 0.35, 0.94], thigh_l: [0.25, -0.55, 0.8], calf_l: [0.1, -0.35, -0.93] },
        turn: { spine_01: [-0.45, 0, 0] },
      },
    ],
  },
}

export const KICK_CLIPS = Object.keys(KICKS)

/** turns the kick descriptions into ordinary clips, starting and ending in the stance */
export function kicks(rig: Rig, stanceClip: THREE.AnimationClip): THREE.AnimationClip[] {
  pose(rig.bones, stanceClip, 0)
  const home = new Map([...rig.bones].map(([name, b]) => [name, b.quaternion.clone()]))
  const hips = rig.bones.get('pelvis')!.position.clone()
  const animated = stanceClip.tracks.filter((t) => t.name.endsWith('.quaternion')).map((t) => t.name.split('.')[0])

  return Object.entries(KICKS).map(([name, kick]) => {
    const frames = kick.keys.map((key) => {
      for (const [n, q] of home) rig.bones.get(n)!.quaternion.copy(q)
      rig.root.updateMatrixWorld(true)
      // parents come before children in the map, so each bone is edited on top of its corrected parent
      for (const [bone, node] of rig.bones) {
        const turn = key.turn?.[bone]
        const aim = key.aim?.[bone]
        if (!turn && !aim) continue
        const world = node.getWorldQuaternion(new THREE.Quaternion())
        if (turn) world.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'YXZ')))
        if (aim) {
          const child = rig.bones.get(CHILD[bone])!
          node.updateWorldMatrix(true, true)
          const now = child.getWorldPosition(new THREE.Vector3()).sub(node.getWorldPosition(new THREE.Vector3())).normalize()
          world.premultiply(new THREE.Quaternion().setFromUnitVectors(now, new THREE.Vector3(...aim).normalize()))
        }
        node.quaternion.copy(node.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world))
        node.updateWorldMatrix(false, true)
      }
      return new Map(animated.map((n) => [n, rig.bones.get(n)!.quaternion.clone()]))
    })
    const times = kick.keys.map((k) => k.at)
    const tracks: THREE.KeyframeTrack[] = animated.map((n) => new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, times, frames.flatMap((f) => f.get(n)!.toArray())))
    tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', [0, kick.length], [...hips.toArray(), ...hips.toArray()]))
    return new THREE.AnimationClip(name, kick.length, tracks)
  })
}

/**
 * Fits the recorded hip movement to the longer legs. The whole figure is raised by LIFT, so standing poses keep
 * their pelvis height while crouches, falls and strides scale with the leg. The skeleton's own up axis is z.
 */
function rehip(clip: THREE.AnimationClip) {
  const track = clip.tracks.find((t) => t.name === 'pelvis.position')
  if (!track) return clip
  const k = (HIPS + LIFT) / HIPS
  const values = Float32Array.from(track.values)
  for (let i = 0; i < values.length; i += 3) {
    values[i] *= k
    values[i + 1] *= k
    values[i + 2] = values[i + 2] * k - LIFT
  }
  track.values = values
  return clip
}

/** reads the motion file once; every fighter shares what it returns */
export function readMotions(gltf: GLTF): Motions {
  const tpose = gltf.animations.find((a) => a.name === 'A_TPose')!
  const clips = new Map(gltf.animations.filter((a) => a !== tpose).map((a) => [a.name, a]))
  const motions: Motions = { template: gltf.scene, tpose, clips, raw: [] }
  const guard = stance(clips.get('Punch_Jab')!)
  clips.set('Stance', guard)
  for (const kick of kicks(createRig(motions), guard)) clips.set(kick.name, kick)
  motions.raw = [...clips.values()]
  for (const [name, clip] of clips) clips.set(name, rehip(clip.clone()))
  return motions
}
