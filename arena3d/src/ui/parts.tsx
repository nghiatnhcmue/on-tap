import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Play, Volume2, VolumeX, X } from 'lucide-react'
import { KI_MAX } from '../game/logic/battle'
import type { Fighter } from '../game/logic/roster'
import { isMuted, setMuted, sfx, unlockSfx } from '../game/engine/sfx'
import { KIND_LABEL, type Question } from '../game/types'
import { portrait } from './portrait'
import type { Effects } from './useScene'

export function MuteToggle({ className = '', labeled = false }: { className?: string; labeled?: boolean }) {
  const [muted, setMutedState] = useState(isMuted)
  useEffect(() => {
    const sync = () => setMutedState(isMuted())
    window.addEventListener('arena:mute', sync)
    return () => window.removeEventListener('arena:mute', sync)
  }, [])
  const toggle = () => {
    const next = !muted
    setMuted(next)
    setMutedState(next)
    if (!next) {
      unlockSfx()
      sfx.correct()
    }
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}
      aria-pressed={muted}
      className={className || (labeled ? 'inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-white/20 bg-white/5 text-[13.5px] font-semibold hover:bg-white/10' : 'w-8 h-8 shrink-0 rounded-lg bg-black/45 flex items-center justify-center hover:bg-black/65')}
    >
      {muted ? <VolumeX size={15} className="text-rose-300" /> : <Volume2 size={15} />}
      {labeled && <span>{muted ? 'Âm thanh: Đang tắt — Bật lên' : 'Âm thanh: Đang bật'}</span>}
    </button>
  )
}

/** one side of the top bar. Without `max` there is no health bar, only the line under the name. */
export function Health({ who, hp, max, right, ki, tag, note }: { who: Fighter; hp: number; max?: number; right?: boolean; ki?: number; tag?: string; note?: ReactNode }) {
  const ratio = max ? (hp / max) * 100 : 0
  const colour = ratio > 50 ? '#4ade80' : ratio > 22 ? '#facc15' : '#f43f5e'
  return (
    <div className={`flex-1 min-w-0 flex items-center gap-2 ${right ? 'flex-row-reverse text-right' : ''}`}>
      <img src={portrait(who)} alt="" className="w-11 h-11 sm:w-14 sm:h-14 rounded-xl border-2 object-cover shrink-0" style={{ borderColor: who.color }} />
      <div className="flex-1 min-w-0">
        {max !== undefined && (
          <div className={`arena-bar ${right ? 'is-right' : ''}`} role="meter" aria-label={`Máu của ${tag ?? who.name}`} aria-valuemin={0} aria-valuemax={max} aria-valuenow={hp}>
            <span className="ghost" style={{ width: `${ratio}%` }} />
            <span className="fill" style={{ width: `${ratio}%`, background: colour }} />
          </div>
        )}
        {/* the name gives way, never the health figure */}
        <p className={`arena-title mt-1 flex items-baseline gap-1 text-[14px] sm:text-[17px] drop-shadow ${right ? 'justify-end' : ''}`}>
          {tag && <span className="shrink-0 text-amber-300">{tag}</span>}
          <span className="min-w-0 truncate">{who.name}</span>
          {max !== undefined && <span className="shrink-0 text-[11px] not-italic font-semibold text-white/70 tabular-nums">{hp}</span>}
        </p>
        {note && <p className="text-[12px] sm:text-[13px] font-semibold text-white/80 tabular-nums">{note}</p>}
        {ki !== undefined && (
          <div className="mt-0.5 flex gap-1.5 pl-1" role="meter" aria-label="Khí" aria-valuemin={0} aria-valuemax={KI_MAX} aria-valuenow={ki}>
            {Array.from({ length: KI_MAX }, (_, i) => <span key={i} className={`arena-ki ${i < ki ? 'is-full' : ''}`} />)}
          </div>
        )}
      </div>
    </div>
  )
}

export function Callouts({ effects }: { effects: Effects }) {
  const { flash, lines, cutin, label, pop, hits, banner } = effects
  return (
    <>
      {flash && <div key={flash.id} className="arena-flash" style={{ background: flash.color }} />}
      {lines > 0 && <div key={lines} className="arena-speed" />}
      {cutin && (
        <div key={cutin.id} className={`arena-cutin ${cutin.right ? 'is-right' : ''}`} style={{ '--c': cutin.who.color } as CSSProperties}>
          <img src={portrait(cutin.who)} alt="" />
          <p className="min-w-0 px-2">
            <span className="block text-[11px] sm:text-[13px] font-bold uppercase tracking-[0.3em] text-white/80">{cutin.who.name} · {cutin.who.title}</span>
            <span className="arena-title block text-[23px] sm:text-[52px]">{cutin.name.toUpperCase()}</span>
          </p>
        </div>
      )}
      {label && <p key={label.id} className={`arena-call arena-title top-[17%] text-[18px] sm:text-[26px] text-white ${label.right ? 'right-3 sm:right-10' : 'left-3 sm:left-10'}`}>{label.text}</p>}
      {pop && <p key={pop.id} className={`arena-pop arena-title top-[34%] text-[34px] sm:text-[52px] ${pop.right ? 'right-[20%]' : 'left-[20%]'} ${pop.text === 'ĐỠ!' ? 'text-sky-300' : 'text-amber-300'}`}>{pop.text}</p>}
      {hits && <p key={hits.id} className={`arena-pop arena-title top-[24%] text-[26px] sm:text-[38px] text-orange-400 tabular-nums ${hits.right ? 'right-3 sm:right-10' : 'left-3 sm:left-10'}`}>{hits.count} <span className="text-[14px] sm:text-[18px]">{hits.text}</span></p>}
      {banner && (
        <p key={banner.id} className="arena-banner arena-title pointer-events-none absolute inset-x-0 top-[26%] px-4 text-center text-[36px] sm:text-[64px]" style={{ color: banner.color }}>{banner.text}</p>
      )}
    </>
  )
}

export function Loading({ left, right, caption, loaded, onExit }: { left: Fighter; right: Fighter; caption: string; loaded: number; onExit: () => void }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-[#070a16] p-6 text-center">
      <div className="flex items-center gap-4 sm:gap-8">
        <img src={portrait(left)} alt={left.name} className="w-28 h-28 sm:w-40 sm:h-40 rounded-3xl border-4 object-cover" style={{ borderColor: left.color }} />
        <span className="arena-title text-[36px] text-amber-300">VS</span>
        <img src={portrait(right)} alt={right.name} className="w-28 h-28 sm:w-40 sm:h-40 rounded-3xl border-4 object-cover" style={{ borderColor: right.color }} />
      </div>
      <p className="text-slate-300 text-[13.5px]">{caption}</p>
      <div className="w-64 h-2 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-valuenow={Math.round(loaded * 100)}>
        <div className="h-full bg-gradient-to-r from-amber-300 to-orange-500 transition-all" style={{ width: `${Math.max(4, loaded * 100)}%` }} />
      </div>
      <p className="text-slate-500 text-[12px]">Đang dựng đấu trường… lần đầu tải khoảng 4 MB.</p>
      <button type="button" onClick={onExit} className="text-[13px] font-semibold text-slate-400 hover:text-white">Huỷ</button>
    </div>
  )
}

export function Failed({ onRetry, onExit }: { onRetry: () => void; onExit: () => void }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="font-semibold">Chưa mở được trận đấu.</p>
      <p className="text-slate-400 text-[13.5px] max-w-sm">Em kiểm tra kết nối mạng rồi thử lại. Nếu vẫn không được, trình duyệt này có thể không hỗ trợ đồ họa 3D (WebGL).</p>
      <div className="flex gap-2">
        <button type="button" onClick={onRetry} className="h-10 px-4 rounded-xl bg-amber-300 text-slate-950 font-bold">Thử lại</button>
        <button type="button" onClick={onExit} className="h-10 px-4 rounded-xl border border-white/20 font-semibold">Về sảnh</button>
      </div>
    </div>
  )
}

export function Paused({ onResume, onExit }: { onResume: () => void; onExit: () => void }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-slate-950/90">
      <p className="arena-title text-[34px]">TẠM DỪNG</p>
      <button type="button" onClick={onResume} autoFocus className="inline-flex items-center gap-2 h-11 px-6 rounded-xl bg-amber-300 text-slate-950 font-bold"><Play size={16} />Đấu tiếp</button>
      <MuteToggle labeled />
      <button type="button" onClick={onExit} className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-slate-400 hover:text-white"><X size={15} />Bỏ trận</button>
    </div>
  )
}

/** the question box at the bottom; the answers are the children */
export function QuestionCard({ question, left, golden, children }: {
  question: Question
  /** this one hits twice as hard */
  golden?: boolean
  /** share of the clock left; undefined: no clock */
  left?: number
  children: ReactNode
}) {
  return (
    <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-4">
      <div key={question.id} className={`arena-panel mx-auto max-w-3xl rounded-2xl border bg-slate-950/80 backdrop-blur-md p-3 sm:p-4 shadow-2xl ${golden ? 'arena-golden border-amber-300' : 'border-white/15'}`}>
        {left !== undefined && (
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden" aria-hidden>
            <div className={`h-full rounded-full ${left < 0.3 ? 'bg-rose-500' : 'bg-gradient-to-r from-amber-300 to-orange-500'}`} style={{ width: `${left * 100}%` }} />
          </div>
        )}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-widest text-amber-300">{question.again ? 'Làm lại cho đúng' : KIND_LABEL[question.kind]}</span>
          {golden && <span className="rounded-md bg-amber-300 px-2 py-0.5 text-[11px] font-extrabold uppercase text-slate-950">Câu vàng · đòn ×2</span>}
        </div>
        <p className="arena-question mt-1 whitespace-pre-line text-[14.5px] sm:text-[17px] font-semibold leading-snug">{question.prompt}</p>
        {children}
      </div>
    </div>
  )
}

/** long answers need the full width of a phone */
export const optionGrid = (question: Question) => (question.options.some((o) => o.length > 34) ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2')

/** colours of one answer button, before and after the key is shown */
export function optionLook(question: Question, i: number, revealed: boolean, chosen: number | null) {
  const idle = 'border-white/15 bg-white/[0.07]'
  if (!revealed) return idle
  if (i === question.answer) return 'bg-emerald-500 border-emerald-300 text-slate-950'
  return i === chosen ? 'bg-rose-600 border-rose-300' : `${idle} opacity-40`
}
