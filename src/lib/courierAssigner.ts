import { normalizePhoneTo62 } from '@/lib/actionToken'

export interface AssignedCourier {
  _id: string
  name: string
  phone: string
  lastAssignedAt?: string | null
}

/**
 * Kurir hanya dianggap resmi bertugas setelah mengklik Terima Order (courierOfferedAt sudah null).
 * Selama penawaran masih menunggu / dapat di-skip atau ditolak, nama & WA kurir tidak ditampilkan ke Pembeli/Penjual.
 */
/**
 * Kurir dianggap sudah ditugaskan (baik masih giliran ditawarkan maupun sudah konfirmasi)
 * selama field courier terisi dan pesanan belum dibatalkan.
 */
export function hasAssignedCourier(order: {
  status?: string
  courier?: any
}): boolean {
  if (!order?.courier) return false
  return order.status !== 'cancelled'
}

export function isCourierConfirmedForOrder(order: {
  status?: string
  courier?: any
  courierOfferedAt?: string | null
}): boolean {
  if (!order?.courier) return false
  if (order.courierOfferedAt) return false
  return ['accepted', 'shipped', 'delivering', 'delivered', 'completed'].includes(
    order.status || ''
  )
}

export const LOCKING_COURIER_ORDERS_QUERY = `*[_type == "order" && !(_id in path("drafts.**")) && orderCategory != "service" && defined(courier._ref) && (status in ["accepted", "shipped", "delivering"] || (status == "processing" && !defined(courierOfferedAt)))]{ _id, orderNumber, status, orderCategory, courierOfferedAt, "courierId": courier._ref }`

function cleanDocId(id?: string | null): string {
  return String(id || '').replace(/^drafts\./, '')
}

function resolveOrderCourierId(order: {
  courier?: any
  courierId?: string | null
}): string {
  if (order.courierId) return cleanDocId(order.courierId)
  if (typeof order.courier === 'string') return cleanDocId(order.courier)
  return cleanDocId(order.courier?._id || order.courier?._ref)
}

/**
 * Menentukan apakah pesanan ini sedang mengunci kurir (kurir sudah menyanggupi atau
 * ditunjuk definitif dan barang belum diserahkan ke pembeli).
 * Begitu status menjadi `delivered`, `completed`, `cancelled`, atau `problem`, kurir langsung bebas.
 */
export function isOrderLockingCourier(order: {
  _id?: string
  orderCategory?: string | null
  status?: string | null
  courier?: any
  courierId?: string | null
  courierOfferedAt?: string | null
}): boolean {
  if (!order) return false
  if (order._id && String(order._id).startsWith('drafts.')) return false
  if (order.orderCategory === 'service') return false
  if (!resolveOrderCourierId(order)) return false
  const status = order.status || ''
  if (status === 'accepted' || status === 'shipped' || status === 'delivering') {
    return true
  }
  if (status === 'processing' && !order.courierOfferedAt) {
    return true
  }
  return false
}

/**
 * Mengembalikan pesanan aktif yang masih mengunci kurir tertentu (jika ada).
 */
export function findCourierBlockingOrder<
  T extends {
    _id?: string
    orderNumber?: string
    status?: string | null
    orderCategory?: string | null
    courier?: any
    courierId?: string | null
    courierOfferedAt?: string | null
  },
>(orders: T[], courierId: string, excludeOrderId?: string): T | null {
  const targetCourier = cleanDocId(courierId)
  if (!targetCourier) return null
  const excludeClean = excludeOrderId ? cleanDocId(excludeOrderId) : ''
  for (const ord of orders || []) {
    const cleanOrdId = cleanDocId(ord._id)
    if (excludeClean && cleanOrdId === excludeClean) continue
    if (!isOrderLockingCourier(ord)) continue
    if (resolveOrderCourierId(ord) === targetCourier) return ord
  }
  return null
}

/**
 * Memetakan ID kurir -> pesanan aktif pertama yang sedang menguncinya (untuk indikator Admin).
 */
export function getCourierBusyOrderMap<
  T extends {
    _id?: string
    orderNumber?: string
    status?: string | null
    orderCategory?: string | null
    courier?: any
    courierId?: string | null
    courierOfferedAt?: string | null
  },
>(orders: T[]): Map<string, T> {
  const map = new Map<string, T>()
  for (const ord of orders || []) {
    if (!isOrderLockingCourier(ord)) continue
    const cid = resolveOrderCourierId(ord)
    if (cid && !map.has(cid)) {
      map.set(cid, ord)
    }
  }
  return map
}

/**
 * Memilih kurir aktif secara adil berbasis antrean bergiliran (Round-Robin):
 * - Hanya kurir dengan `isActive === true`, `status === 'active'`, tidak terblokir kas, dan punya WA.
 * - Mengecualikan kurir yang sudah menolak/timeout (`excludedIds`) DAN kurir yang masih
 *   memegang order aktif (`accepted`/`shipped`/`delivering` atau penugasan definitif `processing`)
 *   saat pemilihan otomatis tanpa `preferredCourierId`.
 * - Jika `preferredCourierId` diberikan (pilihan sadar Admin), kurir tersebut tetap dapat dipilih.
 * - Mengurutkan dari `lastAssignedAt` terlama/kosong ke terbaru, lalu memperbarui `lastAssignedAt`.
 */
export async function pickNextRoundRobinCourier(
  client: any,
  excludedIds: string[] = [],
  preferredCourierId?: string
): Promise<{
  courier: AssignedCourier | null
  totalActiveCount: number
  remainingCount: number
  busyCount: number
}> {
  const cleanExcluded = new Set(excludedIds.map((id) => cleanDocId(id)))

  const [rawCouriers, rawActiveOrders]: [any[], any[]] = await Promise.all([
    client
      .fetch(
        `*[_type == "courier" && !(_id in path("drafts.**"))]{ _id, name, phone, isActive, status, isSettlementBlocked, lastAssignedAt, _createdAt }`,
        {},
        { cache: 'no-store' }
      )
      .then((res: any) => (Array.isArray(res) ? res : [])),
    client
      .fetch(LOCKING_COURIER_ORDERS_QUERY, {}, { cache: 'no-store' })
      .catch(() => [])
      .then((res: any) => (Array.isArray(res) ? res : [])),
  ])

  const busyMap = getCourierBusyOrderMap(rawActiveOrders)

  const activePool = rawCouriers
    .filter(
      (c) =>
        c &&
        c.isActive === true &&
        c.status !== 'inactive' &&
        c.isSettlementBlocked !== true &&
        Boolean(normalizePhoneTo62(c.phone || ''))
    )
    .sort((a, b) => {
      const ta = a.lastAssignedAt ? new Date(a.lastAssignedAt).getTime() : 0
      const tb = b.lastAssignedAt ? new Date(b.lastAssignedAt).getTime() : 0
      if (ta !== tb) return ta - tb
      const ca = a._createdAt ? new Date(a._createdAt).getTime() : 0
      const cb = b._createdAt ? new Date(b._createdAt).getTime() : 0
      return ca - cb
    })

  const availablePool = activePool.filter(
    (c) => !cleanExcluded.has(cleanDocId(c._id))
  )
  const idlePool = availablePool.filter((c) => !busyMap.has(cleanDocId(c._id)))
  const busyCount = activePool.filter((c) => busyMap.has(cleanDocId(c._id))).length

  let chosen: any = null
  if (preferredCourierId) {
    const cleanPref = cleanDocId(preferredCourierId)
    chosen =
      availablePool.find((c) => cleanDocId(c._id) === cleanPref) || null
  }

  if (!chosen && idlePool.length > 0) {
    chosen = idlePool[0]
  }

  if (!chosen) {
    return {
      courier: null,
      totalActiveCount: activePool.length,
      remainingCount: 0,
      busyCount,
    }
  }

  const nowIso = new Date().toISOString()
  if (typeof client.patch === 'function') {
    await client
      .patch(cleanDocId(chosen._id))
      .set({ lastAssignedAt: nowIso })
      .commit()
      .catch(() => {})
  }

  return {
    courier: {
      _id: cleanDocId(chosen._id),
      name: chosen.name || 'Kurir PAWON',
      phone: chosen.phone,
      lastAssignedAt: nowIso,
    },
    totalActiveCount: activePool.length,
    remainingCount: idlePool.length,
    busyCount,
  }
}
