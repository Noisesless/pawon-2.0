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
