/** Plays the mannequin's motion capture on a VRM skeleton, whatever its proportions. */
import * as THREE from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm'

/** Universal Animation Library bone -> VRM humanoid bone */
const BONES: Record<string, string> = { pelvis: 'hips', spine_01: 'spine', spine_02: 'chest', spine_03: 'upperChest', neck_01: 'neck', Head: 'head' }
for (const [s, side] of [['l', 'left'], ['r', 'right']]) {
  Object.assign(BONES, {
    [`clavicle_${s}`]: `${side}Shoulder`, [`upperarm_${s}`]: `${side}UpperArm`, [`lowerarm_${s}`]: `${side}LowerArm`, [`hand_${s}`]: `${side}Hand`,
    [`thigh_${s}`]: `${side}UpperLeg`, [`calf_${s}`]: `${side}LowerLeg`, [`foot_${s}`]: `${side}Foot`, [`ball_${s}`]: `${side}Toes`,
    [`thumb_01_${s}`]: `${side}ThumbMetacarpal`, [`thumb_02_${s}`]: `${side}ThumbProximal`, [`thumb_03_${s}`]: `${side}ThumbDistal`,
  })
  for (const [finger, name] of [['index', 'Index'], ['middle', 'Middle'], ['ring', 'Ring'], ['pinky', 'Little']]) {
    Object.assign(BONES, { [`${finger}_01_${s}`]: `${side}${name}Proximal`, [`${finger}_02_${s}`]: `${side}${name}Intermediate`, [`${finger}_03_${s}`]: `${side}${name}Distal` })
  }
}

interface Rest {
  bone: Map<string, { inverse: THREE.Quaternion; parent: THREE.Quaternion }>
  hips: THREE.Vector3
  hipsParent: THREE.Matrix4
}

export interface AnimationSource {
  clips: THREE.AnimationClip[]
  rest: Rest
}

/** pose the source skeleton in its T-pose clip and remember that pose: VRM's rest pose is a T-pose too */
export function readSource(gltf: GLTF, clips: THREE.AnimationClip[]): AnimationSource {
  const tpose = gltf.animations.find((a) => a.name === 'A_TPose')
  const mixer = new THREE.AnimationMixer(gltf.scene)
  if (tpose) mixer.clipAction(tpose).play()
  mixer.update(0)
  gltf.scene.updateMatrixWorld(true)

  const rest: Rest = { bone: new Map(), hips: new THREE.Vector3(), hipsParent: new THREE.Matrix4() }
  for (const name of Object.keys(BONES)) {
    const node = gltf.scene.getObjectByName(name)
    if (!node?.parent) continue
    rest.bone.set(name, {
      inverse: node.getWorldQuaternion(new THREE.Quaternion()).invert(),
      parent: node.parent.getWorldQuaternion(new THREE.Quaternion()),
    })
    if (name === 'pelvis') {
      node.getWorldPosition(rest.hips)
      rest.hipsParent.copy(node.parent.matrixWorld)
    }
  }
  mixer.stopAllAction()
  return { clips, rest }
}

export function retarget(source: AnimationSource, vrm: VRM): Map<string, THREE.AnimationClip> {
  const { rest } = source
  const flip = vrm.meta?.metaVersion === '0' // VRM 0 models face the other way
  const hipsNode = vrm.humanoid.getNormalizedBoneNode('hips')!
  const hipsHome = hipsNode.position.clone()
  const scale = (vrm.humanoid.normalizedRestPose.hips?.position?.[1] ?? hipsHome.y) / rest.hips.y
  const q = new THREE.Quaternion()
  const v = new THREE.Vector3()
  const out = new Map<string, THREE.AnimationClip>()

  for (const clip of source.clips) {
    const tracks: THREE.KeyframeTrack[] = []
    for (const track of clip.tracks) {
      const [boneName, property] = track.name.split('.')
      const target = BONES[boneName]
      const info = rest.bone.get(boneName)
      const node = target && vrm.humanoid.getNormalizedBoneNode(target as VRMHumanBoneName)
      if (!node || !info) continue
      if (property === 'quaternion') {
        const values = Float32Array.from(track.values)
        for (let i = 0; i < values.length; i += 4) {
          q.fromArray(values, i).premultiply(info.parent).multiply(info.inverse)
          if (flip) q.set(-q.x, q.y, -q.z, q.w)
          q.toArray(values, i)
        }
        tracks.push(new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`, Array.from(track.times), Array.from(values)))
      } else if (property === 'position' && boneName === 'pelvis') {
        const values = Float32Array.from(track.values)
        for (let i = 0; i < values.length; i += 3) {
          v.fromArray(values, i).applyMatrix4(rest.hipsParent).sub(rest.hips).multiplyScalar(scale)
          if (flip) v.set(-v.x, v.y, -v.z)
          v.add(hipsHome).toArray(values, i)
        }
        tracks.push(new THREE.VectorKeyframeTrack(`${node.name}.position`, Array.from(track.times), Array.from(values)))
      }
    }
    out.set(clip.name, new THREE.AnimationClip(clip.name, clip.duration, tracks))
  }
  return out
}
