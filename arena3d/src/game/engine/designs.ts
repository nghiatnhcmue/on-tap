/** The six fighters. All original: shapes, colours and costumes are built from code in this file. */
import * as THREE from 'three'
import type { Design, Kit, Part } from './figure'
import { loft, spike } from './sculpt'

type Vec = [number, number, number]

const TAU = Math.PI * 2
/** angular distance from the front of the body */
const fromFront = (a: number) => Math.min(a, TAU - a)
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const SIDES = [['l', 1], ['r', -1]] as const
const open = (gap: number): [number, number] => [gap, TAU - gap]
const paintBy = (paint: Record<Part, (t: number, a: number) => string>): Design['paint'] => (part, t, a) => paint[part](t, a)

/** a ring around a limb or the neck, at fraction t between two joints */
function band(kit: Kit, bone: string, to: string, t: number, radius: number, tube: number, color: string, glow = false) {
  const a = kit.at(bone)
  const b = kit.at(to)
  const geometry = new THREE.TorusGeometry(radius, tube, 8, 28)
  const mesh = glow ? kit.glow(geometry, color) : kit.piece(geometry, color)
  mesh.position.copy(a).lerp(b, t)
  mesh.quaternion.setFromUnitVectors(v(0, 0, 1), b.sub(a).normalize())
  return kit.attach(bone, mesh)
}

function place(kit: Kit, bone: string, mesh: THREE.Object3D, at: THREE.Vector3, turn: Vec = [0, 0, 0]) {
  mesh.position.copy(at)
  mesh.rotation.set(...turn)
  return kit.attach(bone, mesh)
}

const gem = (kit: Kit, bone: string, at: THREE.Vector3, color: string, size = 0.022) =>
  place(kit, bone, kit.glow(new THREE.OctahedronGeometry(size), color, 1.8), at)

/** a layered shoulder guard sitting on the upper arm */
function pauldron(kit: Kit, s: 'l' | 'r', x: number, color: string, trim: string, size = 1) {
  const at = kit.at(`upperarm_${s}`)
  for (const [i, r] of [[0, 0.095], [1, 0.082], [2, 0.068]] as const) {
    const dome = new THREE.SphereGeometry(r * size, 22, 10, 0, TAU, 0, Math.PI * 0.52).scale(1.15, 0.72, 1.05)
    place(kit, `upperarm_${s}`, kit.piece(dome, color), at.clone().add(v(x * (0.005 + i * 0.045), 0.035 - i * 0.012, 0)), [0, 0, -x * (0.28 + i * 0.26)])
    const rim = new THREE.TorusGeometry(r * size * 1.04, 0.007, 6, 26).rotateX(Math.PI / 2).scale(1.12, 1, 1.03)
    place(kit, `upperarm_${s}`, kit.piece(rim, trim, false), at.clone().add(v(x * (0.006 + i * 0.047), 0.031 - i * 0.015, 0)), [0, 0, -x * (0.28 + i * 0.26)])
  }
}

/** a strap, belt or chain lying on the trunk; `tilt` raises one side so it crosses the chest */
function path(kit: Kit, y: number, tilt: number, grow: number, from = 0, to = TAU, steps = 48) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps
    return kit.surface(y + tilt * Math.sin(a), a, grow)
  })
}

function strap(kit: Kit, bone: string, color: string, y: number, { tilt = 0, grow = 0.024, thick = 0.011, from = 0, to = TAU } = {}) {
  const closed = to - from >= TAU - 0.01
  const points = path(kit, y, tilt, grow, from, to)
  if (closed) points.pop()
  return kit.attach(bone, kit.piece(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), 72, thick, 6, closed), color))
}

/** beads or chain links strung along the same path */
function string(kit: Kit, bone: string, count: number, points: (i: number) => THREE.Vector3, bead: () => THREE.BufferGeometry, color: string) {
  for (let i = 0; i < count; i++) place(kit, bone, kit.piece(bead(), color), points(i), [0, 0, i % 2 ? Math.PI / 2 : 0])
}

/** a throwing knife, point down */
function kunai(kit: Kit, bone: string, at: THREE.Vector3) {
  place(kit, bone, kit.piece(new THREE.ConeGeometry(0.018, 0.085, 4).rotateX(Math.PI).scale(1, 1, 0.45), '#cfd8e6'), at.clone().add(v(0, -0.05, 0)))
  place(kit, bone, kit.piece(new THREE.CylinderGeometry(0.007, 0.007, 0.055, 8), '#2a1d16'), at.clone().add(v(0, 0.018, 0)))
  place(kit, bone, kit.piece(new THREE.TorusGeometry(0.012, 0.004, 6, 14), '#cfd8e6', false), at.clone().add(v(0, 0.058, 0)))
}

/** a ribbon bow: two loops and a knot */
function bow(kit: Kit, bone: string, at: THREE.Vector3, size: number, color: string, knot: string) {
  for (const x of [-1, 1]) {
    const wing = new THREE.ConeGeometry(size * 0.6, size * 1.5, 12).rotateZ((x * Math.PI) / 2).scale(1, 1, 0.34)
    place(kit, bone, kit.piece(wing, color), at.clone().add(v(x * size * 0.75, 0, 0)), [0, 0, x * 0.22])
  }
  gem(kit, bone, at.clone().add(v(0, 0, size * 0.18)), knot, size * 0.36)
}

/** locks spread evenly between two directions on the skull */
function fringe(kit: Kit, count: number, from: Vec, to: Vec, sweep: (k: number) => Vec, length: (k: number) => number, width: number, base: string, tip: string) {
  // extra locks so they overlap into one head of hair; the ones over the face stay clear of the eyes
  const many = Math.round(count * 1.4)
  const cut = from[2] > 0.6 ? 0.82 : 1
  for (let i = 0; i < many; i++) {
    const k = many === 1 ? 0.5 : i / (many - 1)
    const dir = v(...from).lerp(v(...to), k)
    kit.lock([dir.x, dir.y, dir.z], sweep(k), length(k) * cut, width, base, tip)
  }
}

const zig = (i: number, a: number, b: number) => (Math.round(i * 13) % 2 ? a : b)

// ---------------------------------------------------------------- Kai: thunder martial artist

const kai: Design = {
  scale: 1.02,
  build: 1.04,
  shoulders: 1.1,
  muscle: 1.15,
  skin: '#f0c19d',
  rim: '#38bdf8',
  face: { iris: ['#08204a', '#47c8ff'], brow: '#33406b', lips: '#7a3b38' },
  paint: paintBy({
    torso: (t, a) => (t < 0.27 ? '#141a36' : t < 0.36 ? '#0a0d1c' : t > 0.37 && fromFront(a) < 0.62 ? '#f0c19d' : '#24357a'),
    neck: () => '#f0c19d',
    arm: (t) => (t < 0.02 ? '#24357a' : t < 0.62 ? '#f0c19d' : '#e6edf8'),
    leg: (t) => (t < 0.86 ? '#141a36' : '#e6edf8'),
    hand: (t) => (t < 0.55 ? '#e6edf8' : '#f0c19d'),
    foot: (t) => (t > 0.75 ? '#22d3ee' : '#0d1128'),
  }),
  cuts: { torso: [0.27, 0.36], arm: [0.02, 0.62], leg: [0.86] },
  wear(kit) {
    kit.shell('torso', 0.34, 1, 0.01, '#24357a', { arc: open(0.46) })
    for (const arc of [[0.4, 0.52], [TAU - 0.52, TAU - 0.4]] as [number, number][]) kit.shell('torso', 0.36, 1, 0.016, '#22d3ee', { arc })
    kit.shell('torso', 0.26, 0.37, 0.022, '#0a0d1c')
    place(kit, 'pelvis', kit.piece(new THREE.BoxGeometry(0.07, 0.055, 0.035), '#22d3ee'), v(0, 1.058, 0.112))
    for (const x of [-1, 1]) {
      kit.strand('pelvis', { tops: [v(x * 0.012, 1.04, 0.125), v(x * 0.062, 1.04, 0.12)], fall: v(x * 0.18, -1, 0.12), length: 0.34, color: '#22d3ee', hem: '#e6edf8', stay: 'front', stiffness: 0.1 })
    }
    for (const [s] of SIDES) {
      const leg = s === 'l' ? 'legL' : 'legR'
      const arm = s === 'l' ? 'armL' : 'armR'
      // loose trousers that balloon over the shin
      kit.shell(leg, 0, 0.87, (t) => 0.018 + 0.03 * Math.max(0, Math.sin(((t - 0.5) / 0.37) * Math.PI)), '#141a36')
      kit.shell(leg, 0.855, 0.89, 0.016, '#22d3ee')
      kit.shell(arm, 0.64, 0.94, 0.016, '#101737')
      band(kit, `lowerarm_${s}`, `hand_${s}`, 0.3, 0.064, 0.008, '#38bdf8', true)
      band(kit, `lowerarm_${s}`, `hand_${s}`, 0.86, 0.049, 0.007, '#38bdf8', true)
      gem(kit, `lowerarm_${s}`, kit.at(`lowerarm_${s}`).lerp(kit.at(`hand_${s}`), 0.56).add(v(0, 0.066, 0)), '#7dd3fc', 0.028)
    }
    // collar, shoulder trim, a knot on the belt, piping down the trousers, a fang on a cord
    strap(kit, 'spine_03', '#22d3ee', 1.487, { grow: 0.02, thick: 0.009, from: 0.5, to: TAU - 0.5 })
    place(kit, 'pelvis', kit.piece(new THREE.SphereGeometry(0.03, 12, 10).scale(1.2, 0.85, 0.7), '#0a0d1c'), v(-0.045, 1.052, 0.12))
    for (const [s, x] of SIDES) {
      const side = x > 0 ? Math.PI / 2 : (3 * Math.PI) / 2
      kit.shell(x > 0 ? 'legL' : 'legR', 0.03, 0.84, (t) => 0.021 + 0.03 * Math.max(0, Math.sin(((t - 0.5) / 0.37) * Math.PI)), '#22d3ee', { arc: [side - 0.13, side + 0.13] })
      band(kit, `upperarm_${s}`, `lowerarm_${s}`, 0.05, 0.079, 0.007, '#22d3ee')
      for (const t of [0.6, 0.72]) band(kit, `lowerarm_${s}`, `hand_${s}`, t, 0.05, 0.005, '#e6edf8')
    }
    string(kit, 'spine_03', 9, (i) => kit.surface(1.47 - Math.sin((i / 8) * Math.PI) * 0.055, (i / 8 - 0.5) * 1.5, 0.012), () => new THREE.SphereGeometry(0.0075, 8, 6), '#1b1f33')
    place(kit, 'spine_03', kit.piece(new THREE.ConeGeometry(0.011, 0.05, 8).rotateX(Math.PI), '#f5efe0'), kit.surface(1.39, 0, 0.018))

    // headband with two streamers
    const { centre, radii } = kit.head
    const tie = new THREE.TorusGeometry(1, 0.09, 8, 36).rotateX(Math.PI / 2).scale(radii.x * 1.13, 0.16, radii.z * 1.15)
    place(kit, 'Head', kit.piece(tie, '#22d3ee'), centre.clone().add(v(0, 0.058, 0)), [-0.14, 0, 0])
    for (const x of [-1, 1]) {
      const knot = centre.clone().add(v(x * 0.02, 0.046, -radii.z * 1.14))
      kit.strand('Head', { tops: [knot.clone().add(v(x * 0.004, 0.012, 0)), knot.clone().add(v(x * 0.004, -0.012, 0))], fall: v(x * 0.35, -0.5, -1), length: 0.42, flare: 2.2, color: '#22d3ee', hem: '#e6edf8', stiffness: 0.05, stay: 'back' })
    }
    const base = '#cfdcf2'
    const tip = '#2fb8f6'
    kit.cap(base, -0.3)
    // swept up and back in two crests
    fringe(kit, 7, [-0.75, 0.75, 0.25], [0.75, 0.75, 0.25], (k) => [(k - 0.5) * 1.1, 0.75, -0.75], (k) => 0.15 + zig(k, 0.035, 0), 0.036, base, tip)
    fringe(kit, 6, [-0.6, 0.95, -0.2], [0.6, 0.95, -0.2], (k) => [(k - 0.5) * 1.3, 0.35, -1], (k) => 0.17 + zig(k, 0.03, 0), 0.04, base, tip)
    fringe(kit, 6, [-0.85, 0.2, -0.55], [0.85, 0.2, -0.55], (k) => [(k - 0.5) * 1.2, -0.25, -1], () => 0.13, 0.036, base, tip)
    fringe(kit, 5, [-0.6, 0.62, 0.75], [0.6, 0.62, 0.75], (k) => [(k - 0.35) * 1.1, -0.4, 0.62], (k) => 0.062 + zig(k, 0.02, 0), 0.024, base, tip)
  },
}

// ---------------------------------------------------------------- Mira: wind swordswoman

const mira: Design = {
  scale: 0.97,
  build: 0.97,
  shoulders: 0.9,
  female: true,
  skin: '#f8d0ba',
  rim: '#f472b6',
  face: { iris: ['#56103c', '#ff6fb0'], brow: '#7a2050', lips: '#c2456a', female: true },
  paint: paintBy({
    torso: (t, a) => (t > 0.44 && t < 0.48 ? '#ec4899' : t > 0.48 && t < 0.93 && fromFront(a) < 1.25 ? '#f8f2fa' : '#2c1834'),
    neck: (t) => (t < 0.35 ? '#2c1834' : '#f8d0ba'),
    arm: (t) => (t < 0.34 ? '#f8d0ba' : t < 0.4 ? '#ec4899' : '#2c1834'),
    leg: (t) => (t < 0.27 ? '#f8d0ba' : t < 0.32 ? '#ec4899' : '#2c1834'),
    hand: () => '#2c1834',
    foot: (t) => (t > 0.7 ? '#ec4899' : '#2c1834'),
  }),
  cuts: { torso: [0.44, 0.48, 0.93], arm: [0.34, 0.4], leg: [0.27, 0.32] },
  wear(kit) {
    kit.shell('torso', 0.6, 0.99, 0.011, '#f8f2fa', { arc: open(0.62) })
    kit.shell('torso', 0.98, 1.04, 0.012, '#ec4899')
    kit.shell('torso', 0.25, 0.34, 0.016, '#ec4899')
    gem(kit, 'pelvis', v(0, 1.047, 0.11), '#ffd1e8', 0.024)
    const skirt = { rows: 7, color: '#f8f2fa', hem: '#ec4899' }
    kit.strand('pelvis', { ...skirt, tops: [v(-0.165, 1.02, -0.08), v(-0.09, 1.02, -0.15), v(0, 1.02, -0.168), v(0.09, 1.02, -0.15), v(0.165, 1.02, -0.08)], fall: v(0, -1, -0.3), length: 0.4, flare: 1.55, stay: 'back', stiffness: 0.09 })
    for (const x of [-1, 1]) {
      kit.strand('pelvis', { ...skirt, tops: [v(x * 0.035, 1.02, 0.1), v(x * 0.09, 1.02, 0.085), v(x * 0.135, 1.02, 0.045)], fall: v(x * 0.2, -1, 0.3), length: 0.27, flare: 1.45, stay: 'front', stiffness: 0.16 })
    }
    pauldron(kit, 'l', 1, '#f8f2fa', '#ec4899', 0.85)
    strap(kit, 'spine_03', '#2c1834', 1.5, { grow: 0.006, thick: 0.008 })
    bow(kit, 'spine_03', kit.surface(1.415, 0, 0.03), 0.044, '#ec4899', '#fff1a8')
    bow(kit, 'pelvis', v(0, 1.035, -0.165), 0.085, '#ec4899', '#ffd1e8')
    for (const x of [-1, 1]) {
      kit.strand('pelvis', { tops: [v(x * 0.012, 1.0, -0.18), v(x * 0.052, 1.0, -0.175)], fall: v(x * 0.3, -1, -0.3), length: 0.4, flare: 1.5, color: '#ec4899', hem: '#ffd1e8', stay: 'back', stiffness: 0.07 })
    }
    band(kit, 'thigh_r', 'calf_r', 0.36, 0.094, 0.011, '#2c1834')
    for (const z of [-0.022, 0.022]) kunai(kit, 'thigh_r', kit.at('thigh_r').lerp(kit.at('calf_r'), 0.4).add(v(-0.108, -0.02, z)))
    for (const [s] of SIDES) {
      band(kit, `thigh_${s}`, `calf_${s}`, 0.6, 0.084, 0.008, '#ec4899')
      band(kit, `lowerarm_${s}`, `hand_${s}`, 0.85, 0.034, 0.007, '#f472b6', true)
    }
    // the scabbard across her back
    const sheath = kit.piece(new THREE.BoxGeometry(0.038, 0.62, 0.028), '#4a1d3f')
    place(kit, 'spine_03', sheath, v(0.02, 1.2, -0.14), [0, 0, 0.62])
    place(kit, 'spine_03', kit.piece(new THREE.CylinderGeometry(0.016, 0.016, 0.16, 10), '#ec4899'), v(-0.21, 1.53, -0.14), [0, 0, 0.62])

    const base = '#c92a68'
    const tip = '#ff9fca'
    const { centre, radii } = kit.head
    kit.cap(base, -0.5)
    fringe(kit, 9, [-0.68, 0.72, 0.68], [0.68, 0.72, 0.68], (k) => [(k - 0.5) * 0.9 + 0.12, -0.95, 0.22], (k) => 0.085 + zig(k, 0.022, 0) + Math.abs(k - 0.5) * 0.06, 0.024, base, tip)
    for (const x of [-1, 1]) {
      kit.lock([x * 0.93, 0.15, 0.42], [x * 0.1, -1, 0.1], 0.24, 0.022, base, tip)
      kit.lock([x * 0.85, 0.2, 0.1], [x * 0.15, -1, -0.15], 0.2, 0.03, base, tip)
    }
    const knot = centre.clone().add(v(0, radii.y * 0.72, -radii.z * 0.85))
    const hairTie = new THREE.TorusGeometry(0.034, 0.012, 8, 18).rotateX(-0.7)
    place(kit, 'Head', kit.piece(hairTie, '#fbcfe8'), knot)
    kit.strand('Head', { tops: [knot], fall: v(0, -0.75, -0.65), length: 0.68, rows: 11, radius: (t) => 0.014 + 0.046 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) * (1 - t * 0.35), color: base, hem: tip, stiffness: 0.07, stay: 'back' })
    // flower pin
    const pin = kit.head.on([0.82, 0.5, 0.35], 1.14)
    for (let i = 0; i < 5; i++) {
      const petal = new THREE.SphereGeometry(0.017, 8, 6).scale(1, 1, 0.5)
      place(kit, 'Head', kit.piece(petal, '#ffc2dd', false), pin.clone().add(v(0, Math.cos((i / 5) * TAU) * 0.022, Math.sin((i / 5) * TAU) * 0.022)))
    }
    gem(kit, 'Head', pin.clone().add(v(0.008, 0, 0)), '#fff1a8', 0.012)
  },
}

// ---------------------------------------------------------------- Ren: dark flame brawler

const ren: Design = {
  scale: 1.09,
  build: 1.2,
  muscle: 1.55,
  shoulders: 1.18,
  skin: '#d79a76',
  rim: '#fb923c',
  face: { iris: ['#3d0800', '#ff8a14'], brow: '#3a0a08', lips: '#6d2a24', scar: true },
  paint: paintBy({
    torso: (t) => (t < 0.31 ? '#241c24' : '#d79a76'),
    neck: () => '#d79a76',
    arm: (t) => (t < 0.55 ? '#d79a76' : '#1a141c'),
    leg: (t) => (t < 0.74 ? '#241c24' : '#120e14'),
    hand: () => '#1a141c',
    foot: (t) => (t > 0.72 ? '#c2410c' : '#120e14'),
  }),
  cuts: { torso: [0.31], arm: [0.55], leg: [0.74] },
  wear(kit) {
    kit.shell('torso', 0.4, 1, 0.014, '#17121a', { arc: open(0.85) })
    for (const arc of [[0.8, 0.92], [TAU - 0.92, TAU - 0.8]] as [number, number][]) kit.shell('torso', 0.4, 1, 0.02, '#c2410c', { arc })
    kit.shell('torso', 0.25, 0.35, 0.022, '#7f1d1d')
    // a leather strap across the chest, a beast tooth necklace and a chain slung from the hip
    strap(kit, 'spine_03', '#4a2a18', 1.3, { tilt: 0.13, grow: 0.026, thick: 0.014 })
    place(kit, 'spine_03', kit.piece(new THREE.TorusGeometry(0.026, 0.008, 6, 4), '#d9a13b'), kit.surface(1.305, 0.15, 0.04))
    string(kit, 'spine_03', 11, (i) => kit.surface(1.475 - Math.sin((i / 10) * Math.PI) * 0.075, (i / 10 - 0.5) * 1.9, 0.022), () => new THREE.ConeGeometry(0.01, 0.04, 6).rotateX(Math.PI), '#efe3d0')
    string(kit, 'pelvis', 20, (i) => kit.surface(1.0 - Math.sin((i / 19) * Math.PI) * 0.1, 0.35 + (i / 19) * 1.9, 0.045), () => new THREE.TorusGeometry(0.018, 0.0055, 6, 12), '#b9c2cf')
    for (const x of [-1, 1]) place(kit, 'Head', kit.piece(new THREE.TorusGeometry(0.018, 0.0045, 6, 16), '#ffb020'), kit.head.on([x, -0.42, -0.08], 1.1))
    const flame = { rows: 6, color: '#7f1d1d', hem: '#ff6a13' }
    kit.strand('pelvis', { ...flame, tops: [v(-0.07, 1.03, 0.115), v(0, 1.03, 0.125), v(0.07, 1.03, 0.115)], fall: v(0, -1, 0.14), length: 0.42, flare: 0.85, stay: 'front', stiffness: 0.12 })
    kit.strand('pelvis', { ...flame, tops: [v(-0.13, 1.03, -0.09), v(0, 1.03, -0.135), v(0.13, 1.03, -0.09)], fall: v(0, -1, -0.2), length: 0.46, flare: 1.3, stay: 'back', stiffness: 0.1 })
    for (const [s, x] of SIDES) {
      const leg = s === 'l' ? 'legL' : 'legR'
      const arm = s === 'l' ? 'armL' : 'armR'
      kit.shell(leg, 0, 0.74, 0.02, '#241c24')
      kit.shell(leg, 0.73, 1.01, 0.022, '#15101a')
      place(kit, `calf_${s}`, kit.piece(new THREE.SphereGeometry(0.062, 14, 10).scale(1, 1.2, 0.7), '#c2410c'), kit.at(`calf_${s}`).add(v(0, 0.005, 0.058)))
      // oversized burning gauntlets
      kit.shell(arm, 0.56, 1.02, (t) => 0.026 + 0.014 * Math.sin((t - 0.56) * 6), '#1c1520')
      for (const t of [0.14, 0.5, 0.86]) band(kit, `lowerarm_${s}`, `hand_${s}`, t, 0.082 - t * 0.018, 0.008, '#ff6a13', true)
      const fist = kit.glow(new THREE.BoxGeometry(0.03, 0.02, 0.1), '#ff7a1a', 1.9)
      place(kit, `hand_${s}`, fist, kit.at(`index_01_${s}`).add(v(-x * 0.015, 0.026, -0.03)))
      for (const t of [0.34, 0.5]) band(kit, `upperarm_${s}`, `lowerarm_${s}`, t, 0.076, 0.0055, '#ff6a13', true)
      // spiked shoulders
      pauldron(kit, s, x, '#1c1520', '#c2410c', 1.18)
      for (const [dz, h] of [[-0.05, 0.1], [0.01, 0.14], [0.065, 0.09]] as const) {
        const horn = kit.piece(new THREE.ConeGeometry(0.022, h, 8), '#efe3d0')
        place(kit, `upperarm_${s}`, horn, kit.at(`upperarm_${s}`).add(v(x * 0.035, 0.1 + h * 0.3, dz)), [dz * 3, 0, -x * 0.55])
      }
      const root = kit.head.on([x * 0.55, 0.8, 0.35], 1)
      const up = root.clone().add(v(x * 0.09, 0.075, 0.02))
      const end = root.clone().add(v(x * 0.075, 0.175, -0.015))
      kit.attach('Head', kit.piece(spike(root, up, end, 0.025, 1, '#2b1612', '#ff6a13'), 'painted'))
    }
    const base = '#3d0910'
    const tip = '#ff5416'
    kit.cap('#3d0910', -0.25)
    fringe(kit, 7, [-0.7, 0.8, 0.45], [0.7, 0.8, 0.45], (k) => [(k - 0.5) * 1.5, 0.95, -0.15], (k) => 0.14 + zig(k, 0.05, 0), 0.034, base, tip)
    fringe(kit, 8, [-0.8, 0.75, -0.3], [0.8, 0.75, -0.3], (k) => [(k - 0.5) * 2, 0.45, -0.85], (k) => 0.17 + zig(k, 0.055, 0), 0.042, base, tip)
    fringe(kit, 7, [-0.85, 0.05, -0.55], [0.85, 0.05, -0.55], (k) => [(k - 0.5) * 1.3, -0.45, -0.9], (k) => 0.15 + zig(k, 0.04, 0), 0.038, base, tip)
    fringe(kit, 3, [-0.35, 0.68, 0.72], [0.35, 0.68, 0.72], (k) => [(k - 0.2) * 0.8, -0.35, 0.75], () => 0.09, 0.022, base, tip)
  },
}

// ---------------------------------------------------------------- Sora: sky ninja

const wraps = (t: number) => (Math.floor(t / 0.055) % 2 ? '#a9d8c0' : '#24493d')

const sora: Design = {
  scale: 0.97,
  build: 0.95,
  shoulders: 0.93,
  female: true,
  skin: '#eebd96',
  rim: '#4ade80',
  face: { iris: ['#04301f', '#3dffa8'], brow: '#10443a', lips: '#a85a52', female: true },
  paint: paintBy({
    torso: (t, a) => (t > 0.42 && t < 0.93 && fromFront(a) < 1.35 ? '#17874a' : '#101f1c'),
    neck: () => '#101f1c',
    arm: (t) => (t < 0.08 ? '#101f1c' : t < 0.46 ? '#eebd96' : wraps(t)),
    leg: (t) => (t < 0.58 ? '#132824' : wraps(t)),
    hand: (t) => (t < 0.5 ? '#1c3a31' : '#eebd96'),
    foot: () => '#101f1c',
  }),
  cuts: { torso: [0.42, 0.93], arm: [0.08, 0.46], leg: [0.58] },
  wear(kit) {
    for (const arc of [[1.3, 1.42], [TAU - 1.42, TAU - 1.3]] as [number, number][]) kit.shell('torso', 0.42, 0.93, 0.009, '#86efac', { arc })
    kit.shell('torso', 0.27, 0.37, 0.018, '#86efac')
    place(kit, 'pelvis', kit.piece(new THREE.BoxGeometry(0.12, 0.085, 0.055), '#3f2a1c'), v(0.02, 1.0, -0.13))
    for (const [s, x] of SIDES) {
      const leg = s === 'l' ? 'legL' : 'legR'
      kit.shell(leg, 0.02, 0.56, (t) => 0.014 + 0.026 * Math.max(0, Math.sin((t / 0.56) * Math.PI)), '#132824')
      // rings of wind turning round the wrists
      const ring = band(kit, `lowerarm_${s}`, `hand_${s}`, 0.82, 0.078, 0.006, '#4ade80', true)
      const inner = band(kit, `lowerarm_${s}`, `hand_${s}`, 0.66, 0.062, 0.004, '#a7f3d0', true)
      kit.animate((time) => {
        ring.scale.setScalar(1 + Math.sin(time * 5 + x) * 0.12)
        inner.scale.setScalar(1 + Math.sin(time * 5 + x + 2) * 0.16)
      })
      kit.strand('pelvis', { tops: [v(x * 0.08, 1.02, 0.09), v(x * 0.14, 1.02, 0.03)], fall: v(x * 0.25, -1, 0.1), length: 0.34, color: '#17874a', hem: '#86efac', stay: 'front', stiffness: 0.14 })
    }
    pauldron(kit, 'r', -1, '#1c3a31', '#86efac', 0.78)
    for (const x of [-1, 1]) strap(kit, 'spine_03', '#3f2a1c', 1.3, { tilt: x * 0.125, grow: 0.022, thick: 0.009 })
    gem(kit, 'spine_03', kit.surface(1.3, 0, 0.035), '#4ade80', 0.022)
    band(kit, 'thigh_r', 'calf_r', 0.3, 0.098, 0.01, '#3f2a1c')
    for (const z of [-0.03, 0.005, 0.04]) kunai(kit, 'thigh_r', kit.at('thigh_r').lerp(kit.at('calf_r'), 0.33).add(v(-0.112, -0.015, z)))
    for (const [s, x] of SIDES) {
      const up = x > 0 ? Math.PI / 2 : (3 * Math.PI) / 2
      kit.shell(x > 0 ? 'armL' : 'armR', 0.6, 0.9, 0.022, '#86efac', { arc: [up - 0.9, up + 0.9] })
      band(kit, `calf_${s}`, `foot_${s}`, 0.04, 0.062, 0.012, '#86efac')
    }
    // scarf: a thick coil and two long tails
    place(kit, 'spine_03', kit.piece(new THREE.TorusGeometry(0.062, 0.033, 10, 26).rotateX(Math.PI / 2), '#22a35a'), v(0, 1.497, -0.004))
    for (const x of [-1, 1]) {
      kit.strand('spine_03', { tops: [v(x * 0.012, 1.5, -0.08), v(x * 0.078, 1.49, -0.07)], fall: v(x * 0.25, -0.45, -1), length: 0.78, rows: 10, flare: 1.5, color: '#22a35a', hem: '#bbf7d0', stiffness: 0.035, stay: 'back' })
    }
    const { centre, radii } = kit.head
    // half mask over nose and mouth
    const mask = new THREE.SphereGeometry(1, 28, 14, Math.PI / 2 - 1.05, 2.1, 0.605 * Math.PI, 0.29 * Math.PI)
    const spots = mask.getAttribute('position')
    for (let i = 0; i < spots.count; i++) {
      const low = Math.max(0, -spots.getY(i))
      spots.setXYZ(i, spots.getX(i) * radii.x * 1.06 * (1 - 0.48 * low * low), spots.getY(i) * radii.y * 1.03, spots.getZ(i) * radii.z * 1.075 * (1 - 0.1 * low * low))
    }
    mask.computeVertexNormals()
    place(kit, 'Head', kit.piece(mask, '#142622'), centre.clone())

    const base = '#0c4a43'
    const tip = '#5eead4'
    kit.cap(base, -0.55)
    fringe(kit, 9, [-0.7, 0.7, 0.68], [0.7, 0.7, 0.68], (k) => [(k - 0.72) * 0.8, -0.95, 0.2], (k) => 0.09 + zig(k, 0.018, 0), 0.025, base, tip)
    fringe(kit, 9, [-0.95, 0.1, 0.1], [0.95, 0.1, 0.1], (k) => [(k - 0.5) * 0.5, -1, -0.2 - Math.sin(k * Math.PI) * 0.5], (k) => 0.14 + Math.sin(k * Math.PI) * 0.02, 0.032, base, tip)
    fringe(kit, 6, [-0.5, 0.9, -0.45], [0.5, 0.9, -0.45], (k) => [(k - 0.5) * 1.1, 0.55, -0.85], (k) => 0.11 + zig(k, 0.03, 0), 0.03, base, tip)
  },
}

// ---------------------------------------------------------------- Vera: ruby knight

const vera: Design = {
  scale: 1,
  build: 1,
  shoulders: 0.98,
  female: true,
  skin: '#fbd7c2',
  rim: '#fb7185',
  face: { iris: ['#520414', '#ff3b5e'], brow: '#a8782a', lips: '#c22d4a', female: true },
  paint: paintBy({
    torso: (t, a) => (t > 0.5 && t < 0.9 ? '#a80f2c' : fromFront(a) < 0.3 && t > 0.36 && t < 0.5 ? '#f2c14e' : '#2a1620'),
    neck: () => '#2a1620',
    arm: (t) => (t < 0.56 ? '#2a1620' : '#a80f2c'),
    leg: (t) => (t < 0.36 ? '#2a1620' : '#8f0c26'),
    hand: () => '#8f0c26',
    foot: (t) => (t > 0.75 ? '#f2c14e' : '#8f0c26'),
  }),
  cuts: { torso: [0.36, 0.5, 0.9], arm: [0.56], leg: [0.36] },
  wear(kit) {
    kit.shell('torso', 0.52, 0.9, 0.018, '#c01232')
    kit.shell('torso', 0.5, 0.535, 0.024, '#f2c14e')
    kit.shell('torso', 0.885, 0.92, 0.024, '#f2c14e')
    kit.shell('torso', 0.25, 0.34, 0.022, '#f2c14e')
    gem(kit, 'spine_03', v(0, 1.33, 0.165), '#ff2d55', 0.033)
    gem(kit, 'pelvis', v(0, 1.047, 0.12), '#ff2d55', 0.022)
    const plate = { rows: 5, color: '#c01232', hem: '#f2c14e', stiffness: 0.3 }
    for (const x of [-1, 1]) {
      kit.strand('pelvis', { ...plate, tops: [v(x * 0.03, 1.02, 0.11), v(x * 0.105, 1.02, 0.09)], fall: v(x * 0.16, -1, 0.28), length: 0.3, flare: 1.35, stay: 'front' })
      kit.strand('pelvis', { ...plate, tops: [v(x * 0.145, 1.02, 0.055), v(x * 0.165, 1.02, -0.045)], fall: v(x * 0.45, -1, 0), length: 0.32, flare: 1.25 })
    }
    kit.strand('spine_03', { tops: [-0.17, -0.11, -0.05, 0, 0.05, 0.11, 0.17].map((x) => v(x, 1.455 - Math.abs(x) * 0.12, -0.12)), fall: v(0, -1, -0.24), length: 0.92, rows: 10, flare: 1.75, color: '#8a0a26', hem: '#35030f', stiffness: 0.05, stay: 'back' })
    for (const [s, x] of SIDES) {
      const leg = s === 'l' ? 'legL' : 'legR'
      const arm = s === 'l' ? 'armL' : 'armR'
      pauldron(kit, s, x, '#c01232', '#f2c14e', 1)
      kit.shell(leg, 0.42, 1.01, 0.016, '#c01232')
      kit.shell(leg, 0.4, 0.47, 0.028, '#f2c14e')
      kit.shell(arm, 0.62, 0.98, 0.016, '#c01232')
      kit.shell(arm, 0.6, 0.64, 0.022, '#f2c14e')
      kit.shell(arm, 0.95, 0.99, 0.022, '#f2c14e')
      gem(kit, `calf_${s}`, kit.at(`calf_${s}`).add(v(0, 0, 0.082)), '#ff5c7a', 0.022)
    }
    // gorget, gold lines on the breastplate, knee guards and the sword at her hip
    strap(kit, 'spine_03', '#f2c14e', 1.478, { grow: 0.022, thick: 0.014 })
    for (const x of [-1, 1]) {
      strap(kit, 'spine_03', '#f2c14e', 1.39, { tilt: x * 0.055, grow: 0.027, thick: 0.007, from: x > 0 ? 0 : TAU - 1.5, to: x > 0 ? 1.5 : TAU })
    }
    for (const [s] of SIDES) {
      const knee = kit.at(`calf_${s}`).add(v(0, 0, 0.062))
      place(kit, `calf_${s}`, kit.piece(new THREE.SphereGeometry(0.05, 14, 10).scale(1, 1.3, 0.6), '#c01232'), knee)
      place(kit, `calf_${s}`, kit.piece(new THREE.TorusGeometry(0.05, 0.007, 6, 20).scale(1, 1.3, 1), '#f2c14e'), knee.clone().add(v(0, 0, 0.012)))
      place(kit, `calf_${s}`, kit.piece(new THREE.ConeGeometry(0.02, 0.07, 6), '#f2c14e'), knee.clone().add(v(0, 0.082, 0.004)))
    }
    const hip = v(0.21, 0.98, -0.03)
    const lean: Vec = [0.55, 0, 0.14]
    const along = v(0, 1, 0).applyEuler(new THREE.Euler(...lean))
    const part = (geometry: THREE.BufferGeometry, color: string, d: number) => place(kit, 'pelvis', kit.piece(geometry, color), hip.clone().addScaledVector(along, d), lean)
    part(new THREE.BoxGeometry(0.03, 0.56, 0.062), '#3a0a14', -0.26)
    part(new THREE.BoxGeometry(0.038, 0.035, 0.07), '#f2c14e', -0.54)
    part(new THREE.BoxGeometry(0.045, 0.03, 0.15), '#f2c14e', 0.04)
    part(new THREE.CylinderGeometry(0.015, 0.015, 0.13, 10), '#5a1020', 0.12)
    gem(kit, 'pelvis', hip.clone().addScaledVector(along, 0.2), '#ff2d55', 0.026)

    const { centre, radii } = kit.head
    const crown = new THREE.TorusGeometry(1, 0.045, 8, 40, Math.PI).rotateX(Math.PI / 2).scale(radii.x * 1.14, 0.2, radii.z * 1.16)
    place(kit, 'Head', kit.piece(crown, '#f2c14e'), centre.clone().add(v(0, radii.y * 0.52, 0)), [-0.3, 0, 0])
    for (const [x, h] of [[-0.045, 0.045], [0, 0.085], [0.045, 0.045]] as const) {
      const tine = kit.piece(new THREE.ConeGeometry(0.014, h, 6), '#f2c14e')
      place(kit, 'Head', tine, centre.clone().add(v(x, radii.y * 0.68 + h / 2, radii.z * 0.92 - Math.abs(x) * 0.35)))
    }
    gem(kit, 'Head', centre.clone().add(v(0, radii.y * 0.66, radii.z * 1.08)), '#ff2d55', 0.019)

    const base = '#e9b93f'
    const tip = '#fff0b0'
    kit.cap(base, -0.6)
    fringe(kit, 9, [-0.68, 0.68, 0.7], [0.68, 0.68, 0.7], (k) => [(k - 0.5) * 1.5, -0.75, 0.15], (k) => 0.085 + Math.abs(k - 0.5) * 0.08, 0.026, base, tip)
    for (const x of [-1, 1]) {
      kit.lock([x * 0.9, 0.15, 0.45], [x * 0.05, -1, 0.12], 0.3, 0.026, base, tip)
      kit.strand('Head', { tops: [kit.head.on([x * 0.7, 0.2, -0.75], 1.05)], fall: v(x * 0.14, -1, -0.28), length: 0.58, rows: 9, radius: (t) => 0.062 * (1 - t * 0.7) + 0.004, color: base, hem: tip, stiffness: 0.08, stay: 'back' })
    }
    kit.strand('Head', { tops: [kit.head.on([0, 0.1, -1], 1.05)], fall: v(0, -1, -0.3), length: 0.66, rows: 10, radius: (t) => 0.105 * (1 - t * 0.72) + 0.006, color: base, hem: tip, stiffness: 0.08, stay: 'back' })
  },
}

// ---------------------------------------------------------------- Yuna: star mage

function star(size: number) {
  const shape = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? size * 0.42 : size
    const a = (i / 10) * TAU + Math.PI / 2
    if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r)
    else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  return new THREE.ShapeGeometry(shape)
}

const yuna: Design = {
  scale: 0.91,
  build: 0.93,
  shoulders: 0.9,
  female: true,
  skin: '#fcdccb',
  rim: '#a78bfa',
  face: { iris: ['#1d0d66', '#b39bff'], brow: '#6a579c', lips: '#b84e7a', female: true },
  paint: paintBy({
    torso: (t, a) => (fromFront(a) < 0.12 && t > 0.38 && t < 0.9 ? '#fcd34d' : '#33206a'),
    neck: (t) => (t < 0.4 ? '#170d36' : '#fcdccb'),
    arm: (t) => (t < 0.55 ? '#33206a' : t < 0.72 ? '#fcdccb' : '#170d36'),
    leg: (t) => (t < 0.24 ? '#fcdccb' : t < 0.28 ? '#fcd34d' : '#1c1040'),
    hand: () => '#170d36',
    foot: (t) => (t > 0.75 ? '#fcd34d' : '#33206a'),
  }),
  cuts: { torso: [0.38, 0.9], arm: [0.55, 0.72], leg: [0.24, 0.28] },
  wear(kit) {
    kit.shell('torso', 0.8, 1.03, 0.032, '#170d36')
    kit.shell('torso', 0.775, 0.81, 0.038, '#fcd34d')
    kit.shell('torso', 0.25, 0.34, 0.016, '#fcd34d')
    place(kit, 'spine_03', kit.glow(star(0.036), '#fde68a', 1.5), v(0, 1.31, 0.172))
    const coat = { rows: 7, color: '#33206a', hem: '#8b5cf6' }
    kit.strand('pelvis', { ...coat, tops: [v(-0.15, 1.05, -0.05), v(-0.09, 1.05, -0.12), v(0, 1.05, -0.135), v(0.09, 1.05, -0.12), v(0.15, 1.05, -0.05)], fall: v(0, -1, -0.3), length: 0.62, flare: 2, stay: 'back', stiffness: 0.07 })
    for (const x of [-1, 1]) {
      kit.strand('pelvis', { ...coat, tops: [v(x * 0.03, 1.03, 0.1), v(x * 0.095, 1.03, 0.085), v(x * 0.15, 1.03, 0.025)], fall: v(x * 0.35, -1, 0.3), length: 0.28, flare: 1.8, stay: 'front', stiffness: 0.18 })
    }
    for (const [s, x] of SIDES) {
      const arm = s === 'l' ? 'armL' : 'armR'
      kit.shell(arm, -0.12, 0.26, (t) => 0.008 + 0.036 * Math.max(0, Math.sin(((t + 0.12) / 0.38) * Math.PI)), '#4c2f96')
      kit.shell(arm, 0.4, 0.57, (t) => 0.008 + (t - 0.4) * 0.19, '#33206a')
      band(kit, `lowerarm_${s}`, `hand_${s}`, 0.14, 0.075, 0.008, '#fcd34d')
      place(kit, `calf_${s}`, kit.glow(star(0.022), '#fde68a', 1.4), kit.at(`calf_${s}`).add(v(x * 0.01, -0.06, 0.056)))
    }
    // a short cape over the shoulders, a bow at the throat, and her spell book
    const capelet = loft(
      [[1.515, 0.062, 0.058], [1.485, 0.14, 0.105], [1.44, 0.22, 0.14], [1.4, 0.245, 0.155]].map(([y, u, d], i) => ({
        c: v(0, y, -0.012),
        u,
        v: d,
        color: () => new THREE.Color(i === 3 ? '#fcd34d' : '#27175a'),
      })),
      v(0, 0, 1),
      44,
      { arc: open(0.42), caps: false },
    )
    kit.attach('spine_03', kit.piece(capelet, 'painted'))
    bow(kit, 'spine_03', v(0, 1.462, 0.135), 0.036, '#fcd34d', '#c4b5fd')
    strap(kit, 'pelvis', '#170d36', 1.01, { grow: 0.022, thick: 0.013 })
    place(kit, 'pelvis', kit.piece(new THREE.BoxGeometry(0.052, 0.15, 0.115), '#5b2d8f'), v(-0.215, 0.92, 0.005), [0, 0, -0.14])
    place(kit, 'pelvis', kit.piece(new THREE.BoxGeometry(0.04, 0.132, 0.12), '#f5ecd7'), v(-0.214, 0.92, 0.008), [0, 0, -0.14])
    place(kit, 'pelvis', kit.glow(star(0.028), '#fde68a', 1.5), v(-0.246, 0.916, 0.005), [0, -Math.PI / 2, 0])

    // the hat
    const { centre, radii } = kit.head
    const brim = centre.clone().add(v(0, radii.y * 0.74, -0.012))
    place(kit, 'Head', kit.piece(new THREE.CylinderGeometry(0.168, 0.178, 0.011, 36), '#27175a'), brim, [-0.22, 0, 0])
    const crown = loft(
      [[0, 0, 0.095], [0.065, -0.008, 0.066], [0.13, -0.026, 0.044], [0.185, -0.065, 0.026], [0.2, -0.12, 0.008]].map(([y, z, r]) => ({
        c: brim.clone().add(v(0, y, z)),
        u: r,
        v: r,
        color: () => new THREE.Color('#33206a'),
      })),
      v(0, 0, 1),
      20,
    )
    kit.attach('Head', kit.piece(crown, 'painted'))
    place(kit, 'Head', kit.piece(new THREE.TorusGeometry(0.094, 0.011, 8, 36).rotateX(Math.PI / 2), '#fcd34d'), brim.clone().add(v(0, 0.02, 0)), [-0.22, 0, 0])
    place(kit, 'Head', kit.glow(star(0.035), '#fde68a', 1.7), brim.clone().add(v(0.028, 0.038, 0.098)), [-0.3, 0.28, 0])

    const base = '#b9a8f5'
    const tip = '#7c4dea'
    kit.cap(base, -0.5)
    fringe(kit, 9, [-0.68, 0.55, 0.75], [0.68, 0.55, 0.75], (k) => [(k - 0.5) * 0.7, -1, 0.2], (k) => 0.075 + zig(k, 0.016, 0), 0.025, base, tip)
    for (const x of [-1, 1]) {
      kit.lock([x * 0.93, 0.05, 0.38], [x * 0.08, -1, 0.1], 0.21, 0.024, base, tip)
      const knot = kit.head.on([x * 0.92, -0.05, -0.5], 1.12)
      place(kit, 'Head', kit.glow(star(0.024), '#fde68a', 1.4), knot.clone().add(v(x * 0.024, 0, 0.01)), [0, x * 1.3, 0])
      kit.strand('Head', { tops: [knot], fall: v(x * 0.5, -1, -0.2), length: 0.5, rows: 9, radius: (t) => 0.012 + 0.036 * Math.sin(Math.min(1, t + 0.18) * Math.PI), color: base, hem: tip, stiffness: 0.08 })
    }
    // three crystals that never stop circling her
    const crystals = [0, 1, 2].map((i) => kit.float(kit.glow(new THREE.OctahedronGeometry(0.034).scale(0.7, 1.4, 0.7), i === 1 ? '#fde68a' : '#c4b5fd', 1.8)))
    kit.animate((time) => {
      crystals.forEach((c, i) => {
        const a = time * 1.5 + (i / 3) * TAU
        c.position.set(Math.cos(a) * 0.42, 1.36 + Math.sin(time * 2 + i * 2) * 0.08, Math.sin(a) * 0.3 - 0.05)
        c.rotation.y = time * 3
      })
    })
  },
}

export const DESIGNS: Record<string, Design> = { kai, mira, ren, sora, vera, yuna }
