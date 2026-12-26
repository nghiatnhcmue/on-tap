/** Chuyển ngân hàng câu hỏi Tin học của app thành câu hỏi của đấu trường. */
import type { BankItem } from '../../host'
import { shuffle, type Level, type QKind, type Question, type Rng } from '../types'
import { SPELLED, TERMS } from './terms'

const clean = (text: unknown) => String(text ?? '').trim()
const withoutDot = (text: string) => text.replace(/\.$/, '')
const sameText = (a: string, b: string) => withoutDot(a).toLowerCase() === withoutDot(b).toLowerCase()

/** Đọc tiếng Việt khoảng 18 kí tự mỗi giây, cộng 6 giây để chọn. */
export const secondsFor = (...texts: string[]) => Math.min(45, Math.round(6 + texts.join('').length / 18))
export const secondsToSpell = (word: string, clue: string) => Math.round(9 + word.length * 1.6 + clue.length / 18)

const lengthOf = (q: Question) => q.prompt.length + q.options.join('').length

/** Câu trắc nghiệm một đáp án. Câu thiếu phương án, trùng phương án hoặc sai đáp án thì bỏ qua. */
export function choiceQuestions(level: Level, items: BankItem[]): Question[] {
  return items.flatMap((item): Question[] => {
    const rank = clean(item.level)
    if (!/^[1-4]$/.test(rank) || item.video_only) return []
    const prompt = clean(item.question)
    const options = (item.options ?? []).map(clean)
    const answer = 'ABCD'.indexOf(clean(item.answer).toUpperCase() || '?')
    if (!prompt || options.length < 2 || options.length > 4 || options.some((o) => !o)) return []
    if (new Set(options).size !== options.length || answer < 0 || answer >= options.length) return []
    return [{
      id: item.id,
      kind: `l${rank}` as QKind,
      level,
      prompt,
      options,
      answer,
      explain: clean(item.explanation),
      seconds: secondsFor(prompt, ...options),
      item,
      ...(SPELLED.has(item.id) && { spell: withoutDot(options[answer]).toLowerCase() }),
    }]
  })
}

/** Tốc chiến chỉ có 90 giây nên dùng câu ngắn. */
export const shortQuestions = (questions: Question[]) => questions.filter((q) => lengthOf(q) <= 200)

// ---------- hành trình: mỗi bài học là một ải ----------

export interface Stage {
  name: string
  topic: string
  questions: Question[]
}

const BASE_ID = /^q_(10|11|12)_\d+$/
const numberIn = (text: string) => Number(text.match(/\d+/)?.[0] ?? 999)

/** Các ải theo thứ tự bài học. Chỉ ngân hàng gốc mới lập ải; câu giáo viên thêm được xếp vào ải của bài đó. */
export function stagesOf(questions: Question[]): Stage[] {
  const stages = new Map<string, Stage & { base: boolean }>()
  for (const q of questions) {
    const topic = clean(q.item?.topic)
    const name = clean(q.item?.lesson)
    const key = `${topic}|${name}`
    const stage = stages.get(key) ?? { name, topic, questions: [], base: false }
    stage.questions.push(q)
    stage.base ||= BASE_ID.test(q.id)
    stages.set(key, stage)
  }
  return [...stages.values()]
    .filter((s) => s.base)
    .sort((a, b) => numberIn(a.name) - numberIn(b.name) || numberIn(a.topic) - numberIn(b.topic) || a.name.localeCompare(b.name, 'vi'))
    .map(({ name, topic, questions }) => ({ name, topic, questions }))
}

// ---------- câu hỏi đứng được một mình ----------

/**
 * Câu hỏi phủ định, câu "phát biểu nào" hoặc câu phải nhìn cả bốn phương án mới trả lời được thì không ghép với
 * một phương án riêng lẻ.
 */
const NEEDS_OPTIONS = /không|chưa|sai(?!\p{L})|ngoại trừ|phát biểu|nhận định|khẳng định|câu nào|ý nào/iu
const NAMES_OPTIONS = /sau đây|dưới đây|nào sau|đâu là/iu

/** Mệnh đề Đúng/Sai: từng ý của câu Đ/S, và câu trắc nghiệm ghép với một phương án. */
export function trueFalseQuestions(level: Level, items: BankItem[], choices: Question[], rng: Rng): Question[] {
  const make = (id: string, stem: string, claim: string, truth: boolean, explain: string, item?: BankItem): Question => ({
    id,
    kind: 'truefalse',
    level,
    prompt: `${stem}\n➜ ${claim}`,
    options: ['Đúng', 'Sai'],
    answer: truth ? 0 : 1,
    explain,
    seconds: secondsFor(stem, claim),
    item,
  })
  const parts = items.filter((item) => item.level === 'DS' && !item.video_only).flatMap((item) => {
    const key = clean(item.answer).split(',').map((part) => clean(part).toUpperCase())
    const claims = (item.options ?? []).map(clean)
    if (key.length !== claims.length || key.some((k) => k !== 'Đ' && k !== 'S')) return []
    return claims.flatMap((claim, i) => (claim ? [make(`${item.id}#${i}`, clean(item.question), claim, key[i] === 'Đ', clean(item.explanation), item)] : []))
  })
  const single = choices.filter((q) => !NEEDS_OPTIONS.test(q.prompt)).map((q) => {
    const truth = rng() < 0.5
    const wrong = q.options.filter((_, i) => i !== q.answer)
    const claim = truth ? q.options[q.answer] : wrong[Math.floor(rng() * wrong.length)]
    return make(q.id, q.prompt, claim, truth, `Đáp án đúng: ${q.options[q.answer]}`, q.item)
  })
  return [...parts, ...single].filter((q) => q.prompt.length <= 230)
}

// ---------- ghép chữ ----------

const SPELLABLE = /^[a-z]{3,10}$/

/** Từ khóa trong ngân hàng và các thuật ngữ soạn thêm (terms.ts), ghép từ chữ cái. */
export function buildQuestions(level: Level, choices: Question[]): Question[] {
  const seen = new Set<string>()
  const make = (word: string, clue: string, item?: BankItem): Question[] => {
    if (seen.has(word) || !SPELLABLE.test(word)) return []
    seen.add(word)
    return [{ id: item?.id ?? `term_${level}_${word}`, kind: 'build', level, prompt: clue, options: [word], answer: 0, explain: '', letters: word, seconds: secondsToSpell(word, clue), item }]
  }
  return [
    ...choices.flatMap((q) => (q.spell ? make(q.spell, q.prompt, q.item) : [])),
    ...TERMS[level].flatMap(([word, clue]) => make(word, clue)),
  ]
}

/** Thứ tự chữ cái khác với chính từ đó. */
export function scramble(word: string, rng: Rng): string[] {
  const letters = [...word]
  for (let tries = 0; tries < 20; tries++) {
    const mixed = shuffle(letters, rng)
    if (mixed.join('') !== word) return mixed
  }
  return [...letters.slice(1), letters[0]]
}

// ---------- nối cặp ----------

export interface Pair {
  id: string
  question: string
  answer: string
  lesson: string
  item?: BankItem
}

/** Câu hỏi ngắn trả lời được mà không cần nhìn phương án, kèm đáp án ngắn. */
export const pairsOf = (choices: Question[]): Pair[] =>
  choices
    .filter((q) => q.prompt.length <= 80 && q.options[q.answer].length <= 45 && !NEEDS_OPTIONS.test(q.prompt) && !NAMES_OPTIONS.test(q.prompt))
    .map((q) => ({ id: q.id, question: q.prompt, answer: withoutDot(q.options[q.answer]), lesson: clean(q.item?.lesson), item: q.item }))

/** Hai cặp dễ lẫn: trùng đáp án, đáp án này chứa đáp án kia, hoặc cùng một câu hỏi. */
const confusable = (a: Pair, b: Pair) => {
  const [x, y] = [a.answer.toLowerCase(), b.answer.toLowerCase()]
  return x.includes(y) || y.includes(x) || sameText(a.question, b.question)
}

/** Các cặp của một bảng: khác bài học khi còn đủ, không có hai đáp án dễ lẫn, câu từng sai ra trước. */
export function pairBoard(all: Pair[], size: number, rng: Rng, used: Set<string>, missed: ReadonlySet<string>): Pair[] {
  let fresh = all.filter((p) => !used.has(p.id))
  if (fresh.length < size * 3) {
    used.clear()
    fresh = all
  }
  const ordered = shuffle(fresh, rng).sort((a, b) => Number(missed.has(b.id)) - Number(missed.has(a.id)))
  const board: Pair[] = []
  const add = (ok: (p: Pair) => boolean) => {
    for (const p of ordered) {
      if (board.length === size) return
      if (!board.includes(p) && ok(p) && !board.some((o) => confusable(o, p))) board.push(p)
    }
  }
  add((p) => !board.some((o) => o.lesson === p.lesson))
  add(() => true)
  for (const p of board) used.add(p.id)
  return board
}
