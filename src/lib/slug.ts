/**
 * Generates URL-safe slugs without forward slashes or unsafe path characters.
 */
export function sanitizeSlug(input: string, withRandomSuffix = false): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 180)
  const cleanBase = base || 'item'
  if (!withRandomSuffix) return cleanBase
  const suffix = Math.random().toString(36).slice(2, 7)
  return `${cleanBase}-${suffix}`
}

/**
 * Joins catch-all route slug segments cleanly while decoding URL-encoded parts.
 */
export function normalizeSlugSegments(segments?: string[] | string): string {
  if (typeof segments === 'string') return segments
  if (!Array.isArray(segments) || segments.length === 0) return ''
  return segments
    .map((seg) => {
      try {
        return decodeURIComponent(seg)
      } catch {
        return seg
      }
    })
    .join('/')
}
