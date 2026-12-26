/** Faces are painted on a canvas and wrapped over the front of the head. */
import * as THREE from 'three'

export type Expression = 'neutral' | 'angry' | 'sad' | 'happy' | 'blink'

export interface FaceStyle {
  /** iris, from the top of the eye to the bottom */
  iris: [string, string]
  brow: string
  lips: string
  female?: boolean
  scar?: boolean
}

const SIZE = 512
/** eye centres and the features below them, matching the patch of the head the canvas covers */
const EYE_X = 0.165 * SIZE
const EYE_Y = 0.41 * SIZE

function eye(g: CanvasRenderingContext2D, style: FaceStyle, side: -1 | 1, mood: Expression) {
  // smaller than the usual anime eye, which reads as an adult
  const w = style.female ? 92 : 86
  const h = (style.female ? 56 : 38) * (mood === 'angry' ? 0.82 : 1)
  g.save()
  g.translate(SIZE / 2 + side * EYE_X, EYE_Y)
  g.scale(side, 1) // drawn as the right hand eye of the picture, mirrored for the other
  if (mood === 'blink' || mood === 'happy') {
    g.strokeStyle = '#1b1220'
    g.lineWidth = 11
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(-w / 2, 4)
    g.quadraticCurveTo(0, mood === 'happy' ? -h * 0.55 : h * 0.3, w / 2, -2)
    g.stroke()
    g.restore()
    return
  }
  const tilt = mood === 'angry' ? 10 : mood === 'sad' ? -8 : 0
  const shape = new Path2D()
  shape.moveTo(-w / 2, 6 + tilt)
  shape.bezierCurveTo(-w * 0.3, -h * 0.55 + tilt * 0.5, w * 0.15, -h * 0.72, w / 2, -h * 0.42 - tilt)
  shape.bezierCurveTo(w * 0.42, h * 0.3, w * 0.12, h * 0.52, -w * 0.18, h * 0.46)
  shape.bezierCurveTo(-w * 0.38, h * 0.4, -w * 0.46, h * 0.22, -w / 2, 6 + tilt)
  g.fillStyle = '#fbfaff'
  g.fill(shape)
  g.save()
  g.clip(shape)
  const r = Math.min(h * 0.58, 24)
  const shade = g.createLinearGradient(0, -r, 0, r)
  shade.addColorStop(0, style.iris[0])
  shade.addColorStop(1, style.iris[1])
  g.fillStyle = shade
  g.beginPath()
  g.ellipse(-4, 2, r * 0.86, r * 1.05, 0, 0, Math.PI * 2)
  g.fill()
  g.lineWidth = 4
  g.strokeStyle = style.iris[0]
  g.stroke()
  g.fillStyle = '#0c0712'
  g.beginPath()
  g.ellipse(-4, 4, r * 0.34, r * 0.5, 0, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.arc(-4 - r * 0.34 * side, -r * 0.4, r * 0.24, 0, Math.PI * 2)
  g.arc(-4 + r * 0.3 * side, r * 0.45, r * 0.11, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = 'rgba(30,16,50,0.28)'
  g.fillRect(-w, -h, w * 2, h * 0.5)
  g.restore()
  // upper lid with a flick at the outer corner
  g.strokeStyle = '#1b1220'
  g.lineCap = 'round'
  g.lineJoin = 'round'
  g.lineWidth = style.female ? 10 : 8
  g.beginPath()
  g.moveTo(-w / 2, 6 + tilt)
  g.bezierCurveTo(-w * 0.3, -h * 0.55 + tilt * 0.5, w * 0.15, -h * 0.72, w / 2, -h * 0.42 - tilt)
  g.lineTo(w / 2 + 10, -h * 0.64 - tilt)
  g.stroke()
  g.lineWidth = 3
  g.beginPath()
  g.moveTo(w * 0.34, h * 0.34)
  g.quadraticCurveTo(0, h * 0.58, -w * 0.3, h * 0.4)
  g.stroke()
  // the fold of the lid
  g.strokeStyle = 'rgba(110,55,45,0.45)'
  g.beginPath()
  g.moveTo(-w * 0.36, -h * 0.55)
  g.quadraticCurveTo(w * 0.06, -h * 0.98, w * 0.42, -h * 0.72)
  g.stroke()
  g.restore()
}

function brow(g: CanvasRenderingContext2D, style: FaceStyle, side: -1 | 1, mood: Expression) {
  const lift = style.female ? 54 : 42
  const inner = mood === 'angry' ? 26 : mood === 'sad' ? -16 : 6
  const outer = mood === 'angry' ? -14 : mood === 'sad' ? 10 : -4
  g.save()
  g.translate(SIZE / 2 + side * EYE_X, EYE_Y - lift)
  g.scale(side, 1)
  g.fillStyle = style.brow
  g.beginPath()
  g.moveTo(-52, inner)
  g.quadraticCurveTo(0, (inner + outer) / 2 - 10, 58, outer)
  g.quadraticCurveTo(0, (inner + outer) / 2 + (style.female ? -2 : 5), -52, inner + (style.female ? 7 : 16))
  g.closePath()
  g.fill()
  g.restore()
}

function mouth(g: CanvasRenderingContext2D, style: FaceStyle, mood: Expression) {
  const x = SIZE / 2
  const y = 0.7 * SIZE
  g.strokeStyle = style.lips
  g.fillStyle = '#5a1620'
  g.lineCap = 'round'
  g.lineWidth = 6
  g.beginPath()
  if (mood === 'angry') {
    // gritted teeth
    g.moveTo(x - 40, y - 6)
    g.lineTo(x + 40, y - 6)
    g.lineTo(x + 26, y + 18)
    g.lineTo(x - 26, y + 18)
    g.closePath()
    g.fill()
    g.stroke()
    g.fillStyle = '#ffffff'
    g.fillRect(x - 32, y - 4, 64, 8)
    return
  }
  if (mood === 'happy') {
    g.moveTo(x - 36, y - 4)
    g.quadraticCurveTo(x, y + 40, x + 36, y - 4)
    g.closePath()
    g.fill()
    g.stroke()
    return
  }
  if (mood === 'sad') {
    g.ellipse(x, y + 6, 17, 13, 0, 0, Math.PI * 2)
    g.fill()
    g.stroke()
    return
  }
  g.lineWidth = 4
  g.moveTo(x - 30, y)
  g.quadraticCurveTo(x - 10, y + 5, x, y + 2)
  g.quadraticCurveTo(x + 12, y + 6, x + 30, y - 2)
  g.stroke()
  // lips: a soft colour above the line, a fuller one below
  g.globalAlpha = style.female ? 0.75 : 0.28
  g.fillStyle = style.lips
  g.beginPath()
  g.moveTo(x - 27, y)
  g.quadraticCurveTo(x - 10, y - 13, x, y - 6)
  g.quadraticCurveTo(x + 10, y - 13, x + 27, y - 2)
  g.quadraticCurveTo(x, y + 4, x - 27, y)
  g.fill()
  g.beginPath()
  g.moveTo(x - 25, y + 3)
  g.quadraticCurveTo(x, y + 26, x + 25, y + 1)
  g.quadraticCurveTo(x, y + 9, x - 25, y + 3)
  g.fill()
  g.globalAlpha = 1
}

function paint(style: FaceStyle, mood: Expression) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const g = canvas.getContext('2d')!
  for (const side of [-1, 1] as const) {
    eye(g, style, side, mood)
    brow(g, style, side, mood === 'blink' ? 'neutral' : mood)
  }
  // nose: the shaded side of the bridge and the two shadows under the tip
  g.fillStyle = 'rgba(150,75,60,0.22)'
  g.beginPath()
  g.moveTo(SIZE / 2 + 9, EYE_Y)
  g.lineTo(SIZE / 2 + 20, 0.56 * SIZE)
  g.lineTo(SIZE / 2 + 7, 0.555 * SIZE)
  g.closePath()
  g.fill()
  g.strokeStyle = 'rgba(120,55,45,0.65)'
  g.lineWidth = 4
  g.lineCap = 'round'
  for (const side of [-1, 1]) {
    g.beginPath()
    g.moveTo(SIZE / 2 + side * 17, 0.574 * SIZE)
    g.quadraticCurveTo(SIZE / 2 + side * 10, 0.59 * SIZE, SIZE / 2 + side * 3, 0.586 * SIZE)
    g.stroke()
  }
  mouth(g, style, mood)
  if (style.female) {
    for (const side of [-1, 1]) {
      const x = SIZE / 2 + side * 105
      const blush = g.createRadialGradient(x, 0.57 * SIZE, 0, x, 0.57 * SIZE, 46)
      blush.addColorStop(0, 'rgba(255,90,120,0.42)')
      blush.addColorStop(1, 'rgba(255,90,120,0)')
      g.fillStyle = blush
      g.fillRect(x - 46, 0.57 * SIZE - 46, 92, 92)
    }
  }
  if (style.scar) {
    g.strokeStyle = 'rgba(140,45,40,0.85)'
    g.lineWidth = 7
    g.beginPath()
    g.moveTo(SIZE / 2 + 118, EYE_Y - 74)
    g.lineTo(SIZE / 2 + 62, EYE_Y + 66)
    g.stroke()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export function faceTextures(style: FaceStyle): Record<Expression, THREE.CanvasTexture> {
  return { neutral: paint(style, 'neutral'), angry: paint(style, 'angry'), sad: paint(style, 'sad'), happy: paint(style, 'happy'), blink: paint(style, 'blink') }
}
