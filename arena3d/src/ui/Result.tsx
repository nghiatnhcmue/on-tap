import type { ReactNode } from 'react'
import { KIND_LABEL, type Question } from '../game/types'

export interface Miss {
  q: Question
  chosen: number | null
}

export interface Action {
  label: string
  icon: ReactNode
  onClick: () => void
  primary?: boolean
}

interface Props {
  title: string
  tone: 'win' | 'lose'
  /** a line under the title, such as a new record */
  note?: string
  stats: [string, string][]
  misses: Miss[]
  /** the misses went into the app's list of missed questions */
  filed?: boolean
  actions: Action[]
}

export function Result({ title, tone, note, stats, misses, filed = true, actions }: Props) {
  return (
    <div className="absolute inset-0 overflow-y-auto bg-slate-950/70 backdrop-blur-[2px] flex items-start sm:items-center justify-center p-3 sm:p-6">
      <div className="arena-panel max-h-none w-full max-w-xl rounded-3xl border border-white/15 bg-slate-900/95 p-4 sm:p-6 shadow-2xl">
        <p className={`arena-title text-center text-[34px] sm:text-[42px] ${tone === 'win' ? 'text-amber-300' : 'text-rose-400'}`}>{title}</p>
        {note && <p className="text-center text-[13.5px] font-semibold text-emerald-300">{note}</p>}
        <dl className="mt-3 grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2 text-center">
          {stats.map(([k, v]) => (
            <div key={k} className="rounded-xl bg-white/5 py-2">
              <dt className="text-[11.5px] text-slate-400">{k}</dt>
              <dd className="text-[20px] font-bold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>

        {misses.length === 0 ? (
          <p className="mt-4 text-center text-[13.5px] text-emerald-300">Không sai câu nào.</p>
        ) : (
          <>
            <h2 className="mt-4 text-[13px] font-semibold text-slate-300">Xem lại {misses.length} câu sai</h2>
            {filed && misses.some((m) => m.q.item) && <p className="text-[12px] text-slate-400">Các câu trong ngân hàng đã được đưa vào mục “Câu hay sai” để em ôn lại.</p>}
            <ul className="mt-2 max-h-[38vh] overflow-y-auto space-y-2 pr-1 select-text">
              {misses.map((m, i) => (
                <li key={`${m.q.id}-${i}`} className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-[13px]">
                  <p className="whitespace-pre-line font-semibold">{m.q.prompt}</p>
                  <p className="mt-1 text-rose-300">Đã chọn: {m.chosen === null ? 'chưa trả lời' : m.q.options[m.chosen]}</p>
                  <p className="text-emerald-300">Đáp án: {m.q.options[m.q.answer]}</p>
                  <p className="mt-1 text-slate-400"><span className="text-slate-500">{KIND_LABEL[m.q.kind]}</span>{m.q.explain && ` · ${m.q.explain}`}</p>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="mt-5 flex flex-wrap gap-2 justify-center">
          {actions.map((a) => (
            <button key={a.label} type="button" onClick={a.onClick} className={`inline-flex items-center gap-2 h-11 rounded-xl ${a.primary ? 'px-5 bg-amber-300 text-slate-950 font-bold hover:bg-amber-200' : 'px-4 border border-white/20 font-semibold hover:bg-white/10'}`}>
              {a.icon}{a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
