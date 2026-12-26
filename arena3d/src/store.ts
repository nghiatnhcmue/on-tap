import { useSyncExternalStore } from 'react'
import { host, type BankItem } from './host'
import { emptyArena, type ArenaProgress } from './game/progress'

interface State {
  arena: ArenaProgress
  /** id các câu trong mục "Câu hay sai" */
  wrong: string[]
  setArena: (arena: ArenaProgress) => void
  record: (correct: boolean, item: BankItem | null) => void
}

const listeners = new Set<() => void>()
let state: State

const update = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach((notify) => notify())
}

export function openStore() {
  state = {
    arena: { ...emptyArena(host().grade), ...host().progress },
    wrong: host().wrongIds(),
    setArena(arena) {
      update({ arena })
      host().saveProgress(arena)
    },
    record(correct, item) {
      host().record(correct, item)
      if (item) update({ wrong: host().wrongIds() })
    },
  }
}

const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

export const useStore = <T,>(select: (state: State) => T): T => useSyncExternalStore(subscribe, () => select(state))
useStore.getState = () => state
