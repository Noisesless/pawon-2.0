export const MAX_ITEM_NOTE_LENGTH = 100

/**
 * Membersihkan catatan pembeli per item: menormalkan baris baru/spasi ganda
 * menjadi satu baris aman dan membatasi panjang maksimum.
 */
export function sanitizeItemNote(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined
  const normalized = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
  if (!normalized) return undefined
  return normalized.slice(0, MAX_ITEM_NOTE_LENGTH).trim() || undefined
}

/**
 * Memformat baris catatan untuk pesan WhatsApp agar langsung terbaca di bawah item.
 */
export function formatWaItemNoteSuffix(note?: string | null, indent = '  '): string {
  const clean = sanitizeItemNote(note)
  return clean ? `\n${indent}Catatan: ${clean}` : ''
}
