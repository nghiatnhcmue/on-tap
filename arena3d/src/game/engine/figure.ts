/** Builds a fighter around the motion capture skeleton: body, head, then whatever the design dresses it in. */
import * as THREE from 'three'
import { LIFT, createRig, type Motions } from './rig'
import type { Body, Joint } from './body'
import { faceTextures, type Expression, type FaceStyle } from './face'
import { HAIRLINE, Strand, glowing, isOutline, loft, merge, outlineMaterial, spike, toon, type Ring, type StrandSpec } from './sculpt'

export type Part = 'torso' | 'arm' | 'leg' | 'hand' | 'foot' | 'neck'
export type Limb = 'torso' | 'armL' | 'armR' | 'legL' | 'legR'
type Vec = [number, number, number]

export interface Design {
  scale: number
  /** thickness of the limbs */
  build: number
  shoulders: number
  female?: boolean
  /** how much the muscles stand out, 1 by default */
  muscle?: number
  skin: string
  /** edge light, the fighter's colour */
  rim: string
  face: FaceStyle
  /** colour of the body itself, so tight clothes need no extra geometry. t runs along the part, angle 0 is the front */
  paint: (part: Part, t: number, angle: number) => string
  /** places along a part where the colour changes sharply */
  cuts?: Partial<Record<Part, number[]>>
  wear: (kit: Kit) => void
}

export interface Kit {
  /** a second skin over part of the body: jackets, armour plates, belts, cuffs */
  shell: (limb: Limb, from: number, to: number, grow: number | ((t: number) => number), color: string, options?: { arc?: [number, number] }) => void
  /** carries a piece built in bind pose coordinates on a bone */
  attach: <T extends THREE.Object3D>(bone: string, object: T) => T
  /** a cel shaded, outlined piece */
  piece: (geometry: THREE.BufferGeometry, color: string, outline?: boolean) => THREE.Mesh
  glow: (geometry: THREE.BufferGeometry, color: string, strength?: number) => THREE.Mesh
  /** a point on the trunk at height y; angle 0 is the front, `grow` lifts it off the skin */
  surface: (y: number, angle: number, grow: number) => THREE.Vector3
  /** where a joint is in the bind pose */
  at: (bone: string) => THREE.Vector3
  head: { centre: THREE.Vector3; radii: THREE.Vector3; on: (dir: Vec, out?: number) => THREE.Vector3 }
  /** the hair that covers the scalp; `low` is how far down the back it reaches, -1 to 1 */
  cap: (color: string, low?: number) => void
  /** one lock of hair growing out of the skull at `dir`, sweeping `toward` */
  lock: (dir: Vec, toward: Vec, length: number, width: number, from: string, to?: string) => void
  strand: (bone: string, spec: StrandSpec) => void
  /** adds a piece that follows the fighter but no bone */
  float: <T extends THREE.Object3D>(object: T) => T
  /** something that turns or floats on its own */
  animate: (step: (time: number) => void) => void
}

/** piecewise linear lookup */
function curve(table: number[][], t: number, column = 1) {
  if (t <= table[0][0]) return table[0][column]
  for (let i = 1; i < table.length; i++) {
    if (t <= table[i][0]) {
      const k = (t - table[i - 1][0]) / (table[i][0] - table[i - 1][0])
      return table[i - 1][column] + (table[i][column] - table[i - 1][column]) * k
    }
  }
  return table[table.length - 1][column]
}

/** samples between two ends, with a doubled ring wherever the colour changes */
function stations(from: number, to: number, step: number, cuts: number[] = []) {
  const n = Math.max(1, Math.ceil((to - from) / step))
  const list = Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n)
  for (const cut of cuts) if (cut > from && cut < to) list.push(cut - 0.0015, cut + 0.0015)
  return list.sort((a, b) => a - b)
}

// half width, front depth, back depth and forward offset of the trunk at each height
const TORSO_M = [
  [0.855, 0.085, 0.068, 0.075, -0.035], [0.9, 0.145, 0.095, 0.11, -0.035], [0.97, 0.146, 0.098, 0.108, -0.03],
  [1.06, 0.126, 0.092, 0.09, -0.018], [1.15, 0.138, 0.104, 0.09, -0.008], [1.25, 0.168, 0.122, 0.098, -0.002],
  [1.34, 0.19, 0.128, 0.105, -0.005], [1.42, 0.19, 0.108, 0.1, -0.008], [1.458, 0.158, 0.09, 0.092, -0.012], [1.485, 0.108, 0.07, 0.08, -0.012], [1.51, 0.07, 0.056, 0.064, -0.01], [1.53, 0.05, 0.048, 0.052, -0.01],
]
const TORSO_F = [
  [0.855, 0.09, 0.07, 0.08, -0.035], [0.9, 0.158, 0.092, 0.118, -0.035], [0.97, 0.156, 0.092, 0.113, -0.03],
  [1.07, 0.106, 0.078, 0.078, -0.016], [1.15, 0.11, 0.086, 0.078, -0.008], [1.24, 0.13, 0.11, 0.084, -0.002],
  [1.31, 0.14, 0.11, 0.09, -0.002], [1.37, 0.147, 0.102, 0.092, -0.006], [1.43, 0.15, 0.09, 0.088, -0.01], [1.46, 0.122, 0.074, 0.08, -0.012], [1.49, 0.075, 0.056, 0.062, -0.012], [1.525, 0.042, 0.042, 0.044, -0.01],
]
const ARM = [[-0.22, 0.045], [-0.07, 0.064], [0.04, 0.069], [0.15, 0.057], [0.28, 0.056], [0.4, 0.049], [0.48, 0.04], [0.55, 0.043], [0.62, 0.05], [0.73, 0.043], [0.89, 0.031], [1, 0.028]]
const LEG_M = [[-0.08, 0.066], [0, 0.092], [0.1, 0.088], [0.25, 0.074], [0.4, 0.058], [0.48, 0.052], [0.55, 0.055], [0.65, 0.061], [0.76, 0.051], [0.9, 0.037], [1, 0.036]]
const LEG_F = [[-0.08, 0.068], [0, 0.095], [0.1, 0.09], [0.25, 0.071], [0.4, 0.051], [0.48, 0.044], [0.55, 0.045], [0.65, 0.05], [0.76, 0.041], [0.9, 0.03], [1, 0.03]]

export const torsoT = (y: number) => (y - 0.855) / 0.65

const bell = (x: number, width: number) => Math.exp(-((x / width) ** 2))
const fromFront = (a: number) => Math.min(a % (Math.PI * 2), Math.PI * 2 - (a % (Math.PI * 2)))

/** the swell of muscle over the trunk at height y and angle d from the front */
function torsoRelief(y: number, d: number, female: boolean) {
  const spine = -0.05 * bell(Math.PI - d, 0.13) * bell(y - 1.22, 0.2)
  const blades = 0.06 * bell(d - 2.5, 0.35) * bell(y - 1.36, 0.06)
  const glutes = (female ? 0.07 : 0.08) * bell(d - 2.68, 0.36) * bell(y - 0.93, 0.05)
  const collar = 0.035 * bell(d - 0.45, 0.4) * bell(y - 1.455, 0.012)
  const navel = -0.03 * bell(d, 0.1) * bell(y - 1.085, 0.015)
  if (female) return spine + blades + glutes + collar + navel + 0.23 * bell(y - 1.3, y < 1.3 ? 0.034 : 0.048) * bell(d - 0.48, 0.31)
  const pecs = 0.095 * bell(y - 1.34, 0.043) * bell(d - 0.46, 0.4) * (1 - 0.6 * bell(d, 0.09))
  const under = y > 1.05 && y < 1.27
  const abs = under ? 0.032 * bell(d - 0.2, 0.17) * Math.max(0, Math.cos(((y - 1.11) / 0.058) * Math.PI * 2)) : 0
  const centre = under ? -0.022 * bell(d, 0.055) : 0
  const lats = 0.035 * bell(d - 1.6, 0.35) * bell(y - 1.29, 0.08)
  return spine + blades + glutes + collar + navel + pecs + abs + centre + lats
}

/** the painted shadow lines a cel artist would draw on bare skin: 1 leaves the colour alone */
function torsoShade(y: number, d: number, female: boolean) {
  const line = (amount: number) => 1 - amount
  if (female) return line(0.16 * bell(y - 1.262, 0.01) * bell(d - 0.48, 0.3) + 0.2 * bell(y - 1.085, 0.007) * bell(d, 0.08))
  const pec = 0.24 * bell(y - (1.292 + 0.02 * Math.min(1, d)), 0.008) * bell(d - 0.45, 0.42)
  const under = y > 1.06 && y < 1.265
  const middle = under || (y >= 1.265 && y < 1.4) ? 0.16 * bell(d, 0.035) : 0
  const rows = under ? 0.14 * bell(Math.abs(((y - 1.081) % 0.058) - 0.029) - 0.029, 0.006) * bell(d - 0.2, 0.2) : 0
  const sides = under ? 0.13 * bell(d - 0.46, 0.05) : 0
  return line(pec + middle + rows + sides)
}

function armRelief(t: number, up: number, front: number) {
  return (
    0.15 * bell(t - 0.07, 0.11) * (0.5 + 0.5 * Math.max(0, up)) +
    0.13 * bell(t - 0.29, 0.09) * Math.max(0, front) +
    0.12 * bell(t - 0.23, 0.11) * Math.max(0, -front) +
    0.13 * bell(t - 0.505, 0.025) * Math.max(0, -front) +
    0.07 * bell(t - 0.61, 0.08) +
    0.09 * bell(t - 0.985, 0.02) * Math.abs(up)
  )
}

function legRelief(t: number, front: number) {
  return (
    0.09 * bell(t - 0.25, 0.13) * Math.max(0, front) +
    0.07 * bell(t - 0.42, 0.04) * Math.max(0, front) +
    0.14 * bell(t - 0.505, 0.026) * Math.max(0, front) ** 3 +
    0.2 * bell(t - 0.63, 0.075) * Math.max(0, -front) +
    0.1 * bell(t - 0.975, 0.02) * (1 - Math.abs(front))
  )
}

const HURT = new THREE.Color(0.72, 0.08, 0.04)

export class Figure implements Body {
  readonly root: THREE.Group
  /** simulated cloth and hair, placed in world space */
  readonly loose = new THREE.Group()
  readonly bones: Map<string, THREE.Bone>
  readonly clips: Map<string, THREE.AnimationClip>
  readonly mixRoot: THREE.Object3D
  readonly scale: number
  readonly aim: THREE.Vector3
  private materials: THREE.MeshToonMaterial[] = []
  private lit: THREE.Color[] = []
  private strands: Strand[] = []
  private steps: ((time: number) => void)[] = []
  private faces: Record<Expression, THREE.CanvasTexture>
  private faceMaterial: THREE.MeshBasicMaterial
  private time = 0

  constructor(motions: Motions, design: Design) {
    const { root, bones } = createRig(motions, (b) => {
      for (const side of ['l', 'r']) b.get(`upperarm_${side}`)?.position.multiplyScalar(design.shoulders)
    })
    this.root = root
    this.bones = bones
    this.scale = design.scale
    this.clips = motions.clips
    this.mixRoot = root
    // measured while the figure still stands in its T pose, where "forward" is plain +z
    this.aim = new THREE.Vector3(0, 0, 1).applyQuaternion(bones.get('hand_r')!.getWorldQuaternion(new THREE.Quaternion()).invert())

    const list = [...bones.values()]
    const index = new Map(list.map((b, i) => [b.name, i]))
    const at = (name: string) => bones.get(name)!.getWorldPosition(new THREE.Vector3())
    const skeleton = new THREE.Skeleton(list)
    const colors = new Map<string, THREE.Color>()
    const color = (hex: string) => colors.get(hex) ?? colors.set(hex, new THREE.Color(hex)).get(hex)!
    const toonFor = (hex: THREE.ColorRepresentation, options?: { painted?: boolean }) => {
      const m = toon(hex, design.rim, options)
      this.materials.push(m)
      return m
    }

    /** two bones and their mix at position t, from a list of [t, bone] stops */
    const blend = (stops: [number, string][], t: number): [number, number, number] => {
      let i = 0
      while (i < stops.length - 2 && t > stops[i + 1][0]) i++
      const [a, from] = stops[i]
      const [b, to] = stops[i + 1]
      return [index.get(from)!, index.get(to)!, from === to ? 0 : THREE.MathUtils.clamp((t - a) / (b - a), 0, 1)]
    }

    // ---- the shape of every part, also used to lay clothes over it

    const female = !!design.female
    const muscle = design.muscle ?? (female ? 0.45 : 1)
    const darker = new Map<string, THREE.Color>()
    /** bare skin gets its shadow lines, clothes stay flat */
    const shaded = (hex: string, amount: number) => {
      if (hex !== design.skin || amount > 0.985) return color(hex)
      const key = `${hex}${amount.toFixed(2)}`
      let c = darker.get(key)
      if (!c) darker.set(key, (c = color(hex).clone().multiplyScalar(amount)))
      return c
    }
    const torsoRing = (y: number, grow: number, paint: (angle: number) => string): Ring => {
      const table = female ? TORSO_F : TORSO_M
      return {
        c: new THREE.Vector3(0, y, curve(table, y, 4)),
        u: curve(table, y, 1) * (female ? 1 : design.build * 0.5 + 0.5) + grow,
        v: curve(table, y, 2) + grow,
        back: curve(table, y, 3) + grow,
        bump: (a) => torsoRelief(y, fromFront(a), female) * (female ? 1 : muscle),
        color: (a) => shaded(paint(a), torsoShade(y, fromFront(a), female)),
        skin: blend([[0.8, 'pelvis'], [0.98, 'pelvis'], [1.09, 'spine_01'], [1.12, 'spine_01'], [1.21, 'spine_02'], [1.27, 'spine_02'], [1.36, 'spine_03'], [1.7, 'spine_03']], y),
      }
    }
    const limbRing = (kind: 'arm' | 'leg', s: 'l' | 'r', t: number, grow: number, paint: (angle: number) => string): Ring => {
      const arm = kind === 'arm'
      const a = at(arm ? `upperarm_${s}` : `thigh_${s}`)
      const b = at(arm ? `lowerarm_${s}` : `calf_${s}`)
      const c = at(arm ? `hand_${s}` : `foot_${s}`)
      const centre = t <= 0.5 ? a.clone().lerp(b, t * 2) : b.clone().lerp(c, (t - 0.5) * 2)
      if (!arm) centre.z -= 0.012 * Math.max(0, 1 - Math.abs(t - 0.66) * 7)
      const table = arm ? ARM : female ? LEG_F : LEG_M
      const r = curve(table, t) * design.build * (arm && female ? 0.8 : 1) + grow
      return {
        c: centre,
        u: r,
        v: r,
        // angle 0 faces the front; a quarter turn is the top of the left arm and the underside of the right
        bump: (angle) => (arm ? armRelief(t, Math.sin(angle) * (s === 'l' ? 1 : -1), Math.cos(angle)) : legRelief(t, Math.cos(angle))) * muscle,
        color: (angle) => color(paint(angle)),
        skin: arm
          ? blend([[-0.3, `clavicle_${s}`], [-0.1, `clavicle_${s}`], [0.09, `upperarm_${s}`], [0.43, `upperarm_${s}`], [0.57, `lowerarm_${s}`], [0.94, `lowerarm_${s}`], [1.07, `hand_${s}`]], t)
          : blend([[-0.2, 'pelvis'], [-0.05, 'pelvis'], [0.12, `thigh_${s}`], [0.43, `thigh_${s}`], [0.57, `calf_${s}`], [0.93, `calf_${s}`], [1.06, `foot_${s}`]], t),
      }
    }
    const front = new THREE.Vector3(0, 0, 1)
    const up = new THREE.Vector3(0, 1, 0)

    // ---- body

    const body: THREE.BufferGeometry[] = []
    const cuts = design.cuts ?? {}
    body.push(
      loft(stations(0.855, female ? 1.525 : 1.53, 0.011, (cuts.torso ?? []).map((t) => 0.855 + t * 0.65)).map((y) => torsoRing(y, 0, (a) => design.paint('torso', torsoT(y), a))), front, 56),
    )
    const neck = female ? 0.038 : 0.05
    body.push(loft(stations(1.47, 1.61, 0.02).map((y) => ({
      c: new THREE.Vector3(0, y, -0.008),
      u: neck,
      v: neck,
      color: (a: number) => color(design.paint('neck', (y - 1.47) / 0.14, a)),
      skin: blend([[1.47, 'spine_03'], [1.52, 'neck_01'], [1.56, 'neck_01'], [1.61, 'Head']], y),
    })), front, 14))

    for (const s of ['l', 'r'] as const) {
      body.push(loft(stations(-0.2, 1.02, 0.022, cuts.arm).map((t) => limbRing('arm', s, t, 0, (a) => design.paint('arm', t, a))), front, 24))
      body.push(loft(stations(-0.07, 1.02, 0.022, cuts.leg).map((t) => limbRing('leg', s, t, 0, (a) => design.paint('leg', t, a))), front, 26))

      // palm
      const wrist = at(`hand_${s}`)
      const knuckle = at(`index_01_${s}`)
      const little = at(`pinky_01_${s}`)
      const hand: [number, number, number] = [index.get(`hand_${s}`)!, index.get(`hand_${s}`)!, 0]
      const skinned = (t: number) => (a: number) => color(design.paint('hand', t, a))
      const half = Math.abs(knuckle.z - little.z) / 2 + 0.012
      const middle = (knuckle.z + little.z) / 2
      body.push(loft([0, 0.35, 0.7, 1].map((k) => ({
        c: new THREE.Vector3(THREE.MathUtils.lerp(wrist.x, knuckle.x, k), wrist.y, THREE.MathUtils.lerp(wrist.z, middle, Math.min(1, k * 1.6))),
        u: 0.022 - k * 0.004,
        v: THREE.MathUtils.lerp(0.028, half, Math.min(1, k * 1.5)),
        color: skinned(k * 0.5),
        skin: hand,
      })), front, 12))
      for (const finger of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
        const joints = [1, 2, 3].map((n) => at(`${finger}_0${n}_${s}`))
        joints.push(joints[2].clone().add(joints[2].clone().sub(joints[1]).multiplyScalar(0.9)))
        const names = [`hand_${s}`, `${finger}_01_${s}`, `${finger}_02_${s}`, `${finger}_03_${s}`]
        const thick = finger === 'thumb' ? 0.0165 : 0.0128
        const rings: Ring[] = []
        for (let j = 0; j < 3; j++) {
          const bone = index.get(names[j + 1])!
          rings.push({ c: joints[j], u: thick - j * 0.0012, v: thick - j * 0.0012, color: skinned(0.6 + j * 0.13), skin: [index.get(names[j])!, bone, 0.5] })
          rings.push({ c: joints[j].clone().lerp(joints[j + 1], 0.5), u: thick - j * 0.0015 - 0.0006, v: thick - j * 0.0015 - 0.0006, color: skinned(0.66 + j * 0.13), skin: [bone, bone, 0] })
        }
        rings.push({ c: joints[3], u: thick * 0.55, v: thick * 0.55, color: skinned(1), skin: [index.get(names[3])!, index.get(names[3])!, 0] })
        body.push(loft(rings, up, 7))
      }

      // foot: a boot shape from heel to toe
      const ankle = at(`foot_${s}`)
      const ball = at(`ball_${s}`)
      const toe = at(`ball_leaf_${s}`)
      const shoe: number[][] = [
        [ankle.z - 0.056, 0.03, 0.03, 0.056], [ankle.z - 0.032, 0.047, 0.056, 0.062], [ankle.z + 0.03, 0.05, 0.052, 0.058],
        [ball.z - 0.025, 0.052, 0.034, 0.036], [ball.z + 0.03, 0.048, 0.03, 0.032], [toe.z + 0.008, 0.024, 0.019, 0.027],
      ]
      body.push(loft(shoe.map(([z, u, v, y]) => ({
        c: new THREE.Vector3(ankle.x, y - LIFT, z),
        u: u * design.build,
        v,
        back: y - 0.003,
        color: (a: number) => color(fromFront(a) > 2.25 ? '#17131f' : design.paint('foot', (z - ankle.z) / (toe.z - ankle.z), a)),
        skin: blend([[ball.z - 0.04, `foot_${s}`], [ball.z + 0.015, `ball_${s}`]], z),
      })), up, 14))
    }

    const skinnedMesh = (parts: THREE.BufferGeometry[]) => {
      const geometry = merge(parts)
      const mesh = new THREE.SkinnedMesh(geometry, toonFor('#ffffff', { painted: true }))
      const line = new THREE.SkinnedMesh(geometry, outlineMaterial())
      for (const m of [mesh, line]) {
        m.frustumCulled = false
        root.add(m)
        m.bind(skeleton)
      }
    }
    skinnedMesh(body)

    // ---- head

    const centre = at('Head').add(new THREE.Vector3(0, female ? 0.084 : 0.088, 0.012))
    const radii = female ? new THREE.Vector3(0.081, 0.106, 0.093) : new THREE.Vector3(0.086, 0.111, 0.098)
    /** turns a unit sphere into a head with a pointed chin */
    const shapeHead = (geometry: THREE.BufferGeometry, scale: (n: THREE.Vector3) => number = () => 1, features = false) => {
      const position = geometry.getAttribute('position')
      const n = new THREE.Vector3()
      for (let i = 0; i < position.count; i++) {
        n.fromBufferAttribute(position, i).normalize()
        const low = Math.max(0, -n.y)
        const k = scale(n)
        const forward = Math.max(0, n.z)
        let x = n.x * (1 - (female ? 0.48 : 0.3) * low ** 2.4)
        let y = n.y
        // the back of the skull is fuller, the jaw behind the chin tucks in
        let z = n.z * (n.z > 0 ? 1 - 0.04 * low * low : 1 - 0.42 * low * low + 0.07 * Math.max(0, n.y + 0.2))
        if (features && forward > 0) {
          const socket = bell(Math.abs(n.x) - 0.37, 0.16) * bell(n.y + 0.17, 0.12)
          const browRidge = bell(n.y + 0.01, 0.07) * bell(n.x, 0.55)
          const bridge = bell(n.x, 0.06) * bell(n.y + 0.33, 0.1)
          const tip = bell(n.x, 0.085) * bell(n.y + 0.43, 0.055)
          const lips = bell(n.x, 0.16) * bell(n.y + 0.66, 0.05)
          const chin = bell(n.x, 0.17) * bell(n.y + 0.9, 0.11)
          z += forward * (-0.045 * socket + 0.02 * browRidge + 0.05 * bridge + 0.11 * tip + 0.02 * lips + (female ? 0.04 : 0.07) * chin)
          x += Math.sign(n.x) * 0.02 * bell(Math.abs(n.x) - 0.62, 0.18) * bell(n.y + 0.32, 0.14)
          y -= (female ? 0.02 : 0.035) * chin
        }
        position.setXYZ(i, centre.x + x * radii.x * k, centre.y + y * radii.y * k, centre.z + z * radii.z * k)
      }
      geometry.computeVertexNormals()
      return geometry
    }
    const headBone = bones.get('Head')!
    const carry = <T extends THREE.Object3D>(bone: THREE.Object3D, object: T) => {
      root.add(object)
      object.updateWorldMatrix(true, false)
      bone.attach(object)
      return object
    }
    const piece = (geometry: THREE.BufferGeometry, hex: string, outline = true, line?: number) => {
      // lofted shapes carry vertex colours; plain three.js shapes do not
      const mesh = new THREE.Mesh(geometry, toonFor(hex === 'painted' ? '#ffffff' : hex, { painted: hex === 'painted' }))
      if (outline) mesh.add(new THREE.Mesh(geometry, outlineMaterial(line)))
      return mesh
    }

    carry(headBone, piece(shapeHead(new THREE.SphereGeometry(1, 72, 56), undefined, true), design.skin))
    this.faces = faceTextures(design.face)
    this.faceMaterial = new THREE.MeshBasicMaterial({ map: this.faces.neutral, color: '#f4eef2', transparent: true, depthWrite: false })
    const patch = new THREE.SphereGeometry(1, 64, 56, Math.PI / 2 - 1.15, 2.3, 0.3 * Math.PI, 0.62 * Math.PI)
    carry(headBone, new THREE.Mesh(shapeHead(patch, () => 1.012, true), this.faceMaterial))
    for (const x of [-1, 1]) {
      const ear = new THREE.SphereGeometry(1, 10, 8).scale(0.012, 0.027, 0.018).translate(centre.x + x * radii.x * 0.97, centre.y - 0.012, centre.z - 0.008)
      carry(headBone, piece(ear, design.skin))
    }

    // ---- everything the design adds

    const shells: THREE.BufferGeometry[] = []
    const kit: Kit = {
      shell: (limb, from, to, grow, hex, options) => {
        const size = typeof grow === 'number' ? () => grow : grow
        const paint = () => hex
        if (limb === 'torso') {
          shells.push(loft(stations(0.855 + from * 0.65, 0.855 + to * 0.65, 0.011).map((y) => torsoRing(y, size(torsoT(y)), paint)), front, 56, { arc: options?.arc, caps: false }))
        } else {
          const s = limb.endsWith('L') ? 'l' : 'r'
          const kind = limb.startsWith('arm') ? 'arm' : 'leg'
          shells.push(loft(stations(from, to, 0.022).map((t) => limbRing(kind, s, t, size(t), paint)), front, 26, { arc: options?.arc, caps: false }))
        }
      },
      attach: (bone, object) => carry(bones.get(bone)!, object),
      piece,
      glow: (geometry, hex, strength) => new THREE.Mesh(geometry, glowing(hex, strength)),
      surface: (y, angle, grow) => {
        const ring = torsoRing(y, grow, () => design.skin)
        const out = 1 + ring.bump!(angle)
        const depth = Math.cos(angle) >= 0 ? ring.v : (ring.back ?? ring.v)
        return new THREE.Vector3(-Math.sin(angle) * ring.u * out, y, ring.c.z + Math.cos(angle) * depth * out)
      },
      at,
      head: {
        centre,
        radii,
        on: (dir, out = 1) => {
          const n = new THREE.Vector3(...dir).normalize()
          return new THREE.Vector3(centre.x + n.x * radii.x * out, centre.y + n.y * radii.y * out, centre.z + n.z * radii.z * out)
        },
      },
      cap: (hex, low = -0.15) => {
        const scalp = shapeHead(new THREE.SphereGeometry(1, 40, 30), (n) => {
          const face = n.z > 0.28 && n.y < 0.52 - Math.abs(n.x) * 0.25
          const side = n.z > -0.1 && n.y < -0.12
          return face || side || n.y < low ? 0.88 : 1.11
        })
        carry(headBone, piece(scalp, hex))
      },
      lock: (dir, toward, length, width, from, to = from) => {
        const start = kit.head.on(dir, 1.04)
        const way = new THREE.Vector3(...toward).normalize()
        const out = new THREE.Vector3(...dir).normalize()
        const long = length * 0.9
        /** keeps a point of the lock outside the skull */
        const clear = (at: THREE.Vector3, gap: number) => {
          const q = at.clone().sub(centre).divide(radii)
          return q.length() < gap ? q.setLength(gap).multiply(radii).add(centre) : at
        }
        // locks that stick out bend outwards first; locks that fall follow the curve of the head
        const bend = out.dot(way) > 0.2
          ? start.clone().addScaledVector(out.add(way).normalize(), long * 0.6)
          : clear(start.clone().addScaledVector(out.multiplyScalar(0.6).add(way).normalize(), long * 0.55), 1.3)
        const tip = clear(start.clone().addScaledVector(way, long), 1.14)
        // wide, flat locks overlap into a mass of hair instead of separate prongs
        carry(headBone, piece(spike(start, bend, tip, width * 1.4, 0.34, from, to), 'painted', true, HAIRLINE))
      },
      strand: (bone, spec) => {
        const strand = new Strand(bones.get(bone)!, spec, design.rim)
        this.strands.push(strand)
        this.materials.push(strand.mesh.material as THREE.MeshToonMaterial)
        this.loose.add(strand.mesh)
      },
      float: (object) => {
        root.add(object)
        return object
      },
      animate: (step) => this.steps.push(step),
    }
    design.wear(kit)
    if (shells.length) skinnedMesh(shells)
    root.scale.setScalar(design.scale)
    root.position.y = LIFT * design.scale
    this.lit = this.materials.map((m) => m.emissive.clone())
  }

  joint(name: Joint) {
    return this.bones.get(name)
  }

  tint(amount: number) {
    this.materials.forEach((m, i) => m.emissive.copy(this.lit[i]).lerp(HURT, amount * 0.8))
  }

  face(expression: Expression) {
    const map = this.faces[expression]
    if (this.faceMaterial.map !== map) this.faceMaterial.map = map
  }

  update(dt: number) {
    this.time += dt
    for (const step of this.steps) step(this.time)
    for (const strand of this.strands) strand.update(dt)
  }

  dispose() {
    for (const texture of Object.values(this.faces)) texture.dispose()
    for (const group of [this.root, this.loose]) {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const material = mesh.material as THREE.Material | undefined
        if (material && !isOutline(material)) material.dispose()
      })
    }
  }
}
