import { useCallback, useEffect, useRef } from 'react'
import { host, type BankItem } from '../host'
import { useStore } from '../store'
import { buildQuestions, choiceQuestions, shortQuestions, stagesOf, trueFalseQuestions, type Stage } from '../game/questions/bank'
import { createDeck, type Deck } from '../game/questions/deck'
import { LEVELS, mulberry32, type Level, type Question } from '../game/types'

/** ngân hàng của một khối, đã chuyển sang câu hỏi của đấu trường */
export interface Bank {
  items: BankItem[]
  choices: Question[]
  stages: Stage[]
}

const banks = new Map<Level, Promise<Bank>>()
/** mỗi lần mở đấu trường đọc lại, vì giáo viên có thể vừa sửa ngân hàng */
export const forgetBanks = () => banks.clear()

export function loadBank(level: Level): Promise<Bank> {
  let bank = banks.get(level)
  if (!bank) {
    bank = host().loadGrade(level).then((items) => {
      const choices = choiceQuestions(level, items)
      if (!choices.length) throw new Error(`Chưa tải được câu hỏi Khối ${level}`)
      return { items, choices, stages: stagesOf(choices) }
    })
    bank.catch(() => banks.delete(level))
    banks.set(level, bank)
  }
  return bank
}

/** nguồn câu hỏi của một trận */
export type Source = 'mixed' | 'short' | 'review' | 'stage' | 'truefalse' | 'build'

const SHORT_ENOUGH = 40

/** bộ câu hỏi của một trận; `stage` là số thứ tự ải của hành trình */
export function useQuestions(level: Level, source: Source, stage = 0) {
  const deck = useRef<Deck | null>(null)

  const prepare = useCallback(async () => {
    const { arena, wrong } = useStore.getState()
    const make = (pool: Question[], off = arena.off) => { deck.current = createDeck({ pool, missed: wrong, off }) }
    if (source === 'review') {
      const ids = new Set(wrong)
      const all = (await Promise.all(LEVELS.map(loadBank))).flatMap((bank) => bank.choices)
      const pool = all.filter((q) => ids.has(q.id))
      return make(pool.length ? pool : all.filter((q) => q.level === level), [])
    }
    const bank = await loadBank(level)
    if (source === 'stage') return make(bank.stages[stage].questions, [])
    if (source === 'truefalse') return make(trueFalseQuestions(level, bank.items, bank.choices, mulberry32(Date.now())))
    if (source === 'build') return make(buildQuestions(level, bank.choices))
    if (source === 'short') {
      const short = shortQuestions(bank.choices)
      return make(short.length >= SHORT_ENOUGH ? short : bank.choices)
    }
    make(bank.choices)
  }, [level, source, stage])

  const draw = useCallback((difficulty?: number) => deck.current!.next(difficulty), [])

  return { prepare, draw }
}

/** calls `onTick` with the milliseconds passed, while `running` */
export function useTicker(running: boolean, onTick: (ms: number) => void) {
  const latest = useRef(onTick)
  useEffect(() => {
    latest.current = onTick
  })
  useEffect(() => {
    if (!running) return
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      latest.current(now - last)
      last = now
    }, 50)
    return () => clearInterval(timer)
  }, [running])
}
