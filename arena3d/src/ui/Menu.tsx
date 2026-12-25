import { useState } from 'react'
import { ArrowLeft, Check, CircleHelp, Crown, Dices, GraduationCap, Grid2x2, Infinity as Endless, Layers, Lock, Map as MapIcon, RefreshCw, Search, SpellCheck, Swords, Timer, Users, Volume2, VolumeX } from 'lucide-react'
import { host } from '../host'
import { useStore } from '../store'
import type { Stage } from '../game/questions/bank'
import { GRADES, KIND_LABEL, type Level, type QKind } from '../game/types'
import { FIGHTERS, fighter, tower, type Fighter, type TowerFloor } from '../game/logic/roster'
import { KIND_NAMES } from '../game/logic/avatars'
import { STAGE_NAMES, STAGE_PREVIEW } from '../game/engine/stages'
import { MOVES } from '../game/engine/combos'
import { KI_MAX, SKILLS, allowedMistakes } from '../game/logic/battle'
import { BLITZ_MS, BLITZ_PENALTY_MS, BUILD_STATS, LENGTHS, MODES, PAIRS, SURVIVAL_HEAL, duelPenalty, journeyStats, overRounds, type ModeId } from '../game/logic/modes'
import { openStage, timeKey, type ArenaProgress } from '../game/progress'
import { portrait } from './portrait'

const GROUPS: [Fighter['kind'] | 'all', string][] = [['all', 'Tất cả'], ...(Object.entries(KIND_NAMES) as [Fighter['kind'], string][]), ['original', 'Tự dựng']]
const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').toLowerCase()

const KINDS: QKind[] = ['l1', 'l2', 'l3', 'l4']
const MODE_ICON: Record<ModeId, typeof Swords> = { journey: MapIcon, tower: Layers, boss: Crown, survival: Endless, blitz: Timer, truefalse: CircleHelp, build: SpellCheck, pairs: Grid2x2, versus: Users, training: GraduationCap }
/** modes that mix all the levels the learner switched on; the others have their own questions */
const MIXED: ModeId[] = ['tower', 'boss', 'survival', 'blitz', 'versus', 'training']
/** modes whose fights have a set number of questions; the others end on lives, health or the clock */
const SIZED: ModeId[] = ['journey', 'tower', 'boss', 'build', 'pairs', 'versus', 'training']

interface Props {
  progress: ArenaProgress
  onChange: (patch: Partial<ArenaProgress>) => void
  /** start the chosen mode, at a tower floor or journey stage where that applies */
  onStart: (pick?: { floor?: TowerFloor; stage?: number }) => void
  muted: boolean
  onMute: () => void
  /** the lessons of the chosen grade; undefined while its questions are loading */
  stages?: Stage[]
  failed?: boolean
  onReload: () => void
}

export function Menu({ progress, onChange, onStart, muted, onMute, stages, failed, onReload }: Props) {
  const [group, setGroup] = useState<(typeof GROUPS)[number][0]>('all')
  const [query, setQuery] = useState('')
  /** two players: whose fighter the list is choosing */
  const [picking, setPicking] = useState<0 | 1>(0)
  /** journey: the stage looked at; null follows the learner's progress */
  const [looked, setLooked] = useState<number | null>(null)
  const { mode } = progress
  const open = openStage(progress, progress.level)
  const stageNo = Math.min(looked ?? open, open, (stages?.length ?? 1) - 1)
  const stars = progress.journey[progress.level] ?? []
  const starCount = stars.reduce((a, b) => a + b, 0)
  const floors = tower(progress.hero, progress.draw)
  const cleared = progress.cleared[progress.level] ?? 0
  const next = floors[Math.min(cleared, floors.length - 1)]
  const hero = fighter(progress.hero)
  const rival = fighter(progress.rival === hero.id ? (hero.id === 'kai' ? 'mira' : 'kai') : progress.rival)
  const second = mode === 'versus' && picking === 1
  const chosen = second ? rival : hero
  const moves = MOVES[chosen.id]
  const wanted = plain(query.trim())
  const shown = FIGHTERS.filter((f) => (group === 'all' || f.kind === group) && (!wanted || plain(`${f.name} ${f.title}`).includes(wanted)))
  const toReview = useStore((s) => s.wrong.length)
  const total = (stages ?? []).reduce((n, s) => n + s.questions.length, 0)
  const rounds = progress.rounds
  /** how long a fight is and how much of it may go wrong, for the chosen mode */
  const lengthNote = () => {
    if (mode === 'training') return `Buổi luyện gồm ${rounds} câu, câu sai quay lại cho đến khi đúng.`
    if (mode === 'versus') return `Đấu ${rounds} câu, hết câu thì ai còn nhiều máu hơn thắng. Câu chưa ai đúng sẽ quay lại.`
    if (mode === 'pairs') return `Ghép đủ ${rounds} cặp là thắng.`
    if (mode === 'boss') return `Đúng đủ ${rounds} câu là thắng, câu sai sẽ quay lại. Trùm đánh đau dần nên càng về sau càng ít được sai.`
    const stats = mode === 'tower' ? next : mode === 'build' ? BUILD_STATS : journeyStats(stageNo)
    const inStage = mode === 'journey' ? stages?.[stageNo].questions.length ?? rounds : rounds
    const repeats = rounds > inStage ? ` Ải này có ${inStage} câu nên sẽ gặp lại câu cũ.` : ''
    return `Đúng đủ ${rounds} câu là thắng, câu sai sẽ quay lại. Được sai tối đa ${allowedMistakes(overRounds(stats, rounds))} lần.${repeats}`
  }
  const bestTimes = (times: Record<string, number> = {}) => Object.fromEntries(GRADES.map((b) => [b.level, times[timeKey(b.level, rounds)]]))

  /** the two players never share a fighter: picking the other one's swaps them */
  const pick = (id: string) => {
    if (mode !== 'versus') return onChange({ hero: id })
    if (second) onChange(id === hero.id ? { hero: rival.id, rival: id } : { rival: id })
    else onChange(id === rival.id ? { hero: id, rival: hero.id } : { hero: id, rival: rival.id })
  }
  const surprise = () => {
    const others = FIGHTERS.filter((f) => f.id !== hero.id && f.id !== rival.id)
    pick(others[Math.floor(Math.random() * others.length)].id)
  }

  const toggle = (kind: QKind) => {
    const off = progress.off.includes(kind) ? progress.off.filter((k) => k !== kind) : [...progress.off, kind]
    // at least one level stays on
    if (!KINDS.every((k) => off.includes(k))) onChange({ off })
  }

  const start = {
    journey: `VÀO ẢI ${stageNo + 1}`,
    tower: cleared >= 5 ? 'ĐẤU LẠI TẦNG 5' : `VÀO TRẬN · TẦNG ${next.rank}`,
    boss: 'THÁCH ĐẤU TRÙM',
    truefalse: 'BẮT ĐẦU',
    build: 'GHÉP CHỮ',
    pairs: 'NỐI CẶP',
    survival: 'BẮT ĐẦU SINH TỒN',
    blitz: `BẮT ĐẦU ${BLITZ_MS / 1000} GIÂY`,
    versus: 'VÀO ĐẤU ĐÔI',
    training: progress.review && toReview ? `ÔN ${toReview} CÂU SAI` : 'VÀO LUYỆN TẬP',
  }[mode]

  const records = (best: Partial<Record<Level, number>> = {}, unit: string, none: string | number = 0) => (
    <dl className="grid grid-cols-3 gap-2 text-center">
      {GRADES.map((b) => (
        <div key={b.level} className={`rounded-xl border py-2 ${progress.level === b.level ? 'border-amber-300 bg-amber-300/10' : 'border-white/10 bg-white/5'}`}>
          <dt className="text-[11px] text-slate-400">{b.label}</dt>
          <dd className="text-[20px] font-bold tabular-nums">{best[b.level] ?? none} <span className="text-[11px] font-semibold text-slate-400">{unit}</span></dd>
        </div>
      ))}
    </dl>
  )

  const card = 'space-y-3 rounded-2xl border border-white/15 bg-white/5 p-4 text-[13.5px]'
  const heading = 'text-[12px] font-semibold uppercase tracking-widest text-slate-400'

  return (
    <div className="absolute inset-0 overflow-y-auto bg-[radial-gradient(120%_80%_at_50%_0%,#27235c_0%,#0b1026_55%,#070a16_100%)]">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 pt-4 pb-28">
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={() => host().onExit()} className="inline-flex items-center gap-1.5 h-9 text-[13px] font-semibold text-slate-300 hover:text-white">
            <ArrowLeft size={15} />Về trang Đấu trường
          </button>
          <button type="button" onClick={onMute} aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'} className="w-9 h-9 rounded-xl border border-white/15 bg-white/5 flex items-center justify-center hover:bg-white/10">
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>

        <header className="mt-4 mb-4">
          <h1 className="arena-title text-[34px] sm:text-[46px] bg-gradient-to-r from-amber-200 via-orange-400 to-rose-500 bg-clip-text text-transparent">ĐẤU TRƯỜNG 3D</h1>
          <p className="text-slate-300 text-[14px] max-w-xl">Trả lời đúng và nhanh để ra đòn. Sai hoặc hết giờ thì trúng đòn. Ba câu đúng liên tiếp tung chiêu đặc biệt. Kết quả ở đây để luyện tập, không tính vào Sổ điểm.</p>
        </header>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2" role="group" aria-label="Chế độ chơi">
          {(Object.keys(MODES) as ModeId[]).map((id) => {
            const Icon = MODE_ICON[id]
            const on = mode === id
            return (
              <button key={id} type="button" aria-pressed={on} onClick={() => onChange({ mode: id })} className={`rounded-2xl border p-2.5 sm:p-3 text-left transition ${on ? 'border-amber-300 bg-amber-300 text-slate-950' : 'border-white/15 bg-white/5 hover:bg-white/10'}`}>
                <span className="flex items-center gap-1.5 text-[14px] font-bold"><Icon size={16} />{MODES[id].name}</span>
                <span className={`mt-0.5 hidden sm:block text-[11.5px] leading-snug ${on ? 'text-slate-800' : 'text-slate-400'}`}>{MODES[id].hint}</span>
              </button>
            )
          })}
        </div>
        <p className="mt-2 mb-5 sm:mb-3 text-[12.5px] text-slate-400 sm:hidden">{MODES[mode].hint}</p>
        <div className="hidden sm:block sm:mb-5" />

        <div className="grid lg:grid-cols-[1fr_1.25fr] gap-5 items-start">
          {/* on a phone the mode comes first, then the settings */}
          <section className="space-y-4 order-2 lg:order-1">
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <h2 className="text-[12px] font-semibold uppercase tracking-widest text-slate-400">Nhân vật · {FIGHTERS.length}</h2>
                <button type="button" onClick={surprise} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-white/15 bg-white/5 text-[12px] font-semibold hover:bg-white/10">
                  <Dices size={14} />Ngẫu nhiên
                </button>
              </div>

              {mode === 'versus' && (
                <div className="mb-2 grid grid-cols-2 gap-2" role="group" aria-label="Chọn nhân vật cho">
                  {[hero, rival].map((f, i) => (
                    <button key={i} type="button" aria-pressed={picking === i} onClick={() => setPicking(i as 0 | 1)} className={`h-10 truncate rounded-xl border px-2 text-[13px] font-bold ${picking === i ? (i === 0 ? 'border-sky-300 bg-sky-400 text-slate-950' : 'border-rose-300 bg-rose-400 text-slate-950') : 'border-white/15 bg-white/5'}`}>
                      P{i + 1}: {f.name}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex gap-3 rounded-2xl border bg-white/5 p-3" style={{ borderColor: `${chosen.color}88`, boxShadow: `0 0 34px -14px ${chosen.color}` }}>
                <img src={portrait(chosen)} alt="" className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-xl object-cover" />
                <div className="min-w-0">
                  <p className="arena-title text-[22px] leading-tight">{chosen.name}</p>
                  <p className="text-[12px] font-semibold mb-1" style={{ color: chosen.color }}>{chosen.title}</p>
                  <dl className="text-[12px] grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5" aria-label={`Chiêu thức của ${chosen.name}`}>
                    <dt className="text-slate-400">Đòn thường</dt><dd>{moves.light.map((m) => m.name).join(' · ')}</dd>
                    <dt className="text-slate-400">Đòn mạnh</dt><dd>{moves.heavy.map((m) => m.name).join(' · ')}</dd>
                    <dt className="text-slate-400">Đặc biệt</dt><dd className="font-bold" style={{ color: chosen.color }}>{chosen.special}</dd>
                    <dt className="text-slate-400">Kết liễu</dt><dd className="font-bold" style={{ color: chosen.color }}>{chosen.finisher}</dd>
                  </dl>
                </div>
              </div>

              <label className="relative block mt-3">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <span className="sr-only">Tìm nhân vật</span>
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm nhân vật theo tên hoặc biệt danh" className="w-full h-10 rounded-xl border border-white/15 bg-white/5 pl-9 pr-3 text-[13px] text-white placeholder:text-slate-500" />
              </label>
              <div className="flex flex-wrap gap-1.5 my-2">
                {GROUPS.map(([key, name]) => (
                  <button key={key} type="button" aria-pressed={group === key} onClick={() => setGroup(key)} className={`h-8 px-2.5 rounded-lg border text-[12px] font-semibold ${group === key ? 'bg-amber-300 border-amber-300 text-slate-950' : 'border-white/15 bg-white/5 hover:bg-white/10'}`}>
                    {name}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-4 gap-1.5 max-h-[372px] overflow-y-auto pr-1" role="group" aria-label="Danh sách nhân vật">
                {shown.map((f) => {
                  const active = chosen.id === f.id
                  return (
                    <button key={f.id} type="button" aria-pressed={active} title={`${f.name} · ${f.title}`} onClick={() => pick(f.id)} className={`relative aspect-square overflow-hidden rounded-xl border-2 transition ${active ? '' : 'border-white/10 hover:border-white/50'}`} style={active ? { borderColor: f.color, boxShadow: `0 0 18px -4px ${f.color}` } : undefined}>
                      <img src={portrait(f)} alt="" loading="lazy" className="w-full h-full object-cover" />
                      <span className="absolute inset-x-0 bottom-0 truncate px-1 pt-3 pb-0.5 bg-gradient-to-t from-black/90 to-transparent text-[10.5px] font-semibold">{f.name}</span>
                    </button>
                  )
                })}
              </div>
              {shown.length === 0 && <p className="text-[12.5px] text-slate-400 py-3">Không có nhân vật nào khớp. Thử tên khác hoặc chọn “Tất cả”.</p>}
            </div>

            {(mode === 'journey' || mode === 'tower' || mode === 'boss' || mode === 'survival') && (
              <div className="rounded-xl border border-white/10 bg-white/5 px-3.5 py-3 text-[12.5px]">
                <p className="font-semibold text-[13px] mb-1.5">Kỹ năng · khí tối đa {KI_MAX}, mỗi câu đúng nạp 1</p>
                <ul className="space-y-0.5 text-slate-300">
                  {Object.values(SKILLS).filter((skill) => mode === 'survival' || skill !== SKILLS.rage).map((skill) => (
                    <li key={skill.name} className="flex gap-2">
                      <kbd className="shrink-0 w-5 h-5 rounded bg-black/40 text-[11px] font-bold flex items-center justify-center uppercase">{skill.key}</kbd>
                      <span><span className="font-semibold text-white">{skill.name}</span> — {skill.hint} ({skill.cost} khí)</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(progress.wins > 0 || progress.losses > 0) && (
              <p className="text-[12.5px] text-slate-400 tabular-nums">Leo tháp: thắng {progress.wins} · thua {progress.losses} · chuỗi đúng dài nhất {progress.bestCombo}</p>
            )}
          </section>

          <section className="order-1 lg:order-2 space-y-4">
            <div>
              <h2 className="text-[12px] font-semibold uppercase tracking-widest text-slate-400 mb-2">Khối lớp</h2>
              <div className="grid grid-cols-3 gap-2">
                {GRADES.map((b) => (
                  <button key={b.level} type="button" aria-pressed={progress.level === b.level} onClick={() => onChange({ level: b.level as Level })} className={`h-11 rounded-xl border text-[13.5px] font-bold tabular-nums transition ${progress.level === b.level ? 'bg-amber-300 border-amber-300 text-slate-950' : 'border-white/15 bg-white/5 hover:bg-white/10'}`}>
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            {SIZED.includes(mode) && (
              <div>
                <h2 className="text-[12px] font-semibold uppercase tracking-widest text-slate-400 mb-2">{mode === 'pairs' ? 'Số cặp mỗi trận' : 'Số câu mỗi trận'}</h2>
                <div className="grid grid-cols-4 gap-2" role="group" aria-label={mode === 'pairs' ? 'Số cặp mỗi trận' : 'Số câu mỗi trận'}>
                  {LENGTHS.map((n) => (
                    <button key={n} type="button" aria-pressed={rounds === n} onClick={() => onChange({ rounds: n })} className={`h-11 rounded-xl border text-[14px] font-bold tabular-nums transition ${rounds === n ? 'bg-amber-300 border-amber-300 text-slate-950' : 'border-white/15 bg-white/5 hover:bg-white/10'}`}>
                      {n}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[12px] text-slate-400">{lengthNote()}</p>
              </div>
            )}

            {MIXED.includes(mode) && (
              <div>
                <h2 className="text-[12px] font-semibold uppercase tracking-widest text-slate-400 mb-2">Mức độ câu hỏi · bấm để bật, tắt</h2>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mức độ câu hỏi">
                  {KINDS.map((kind) => {
                    const on = !progress.off.includes(kind)
                    return (
                      <button key={kind} type="button" aria-pressed={on} onClick={() => toggle(kind)} className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border text-[12px] font-semibold ${on ? 'border-amber-300/70 bg-amber-300/15 text-amber-100' : 'border-white/10 text-slate-400'}`}>
                        {on && <Check size={12} />}{KIND_LABEL[kind]}
                      </button>
                    )
                  })}
                </div>
                {stages && <p className="mt-1.5 text-[12px] text-slate-400">{total.toLocaleString('vi-VN')} câu trắc nghiệm Khối {progress.level} trong ngân hàng.{mode === 'tower' || mode === 'boss' || mode === 'survival' ? ' Càng về sau câu càng khó.' : ''}</p>}
              </div>
            )}

            {mode === 'tower' && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h2 className="text-[12px] font-semibold uppercase tracking-widest text-slate-400">Leo tháp · đã thắng {cleared}/5</h2>
                  <button type="button" onClick={() => onChange({ draw: (progress.draw ?? 0) + 1 })} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-white/15 bg-white/5 text-[12px] font-semibold hover:bg-white/10">
                    <RefreshCw size={13} />Đổi đối thủ
                  </button>
                </div>
                <ol className="flex flex-col-reverse gap-2.5">
                  {floors.map((floor, i) => {
                    const locked = floor.rank > cleared + 1
                    const done = floor.rank <= cleared
                    const [sky, horizon] = STAGE_PREVIEW[i]
                    return (
                      <li key={floor.rank}>
                        <button type="button" disabled={locked} onClick={() => onStart({ floor })} className={`relative w-full overflow-hidden flex items-center gap-3 rounded-2xl border p-2.5 pr-4 text-left transition ${locked ? 'border-white/5 opacity-45' : 'border-white/15 hover:border-white/60 hover:-translate-y-0.5'}`} style={{ background: `linear-gradient(105deg, ${sky} 0%, ${horizon} 130%)` }}>
                          <img src={portrait(floor.foe)} alt="" className={`w-16 h-16 rounded-xl object-cover border-2 ${locked ? 'grayscale' : ''}`} style={{ borderColor: floor.foe.color }} />
                          <span className="flex-1 min-w-0">
                            <span className="block text-[11px] font-semibold uppercase tracking-widest text-white/70">Tầng {floor.rank} · {STAGE_NAMES[i]}</span>
                            <span className="arena-title block text-[20px] drop-shadow">{floor.foe.name} <span className="text-[13px] not-italic font-semibold text-white/80">{floor.foe.title}</span></span>
                            <span className="block text-[12px] text-white/75 tabular-nums">Được sai tối đa {allowedMistakes(overRounds(floor, rounds))} lần</span>
                          </span>
                          <span className="shrink-0 w-9 h-9 rounded-full bg-black/45 flex items-center justify-center">
                            {locked ? <Lock size={15} /> : done ? <Check size={17} className="text-emerald-300" /> : <Swords size={17} className="text-amber-200" />}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}

            {mode === 'journey' && stages && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className={heading}>Hành trình · đã qua {Math.min(open, stages.length)}/{stages.length} ải</h2>
                  <p className="text-[13px] font-bold text-amber-300 tabular-nums">★ {starCount}/{stages.length * 3}</p>
                </div>
                <ol className="grid grid-cols-5 sm:grid-cols-7 gap-1.5">
                  {stages.map((s, i) => {
                    const locked = i > open
                    const got = stars[i] ?? 0
                    return (
                      <li key={i}>
                        <button type="button" disabled={locked} aria-pressed={i === stageNo} aria-label={`Ải ${i + 1}: ${s.name}${got ? `, ${got} sao` : ''}${locked ? ', chưa mở' : ''}`} title={s.name} onClick={() => setLooked(i)} className={`flex w-full h-13 flex-col items-center justify-center rounded-xl border-2 ${i === stageNo ? 'border-amber-300 bg-amber-300/15' : got ? 'border-emerald-400/40 bg-emerald-400/10' : 'border-white/10 bg-white/5'} disabled:opacity-35`}>
                          <span className="text-[15px] font-extrabold tabular-nums">{locked ? <Lock size={14} /> : i + 1}</span>
                          <span className="text-[10px] leading-none text-amber-300" aria-hidden>{got ? '★'.repeat(got) + '☆'.repeat(3 - got) : ' '}</span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
                <div className={card}>
                  <p className="text-[12px] text-slate-400">Ải {stageNo + 1}</p>
                  <p className="arena-title text-[19px]">{stages[stageNo].name}</p>
                  <p className="text-slate-300">{stages[stageNo].questions.length} câu trắc nghiệm của bài. Thắng với nhiều máu thì được nhiều sao, qua ải này mới mở ải sau.</p>
                </div>
              </div>
            )}

            {mode === 'boss' && (
              <div className={card}>
                <p className="text-slate-200">Một đối thủ khổng lồ. Sau mỗi một phần ba số câu, trùm nổi giận: đánh đau hơn và cho ít thời gian hơn. Dùng kỹ năng đúng lúc.</p>
                <h3 className={heading}>Số lần hạ trùm</h3>
                {records(progress.bossWins, 'lần')}
              </div>
            )}

            {mode === 'truefalse' && (
              <div className={card}>
                <p className="text-slate-200">Một câu hỏi kèm một phương án: đúng hay sai? Phím 1 là Đúng, phím 2 là Sai. Càng trả lời được nhiều thì thời gian càng ngắn. Sai ba lần là hết.</p>
                <h3 className={heading}>Kỷ lục</h3>
                {records(progress.tfBest, 'câu')}
              </div>
            )}

            {mode === 'build' && (
              <div className={card}>
                <p className="text-slate-200">Đọc gợi ý rồi xếp các chữ cái thành thuật ngữ hoặc từ khóa: chạm vào ô chữ hoặc gõ bàn phím. Ghép đúng thì ra đòn, hết giờ thì trúng đòn.</p>
                <h3 className={heading}>Thắng nhanh nhất</h3>
                {records(bestTimes(progress.buildTime), 'giây', '–')}
              </div>
            )}

            {mode === 'pairs' && (
              <div className={card}>
                <p className="text-slate-200">Mỗi bảng có {PAIRS.size} câu hỏi và {PAIRS.size} đáp án, ghép trong {PAIRS.boardMs / 1000} giây. Mỗi cặp đúng là một đòn, ghép liên tiếp đánh càng mạnh. Ghép sai hoặc hết giờ thì trúng đòn.</p>
                <h3 className={heading}>Thắng nhanh nhất</h3>
                {records(bestTimes(progress.pairsTime), 'giây', '–')}
              </div>
            )}

            {mode === 'survival' && (
              <div className="space-y-3 rounded-2xl border border-white/15 bg-white/5 p-4 text-[13.5px]">
                <p className="text-slate-200">Đối thủ nối tiếp nhau, người sau nhiều máu hơn, đánh đau hơn và cho ít thời gian hơn. Hạ được một người thì hồi {SURVIVAL_HEAL} máu, khí giữ nguyên.</p>
                <h3 className="text-[12px] font-semibold uppercase tracking-widest text-slate-400">Kỷ lục</h3>
                {records(progress.survivalBest, 'đối thủ')}
              </div>
            )}

            {mode === 'blitz' && (
              <div className="space-y-3 rounded-2xl border border-white/15 bg-white/5 p-4 text-[13.5px]">
                <p className="text-slate-200">{BLITZ_MS / 1000} giây suy nghĩ với các câu ngắn, đồng hồ đứng trong lúc ra đòn. Điểm bằng sát thương gây ra: trả lời nhanh và đúng liên tiếp được nhiều hơn. Sai thì mất {BLITZ_PENALTY_MS / 1000} giây.</p>
                <h3 className="text-[12px] font-semibold uppercase tracking-widest text-slate-400">Kỷ lục</h3>
                {records(progress.blitzBest, 'điểm')}
              </div>
            )}

            {mode === 'versus' && (
              <div className="space-y-3 rounded-2xl border border-white/15 bg-white/5 p-4 text-[13.5px]">
                <div className="flex items-center justify-center gap-4">
                  {[hero, rival].map((f, i) => (
                    <figure key={i} className={`text-center ${i === 1 ? 'order-3' : ''}`}>
                      <img src={portrait(f)} alt="" className="w-24 h-24 rounded-2xl border-4 object-cover" style={{ borderColor: i === 0 ? '#38bdf8' : '#fb7185' }} />
                      <figcaption className="mt-1 text-[12.5px] font-bold">P{i + 1} · {f.name}</figcaption>
                    </figure>
                  ))}
                  <span className="order-2 arena-title text-[30px] text-amber-300">VS</span>
                </div>
                <p className="text-slate-200">Cả hai cùng thấy một câu hỏi, ai bấm đúng trước thì ra đòn. Bấm sai mất {duelPenalty(rounds)} máu và hết lượt ở câu đó.</p>
                <p className="text-slate-400">Bàn phím: P1 dùng phím 1 2 3 4, P2 dùng phím 7 8 9 0. Màn hình chạm: bấm nút P1 hoặc P2 cạnh đáp án. Chế độ này không ghi vào mục “Câu hay sai”.</p>
              </div>
            )}

            {mode === 'training' && (
              <div className="space-y-3 rounded-2xl border border-white/15 bg-white/5 p-4 text-[13.5px]">
                <p className="text-slate-200">Không có đồng hồ, không mất máu. Câu nào cũng hiện đáp án, bấm “Câu tiếp” khi đã sẵn sàng.</p>
                <label className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 px-3.5 py-3 cursor-pointer">
                  <input type="checkbox" className="mt-1 accent-amber-300" checked={progress.review && toReview > 0} disabled={toReview === 0} onChange={(e) => onChange({ review: e.target.checked })} />
                  <span>
                    <span className="font-semibold">Chỉ ôn “Câu hay sai” ({toReview} câu)</span>
                    <span className="block text-slate-400">{toReview === 0 ? 'Chưa có câu nào cần ôn.' : 'Trả lời đúng thì câu đó ra khỏi danh sách. Gồm cả ba khối.'}</span>
                  </span>
                </label>
              </div>
            )}
          </section>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 p-4 bg-gradient-to-t from-[#070a16] via-[#070a16]/90 to-transparent">
        {failed && (
          <p role="alert" className="mx-auto mb-2 flex max-w-md items-center justify-between gap-3 rounded-xl bg-rose-950 border border-rose-400/50 px-3.5 py-2 text-[13px]">
            Chưa tải được câu hỏi Khối {progress.level}.
            <button type="button" onClick={onReload} className="shrink-0 font-bold text-amber-300">Tải lại</button>
          </p>
        )}
        <button type="button" disabled={!stages} onClick={() => onStart(mode === 'tower' ? { floor: next } : mode === 'journey' ? { stage: stageNo } : {})} className="arena-title mx-auto flex w-full max-w-md items-center justify-center gap-2 h-13 rounded-2xl bg-gradient-to-r from-amber-300 to-orange-500 text-slate-950 text-[19px] shadow-[0_10px_40px_-10px_#fb923c] enabled:hover:brightness-110 disabled:opacity-50">
          <Swords size={20} />{stages || failed ? start : 'Đang tải câu hỏi…'}
        </button>
      </div>
    </div>
  )
}
