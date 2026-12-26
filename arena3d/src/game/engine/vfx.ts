import * as THREE from 'three'
import { glowTexture } from './stages'

interface Effect {
  object: THREE.Object3D
  life: number
  age: number
  update: (k: number, dt: number) => void
}

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false } as const

function drawn(size: number, draw: (g: CanvasRenderingContext2D, size: number) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')
  if (g) draw(g, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** short lived additive sprites, rings, sparks and beams */
export class Vfx {
  readonly group = new THREE.Group()
  private effects: Effect[] = []
  private glow = glowTexture()
  private star = drawn(256, (g, s) => {
    // a jagged comic book burst
    g.translate(s / 2, s / 2)
    g.fillStyle = '#ffffff'
    g.beginPath()
    for (let i = 0; i < 24; i++) {
      const r = i % 2 ? s * (0.09 + (i % 6 === 1 ? 0.05 : 0)) : s * (i % 4 === 0 ? 0.5 : 0.3)
      const a = (i / 24) * Math.PI * 2
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    }
    g.fill()
  })
  private cracks = drawn(512, (g, s) => {
    g.translate(s / 2, s / 2)
    g.strokeStyle = 'rgba(12,8,10,0.92)'
    g.lineCap = 'round'
    const branch = (x: number, y: number, a: number, width: number, steps: number) => {
      for (let i = 0; i < steps; i++) {
        const nx = x + Math.cos(a) * 34
        const ny = y + Math.sin(a) * 34
        g.lineWidth = width * (1 - i / steps) + 1
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(nx, ny)
        g.stroke()
        x = nx
        y = ny
        a += (Math.random() - 0.5) * 0.9
        if (i === 2 && width > 6) branch(x, y, a + 0.9, width * 0.5, 3)
      }
    }
    for (let i = 0; i < 11; i++) branch(0, 0, (i / 11) * Math.PI * 2 + Math.random() * 0.3, 12, 4 + Math.floor(Math.random() * 3))
  })
  private words = new Map<string, THREE.CanvasTexture>()

  private push(object: THREE.Object3D, life: number, update: Effect['update']) {
    this.group.add(object)
    this.effects.push({ object, life, age: 0, update })
  }

  update(dt: number) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i]
      e.age += dt
      if (e.age >= e.life) {
        this.remove(e.object)
        this.effects.splice(i, 1)
      } else e.update(e.age / e.life, dt)
    }
  }

  /** the spiky flash at the point of a punch or kick */
  burst(at: THREE.Vector3, color: string, size = 1) {
    for (const [c, scale, turn, painted] of [[color, 1.25, 0, true], ['#ffffff', 0.8, 0.4, false]] as const) {
      const material = new THREE.SpriteMaterial({ map: this.star, color: c, rotation: Math.random() * Math.PI + turn, ...additive, ...(painted && { blending: THREE.NormalBlending }) })
      const s = new THREE.Sprite(material)
      s.position.copy(at)
      s.scale.setScalar(size * scale * 0.5)
      this.push(s, 0.17, (k) => {
        s.scale.setScalar(size * scale * (0.5 + Math.min(1, k * 2.5) * 0.6))
        material.opacity = 1 - k * k
      })
    }
  }

  /** a sound effect written in the air */
  word(at: THREE.Vector3, text: string, color: string) {
    const key = `${text}${color}`
    let map = this.words.get(key)
    if (!map) {
      map = drawn(384, (g, s) => {
        g.font = 'italic 900 110px "Be Vietnam Pro", system-ui, sans-serif'
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.lineJoin = 'round'
        g.translate(s / 2, s / 2)
        g.lineWidth = 26
        g.strokeStyle = '#140e1c'
        g.strokeText(text, 0, 0, s - 30)
        g.lineWidth = 11
        g.strokeStyle = color
        g.strokeText(text, 0, 0, s - 30)
        g.fillStyle = '#ffffff'
        g.fillText(text, 0, 0, s - 30)
      })
      this.words.set(key, map)
    }
    const material = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false, fog: false, rotation: (Math.random() - 0.5) * 0.5 })
    const s = new THREE.Sprite(material)
    s.position.copy(at)
    this.push(s, 0.55, (k) => {
      s.scale.setScalar(0.95 * (k < 0.15 ? 0.5 + (k / 0.15) * 0.6 : 1.1 - Math.min(0.1, k - 0.15)))
      s.position.y = at.y + k * 0.25
      material.opacity = Math.min(1, (1 - k) * 2.5)
    })
  }

  /** the floor giving way under a heavy blow */
  crack(x: number, size = 2, life = 1.8) {
    const material = new THREE.MeshBasicMaterial({ map: this.cracks, transparent: true, depthWrite: false, fog: false })
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material)
    decal.position.set(x, 0.015, 0)
    decal.rotation.y = Math.random() * Math.PI * 2
    this.push(decal, life, (k) => {
      decal.scale.setScalar(Math.min(1, 0.55 + k * 9))
      material.opacity = Math.min(1, (1 - k) * 2.2)
    })
  }

  /** puffs of dust kicked up from the floor */
  dust(x: number, count = 8, spread = 0.6, color = '#d9cbb8') {
    for (let i = 0; i < count; i++) {
      const s = this.sprite(color, 0.2, new THREE.Vector3(x, 0.08, (Math.random() - 0.5) * 0.4), true)
      const way = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.35, Math.random() - 0.5).normalize()
      const reach = spread * (0.5 + Math.random())
      const size = 0.28 + Math.random() * 0.34
      const from = s.position.clone()
      this.push(s, 0.45 + Math.random() * 0.3, (k) => {
        s.position.copy(from).addScaledVector(way, reach * (1 - (1 - k) ** 2))
        s.scale.setScalar(size * (0.5 + k))
        s.material.opacity = 0.55 * (1 - k)
      })
    }
  }

  /** chips of floor thrown into the air */
  debris(x: number, count = 12, color = '#5b4438') {
    const geometry = new THREE.TetrahedronGeometry(1)
    const g = new THREE.Group()
    const material = new THREE.MeshBasicMaterial({ color, transparent: true })
    const chips = Array.from({ length: count }, () => {
      const chip = new THREE.Mesh(geometry, material)
      chip.scale.setScalar(0.025 + Math.random() * 0.045)
      chip.position.set(x, 0.05, 0)
      g.add(chip)
      return { chip, speed: new THREE.Vector3((Math.random() - 0.5) * 3.4, 2 + Math.random() * 3, (Math.random() - 0.5) * 2.4), spin: Math.random() * 12 }
    })
    this.push(g, 0.9, (k, dt) => {
      material.opacity = Math.min(1, (1 - k) * 3)
      for (const c of chips) {
        c.speed.y -= 11 * dt
        c.chip.position.addScaledVector(c.speed, dt)
        if (c.chip.position.y < 0.02) c.chip.position.y = 0.02
        c.chip.rotation.x += c.spin * dt
        c.chip.rotation.z += c.spin * dt * 0.7
      }
    })
  }

  /**
   * The swoosh behind a fist, a foot or a blade. `edge` gives the two ends of what is moving;
   * the ribbon between successive positions fades out, and only shows while it moves fast.
   */
  trail(edge: (inner: THREE.Vector3, outer: THREE.Vector3) => void, color: string, life: number) {
    const length = 12
    const positions = new Float32Array(length * 6)
    const colors = new Float32Array(length * 6)
    const indices: number[] = []
    for (let i = 0; i < length - 1; i++) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, ...additive })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    const tint = new THREE.Color(color)
    const history: { a: THREE.Vector3; b: THREE.Vector3; force: number }[] = []
    this.push(mesh, life, (k, dt) => {
      const a = new THREE.Vector3()
      const b = new THREE.Vector3()
      edge(a, b)
      const speed = history[0] && dt > 0 ? b.distanceTo(history[0].b) / dt : 0
      // a jump from one place to another is a teleport, not a swing
      const force = speed > 30 ? 0 : THREE.MathUtils.clamp((speed - 1.6) / 5, 0, 1)
      if (dt > 0) history.unshift({ a, b, force })
      history.length = Math.min(history.length, length)
      const fade = Math.min(1, (1 - k) * 4)
      for (let i = 0; i < length; i++) {
        const h = history[Math.min(i, history.length - 1)]
        if (!h) return
        h.a.toArray(positions, i * 6)
        h.b.toArray(positions, i * 6 + 3)
        const glow = h.force * fade * Math.max(0, 1 - i / (length - 1))
        colors.set([tint.r * glow * 0.35, tint.g * glow * 0.35, tint.b * glow * 0.35, tint.r * glow, tint.g * glow, tint.b * glow], i * 6)
      }
      geometry.attributes.position.needsUpdate = true
      geometry.attributes.color.needsUpdate = true
    })
  }

  private remove(object: THREE.Object3D) {
    this.group.remove(object)
    object.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!(o as THREE.Sprite).isSprite) mesh.geometry?.dispose()
      const material = mesh.material as THREE.Material | undefined
      material?.dispose()
    })
  }

  /** `painted` keeps the colour: added light turns white against the bright skies of some stages */
  private sprite(color: string, size: number, at: THREE.Vector3, painted = false) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, ...additive, ...(painted && { blending: THREE.NormalBlending }) }))
    s.position.copy(at)
    s.scale.setScalar(size)
    return s
  }

  flash(at: THREE.Vector3, color: string, size = 1.4, life = 0.22) {
    const s = this.sprite(color, size * 0.4, at)
    this.push(s, life, (k) => {
      s.scale.setScalar(size * (0.4 + k))
      s.material.opacity = 1 - k
    })
  }

  ring(at: THREE.Vector3, color: string, radius = 1.2, flat = false, life = 0.4) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...additive }))
    ring.position.copy(at)
    if (flat) ring.rotation.x = -Math.PI / 2
    this.push(ring, life, (k) => {
      ring.scale.setScalar(0.1 + radius * (1 - (1 - k) ** 3))
      ;(ring.material as THREE.MeshBasicMaterial).opacity = 1 - k
    })
  }

  /** streaks flying out of a hit */
  sparks(at: THREE.Vector3, color: string, count = 22, speed = 5) {
    const positions = new Float32Array(count * 6)
    const dirs = Array.from({ length: count }, () => new THREE.Vector3().randomDirection().multiplyScalar(speed * (0.4 + Math.random())))
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, ...additive }))
    lines.frustumCulled = false
    const life = 0.35
    this.push(lines, life, (k) => {
      const t = k * life
      dirs.forEach((d, i) => {
        const head = t * (1 - k * 0.5)
        const tail = Math.max(0, head - 0.055)
        positions.set([at.x + d.x * head, at.y + d.y * head - 2 * t * t, at.z + d.z * head, at.x + d.x * tail, at.y + d.y * tail - 2 * t * t, at.z + d.z * tail], i * 6)
      })
      geometry.attributes.position.needsUpdate = true
      ;(lines.material as THREE.LineBasicMaterial).opacity = 1 - k * k
    })
  }

  impact(at: THREE.Vector3, color: string, strength = 1) {
    this.flash(at, '#ffffff', 0.6 * Math.min(strength, 1.4), 0.12)
    this.flash(at, color, 1.4 * Math.min(strength, 1.6), 0.28)
    this.ring(at, color, 0.8 * strength)
    this.sparks(at, color, Math.round(20 * strength), 4 + strength * 2)
  }

  /** rising flames around a charging fighter; follows `anchor` */
  aura(anchor: THREE.Object3D, color: string, life: number, scale = 1) {
    const g = new THREE.Group()
    const flames = Array.from({ length: 34 }, () => {
      const s = this.sprite(color, 0.3, new THREE.Vector3())
      g.add(s)
      return { s, angle: Math.random() * Math.PI * 2, radius: 0.18 + Math.random() * 0.34, phase: Math.random(), speed: 1.1 + Math.random() * 1.4 }
    })
    let t = 0
    this.push(g, life, (k, dt) => {
      t += dt
      g.position.set(anchor.position.x, 0, anchor.position.z)
      const fade = Math.min(1, k * 6, (1 - k) * 5)
      for (const f of flames) {
        const rise = (f.phase + t * f.speed) % 1
        f.s.position.set(Math.cos(f.angle) * f.radius * (1 - rise * 0.6) * scale, rise * 2.1 * scale, Math.sin(f.angle) * f.radius * scale)
        f.s.scale.set(0.22 * scale * (1 - rise * 0.5), 0.62 * scale * (1 - rise * 0.4), 1)
        f.s.material.opacity = 0.75 * fade * (1 - rise)
      }
    })
  }

  /** energy ball from a to b; resolves through `onHit` when it arrives */
  projectile(from: THREE.Vector3, to: THREE.Vector3, color: string, life: number, onHit: () => void) {
    const g = new THREE.Group()
    const core = this.sprite('#ffffff', 0.34, new THREE.Vector3())
    const halo = this.sprite(color, 1.1, new THREE.Vector3())
    g.add(halo, core)
    g.position.copy(from)
    let done = false
    let trail = 0
    this.push(g, life + 0.05, (k, dt) => {
      const p = Math.min(1, (k * (life + 0.05)) / life)
      if (done) return
      g.position.lerpVectors(from, to, p * p)
      halo.scale.setScalar(1.1 + Math.sin(p * 60) * 0.18)
      trail += dt
      if (trail > 0.02) {
        trail = 0
        this.flash(g.position, color, 0.55, 0.2)
      }
      if (p >= 1) {
        done = true
        g.visible = false
        onHit()
      }
    })
  }

  /** sustained beam of the finisher */
  beam(from: THREE.Vector3, to: THREE.Vector3, color: string, life: number) {
    const g = new THREE.Group()
    const length = from.distanceTo(to) + 0.8
    const tube = (radius: number, c: string, opacity: number) => {
      const geometry = new THREE.CylinderGeometry(radius, radius, length, 28, 1, true)
      geometry.translate(0, length / 2, 0)
      const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: c, opacity, side: THREE.DoubleSide, ...additive }))
      g.add(m)
      return m
    }
    const tubes = [tube(0.06, '#ffffff', 0.75), tube(0.14, color, 0.6), tube(0.26, color, 0.22)]
    const muzzle = this.sprite(color, 1, new THREE.Vector3(), true)
    g.add(muzzle)
    g.position.copy(from)
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())
    let t = 0
    let pulse = 0
    this.push(g, life, (k, dt) => {
      t += dt
      pulse += dt
      const reach = Math.min(1, k * 7)
      const width = Math.min(1, k * 8, (1 - k) * 4) * (1 + Math.sin(t * 55) * 0.14)
      tubes.forEach((m) => m.scale.set(width, reach, width))
      muzzle.scale.setScalar(width)
      if (pulse > 0.09 && reach >= 1) {
        pulse = 0
        this.impact(to, color, 1.2)
      }
    })
  }

  private solid(color: string, opacity = 1, painted = false) {
    return new THREE.MeshBasicMaterial({ color, opacity, side: THREE.DoubleSide, ...additive, ...(painted && { blending: THREE.NormalBlending }) })
  }

  /** an energy sword that follows the hand holding it */
  blade(grip: (position: THREE.Vector3, direction: THREE.Vector3) => void, color: string, life: number) {
    const g = new THREE.Group()
    const edge = (radius: number, length: number, c: string, opacity: number) => {
      const geometry = new THREE.CylinderGeometry(radius * 0.15, radius, length, 8)
      geometry.translate(0, length / 2 + 0.05, 0)
      g.add(new THREE.Mesh(geometry, this.solid(c, opacity)))
    }
    edge(0.022, 0.85, '#ffffff', 1)
    edge(0.06, 0.95, color, 0.6)
    edge(0.12, 1, color, 0.22)
    const position = new THREE.Vector3()
    const direction = new THREE.Vector3()
    const up = new THREE.Vector3(0, 1, 0)
    const follow = () => {
      grip(position, direction)
      g.position.copy(position)
      g.quaternion.setFromUnitVectors(up, direction)
    }
    follow()
    this.push(g, life, (k) => {
      follow()
      g.scale.setScalar(Math.min(1, k * 12, (1 - k) * 8))
    })
  }

  /** a crescent of cutting wind that flies along x */
  crescent(from: THREE.Vector3, to: THREE.Vector3, color: string, life: number, onHit: () => void, size = 1) {
    const g = new THREE.Group()
    g.add(
      new THREE.Mesh(new THREE.RingGeometry(0.36, 0.6, 40, 1, -Math.PI * 0.42, Math.PI * 0.84), this.solid(color, 0.8, true)),
      new THREE.Mesh(new THREE.RingGeometry(0.57, 0.62, 40, 1, -Math.PI * 0.45, Math.PI * 0.9), this.solid('#ffffff', 0.65)),
    )
    g.position.copy(from)
    g.scale.setScalar(size)
    g.rotation.z = (to.x > from.x ? 0 : Math.PI) + (Math.random() - 0.5) * 0.9
    let done = false
    this.push(g, life + 0.02, (k) => {
      const p = Math.min(1, (k * (life + 0.02)) / life)
      g.position.lerpVectors(from, to, p)
      if (p >= 1 && !done) {
        done = true
        onHit()
      }
    })
  }

  /** a jagged lightning strike that flickers */
  bolt(from: THREE.Vector3, to: THREE.Vector3, color: string, life = 0.25) {
    const steps = 9
    const g = new THREE.Group()
    const geometry = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true)
    const core = this.solid('#ffffff')
    const halo = this.solid(color, 0.8, true)
    const segments = Array.from({ length: steps }, () => {
      const pair = [new THREE.Mesh(geometry, core), new THREE.Mesh(geometry, halo)]
      g.add(...pair)
      return pair
    })
    const up = new THREE.Vector3(0, 1, 0)
    const jag = () => {
      let last = from.clone()
      segments.forEach(([inner, outer], i) => {
        const next = from.clone().lerp(to, (i + 1) / steps)
        if (i < steps - 1) next.add(new THREE.Vector3((Math.random() - 0.5) * 0.34, (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.24))
        const delta = next.clone().sub(last)
        for (const [mesh, radius] of [[inner, 0.026], [outer, 0.085]] as const) {
          mesh.position.copy(last).addScaledVector(delta, 0.5)
          mesh.scale.set(radius, delta.length(), radius)
          mesh.quaternion.setFromUnitVectors(up, delta.clone().normalize())
        }
        last = next
      })
    }
    jag()
    let t = 0
    this.push(g, life, (k, dt) => {
      t += dt
      if (t > 0.045) {
        t = 0
        jag()
      }
      core.opacity = 1 - k * k
      halo.opacity = 0.8 * (1 - k)
    })
    this.flash(to, color, 1.6, 0.2)
  }

  /** a tornado of petals around x */
  petals(x: number, color: string, life: number, height = 2.2) {
    const g = new THREE.Group()
    const geometry = new THREE.PlaneGeometry(0.1, 0.055)
    const materials = [this.solid(color), this.solid('#ffe4f1')]
    const petals = Array.from({ length: 110 }, (_, i) => {
      const mesh = new THREE.Mesh(geometry, materials[i % 3 === 0 ? 1 : 0])
      g.add(mesh)
      return { mesh, angle: Math.random() * Math.PI * 2, rise: Math.random(), radius: 0.3 + Math.random() * 0.45, spin: 4 + Math.random() * 5 }
    })
    g.position.set(x, 0, 0)
    let t = 0
    this.push(g, life, (k, dt) => {
      t += dt
      const fade = Math.min(1, k * 6, (1 - k) * 4)
      for (const m of materials) m.opacity = fade
      for (const p of petals) {
        const y = (p.rise + t * 0.55) % 1
        const a = p.angle + t * p.spin
        const r = p.radius * (0.55 + y * 0.8)
        p.mesh.position.set(Math.cos(a) * r, 0.05 + y * height, Math.sin(a) * r)
        p.mesh.rotation.set(a, a * 0.7, t * p.spin)
      }
    })
  }

  /** a serpent of fire that weaves from a to b */
  serpent(from: THREE.Vector3, to: THREE.Vector3, color: string, life: number, onHit: () => void) {
    const g = new THREE.Group()
    const links = Array.from({ length: 22 }, (_, i) => {
      const s = this.sprite(i === 0 ? '#ffe08a' : i % 2 ? color : '#e8450f', 0.62 - i * 0.02, from, true)
      g.add(s)
      return s
    })
    let done = false
    const total = life * 1.7
    this.push(g, total, (k) => {
      const head = (k * total) / life
      links.forEach((s, i) => {
        const p = head - i * 0.036
        s.visible = p >= 0 && p <= 1
        s.position.lerpVectors(from, to, p)
        s.position.y += Math.sin(p * Math.PI * 3) * 0.7 * (1 - p * 0.6) * Math.min(1, (1 - p) * 4)
        s.position.z += Math.sin(p * Math.PI * 4) * 0.3 * (1 - p)
      })
      if (head >= 1 && !done) {
        done = true
        onHit()
      }
    })
  }

  /** a falling star */
  meteor(from: THREE.Vector3, to: THREE.Vector3, color: string, life: number, onHit: () => void) {
    const g = new THREE.Group()
    g.add(this.sprite(color, 1.1, new THREE.Vector3(), true), this.sprite('#ffffff', 0.26, new THREE.Vector3()))
    g.position.copy(from)
    let done = false
    let trail = 0
    this.push(g, life + 0.02, (k, dt) => {
      const p = Math.min(1, (k * (life + 0.02)) / life)
      g.position.lerpVectors(from, to, p * p)
      trail += dt
      if (trail > 0.025) {
        trail = 0
        this.flash(g.position, color, 0.5, 0.22)
      }
      if (p >= 1 && !done) {
        done = true
        this.impact(to, color, 0.9)
        onHit()
      }
    })
  }

  /** stars circling a fighter */
  orbit(anchor: THREE.Object3D, color: string, life: number, count = 5) {
    const g = new THREE.Group()
    const stars = Array.from({ length: count }, () => {
      const s = this.sprite(color, 0.36, new THREE.Vector3())
      g.add(s)
      return s
    })
    let t = 0
    this.push(g, life, (k, dt) => {
      t += dt
      g.position.set(anchor.position.x, anchor.position.y + 1.15, anchor.position.z)
      stars.forEach((s, i) => {
        const a = t * 5 + (i / count) * Math.PI * 2
        s.position.set(Math.cos(a) * 0.62, Math.sin(a * 0.6) * 0.3, Math.sin(a) * 0.62)
        s.material.opacity = Math.min(1, k * 6, (1 - k) * 6)
      })
    })
  }

  /** crystals bursting out of the floor around x */
  spikes(x: number, color: string, life: number, count = 9, spread = 0.75) {
    const g = new THREE.Group()
    const material = this.solid(color, 0.8)
    const tip = this.solid('#ffffff', 0.3)
    for (let i = 0; i < count; i++) {
      const height = 0.35 + Math.random() * 0.75
      const geometry = new THREE.ConeGeometry(0.07 + Math.random() * 0.06, height, 5)
      geometry.translate(0, height / 2, 0)
      const spike = new THREE.Mesh(geometry, i % 4 === 0 ? tip : material)
      const side = (i / (count - 1 || 1)) * 2 - 1
      spike.position.set(x + side * spread + (Math.random() - 0.5) * 0.15, 0, (Math.random() - 0.5) * 0.7)
      spike.rotation.z = -side * 0.35
      g.add(spike)
    }
    this.push(g, life, (k) => {
      const grow = Math.min(1, k * 9)
      for (const s of g.children) s.scale.set(1, grow, 1)
      material.opacity = 0.8 * Math.min(1, (1 - k) * 3)
      tip.opacity = 0.5 * Math.min(1, (1 - k) * 3)
    })
  }

  /** a column of light standing on the floor */
  pillar(x: number, color: string, life: number, radius = 0.5) {
    const g = new THREE.Group()
    const tubes = [[radius * 0.22, '#ffffff', 0.55], [radius * 0.6, color, 0.45], [radius, color, 0.2]] as const
    for (const [r, c, opacity] of tubes) {
      const geometry = new THREE.CylinderGeometry(r, r, 7, 26, 1, true)
      geometry.translate(0, 3.5, 0)
      g.add(new THREE.Mesh(geometry, this.solid(c, opacity)))
    }
    g.position.set(x, 0, 0)
    let t = 0
    this.push(g, life, (k, dt) => {
      t += dt
      const width = Math.min(1, k * 7, (1 - k) * 4) * (1 + Math.sin(t * 50) * 0.12)
      g.scale.set(width, 1, width)
    })
    this.ring(new THREE.Vector3(x, 0.03, 0), color, radius * 3.4, true, 0.5)
  }

  /** a ball of energy gathering at a point that may move */
  orb(where: (out: THREE.Vector3) => void, color: string, life: number, size = 1.4) {
    const g = new THREE.Group()
    const halo = this.sprite(color, 0.1, new THREE.Vector3())
    const core = this.sprite('#ffffff', 0.1, new THREE.Vector3())
    g.add(halo, core)
    where(g.position)
    let t = 0
    this.push(g, life, (k, dt) => {
      t += dt
      where(g.position)
      const grown = Math.min(1, k * 1.4)
      halo.scale.setScalar(size * grown * (1 + Math.sin(t * 40) * 0.08))
      core.scale.setScalar(size * grown * 0.45)
    })
  }

  /** the guard skill: a faceted bubble around a fighter */
  shield(anchor: THREE.Object3D, color: string, life: number) {
    const material = this.solid(color, 0.4)
    material.wireframe = true
    const bubble = new THREE.Mesh(new THREE.IcosahedronGeometry(0.78, 1), material)
    this.push(bubble, life, (k, dt) => {
      bubble.position.set(anchor.position.x, anchor.position.y + 0.92, anchor.position.z)
      bubble.scale.set(1, 1.2, 1)
      bubble.rotation.y += dt * 1.6
      material.opacity = 0.4 * Math.min(1, k * 8, (1 - k) * 8)
    })
  }

  /** a huge moon rising behind the fight */
  moon(x: number, color: string, life: number) {
    const g = new THREE.Group()
    const halo = this.sprite(color, 4.6, new THREE.Vector3())
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.05, 48), this.solid(color, 0.75))
    g.add(halo, disc)
    this.push(g, life, (k) => {
      g.position.set(x, 0.9 + Math.min(1, k * 3) * 1.1, -2.6)
      const fade = Math.min(1, k * 5, (1 - k) * 4)
      halo.material.opacity = 0.7 * fade
      ;(disc.material as THREE.MeshBasicMaterial).opacity = 0.75 * fade
    })
  }

  dispose() {
    for (const e of this.effects) this.remove(e.object)
    this.effects = []
    this.glow.dispose()
    this.star.dispose()
    this.cracks.dispose()
    for (const map of this.words.values()) map.dispose()
    this.words.clear()
  }
}
