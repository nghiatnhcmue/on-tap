import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { BankItem } from '../../host'
import { LEVELS, mulberry32, type Level } from '../types'
import { PAIRS } from '../logic/modes'
import { buildQuestions, choiceQuestions, pairBoard, pairsOf, scramble, shortQuestions, stagesOf, trueFalseQuestions } from './bank'
import { createDeck, shuffleOptions } from './deck'
import { SPELLED, TERMS } from './terms'

const items = Object.fromEntries(LEVELS.map((level) => {
  const raw = JSON.parse(readFileSync(new URL(`../../../../data/grade_${level}.json`, import.meta.url), 'utf8'))
  return [level, (Array.isArray(raw) ? raw : raw.questions) as BankItem[]]
})) as Record<Level, BankItem[]>
const choices = Object.fromEntries(LEVELS.map((level) => [level, choiceQuestions(level, items[level])])) as Record<Level, ReturnType<typeof choiceQuestions>>

describe('ngân hàng Tin học', () => {
  it('dùng mọi câu trắc nghiệm hợp lệ, đáp án vẫn đúng sau khi trộn', () => {
    const rng = mulberry32(5)
    for (const level of LEVELS) {
      const all = items[level].filter((item) => /^[1-4]$/.test(String(item.level)) && !item.video_only)
      expect(choices[level]).toHaveLength(all.length)
      const byId = new Map(all.map((item) => [item.id, item]))
      for (const q of choices[level]) {
        const item = byId.get(q.id)!
        const right = item.options!['ABCD'.indexOf(item.answer)].trim()
        for (let n = 0; n < 4; n++) {
          const mixed = shuffleOptions(q, rng)
          expect(mixed.options[mixed.answer], q.id).toBe(right)
          expect(mixed.options).toHaveLength(4)
        }
        expect(q.seconds).toBeGreaterThanOrEqual(7)
        expect(q.seconds).toBeLessThanOrEqual(45)
      }
    }
  })

  it('bỏ qua câu hỏng thay vì hỏi sai', () => {
    const good: BankItem = { id: 'c1', level: '1', question: 'Hỏi?', options: ['a', 'b', 'c', 'd'], answer: 'b' }
    const bad: BankItem[] = [
      { ...good, id: 'x1', answer: '' }, { ...good, id: 'x2', answer: 'E' }, { ...good, id: 'x3', options: ['a', 'a', 'c', 'd'] },
      { ...good, id: 'x4', options: ['a', '', 'c', 'd'] }, { ...good, id: 'x5', options: undefined }, { ...good, id: 'x6', question: ' ' },
      { ...good, id: 'x7', level: 'TLN' }, { ...good, id: 'x8', video_only: true },
    ]
    expect(choiceQuestions(10, [good, ...bad]).map((q) => [q.id, q.answer])).toEqual([['c1', 1]])
  })

  it('có đủ câu ngắn cho Tốc chiến', () => {
    for (const level of LEVELS) expect(shortQuestions(choices[level]).length).toBeGreaterThan(200)
  })
})

describe('hành trình', () => {
  it('mỗi bài học là một ải, đúng thứ tự bài, ải nào cũng đủ câu', () => {
    const counts = LEVELS.map((level) => {
      const stages = stagesOf(choices[level])
      const numbers = stages.map((s) => Number(s.name.match(/\d+/)![0]))
      expect(numbers).toEqual([...numbers].sort((a, b) => a - b))
      expect(new Set(stages.map((s) => `${s.topic}|${s.name}`)).size).toBe(stages.length)
      for (const s of stages) expect(s.questions.length, s.name).toBeGreaterThanOrEqual(10)
      expect(stages.reduce((n, s) => n + s.questions.length, 0)).toBe(choices[level].length)
      return stages.length
    })
    expect(counts).toEqual([34, 31, 28])
  })

  it('câu giáo viên thêm vào bài có sẵn thì vào ải đó, bài lạ không tạo ải mới', () => {
    const [first] = choices[10]
    const own = { ...first, id: 'custom_1' }
    const strange = { ...own, id: 'custom_2', item: { ...first.item!, lesson: 'Bài 99: Tự soạn' } }
    const stages = stagesOf([...choices[10], own, strange])
    expect(stages).toHaveLength(34)
    expect(stages.find((s) => s.name === first.item!.lesson)!.questions).toContain(own)
  })
})

describe('đúng hay sai', () => {
  it('khớp đáp án của ngân hàng', () => {
    for (const level of LEVELS) {
      const byId = new Map(items[level].map((item) => [item.id, item]))
      const all = trueFalseQuestions(level, items[level], choices[level], mulberry32(9))
      expect(all.length).toBeGreaterThan(400)
      for (const q of all) {
        const [id, part] = q.id.split('#')
        const item = byId.get(id)!
        const claim = q.prompt.split('\n➜ ').at(-1)!
        const truth = part === undefined
          ? item.options!['ABCD'.indexOf(item.answer)].trim() === claim
          : item.answer.split(',')[Number(part)].trim() === 'Đ'
        expect(q.options[q.answer], `${q.id} ${q.prompt}`).toBe(truth ? 'Đúng' : 'Sai')
        // câu hỏi phủ định ghép với một phương án thì khó hiểu
        if (part === undefined) expect(item.question).not.toMatch(/không|ngoại trừ|phát biểu/i)
      }
      const share = all.filter((q) => q.answer === 0).length / all.length
      expect(share).toBeGreaterThan(0.35)
      expect(share).toBeLessThan(0.65)
    }
  })
})

describe('ghép chữ', () => {
  it('từ ghép được, gợi ý không lộ từ, mỗi từ một lần', () => {
    for (const level of LEVELS) {
      const words = TERMS[level].map(([word]) => word)
      expect(new Set(words).size).toBe(words.length)
      const all = buildQuestions(level, choices[level])
      expect(all.length).toBeGreaterThanOrEqual(50)
      expect(new Set(all.map((q) => q.letters)).size).toBe(all.length)
      for (const q of all) {
        expect(q.letters).toMatch(/^[a-z]{3,10}$/)
        expect(q.prompt.toLowerCase(), q.letters).not.toMatch(new RegExp(`(?<![a-z])${q.letters}(?![a-z])`))
        expect(scramble(q.letters!, mulberry32(3)).join('')).not.toBe(q.letters)
      }
    }
  })

  it('mọi câu chọn từ ngân hàng đều còn đó và có đáp án là một từ', () => {
    const spelled = LEVELS.flatMap((level) => choices[level].filter((q) => q.spell))
    expect(spelled.map((q) => q.id).sort()).toEqual([...SPELLED].sort())
    for (const q of spelled) expect(q.spell, q.id).toMatch(/^[a-z]{3,10}$/)
  })
})

describe('nối cặp', () => {
  it('bảng không có hai đáp án dễ lẫn và đi hết các cặp trước khi lặp', () => {
    for (const level of LEVELS) {
      const all = pairsOf(choices[level])
      expect(all.length).toBeGreaterThan(100)
      const used = new Set<string>()
      const rng = mulberry32(11)
      for (let n = 0; n < 12; n++) {
        const before = new Set(used)
        const board = pairBoard(all, PAIRS.size, rng, used, new Set())
        expect(board).toHaveLength(PAIRS.size)
        for (const p of board) expect(before.has(p.id)).toBe(false)
        for (const a of board) for (const b of board) if (a !== b) expect(a.answer.toLowerCase()).not.toContain(b.answer.toLowerCase())
        expect(new Set(board.map((p) => p.lesson)).size).toBe(PAIRS.size)
      }
    }
  })

  it('đưa câu từng sai ra trước', () => {
    const all = pairsOf(choices[12])
    const missed = new Set([all[40].id])
    expect(pairBoard(all, 5, mulberry32(1), new Set(), missed).map((p) => p.id)).toContain(all[40].id)
  })
})

describe('bộ câu của một trận', () => {
  it('khó dần theo độ khó, không lặp khi chưa hết câu', () => {
    const hard = (difficulty: number) => {
      const deck = createDeck({ pool: choices[12], seed: 4 })
      const drawn = Array.from({ length: 40 }, () => deck.next(difficulty))
      expect(new Set(drawn.map((q) => q.id)).size).toBe(40)
      return drawn.reduce((n, q) => n + Number(q.kind[1]), 0) / 40
    }
    const levels = [1, 2, 3, 4, 5].map(hard)
    expect(levels).toEqual([...levels].sort((a, b) => a - b))
    expect(levels[4]).toBeGreaterThan(levels[0] + 1)
  })

  it('bỏ mức đã tắt nhưng không bao giờ hết câu, câu từng sai ra trước', () => {
    const deck = createDeck({ pool: choices[10], seed: 1, off: ['l1', 'l4'] })
    for (let i = 0; i < 30; i++) expect(['l2', 'l3']).toContain(deck.next(5).kind)
    expect(createDeck({ pool: choices[10], seed: 1, off: ['l1', 'l2', 'l3', 'l4'] }).size).toBe(choices[10].length)
    const missed = choices[10].find((q) => q.kind === 'l1')!.id
    const first = createDeck({ pool: choices[10], seed: 1, missed: [missed], off: ['l2', 'l3', 'l4'] }).next()
    expect(first.id).toBe(missed)
    expect(() => createDeck({ pool: [] })).toThrow()
  })
})
