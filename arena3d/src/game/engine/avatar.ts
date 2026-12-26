import { asset } from '../../host'
/** A fighter loaded from a VRM file. */
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm'
import { retarget, type AnimationSource } from './retarget'
import type { Body, Joint } from './body'
import type { Expression } from './face'

const BONE: Record<Joint, VRMHumanBoneName[]> = {
  Head: ['head'],
  hand_r: ['rightHand'],
  hand_l: ['leftHand'],
  lowerarm_r: ['rightLowerArm'],
  lowerarm_l: ['leftLowerArm'],
  calf_r: ['rightLowerLeg'],
  calf_l: ['leftLowerLeg'],
  ball_r: ['rightToes', 'rightFoot'],
  ball_l: ['leftToes', 'leftFoot'],
}
const HURT = new THREE.Color(1, 0.16, 0.1)
/** the avatars come in all sizes; they are brought into the range a fight can frame */
const SHORTEST = 1.45
const TALLEST = 1.95
const MANNEQUIN = 1.8

/** clips that leave the fighter on the floor, or start there */
const LYING = ['Death01', 'Hit_Knockback', 'LayToIdle']

/**
 * The motions were recorded on a slim body, so a round one would sink into the floor on its back.
 * Poses the knockout, measures how far head and trunk end up below ground and raises the hips by that much.
 */
function restOnFloor(vrm: VRM, clips: Map<string, THREE.AnimationClip>) {
  const death = clips.get('Death01')
  const hips = vrm.humanoid.getNormalizedBoneNode('hips')
  const track = death?.tracks.find((t) => t.name === `${hips?.name}.position`)
  if (!death || !hips || !track) return
  const trunk = new Set<THREE.Object3D | null>((['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'] as const).map((n) => vrm.humanoid.getRawBoneNode(n)))
  const mixer = new THREE.AnimationMixer(vrm.scene)
  const action = mixer.clipAction(death)
  action.setLoop(THREE.LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  mixer.update(death.duration)
  vrm.humanoid.update()
  vrm.scene.updateMatrixWorld(true)

  const heights: number[] = []
  const v = new THREE.Vector3()
  vrm.scene.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return
    o.skeleton.update()
    const { position, skinIndex, skinWeight } = o.geometry.attributes
    for (let i = 0; i < position.count; i += 2) {
      // the bone that moves this vertex the most
      let most = 0
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, most)) most = k
      if (!trunk.has(o.skeleton.bones[skinIndex.getComponent(i, most)])) continue
      o.getVertexPosition(i, v)
      heights.push(v.applyMatrix4(o.matrixWorld).y)
    }
  })
  mixer.stopAllAction()
  mixer.uncacheRoot(vrm.scene)
  vrm.humanoid.update()

  // a few stray points (hair tips, a hat brim) may dip lower than the body itself
  heights.sort((a, b) => a - b)
  const lift = THREE.MathUtils.clamp(-(heights[Math.floor(heights.length * 0.04)] ?? 0), 0, 0.7)
  const standing = hips.position.y
  const lying = track.values[track.values.length - 2]
  if (lift === 0 || standing - lying < 0.05) return
  for (const name of LYING) {
    const values = clips.get(name)?.tracks.find((t) => t.name === track.name)?.values
    if (!values) continue
    // nothing while upright, all of it once down
    for (let i = 1; i < values.length; i += 3) values[i] += lift * THREE.MathUtils.clamp((standing - values[i]) / (standing - lying), 0, 1)
  }
}

class Avatar implements Body {
  readonly root = new THREE.Group()
  readonly mixRoot: THREE.Object3D
  readonly scale: number
  readonly aim = new THREE.Vector3(0, 0, 1)
  private paints: { color: THREE.Color; base: THREE.Color }[] = []

  constructor(
    private vrm: VRM,
    readonly clips: Map<string, THREE.AnimationClip>,
  ) {
    this.mixRoot = vrm.scene
    vrm.scene.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(vrm.scene)
    const height = Math.max(0.3, box.max.y - box.min.y)
    const tall = THREE.MathUtils.clamp(height, SHORTEST, TALLEST)
    this.root.scale.setScalar(tall / height)
    this.scale = tall / MANNEQUIN
    const hand = vrm.humanoid.getRawBoneNode('rightHand')
    if (hand) this.aim.applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert())
    this.root.add(vrm.scene)
    vrm.scene.traverse((o) => {
      o.frustumCulled = false
      const materials = (o as THREE.Mesh).material
      for (const m of Array.isArray(materials) ? materials : materials ? [materials] : []) {
        const color = (m as THREE.MeshBasicMaterial).color
        if (color) this.paints.push({ color, base: color.clone() })
      }
    })
  }

  joint(name: Joint) {
    for (const bone of BONE[name]) {
      const node = this.vrm.humanoid.getRawBoneNode(bone)
      if (node) return node
    }
    return undefined
  }

  face(expression: Expression) {
    const faces = this.vrm.expressionManager
    for (const name of ['angry', 'sad', 'happy', 'blink'] as const) faces?.setValue(name, name === expression ? 1 : 0)
  }

  tint(amount: number) {
    for (const p of this.paints) p.color.copy(p.base).lerp(HURT, amount * 0.55)
  }

  update(dt: number) {
    this.vrm.update(dt)
  }

  dispose() {
    VRMUtils.deepDispose(this.vrm.scene)
  }
}

export async function loadAvatar(model: string, source: AnimationSource, onProgress?: (ratio: number) => void): Promise<Body> {
  const loader = new GLTFLoader()
  loader.register((parser) => new VRMLoaderPlugin(parser))
  const gltf = await loader.loadAsync(asset(`models/${model}.vrm`), (e) => onProgress?.(e.total ? e.loaded / e.total : 0))
  const vrm = gltf.userData.vrm as VRM
  VRMUtils.removeUnnecessaryVertices(gltf.scene)
  VRMUtils.combineSkeletons(gltf.scene)
  // VRM 0 files face away from the camera
  VRMUtils.rotateVRM0(vrm)
  const clips = retarget(source, vrm)
  restOnFloor(vrm, clips)
  return new Avatar(vrm, clips)
}
