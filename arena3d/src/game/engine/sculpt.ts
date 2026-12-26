/** Building blocks for the hand made fighters: cel shaded materials, lofted shapes, and cloth that moves. */
import * as THREE from 'three'

// ---------------------------------------------------------------- materials

let ramp: THREE.DataTexture | null = null

function gradient() {
  if (ramp) return ramp
  const data = new Uint8Array([120, 120, 130, 255, 185, 185, 190, 255, 255, 255, 255, 255])
  ramp = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat)
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter
  ramp.needsUpdate = true
  return ramp
}

/** flat anime shading with a coloured light catching the edges */
export function toon(color: THREE.ColorRepresentation, rim: THREE.ColorRepresentation, options: { painted?: boolean; map?: THREE.Texture } = {}) {
  const material = new THREE.MeshToonMaterial({ color, gradientMap: gradient(), vertexColors: !!options.painted, side: THREE.DoubleSide, map: options.map ?? null })
  const rimColor = new THREE.Color(rim)
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: rimColor }
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 rimColor;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += rimColor * pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0) * 0.45;')
  }
  material.customProgramCacheKey = () => 'fighter-toon'
  return material
}

/** unlit and brighter than white, so the bloom pass picks it up */
export const glowing = (color: THREE.ColorRepresentation, strength = 1.6) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide })

const inks = new Map<number, THREE.MeshBasicMaterial>()

/** the black line around a shape: its back faces, pushed out along the normals. Hair takes a finer one. */
export function outlineMaterial(width = 0.006) {
  let ink = inks.get(width)
  if (ink) return ink
  ink = new THREE.MeshBasicMaterial({ color: '#140e1c', side: THREE.BackSide })
  ink.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed += normalize(normal) * ${width.toFixed(4)};`)
  }
  ink.customProgramCacheKey = () => `fighter-ink-${width}`
  inks.set(width, ink)
  return ink
}

export const HAIRLINE = 0.0028
export const isOutline = (material: THREE.Material) => [...inks.values()].includes(material as THREE.MeshBasicMaterial)

/** shared by every fighter; the arena frees them when it closes */
export function disposeShared() {
  ramp?.dispose()
  for (const ink of inks.values()) ink.dispose()
  inks.clear()
  ramp = null
}

// ---------------------------------------------------------------- lofted shapes

export interface Ring {
  /** centre */
  c: THREE.Vector3
  /** half width across */
  u: number
  /** half depth towards the reference direction, and away from it */
  v: number
  back?: number
  /** swells or dents the surface around the ring: 0 leaves it, 0.1 is a tenth further out */
  bump?: (angle: number) => number
  color: (angle: number) => THREE.Color
  /** skinned shapes: two bones and how much of the second one */
  skin?: [number, number, number]
}

/**
 * A tube through the rings. Angle 0 faces `ref` (the front), rising towards the fighter's side.
 * `arc` leaves the tube open, for jackets and armour plates.
 */
export function loft(rings: Ring[], ref: THREE.Vector3, segments = 20, { arc = [0, Math.PI * 2] as [number, number], caps = true } = {}) {
  const closed = arc[1] - arc[0] > Math.PI * 2 - 1e-6
  const columns = closed ? segments : segments + 1
  const positions: number[] = []
  const colors: number[] = []
  const skinIndex: number[] = []
  const skinWeight: number[] = []
  const indices: number[] = []
  const dir = new THREE.Vector3()
  const front = new THREE.Vector3()
  const side = new THREE.Vector3()
  const p = new THREE.Vector3()

  const push = (at: THREE.Vector3, color: THREE.Color, skin?: Ring['skin']) => {
    positions.push(at.x, at.y, at.z)
    colors.push(color.r, color.g, color.b)
    const [a, b, w] = skin ?? [0, 0, 0]
    skinIndex.push(a, b, 0, 0)
    skinWeight.push(1 - w, w, 0, 0)
  }

  rings.forEach((ring, i) => {
    // rings may sit on top of each other (a sharp colour change), so look past them for a direction
    let a = i
    let b = i
    do {
      a = Math.max(0, a - 1)
      b = Math.min(rings.length - 1, b + 1)
      dir.subVectors(rings[b].c, rings[a].c)
    } while (dir.lengthSq() < 1e-6 && (a > 0 || b < rings.length - 1))
    dir.normalize()
    front.copy(ref).addScaledVector(dir, -ref.dot(dir)).normalize()
    side.crossVectors(front, dir)
    for (let s = 0; s < columns; s++) {
      const angle = arc[0] + (s / segments) * (arc[1] - arc[0])
      const depth = Math.cos(angle) >= 0 ? ring.v : (ring.back ?? ring.v)
      const out = 1 + (ring.bump?.(angle) ?? 0)
      p.copy(ring.c).addScaledVector(front, Math.cos(angle) * depth * out).addScaledVector(side, Math.sin(angle) * ring.u * out)
      push(p, ring.color(angle), ring.skin)
    }
  })

  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < segments; s++) {
      const a = i * columns + s
      const b = i * columns + ((s + 1) % columns)
      indices.push(a, a + columns, b, b, a + columns, b + columns)
    }
  }
  if (caps && closed) {
    for (const [i, flip] of [[0, true], [rings.length - 1, false]] as const) {
      const centre = positions.length / 3
      push(rings[i].c, rings[i].color(0), rings[i].skin)
      for (let s = 0; s < segments; s++) {
        const a = i * columns + s
        const b = i * columns + ((s + 1) % columns)
        indices.push(...(flip ? [centre, a, b] : [centre, b, a]))
      }
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** a tapering, curved blade of hair or a horn, from `root` along a bend to `tip` */
export function spike(root: THREE.Vector3, bend: THREE.Vector3, tip: THREE.Vector3, width: number, flat: number, from: THREE.ColorRepresentation, to: THREE.ColorRepresentation) {
  const curve = new THREE.QuadraticBezierCurve3(root, bend, tip)
  const a = new THREE.Color(from)
  const b = new THREE.Color(to)
  const rings: Ring[] = Array.from({ length: 8 }, (_, i) => {
    const t = i / 7
    const color = a.clone().lerp(b, t * t)
    if (i === 2) color.offsetHSL(0, 0, 0.055)
    const r = width * (1 - t) ** 0.75 + 0.0015
    return { c: curve.getPoint(t), u: r, v: r * flat, color: () => color }
  })
  return loft(rings, bend.clone().sub(root).cross(tip.clone().sub(root)).lengthSq() > 1e-8 ? bend.clone().sub(root).cross(tip.clone().sub(root)).normalize() : new THREE.Vector3(0, 0, 1), 7)
}

/** merge lofted shapes so a whole figure draws in one call */
export function merge(parts: THREE.BufferGeometry[]) {
  const total = parts.reduce((n, g) => n + g.getAttribute('position').count, 0)
  const out = new THREE.BufferGeometry()
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['skinIndex', 4], ['skinWeight', 4]] as const) {
    const array = name === 'skinIndex' ? new Uint16Array(total * size) : new Float32Array(total * size)
    let offset = 0
    for (const part of parts) {
      array.set(part.getAttribute(name).array as Float32Array, offset)
      offset += part.getAttribute(name).array.length
    }
    out.setAttribute(name, new THREE.BufferAttribute(array, size))
  }
  const indices: number[] = []
  let base = 0
  for (const part of parts) {
    for (const i of part.getIndex()!.array) indices.push(i + base)
    base += part.getAttribute('position').count
    part.dispose()
  }
  out.setIndex(indices)
  return out
}

// ---------------------------------------------------------------- cloth and hair

export interface StrandSpec {
  /** where each column is pinned, in the bind pose */
  tops: THREE.Vector3[]
  /** direction and length of the cloth as it hangs at rest */
  fall: THREE.Vector3
  length: number
  rows?: number
  /** half thickness along the length: given, the strand is a round tube (hair, scarf) */
  radius?: (t: number) => number
  /** for flat cloth: how much wider it gets towards the hem */
  flare?: number
  color: THREE.ColorRepresentation
  hem?: THREE.ColorRepresentation
  /** 0 floats freely, 1 is rigid */
  stiffness?: number
  /** keep it from swinging through the body */
  stay?: 'back' | 'front'
}

/** a chain (or several side by side) of points pinned to a bone, swinging with simple physics */
export class Strand {
  readonly mesh: THREE.Mesh
  private readonly rows: number
  private readonly columns: number
  private readonly pins: THREE.Vector3[]
  private readonly rest: THREE.Vector3[][]
  private readonly forward: THREE.Vector3
  private points: THREE.Vector3[][] = []
  private previous: THREE.Vector3[][] = []
  private anchor = new THREE.Vector3()
  private started = false

  constructor(private bone: THREE.Object3D, private spec: StrandSpec, rim: THREE.ColorRepresentation) {
    bone.updateWorldMatrix(true, false)
    this.rows = (spec.rows ?? 6) + 1
    this.columns = spec.tops.length
    this.pins = spec.tops.map((t) => bone.worldToLocal(t.clone()))
    const fall = spec.fall.clone().normalize()
    const step = spec.length / (this.rows - 1)
    const middle = spec.tops.reduce((s, t) => s.add(t), new THREE.Vector3()).divideScalar(this.columns)
    this.rest = spec.tops.map((top) =>
      Array.from({ length: this.rows }, (_, r) => {
        const wide = 1 + ((spec.flare ?? 1) - 1) * (r / (this.rows - 1))
        const at = middle.clone().add(top.clone().sub(middle).multiplyScalar(wide)).addScaledVector(fall, r * step)
        return bone.worldToLocal(at)
      }),
    )
    this.forward = bone.worldToLocal(spec.tops[0].clone().add(new THREE.Vector3(0, 0, 1))).sub(this.pins[0]).normalize()

    const around = spec.radius ? 7 : 1
    const count = spec.radius ? this.rows * around : this.rows * this.columns
    const colors = new Float32Array(count * 3)
    const top = new THREE.Color(spec.color)
    const hem = new THREE.Color(spec.hem ?? spec.color)
    for (let i = 0; i < count; i++) {
      const r = spec.radius ? Math.floor(i / around) : Math.floor(i / this.columns)
      top.clone().lerp(hem, (r / (this.rows - 1)) ** 2).toArray(colors, i * 3)
    }
    const indices: number[] = []
    const across = spec.radius ? around : this.columns
    for (let r = 0; r < this.rows - 1; r++) {
      for (let c = 0; c < (spec.radius ? around : across - 1); c++) {
        const a = r * across + c
        const b = r * across + ((c + 1) % across)
        indices.push(a, b, a + across, b, b + across, a + across)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    this.mesh = new THREE.Mesh(geometry, toon('#ffffff', rim, { painted: true }))
    this.mesh.frustumCulled = false
    if (spec.radius) {
      const line = new THREE.Mesh(geometry, outlineMaterial(HAIRLINE))
      line.frustumCulled = false
      this.mesh.add(line)
    }
  }

  update(dt: number) {
    this.bone.updateWorldMatrix(true, false)
    const world = this.bone.matrixWorld
    const scale = this.bone.getWorldScale(new THREE.Vector3()).x
    const step = (this.spec.length / (this.rows - 1)) * scale
    const now = this.pins[0].clone().applyMatrix4(world)
    // a teleport must not whip the cloth across the arena
    const jumped = !this.started || now.distanceTo(this.anchor) > 0.45
    this.anchor.copy(now)
    this.started = true
    const h = Math.min(dt, 1 / 30)
    const stiff = 1 - (1 - (this.spec.stiffness ?? 0.12)) ** (h * 60)

    for (let c = 0; c < this.columns; c++) {
      if (jumped) {
        this.points[c] = this.rest[c].map((p) => p.clone().applyMatrix4(world))
        this.previous[c] = this.points[c].map((p) => p.clone())
        continue
      }
      const chain = this.points[c]
      chain[0].copy(this.pins[c]).applyMatrix4(world)
      for (let r = 1; r < this.rows && h > 0; r++) {
        const p = chain[r]
        const was = this.previous[c][r]
        const velocity = p.clone().sub(was).multiplyScalar(0.88)
        was.copy(p)
        p.add(velocity)
        p.y -= 3.2 * h * h
        p.lerp(this.rest[c][r].clone().applyMatrix4(world), stiff)
        if (this.spec.stay) {
          const local = this.bone.worldToLocal(p.clone())
          const depth = local.clone().sub(this.pins[c]).dot(this.forward)
          const past = this.spec.stay === 'back' ? Math.max(0, depth - 0.01) : Math.min(0, depth + 0.01)
          if (past) p.copy(local.addScaledVector(this.forward, -past).applyMatrix4(world))
        }
        p.sub(chain[r - 1]).setLength(step).add(chain[r - 1])
        if (p.y < 0.02) p.y = 0.02
      }
    }
    this.shape(scale)
  }

  private shape(scale: number) {
    const geometry = this.mesh.geometry
    const position = geometry.getAttribute('position') as THREE.BufferAttribute
    if (this.spec.radius) {
      const chain = this.points[0]
      const dir = new THREE.Vector3()
      const side = new THREE.Vector3()
      const up = new THREE.Vector3()
      for (let r = 0; r < this.rows; r++) {
        dir.subVectors(chain[Math.min(this.rows - 1, r + 1)], chain[Math.max(0, r - 1)]).normalize()
        side.set(1, 0, 0).addScaledVector(dir, -dir.x)
        if (side.lengthSq() < 0.01) side.set(0, 0, 1)
        side.normalize()
        up.crossVectors(dir, side)
        const radius = this.spec.radius(r / (this.rows - 1)) * scale
        for (let s = 0; s < 7; s++) {
          const a = (s / 7) * Math.PI * 2
          const at = chain[r].clone().addScaledVector(side, Math.cos(a) * radius).addScaledVector(up, Math.sin(a) * radius)
          position.setXYZ(r * 7 + s, at.x, at.y, at.z)
        }
      }
    } else {
      for (let r = 0; r < this.rows; r++) for (let c = 0; c < this.columns; c++) position.setXYZ(r * this.columns + c, this.points[c][r].x, this.points[c][r].y, this.points[c][r].z)
    }
    position.needsUpdate = true
    geometry.computeVertexNormals()
  }
}
