'use client'

export type AlertScope = 'admin' | 'vendor' | 'courier' | 'buyer'

const STORAGE_PREFIX = 'pawon_sound_alert_'

let sharedAudioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor()
    } catch {
      return null
    }
  }
  return sharedAudioCtx
}

export function isSoundAlertEnabled(scope: AlertScope): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}${scope}`) === '1'
  } catch {
    return false
  }
}

export function setSoundAlertEnabled(scope: AlertScope, enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${scope}`, enabled ? '1' : '0')
  } catch {
    // Abaikan bila localStorage diblokir mode privat.
  }
}

export async function unlockAlertAudio(): Promise<boolean> {
  const ctx = getAudioContext()
  if (!ctx) return false
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume()
    }
    return ctx.state === 'running'
  } catch {
    return false
  }
}

export function playOrderAlertChime(variant: 'new' | 'update' = 'new'): void {
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {})
    }
    const now = ctx.currentTime
    const notes =
      variant === 'new'
        ? [
            { freq: 784, start: 0, dur: 0.16 },
            { freq: 1046.5, start: 0.18, dur: 0.28 },
          ]
        : [
            { freq: 659.25, start: 0, dur: 0.14 },
            { freq: 784, start: 0.16, dur: 0.22 },
          ]

    for (const note of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(note.freq, now + note.start)
      gain.gain.setValueAtTime(0.0001, now + note.start)
      gain.gain.exponentialRampToValueAtTime(0.18, now + note.start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + note.start)
      osc.stop(now + note.start + note.dur + 0.02)
    }
  } catch {
    // Abaikan error Web Audio pada perangkat tanpa dukungan audio.
  }
}

export function vibrateAlert(pattern: number[] = [200, 100, 200]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  try {
    navigator.vibrate(pattern)
  } catch {
    // No-op pada browser yang memblokir vibrate (mis. iOS Safari).
  }
}

/**
 * Menghitung ID baru dibandingkan daftar sebelumnya.
 * Pada pemanggilan pertama (`initialized === false`), semua ID hanya dicatat sebagai baseline
 * sehingga tidak memicu bunyi notifikasi saat pengguna baru membuka halaman.
 */
export function collectNewOrderIds(
  seen: Set<string>,
  currentIds: string[],
  initialized: boolean
): string[] {
  const fresh: string[] = []
  for (const id of currentIds) {
    if (!id) continue
    if (!seen.has(id)) {
      if (initialized) fresh.push(id)
      seen.add(id)
    }
  }
  return fresh
}
