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
    .filter((p) => p?.vendor?.isOpen !== false && (p.stock ?? 0) > 0)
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
      (p.stock ?? 0) > 0 &&
      p.isBestSeller === true &&
      !pickedIds.has(String(p._id).replace(/^drafts\./, ''))
  )

  return [...ordered, ...fallbackBest].slice(0, limit)
}

/**
 * Mengambil produk terkait di halaman detail produk:
 * prioritaskan produk berkategori sama yang paling laris, lalu lengkapi dengan
 * produk terlaris lain dari toko yang sedang buka hingga `limit`.
 */
export function computeRelatedBestSellers(
  currentProduct: Product,
  allProducts: Product[],
  orders: OrderFrequencyRow[],
  limit: number = 8
): Product[] {
  const currentId = String(currentProduct._id).replace(/^drafts\./, '')
  const currentCatKeys = new Set(
    (currentProduct.categories || [])
      .flatMap((c) => [c?._id, c?.slug])
      .filter((v): v is string => Boolean(v))
      .map((v) => String(v).toLowerCase())
  )

  const candidates = (allProducts || []).filter(
    (p) =>
      p &&
      String(p._id).replace(/^drafts\./, '') !== currentId &&
      p.vendor?.isOpen !== false &&
      (p.stock ?? 0) > 0
  )

  const ranked = computeDynamicBestSellers(candidates, orders, candidates.length)
  const rankedIds = new Set(ranked.map((p) => String(p._id).replace(/^drafts\./, '')))
  const orderedPool = [
    ...ranked,
    ...candidates.filter((p) => !rankedIds.has(String(p._id).replace(/^drafts\./, ''))),
  ]

  const sameCategory: Product[] = []
  const others: Product[] = []

  for (const p of orderedPool) {
    const sharesCat =
      currentCatKeys.size > 0 &&
      (p.categories || []).some((c) => {
        const idMatch = c?._id && currentCatKeys.has(String(c._id).toLowerCase())
        const slugMatch = c?.slug && currentCatKeys.has(String(c.slug).toLowerCase())
        return Boolean(idMatch || slugMatch)
      })

    if (sharesCat) sameCategory.push(p)
    else others.push(p)
  }

  return [...sameCategory, ...others].slice(0, limit)
}
