/**
 * Helper gambar self-host: path /uploads disajikan langsung oleh server.
 * API chainable (.width().height().url()) agar kompatibel dengan pemakaian
 * urlFor Sanity yang sudah ada di komponen.
 */
export function urlFor(source: string | null | undefined) {
  const url = typeof source === 'string' ? source : ''
  return {
    width(_w?: number) {
      return this
    },
    height(_h?: number) {
      return this
    },
    url() {
      return url
    },
  }
}