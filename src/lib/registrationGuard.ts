import { normalizePhoneTo62 } from '@/lib/actionToken'

const PHONE_COOLDOWN_MS = 5 * 60 * 1000
const BURST_WINDOW_MS = 60 * 60 * 1000
const MAX_BURST_PER_ROLE_HOUR = 15

const recentByRolePhone = new Map<string, number>()
const recentBurstByRole = new Map<'vendor' | 'courier', number[]>()

export function __resetRegistrationGuardForTesting() {
  recentByRolePhone.clear()
  recentBurstByRole.clear()
}

/**
 * Guard ringan anti double-submit dan anti-spam kuota WA pada pendaftaran mitra publik.
 * SECURITY FIX [AUD-SP-REG]: memvalidasi nomor WA & menahan pendaftaran ulang beruntun.
 */
export function checkPublicRegistrationGuard(
  role: 'vendor' | 'courier',
  rawPhone: string,
  nowMs = Date.now()
): { ok: true; normalizedPhone: string } | { ok: false; error: string } {
  const normalizedPhone = normalizePhoneTo62(rawPhone)
  if (!normalizedPhone || normalizedPhone.length < 8 || normalizedPhone.length > 16) {
    return { ok: false, error: 'Nomor WhatsApp tidak valid.' }
  }

  for (const [k, ts] of recentByRolePhone.entries()) {
    if (nowMs - ts >= PHONE_COOLDOWN_MS) {
      recentByRolePhone.delete(k)
    }
  }

  const key = `${role}:${normalizedPhone}`
  const lastAt = recentByRolePhone.get(key)
  if (lastAt !== undefined && nowMs - lastAt < PHONE_COOLDOWN_MS) {
    return {
      ok: false,
      error:
        'Pendaftaran dengan nomor WhatsApp ini baru saja dikirim. Mohon tunggu 5 menit sebelum mencoba lagi.',
    }
  }

  const prevBurst = (recentBurstByRole.get(role) || []).filter(
    (ts) => nowMs - ts < BURST_WINDOW_MS
  )
  if (prevBurst.length >= MAX_BURST_PER_ROLE_HOUR) {
    recentBurstByRole.set(role, prevBurst)
    return {
      ok: false,
      error: 'Terlalu banyak pendaftaran dalam waktu singkat. Silakan coba lagi nanti.',
    }
  }

  recentByRolePhone.set(key, nowMs)
  prevBurst.push(nowMs)
  recentBurstByRole.set(role, prevBurst)
  return { ok: true, normalizedPhone }
}
