/** all sounds are synthesised: no audio files to download or license */
let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null
let unlocked = false
let muted = false

/** the host app remembers the choice */
export const restoreMuted = (m: boolean) => { muted = m }
export const isMuted = () => muted

export const setMuted = (m: boolean) => {
  muted = m
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('arena:mute'))
}

const getAudioCtor = (): typeof AudioContext | undefined =>
  typeof window !== 'undefined'
    ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    : typeof AudioContext !== 'undefined'
      ? AudioContext
      : undefined

function ensureContext(): AudioContext | null {
  const AC = getAudioCtor()
  if (!AC) return null
  // iOS 17+: without playback session, the hardware silent switch mutes Web Audio even when media volume is up
  try {
    const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { audioSession?: { type: string } }) : undefined
    if (nav?.audioSession && nav.audioSession.type !== 'playback') nav.audioSession.type = 'playback'
  } catch { /* unsupported */ }
  if (!ctx || ctx.state === 'closed') {
    try {
      ctx = new AC()
      noise = null
      unlocked = false
      ctx.onstatechange = () => {
        if (ctx && !isMuted() && (ctx.state as string) === 'interrupted') {
          void ctx.resume().catch(() => {})
        }
      }
    } catch {
      return null
    }
  }
  return ctx
}

/** unlock Web Audio on a direct user gesture so later async cues (bell, hit, correct) play reliably on mobile */
export function unlockSfx(): void {
  if (isMuted()) return
  const a = ensureContext()
  if (!a) return
  if (a.state !== 'running') {
    void a
      .resume()
      .then(() => {
        if (a.state === 'running') unlocked = true
      })
      .catch(() => {})
  }
  if (!unlocked) {
    try {
      const buf = a.createBuffer(1, 1, 22050)
      const src = a.createBufferSource()
      src.buffer = buf
      src.connect(a.destination)
      src.start(0)
      if (a.state === 'running') unlocked = true
    } catch { /* ignore */ }
  }
}

export function resetSfxForTest(): void {
  ctx = null
  noise = null
  unlocked = false
}

function withAudio(play: (a: AudioContext) => void): void {
  if (isMuted()) return
  const a = ensureContext()
  if (!a) return
  if (a.state === 'running') {
    play(a)
    return
  }
  const t0 = Date.now()
  void a
    .resume()
    .then(() => {
      if (!isMuted() && a.state === 'running' && Date.now() - t0 < 450) play(a)
    })
    .catch(() => {})
}

function tone(freq: number, to: number, seconds: number, gain: number, type: OscillatorType = 'sine', delay = 0) {
  withAudio((a) => {
    const t = a.currentTime + delay
    const osc = a.createOscillator()
    const g = a.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + seconds)
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds)
    osc.connect(g).connect(a.destination)
    osc.start(t)
    osc.stop(t + seconds)
  })
}

function burst(from: number, to: number, seconds: number, gain: number, delay = 0) {
  withAudio((a) => {
    if (!noise || noise.sampleRate !== a.sampleRate) {
      noise = a.createBuffer(1, Math.floor(a.sampleRate * 1.5), a.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    const t = a.currentTime + delay
    const src = a.createBufferSource()
    src.buffer = noise
    const filter = a.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(from, t)
    filter.frequency.exponentialRampToValueAtTime(to, t + seconds)
    const g = a.createGain()
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds)
    src.connect(filter).connect(g).connect(a.destination)
    src.start(t)
    src.stop(t + seconds)
  })
}

export const sfx = {
  whoosh: () => burst(600, 3200, 0.16, 0.12),
  hit: () => {
    burst(2600, 200, 0.16, 0.4)
    tone(170, 55, 0.16, 0.4, 'square')
  },
  heavy: () => {
    burst(3200, 90, 0.34, 0.55)
    tone(120, 36, 0.36, 0.55, 'sawtooth')
  },
  charge: () => {
    tone(110, 880, 0.75, 0.14, 'sawtooth')
    tone(220, 1320, 0.75, 0.08, 'sine')
  },
  blast: () => {
    burst(5000, 120, 0.9, 0.5)
    tone(520, 45, 0.9, 0.3, 'sawtooth')
  },
  ko: () => {
    tone(440, 440, 0.18, 0.22, 'square')
    tone(330, 330, 0.18, 0.22, 'square', 0.18)
    tone(220, 110, 0.7, 0.26, 'square', 0.36)
  },
  correct: () => {
    tone(660, 660, 0.09, 0.18, 'triangle')
    tone(990, 990, 0.14, 0.18, 'triangle', 0.08)
  },
  wrong: () => tone(220, 140, 0.28, 0.2, 'square'),
  tick: () => tone(1400, 1400, 0.04, 0.08, 'square'),
  zap: () => {
    burst(7000, 1400, 0.2, 0.32)
    tone(1800, 90, 0.18, 0.18, 'square')
  },
  slash: () => {
    burst(6500, 1800, 0.14, 0.3)
    tone(1500, 500, 0.1, 0.08, 'sawtooth')
  },
  fire: () => {
    burst(1500, 220, 0.7, 0.36)
    tone(90, 60, 0.6, 0.18, 'sawtooth')
  },
  block: () => {
    tone(950, 620, 0.14, 0.24, 'square')
    burst(4000, 900, 0.12, 0.2)
  },
  skill: () => {
    tone(520, 1040, 0.18, 0.16, 'triangle')
    tone(780, 1560, 0.24, 0.12, 'sine', 0.08)
  },
  bell: () => {
    tone(880, 880, 0.5, 0.2, 'triangle')
    tone(1320, 1320, 0.6, 0.12, 'sine')
  },
}
