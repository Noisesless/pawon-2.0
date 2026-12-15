const RELOAD_GUARD_KEY = 'pawon_chunk_reload_at'
const RELOAD_COOLDOWN_MS = 15000

const CHUNK_ERROR_RE =
  /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|Importing a module script failed|Failed to find Server Action/i

/**
 * Mendeteksi error akibat ketidakcocokan hash JS/Server Action setelah
 * server dibangun ulang sementara PWA/tab masih memakai versi lama.
 */
export function isChunkLoadError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const rec = err as { name?: unknown; message?: unknown; digest?: unknown }
  const name = typeof rec.name === 'string' ? rec.name : ''
  const message = typeof rec.message === 'string' ? rec.message : ''
  return (
    name === 'ChunkLoadError' ||
    CHUNK_ERROR_RE.test(name) ||
    CHUNK_ERROR_RE.test(message)
  )
}

/**
 * Memicu 1x muat ulang penuh bila terdeteksi chunk mismatch dan cooldown
 * belum aktif (mencegah loop reload jika koneksi benar-benar mati).
 */
export function tryAutoRecoverChunkError(
  err: unknown,
  nowMs = Date.now(),
  onReload: () => void = () => window.location.reload()
): boolean {
  if (!isChunkLoadError(err) || typeof window === 'undefined') return false
  try {
    const lastAt = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) || '0')
    if (Number.isFinite(lastAt) && lastAt > 0 && nowMs - lastAt < RELOAD_COOLDOWN_MS) {
      return false
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(nowMs))
  } catch {
    // Tetap izinkan reload sekali bila sessionStorage terkunci
  }
  onReload()
  return true
}
