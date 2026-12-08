import { Product } from '@/types'

export interface OrderFrequencyRow {
  items?: Array<{ quantity?: number; productId?: string | null } | null> | null
}

/**
 * Mengurutkan produk aktif (dari toko yang sedang buka) berdasarkan frekuensi order
 * non-batal terbanyak. Bila belum mencapai `limit`, sisanya diisi produk berlabel
 * `isBestSeller` tanpa duplikasi.
 */
export function computeDynamicBestSellers(
  openProducts: Product[],
  orders: OrderFrequencyRow[],
  limit: number = 8
): Product[] {
  const stats = new Map<string, { orderCount: number; totalQty: number }>()

  for (const ord of orders || []) {
    const seenInOrder = new Set<string>()
    for (const it of ord.items || []) {
      const rawId = it?.productId
      if (!rawId) continue
      const cleanId = String(rawId).replace(/^drafts\./, '')
      const qty = Math.max(1, Number(it?.quantity) || 1)
      const cur = stats.get(cleanId) || { orderCount: 0, totalQty: 0 }
      cur.totalQty += qty
      if (!seenInOrder.has(cleanId)) {
        cur.orderCount += 1
        seenInOrder.add(cleanId)
      }
      stats.set(cleanId, cur)
    }
  }

  const ordered = (openProducts || [])
    .filter((p) => p?.vendor?.isOpen !== false)
    .map((p) => {
      const cleanId = String(p._id).replace(/^drafts\./, '')
      const st = stats.get(cleanId)
      return {
        product: p,
        orderCount: st?.orderCount || 0,
        totalQty: st?.totalQty || 0,
      }
    })
    .filter((row) => row.orderCount > 0)
    .sort((a, b) => {
      if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount
      return b.totalQty - a.totalQty
    })
    .map((row) => row.product)

  if (ordered.length >= limit) {
    return ordered.slice(0, limit)
  }

  const pickedIds = new Set(ordered.map((p) => String(p._id).replace(/^drafts\./, '')))
  const fallbackBest = (openProducts || []).filter(
    (p) =>
      p?.vendor?.isOpen !== false &&
      p.isBestSeller === true &&
      !pickedIds.has(String(p._id).replace(/^drafts\./, ''))
  )

  return [...ordered, ...fallbackBest].slice(0, limit)
}
