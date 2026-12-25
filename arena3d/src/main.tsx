import { createRoot } from 'react-dom/client'
import { App } from './App'
import { connect, type Host } from './host'
import { openStore } from './store'
import { isMuted, restoreMuted } from './game/engine/sfx'
import { forgetBanks } from './ui/useQuestions'
import './arena.css'

/** Mở đấu trường 3D trong `element`. Trả về hàm đóng. */
export function mount(element: HTMLElement, host: Host): () => void {
  connect(host)
  forgetBanks()
  openStore()
  restoreMuted(host.muted)
  const saveMuted = () => host.saveMuted(isMuted())
  window.addEventListener('arena:mute', saveMuted)
  element.classList.add('arena-root')
  const root = createRoot(element)
  root.render(<App />)
  return () => {
    window.removeEventListener('arena:mute', saveMuted)
    root.unmount()
  }
}
