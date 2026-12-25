import { useCallback, useEffect, useRef, useState } from 'react'
import { Delete, Lightbulb } from 'lucide-react'
import { sfx } from '../game/engine/sfx'
import { scramble } from '../game/questions/bank'

interface Props {
  word: string
  /** the clock is running and letters can be placed */
  open: boolean
  /** show the answer instead of the tiles */
  revealed: boolean
  onSolved: () => void
  /** a letter was given away: the word does not count as learned */
  onHint: () => void
}

/** put the letters in order, by tapping tiles or typing. Keyed by question, so each word starts clean. */
export function Speller({ word, open, revealed, onSolved, onHint }: Props) {
  const [tiles] = useState(() => scramble(word, Math.random))
  const [picked, setPicked] = useState<number[]>([])
  const [hints, setHints] = useState(0)
  const [wrong, setWrong] = useState(false)
  const solved = useRef(false)
  const clearing = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(clearing.current), [])

  /** the tiles that spell the first `n` letters of the word */
  const prefix = useCallback((n: number) => {
    const used: number[] = []
    for (const letter of word.slice(0, n)) used.push(tiles.findIndex((t, i) => t === letter && !used.includes(i)))
    return used
  }, [tiles, word])

  const place = useCallback((next: number[]) => {
    setPicked(next)
    if (next.length < word.length || solved.current) return
    if (next.map((i) => tiles[i]).join('') === word) {
      solved.current = true
      onSolved()
      return
    }
    sfx.wrong()
    setWrong(true)
    clearing.current = setTimeout(() => {
      setWrong(false)
      setPicked(prefix(hints))
    }, 450)
  }, [hints, onSolved, prefix, tiles, word])

  const usable = open && !wrong && !revealed
  const back = useCallback(() => {
    if (usable) setPicked((p) => (p.length > hints ? p.slice(0, -1) : p))
  }, [hints, usable])

  useEffect(() => {
    if (!usable) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Backspace') {
        e.preventDefault()
        return back()
      }
      // by physical key, so a Vietnamese input method cannot swallow letters
      const letter = e.code.match(/^Key([A-Z])$/)?.[1].toLowerCase()
      const i = letter ? tiles.findIndex((t, n) => t === letter && !picked.includes(n)) : -1
      if (i >= 0) place([...picked, i])
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [back, picked, place, tiles, usable])

  const hint = () => {
    if (!usable || hints >= word.length - 2) return
    onHint()
    setHints(hints + 1)
    place(prefix(hints + 1))
  }

  return (
    <div className="mt-2.5">
      <div className={`flex flex-wrap justify-center gap-1 ${wrong ? 'arena-shake' : ''}`} aria-label={`Đang ghép: ${picked.map((i) => tiles[i]).join('') || 'chưa có chữ nào'}`}>
        {[...word].map((letter, i) => (
          <span key={i} className={`flex h-10 w-7 sm:w-10 items-center justify-center rounded-lg border-b-4 text-[20px] font-extrabold uppercase ${revealed ? 'border-emerald-300 bg-emerald-500 text-slate-950' : wrong ? 'border-rose-400 bg-rose-600/40' : i < hints ? 'border-amber-300 bg-amber-300/20 text-amber-200' : 'border-white/30 bg-white/[0.06]'}`}>
            {revealed ? letter : tiles[picked[i]] ?? ''}
          </span>
        ))}
      </div>
      {!revealed && (
        <>
          <div className="mt-2.5 flex flex-wrap justify-center gap-1.5" role="group" aria-label="Chữ cái">
            {tiles.map((letter, i) => (
              <button key={i} type="button" disabled={!usable || picked.includes(i)} onClick={() => place([...picked, i])} className="arena-tile h-11 w-10 sm:w-11 rounded-xl bg-gradient-to-b from-amber-200 to-amber-400 text-[20px] font-extrabold uppercase text-slate-950 disabled:opacity-20">
                {letter}
              </button>
            ))}
          </div>
          <div className="mt-2 flex justify-center gap-2">
            <button type="button" onClick={back} disabled={!usable || picked.length <= hints} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-white/15 text-[12.5px] font-semibold disabled:opacity-30">
              <Delete size={14} />Xoá
            </button>
            <button type="button" onClick={hint} disabled={!usable || hints >= word.length - 2} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-amber-300/40 text-amber-200 text-[12.5px] font-semibold disabled:opacity-30">
              <Lightbulb size={14} />Gợi ý 1 chữ
            </button>
          </div>
        </>
      )}
    </div>
  )
}
