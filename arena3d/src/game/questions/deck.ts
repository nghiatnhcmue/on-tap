import { mulberry32, shuffle, type QKind, type Question, type Rng } from '../types'

export function shuffleOptions(q: Question, rng: Rng): Question {
  // "Đúng" luôn ở bên trái
  if (q.kind === 'truefalse') return q
  const order = shuffle(q.options.map((_, i) => i), rng)
  return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) }
}

/** tỉ lệ mức độ câu hỏi theo độ khó 1 đến 5 của trận */
const MIX: Record<number, QKind[]> = {
  1: ['l1', 'l1', 'l2'],
  2: ['l1', 'l2', 'l2'],
  3: ['l1', 'l2', 'l2', 'l3'],
  4: ['l2', 'l2', 'l3', 'l3', 'l4'],
  5: ['l2', 'l3', 'l3', 'l4'],
}

export interface Deck {
  next: (difficulty?: number) => Question
  /** số câu khác nhau */
  size: number
}

export interface DeckOptions {
  pool: Question[]
  /** id câu trong ngân hàng đang nằm ở mục "Câu hay sai": được hỏi trước */
  missed?: readonly string[]
  seed?: number
  /** mức độ mà người chơi đã tắt */
  off?: readonly QKind[]
}

/** Bộ câu của một trận: các mức độ xen kẽ, hết câu của một mức mới lặp lại, câu từng sai ra trước. */
export function createDeck({ pool, missed = [], seed = Date.now(), off = [] }: DeckOptions): Deck {
  const rng = mulberry32(seed)
  const wrong = new Set(missed)
  const wanted = pool.filter((q) => !off.includes(q.kind))
  const all = wanted.length ? wanted : pool
  if (!all.length) throw new Error('Không có câu hỏi nào')
  const present = new Set(all.map((q) => q.kind))
  const piles = new Map<QKind, Question[]>()
  const draw = (kind: QKind) => {
    let pile = piles.get(kind)
    if (!pile?.length) {
      // câu cuối chồng được rút trước
      pile = shuffle(all.filter((q) => q.kind === kind), rng)
        .sort((a, b) => Number(wrong.has(a.item?.id ?? '')) - Number(wrong.has(b.item?.id ?? '')))
      piles.set(kind, pile)
    }
    return pile.pop()!
  }
  const orders = new Map<number, QKind[]>()
  let turn = 0
  return {
    size: all.length,
    next(difficulty = 3) {
      let order = orders.get(difficulty)
      if (!order) {
        const mix = MIX[difficulty].filter((kind) => present.has(kind))
        order = shuffle(mix.length ? mix : [...present], rng)
        orders.set(difficulty, order)
      }
      return shuffleOptions(draw(order[turn++ % order.length]), rng)
    },
  }
}
