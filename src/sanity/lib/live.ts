import { cdnClient } from './client'

/**
 * Mengambil data publik Sanity via CDN dengan revalidate 60 detik agar hemat kuota API.
 */
export async function sanityFetch<T = any>({
  query,
  params = {},
}: {
  query: string
  params?: Record<string, any>
}): Promise<{ data: T }> {
  const data = await cdnClient.fetch<T>(query, params, { next: { revalidate: 60 } })
  return { data }
}

/**
 * Komponen placeholder kompatibilitas (data selalu segar per permintaan).
 */
export function SanityLive() {
  return null
}
