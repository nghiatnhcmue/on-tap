import type { Stats } from './battle'
import { AVATARS, type Kind } from './avatars'
import { mulberry32 } from '../types'

export interface Fighter {
  id: string
  name: string
  title: string
  /** aura and projectile colour */
  color: string
  special: string
  finisher: string
  kind: Kind | 'original'
  /** file under /game/models; the fighters without one are built from code */
  model?: string
}

/** built from code: characters, names and moves are ours */
const BUILT: Omit<Fighter, 'kind'>[] = [
  { id: 'kai', name: 'Kai', title: 'Lôi Quyền', color: '#38bdf8', special: 'Lôi Quang Chưởng', finisher: 'Thiên Lôi Diệt' },
  { id: 'mira', name: 'Mira', title: 'Phong Vũ', color: '#f472b6', special: 'Phong Hoa Trảm', finisher: 'Bách Hoa Phong Bạo' },
  { id: 'ren', name: 'Ren', title: 'Hắc Viêm', color: '#fb923c', special: 'Viêm Long Kích', finisher: 'Hoả Ngục Liên Hoàn' },
  { id: 'sora', name: 'Sora', title: 'Thương Khung', color: '#4ade80', special: 'Thanh Phong Ba', finisher: 'Thiên Không Phá' },
  { id: 'vera', name: 'Vera', title: 'Hồng Ngọc', color: '#f43f5e', special: 'Hồng Ngọc Đạn', finisher: 'Xích Nguyệt Trận' },
  { id: 'yuna', name: 'Yuna', title: 'Tinh Quang', color: '#a78bfa', special: 'Tinh Vân Cầu', finisher: 'Ngân Hà Bộc Phá' },
]

export const FIGHTERS: Fighter[] = [
  ...AVATARS.map(({ id, name, title, color, special, finisher, kind }) => ({ id, name, title, color, special, finisher, kind, model: id })),
  ...BUILT.map((f) => ({ ...f, kind: 'original' as const })),
]

export const HEROES = FIGHTERS.map((f) => f.id)

export interface TowerFloor extends Stats {
  rank: number
  foe: Fighter
}

const FLOORS: Stats[] = [
  { hp: 220, attack: 10, timeFactor: 1.15 },
  { hp: 260, attack: 11, timeFactor: 1.05 },
  { hp: 300, attack: 12, timeFactor: 1 },
  { hp: 340, attack: 13, timeFactor: 0.92 },
  { hp: 400, attack: 15, timeFactor: 0.85 },
]

export const fighter = (id: string) => FIGHTERS.find((f) => f.id === id) ?? FIGHTERS[0]

/**
 * Five opponents, never the learner's own fighter. The same hero and draw always give the same tower;
 * a new draw shuffles in others.
 */
export function tower(heroId: string, draw = 0): TowerFloor[] {
  const hero = fighter(heroId).id
  const random = mulberry32([...`${hero}:${draw}`].reduce((seed, c) => (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0, 7))
  const others = FIGHTERS.filter((f) => f.id !== hero)
  return FLOORS.map((stats, i) => ({ ...stats, rank: i + 1, foe: others.splice(Math.floor(random() * others.length), 1)[0] }))
}
