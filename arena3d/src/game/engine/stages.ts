import * as THREE from 'three'
import { mulberry32, type Rng } from '../types'

/** five original arenas, one per tower floor, built from primitives so nothing extra has to be downloaded */
export const STAGE_NAMES = ['Sân thượng Hoàng Hôn', 'Đền Anh Đào', 'Thung Lũng Đá Nổi', 'Đảo Băng Cực Quang', 'Điện Dung Nham']

export interface Stage {
  group: THREE.Group
  fog: THREE.Fog
  /** key light and ambient colours for the fighters */
  sun: number
  ambient: number
  /** css colours of the sky, used by menus to preview the stage */
  update: (time: number, dt: number) => void
}

export const STAGE_PREVIEW = [
  ['#2b2b6e', '#ff8a4c'], ['#7fc4ff', '#ffc6d9'], ['#2f7fe0', '#f2d9a0'], ['#030b24', '#1f8a8a'], ['#1b0508', '#e2471c'],
]

const hex = (c: string) => new THREE.Color(c)

function toonRamp(): THREE.DataTexture {
  const data = new Uint8Array([70, 70, 70, 255, 150, 150, 150, 255, 255, 255, 255, 255])
  const t = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat)
  t.minFilter = t.magFilter = THREE.NearestFilter
  t.needsUpdate = true
  return t
}

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d')!, size)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export const glowTexture = () =>
  canvasTexture(128, (g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.35, 'rgba(255,255,255,0.55)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, s, s)
  })

function sky(top: string, middle: string, bottom: string, stars = false, aurora = false) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: hex(top) }, mid: { value: hex(middle) }, low: { value: hex(bottom) }, time: { value: 0 }, stars: { value: stars ? 1 : 0 }, aurora: { value: aurora ? 1 : 0 } },
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 top, mid, low; uniform float time, stars, aurora; varying vec3 p;
      float hash(vec2 v){ return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        float h = clamp(p.y, 0.0, 1.0);
        vec3 c = h < 0.18 ? mix(low, mid, h / 0.18) : mix(mid, top, clamp((h - 0.18) / 0.5, 0.0, 1.0));
        if (stars > 0.5 && h > 0.05) {
          vec2 cell = floor(vec2(atan(p.z, p.x) * 160.0, p.y * 220.0));
          c += vec3(step(0.9965, hash(cell))) * (0.6 + 0.4 * sin(time * 2.0 + hash(cell) * 40.0));
        }
        if (aurora > 0.5) {
          float a = atan(p.x, -p.z);
          float wave = 0.2 + 0.07 * sin(a * 5.0 + time * 0.35) + 0.04 * sin(a * 13.0 - time * 0.6);
          float band = smoothstep(0.0, 0.03, h - wave + 0.05) * exp(-max(h - wave, 0.0) * 9.0);
          c += mix(vec3(0.1, 0.95, 0.55), vec3(0.55, 0.3, 0.95), clamp((h - wave) * 7.0, 0.0, 1.0)) * band * (0.55 + 0.3 * sin(a * 40.0 + time));
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 20), material)
  return { mesh, material }
}

interface Kit {
  group: THREE.Group
  rng: Rng
  add: <T extends THREE.Object3D>(o: T, x?: number, y?: number, z?: number) => T
  solid: (geometry: THREE.BufferGeometry, color: string, emissive?: string) => THREE.Mesh
  disc: (color: string, radius: number, x: number, y: number, z: number) => THREE.Sprite
  platform: (base: string, line: string, pattern: 'tiles' | 'planks' | 'cracks' | 'ice' | 'runes') => void
  ridge: (color: string, z: number, height: number, jag: number, y?: number) => void
  particles: (count: number, color: string, size: number, velocity: [number, number, number], additive?: boolean) => void
  animate: (fn: (time: number, dt: number) => void) => void
}

function kit(seed: number, update: ((time: number, dt: number) => void)[]): Kit {
  const group = new THREE.Group()
  const rng = mulberry32(seed)
  const ramp = toonRamp()
  const glow = glowTexture()
  const add: Kit['add'] = (o, x = 0, y = 0, z = 0) => {
    o.position.set(x, y, z)
    group.add(o)
    return o
  }
  const solid: Kit['solid'] = (geometry, color, emissive) =>
    new THREE.Mesh(geometry, new THREE.MeshToonMaterial({ color, gradientMap: ramp, emissive: emissive ?? '#000000' }))

  const platform: Kit['platform'] = (base, line, pattern) => {
    const map = canvasTexture(1024, (g, s) => {
      g.fillStyle = base
      g.fillRect(0, 0, s, s)
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = `rgba(${rng() < 0.5 ? '0,0,0' : '255,255,255'},${rng() * 0.07})`
        g.fillRect(rng() * s, rng() * s, 2 + rng() * 9, 2 + rng() * 9)
      }
      g.strokeStyle = line
      g.lineWidth = 4
      if (pattern === 'tiles') {
        for (let i = 0; i <= 12; i++) {
          g.beginPath(); g.moveTo((i * s) / 12, 0); g.lineTo((i * s) / 12, s); g.stroke()
          g.beginPath(); g.moveTo(0, (i * s) / 12); g.lineTo(s, (i * s) / 12); g.stroke()
        }
      } else if (pattern === 'planks') {
        for (let i = 0; i <= 22; i++) {
          const y = (i * s) / 22
          g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke()
          for (let x = rng() * 180; x < s; x += 160 + rng() * 140) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + s / 22); g.stroke() }
        }
      } else if (pattern === 'runes') {
        for (const r of [0.47, 0.4, 0.18]) { g.beginPath(); g.arc(s / 2, s / 2, s * r, 0, Math.PI * 2); g.stroke() }
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2
          g.beginPath(); g.moveTo(s / 2 + Math.cos(a) * s * 0.18, s / 2 + Math.sin(a) * s * 0.18); g.lineTo(s / 2 + Math.cos(a) * s * 0.4, s / 2 + Math.sin(a) * s * 0.4); g.stroke()
        }
      } else {
        for (let i = 0; i < (pattern === 'ice' ? 40 : 70); i++) {
          let x = rng() * s, y = rng() * s
          g.beginPath(); g.moveTo(x, y)
          for (let k = 0; k < 4; k++) { x += (rng() - 0.5) * 130; y += (rng() - 0.5) * 130; g.lineTo(x, y) }
          g.stroke()
        }
      }
    })
    const floor = new THREE.Mesh(new THREE.CircleGeometry(7.5, 72), new THREE.MeshToonMaterial({ map, gradientMap: ramp }))
    floor.rotation.x = -Math.PI / 2
    add(floor, 0, 0, -1)
    add(solid(new THREE.CylinderGeometry(7.5, 6.4, 1.6, 72, 1, true), base), 0, -0.8, -1)
    const rim = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.07, 8, 90), new THREE.MeshBasicMaterial({ color: line }))
    rim.rotation.x = Math.PI / 2
    add(rim, 0, 0.01, -1)
  }

  const ridge: Kit['ridge'] = (color, z, height, jag, y = -3) => {
    const shape = new THREE.Shape()
    shape.moveTo(-60, -8)
    for (let x = -60; x <= 60; x += jag) shape.lineTo(x, height * (0.35 + rng() * 0.65))
    shape.lineTo(60, -8)
    add(new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color })), 0, y, z)
  }

  const disc: Kit['disc'] = (color, radius, x, y, z) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    sprite.scale.setScalar(radius * 2)
    return add(sprite, x, y, z)
  }

  const particles: Kit['particles'] = (count, color, size, velocity, additive = false) => {
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) positions.set([(rng() - 0.5) * 16, rng() * 6, -5 + rng() * 7], i * 3)
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const points = new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, map: glow, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }))
    points.frustumCulled = false
    add(points)
    update.push((time, dt) => {
      for (let i = 0; i < count; i++) {
        let x = positions[i * 3] + (velocity[0] + Math.sin(time + i) * 0.15) * dt
        let y = positions[i * 3 + 1] + velocity[1] * dt
        const z = positions[i * 3 + 2] + velocity[2] * dt
        if (y < 0) y += 6
        if (y > 6) y -= 6
        if (x > 8) x -= 16
        if (x < -8) x += 16
        positions.set([x, y, z], i * 3)
      }
      geometry.attributes.position.needsUpdate = true
    })
  }

  return { group, rng, add, solid, disc, platform, ridge, particles, animate: (fn) => update.push(fn) }
}

function rooftop(k: Kit) {
  k.disc('#ffd27a', 7, 6, 4, -45)
  k.disc('#ffffff', 2.2, 6, 4, -44)
  k.platform('#4b4a5c', '#8d8aa8', 'tiles')
  const windows = canvasTexture(256, (g, s) => {
    g.fillStyle = '#1c1b33'
    g.fillRect(0, 0, s, s)
    for (let y = 8; y < s; y += 20) for (let x = 8; x < s; x += 18) {
      g.fillStyle = k.rng() < 0.42 ? (k.rng() < 0.8 ? '#ffd58a' : '#9fe3ff') : '#2c2b4a'
      g.fillRect(x, y, 9, 12)
    }
  })
  const material = new THREE.MeshBasicMaterial({ map: windows })
  for (let i = 0; i < 46; i++) {
    const h = 3 + k.rng() * 9
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.4 + k.rng() * 2.2, h, 2), material)
    const x = -30 + (i % 23) * 2.7 + k.rng()
    k.add(box, x, h / 2 - 7, i < 23 ? -18 - k.rng() * 4 : -30 - k.rng() * 6)
  }
  for (const x of [-5.6, 5.2]) {
    k.add(k.solid(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 16), '#7d4b3a'), x, 1.65, -5.4)
    k.add(k.solid(new THREE.ConeGeometry(0.85, 0.5, 16), '#55352b'), x, 2.5, -5.4)
    for (const [dx, dz] of [[-0.5, -0.4], [0.5, -0.4], [-0.5, 0.4], [0.5, 0.4]]) k.add(k.solid(new THREE.CylinderGeometry(0.06, 0.06, 1.1), '#2e2a3d'), x + dx, 0.55, -5.4 + dz)
  }
  for (let x = -7; x <= 7; x += 1) k.add(k.solid(new THREE.BoxGeometry(0.08, 0.8, 0.08), '#2e2a3d'), x, 0.4, -6.2)
  k.add(k.solid(new THREE.BoxGeometry(14.2, 0.09, 0.09), '#2e2a3d'), 0, 0.8, -6.2)
  k.particles(60, '#ffc37a', 0.07, [0.25, 0.08, 0], true)
}

function shrine(k: Kit) {
  k.ridge('#8fb4dc', -40, 11, 7)
  k.ridge('#6f95bf', -32, 7, 5)
  k.platform('#8a5a3c', '#5d3a26', 'planks')
  const torii = (x: number, z: number, s: number) => {
    const g = new THREE.Group()
    const part = (w: number, h: number, d: number, px: number, py: number, color: string) => {
      const m = k.solid(new THREE.BoxGeometry(w, h, d), color)
      m.position.set(px, py, 0)
      g.add(m)
    }
    part(0.28, 3, 0.28, -1.35, 1.5, '#d8392b')
    part(0.28, 3, 0.28, 1.35, 1.5, '#d8392b')
    part(3.7, 0.28, 0.38, 0, 3.1, '#2a1a1a')
    part(3.3, 0.18, 0.3, 0, 2.86, '#d8392b')
    part(3.1, 0.16, 0.22, 0, 2.3, '#d8392b')
    g.scale.setScalar(s)
    k.add(g, x, 0, z)
  }
  torii(0, -7.5, 1.25)
  torii(0, -12, 1)
  for (const x of [-4.6, -2.9, 2.9, 4.6]) {
    k.add(k.solid(new THREE.CylinderGeometry(0.09, 0.14, 0.9, 8), '#6e6a66'), x, 0.45, -4.6)
    k.add(k.solid(new THREE.BoxGeometry(0.34, 0.34, 0.34), '#fff1c4', '#c98a2b'), x, 1.05, -4.6)
    k.add(k.solid(new THREE.ConeGeometry(0.34, 0.22, 4), '#55504c'), x, 1.34, -4.6)
    k.disc('#ffb14a', 0.6, x, 1.05, -4.4)
  }
  for (const [x, z] of [[-7, -7], [6.8, -6.5], [-9.5, -12], [9.5, -11]]) {
    k.add(k.solid(new THREE.CylinderGeometry(0.16, 0.3, 2.4, 8), '#5b3a2e'), x, 1.2, z)
    for (let i = 0; i < 9; i++) {
      k.add(k.solid(new THREE.IcosahedronGeometry(0.6 + k.rng() * 0.55, 1), i % 2 ? '#ffaecb' : '#ff8fb6'), x + (k.rng() - 0.5) * 2.4, 2.5 + k.rng() * 1.3, z + (k.rng() - 0.5) * 1.6)
    }
  }
  k.particles(130, '#ffb7d2', 0.09, [-0.45, -0.4, 0.05])
}

function valley(k: Kit) {
  k.disc('#fff4c2', 5, -14, 14, -46)
  k.ridge('#d9a66a', -42, 7, 9)
  k.platform('#c79055', '#8c5a30', 'cracks')
  const mesa = (x: number, z: number, r: number, h: number) => {
    k.add(k.solid(new THREE.CylinderGeometry(r * 0.7, r, h, 7), '#b56b3c'), x, h / 2 - 2, z)
    k.add(k.solid(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.35, 7), '#8f9a4a'), x, h - 2 + 0.15, z)
  }
  mesa(-12, -20, 3.2, 10)
  mesa(-7, -26, 2.4, 13)
  mesa(9, -19, 2.8, 8)
  mesa(15, -27, 3.6, 12)
  mesa(2, -34, 2, 9)
  const floating: THREE.Mesh[] = []
  for (const [x, y, z, r] of [[-6, 3.4, -8, 0.8], [5.4, 4.2, -9, 1.1], [-2.6, 4.8, -14, 0.9], [8.5, 2.2, -12, 0.6], [-10, 5.5, -16, 1.3], [1.8, 3.1, -11, 0.35]]) {
    const rock = k.add(k.solid(new THREE.DodecahedronGeometry(r, 0), '#a5673f'), x, y, z)
    rock.rotation.set(k.rng() * 3, k.rng() * 3, 0)
    rock.userData.y = y
    floating.push(rock)
  }
  k.animate((time) => floating.forEach((r, i) => {
    r.position.y = r.userData.y + Math.sin(time * 0.8 + i * 1.7) * 0.18
    r.rotation.y = time * 0.08 + i
  }))
  for (let i = 0; i < 26; i++) {
    const x = (k.rng() - 0.5) * 13
    const rock = k.add(k.solid(new THREE.DodecahedronGeometry(0.1 + k.rng() * 0.25, 0), '#9c6844'), x, 0.08, -3.5 - k.rng() * 4)
    rock.rotation.set(k.rng(), k.rng(), k.rng())
  }
  k.particles(70, '#ffe9bd', 0.05, [1.1, 0.02, 0])
}

function iceIsle(k: Kit) {
  k.disc('#cfe8ff', 2.6, -10, 11, -44)
  k.ridge('#123a55', -40, 10, 4)
  k.ridge('#1d5270', -30, 5, 3)
  k.platform('#8fc7dd', '#e8fbff', 'ice')
  const shards: THREE.Mesh[] = []
  const cluster = (x: number, z: number, s: number) => {
    for (let i = 0; i < 5; i++) {
      const h = (0.7 + k.rng() * 1.8) * s
      const shard = k.add(k.solid(new THREE.ConeGeometry(0.22 * s + k.rng() * 0.2, h, 5), '#a9e6ff', '#14506a'), x + (k.rng() - 0.5) * 1.2 * s, h / 2 - 0.05, z + (k.rng() - 0.5) * 0.8)
      shard.rotation.z = (k.rng() - 0.5) * 0.5
      shards.push(shard)
    }
    k.disc('#4fd6ff', 1.3 * s, x, 0.5, z + 0.3)
  }
  cluster(-5.4, -5.5, 1.2)
  cluster(5.6, -5, 1.4)
  cluster(-2.2, -7.6, 0.8)
  cluster(3, -8, 0.9)
  cluster(-11, -13, 2.4)
  cluster(11.5, -14, 2.8)
  k.particles(220, '#ffffff', 0.06, [0.2, -0.55, 0])
}

function lavaHall(k: Kit) {
  k.ridge('#2a0a0c', -38, 12, 5)
  k.ridge('#46100d', -28, 6, 4)
  k.platform('#3a2a2c', '#ff7a2a', 'runes')
  const lava = new THREE.Mesh(new THREE.PlaneGeometry(90, 60), new THREE.MeshBasicMaterial({ color: '#ff5a14' }))
  lava.rotation.x = -Math.PI / 2
  k.add(lava, 0, -2.4, -20)
  for (const x of [-7.5, -4.8, 4.8, 7.5]) {
    const z = Math.abs(x) > 6 ? -5.5 : -7.5
    k.add(k.solid(new THREE.CylinderGeometry(0.34, 0.42, 3.8, 12), '#3b2730'), x, 1.9, z)
    k.add(k.solid(new THREE.BoxGeometry(1, 0.26, 1), '#271820'), x, 3.9, z)
    const fire = k.disc('#ff8a2a', 0.75, x, 4.35, z)
    k.animate((time) => fire.scale.setScalar(1.5 + Math.sin(time * 9 + x) * 0.18 + Math.sin(time * 23 + x) * 0.09))
  }
  k.add(k.solid(new THREE.BoxGeometry(6, 0.5, 0.6), '#271820'), 0, 4.4, -10)
  for (const x of [-2.6, 2.6]) k.add(k.solid(new THREE.BoxGeometry(0.6, 6.6, 0.6), '#3b2730'), x, 1.1, -10)
  k.disc('#ff4a10', 6, 0, 1.2, -16)
  k.particles(140, '#ffa23a', 0.07, [0.1, 0.7, 0], true)
}

const BUILDERS = [
  { build: rooftop, sky: ['#1f2366', '#b4578f', '#ff9a52'], fog: '#c2708a', sun: 0xffc9a0, ambient: 0x8f86c9 },
  { build: shrine, sky: ['#5aa9f2', '#a8d8ff', '#ffd3e0'], fog: '#cfe0f5', sun: 0xfff1e0, ambient: 0xc7d6ff },
  { build: valley, sky: ['#1f66d6', '#6fb4f5', '#f4ddab'], fog: '#e2cfa8', sun: 0xfff0c8, ambient: 0xbcd4ff },
  { build: iceIsle, sky: ['#010515', '#0a1f45', '#1a5a70'], fog: '#123048', sun: 0xbfe4ff, ambient: 0x5f86c9, stars: true, aurora: true },
  { build: lavaHall, sky: ['#0d0307', '#4a0d10', '#c43a14'], fog: '#3a0c0e', sun: 0xffb08a, ambient: 0x8a4a5a },
]

export function buildStage(index: number): Stage {
  const def = BUILDERS[((index % BUILDERS.length) + BUILDERS.length) % BUILDERS.length]
  const updates: ((time: number, dt: number) => void)[] = []
  const k = kit(1000 + index * 97, updates)
  const dome = sky(def.sky[0], def.sky[1], def.sky[2], def.stars, def.aurora)
  k.add(dome.mesh)
  def.build(k)
  updates.push((time) => { dome.material.uniforms.time.value = time })
  return {
    group: k.group,
    fog: new THREE.Fog(def.fog, 16, 75),
    sun: def.sun,
    ambient: def.ambient,
    update: (time, dt) => updates.forEach((u) => u(time, dt)),
  }
}
