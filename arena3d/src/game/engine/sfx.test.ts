import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isMuted, resetSfxForTest, restoreMuted, setMuted, sfx, unlockSfx } from './sfx'

class FakeAudioContext {
  static instances: FakeAudioContext[] = []
  state: 'suspended' | 'running' | 'interrupted' | 'closed' = 'suspended'
  sampleRate = 44100
  currentTime = 0
  destination = {}
  onstatechange: (() => void) | null = null
  startedOsc = 0
  startedBuf = 0
  resumeCalls = 0
  private resumeResolvers: (() => void)[] = []

  constructor() {
    FakeAudioContext.instances.push(this)
  }

  resume() {
    this.resumeCalls++
    return new Promise<void>((resolve) => {
      this.resumeResolvers.push(() => {
        this.state = 'running'
        resolve()
      })
    })
  }

  completeResume() {
    const list = this.resumeResolvers.splice(0)
    for (const r of list) r()
  }

  createOscillator() {
    return {
      type: 'sine',
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: (node: unknown) => node,
      start: () => { this.startedOsc++ },
      stop: vi.fn(),
    }
  }

  createGain() {
    return {
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: (node: unknown) => node,
    }
  }

  createBuffer(_ch: number, len: number) {
    const arr = new Float32Array(len)
    return { getChannelData: () => arr }
  }

  createBufferSource() {
    return {
      buffer: null,
      connect: (node: unknown) => node,
      start: () => { this.startedBuf++ },
      stop: vi.fn(),
    }
  }

  createBiquadFilter() {
    return {
      type: 'lowpass',
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: (node: unknown) => node,
    }
  }
}

beforeEach(() => {
  FakeAudioContext.instances = []
  resetSfxForTest()
  restoreMuted(false)
  const nav = { audioSession: { type: 'ambient' } }
  vi.stubGlobal('navigator', nav)
  vi.stubGlobal('window', {
    webkitAudioContext: FakeAudioContext,
    dispatchEvent: vi.fn(),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('arena sfx', () => {
  it('falls back to webkitAudioContext, sets playback audioSession, and unlocks with a silent buffer', () => {
    unlockSfx()
    expect(FakeAudioContext.instances).toHaveLength(1)
    const ctx = FakeAudioContext.instances[0]
    expect((navigator as unknown as { audioSession: { type: string } }).audioSession.type).toBe('playback')
    expect(ctx.resumeCalls).toBe(1)
    expect(ctx.startedBuf).toBe(1)
  })

  it('waits for resume() on suspended or interrupted contexts before scheduling oscillators', async () => {
    sfx.wrong()
    const ctx = FakeAudioContext.instances[0]
    expect(ctx.startedOsc).toBe(0)
    expect(ctx.resumeCalls).toBe(1)
    ctx.completeResume()
    await Promise.resolve()
    await Promise.resolve()
    expect(ctx.startedOsc).toBe(1)

    // simulate iOS interrupting audio after speechSynthesis
    ctx.state = 'interrupted'
    sfx.correct()
    expect(ctx.startedOsc).toBe(1)
    ctx.completeResume()
    await Promise.resolve()
    await Promise.resolve()
    expect(ctx.startedOsc).toBe(3) // 2 tones in correct()
  })

  it('does not create or play audio while muted and broadcasts mute changes', () => {
    setMuted(true)
    expect(isMuted()).toBe(true)
    expect(window.dispatchEvent).toHaveBeenCalled()
    unlockSfx()
    sfx.correct()
    expect(FakeAudioContext.instances).toHaveLength(0)
  })
})
