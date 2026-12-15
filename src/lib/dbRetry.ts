const TRANSIENT_DB_CODES = new Set([
  'ECONNRESET',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'EPIPE',
  'ETIMEDOUT',
])

export function isTransientDbError(err: unknown): boolean {
  let cur: unknown = err
  for (let depth = 0; depth < 4 && cur && typeof cur === 'object'; depth++) {
    const rec = cur as { code?: unknown; cause?: unknown }
    if (typeof rec.code === 'string' && TRANSIENT_DB_CODES.has(rec.code)) {
      return true
    }
    cur = rec.cause
  }
  return false
}

export async function withDbRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  let attempt = 0
  while (true) {
    try {
      return await fn()
    } catch (err) {
      if (attempt >= maxRetries || !isTransientDbError(err)) {
        throw err
      }
      attempt++
    }
  }
}
