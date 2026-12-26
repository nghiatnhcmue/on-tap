/**
 * Câu trả lời sai quay lại cho đến khi đúng. Câu có đáp án là một từ khóa thì lần sau phải tự ghép chữ, các câu khác
 * hỏi lại với thứ tự phương án mới.
 */
import { secondsToSpell } from './questions/bank'
import { shuffleOptions } from './questions/deck'
import type { Question } from './types'

export function challenge(q: Question, rng: () => number = Math.random): Question {
  const again = { of: q, n: 0 }
  if (q.spell) {
    return { ...q, kind: 'build', options: [q.spell], answer: 0, letters: q.spell, seconds: secondsToSpell(q.spell, q.prompt), again }
  }
  return { ...shuffleOptions(q, rng), again }
}

export interface Retries {
  /** câu này vừa sai hoặc hết giờ */
  miss: (q: Question) => void
  /**
   * Câu sai cần hỏi lại lúc này, hoặc null để hỏi câu mới. Câu sai chờ vài lượt mới quay lại, trừ khi đã hết câu mới.
   * `plain`: giữ nguyên dạng câu, chỉ đổi thứ tự phương án.
   */
  next: (newLeft: boolean, plain?: boolean) => Question | null
  readonly size: number
}

export function createRetries(wait = 2): Retries {
  let queue: { q: Question; wait: number }[] = []
  let served = 0
  return {
    miss(q) {
      const original = q.again?.of ?? q
      queue = [...queue.filter((e) => e.q.id !== original.id), { q: original, wait }]
    },
    next(newLeft, plain) {
      let at = queue.findIndex((e) => e.wait <= 0)
      if (at < 0 && !newLeft) at = queue.length ? 0 : -1
      const due = at >= 0 ? queue.splice(at, 1)[0] : undefined
      for (const e of queue) e.wait--
      if (!due) return null
      const q = due.q
      const back = plain ? shuffleOptions(q, Math.random) : challenge(q)
      return { ...back, again: { of: q, n: ++served } }
    },
    get size() {
      return queue.length
    },
  }
}
