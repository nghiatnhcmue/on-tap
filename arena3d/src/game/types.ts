import type { BankItem } from '../host'

/** 'l1'..'l4': trắc nghiệm theo mức độ nhận thức */
export type QKind = 'l1' | 'l2' | 'l3' | 'l4' | 'truefalse' | 'build' | 'pair'
/** khối lớp */
export type Level = 10 | 11 | 12

export interface Question {
  id: string
  kind: QKind
  level: Level
  prompt: string
  options: string[]
  /** vị trí đáp án đúng trong options */
  answer: number
  /** giải thích, để trống khi ngân hàng không có */
  explain: string
  /** số giây cho phép trước khi nhân hệ số của đối thủ */
  seconds: number
  /** câu trong ngân hàng mà câu này dựng từ đó; thuật ngữ soạn thêm thì không có */
  item?: BankItem
  /** câu trắc nghiệm mà đáp án là một từ ghép được từ chữ cái */
  spell?: string
  /** câu ghép chữ: từ cần ghép */
  letters?: string
  /** câu sai được hỏi lại: câu lúc đầu và số thứ tự lần hỏi */
  again?: { of: Question; n: number }
}

export const KIND_LABEL: Record<QKind, string> = {
  l1: 'Nhận biết',
  l2: 'Thông hiểu',
  l3: 'Vận dụng',
  l4: 'Vận dụng cao',
  truefalse: 'Đúng hay sai',
  build: 'Ghép chữ',
  pair: 'Nối cặp',
}

export const LEVELS: Level[] = [10, 11, 12]
export const GRADES = LEVELS.map((level) => ({ level, label: `Khối ${level}` }))

export type Rng = () => number

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
