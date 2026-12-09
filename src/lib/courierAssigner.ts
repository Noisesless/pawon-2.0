import { normalizePhoneTo62 } from '@/lib/actionToken'
import { getWibParts, wibDateHourToIso } from '@/lib/courierFinanceEngine'
import {
  GeoPoint,
  computeVendorOriginPoint,
  estimateVillageRoadKm,
  resolveLocationPoint,
} from '@/lib/shippingCalculator'

export const DEFAULT_COURIER_ZONE_RADIUS_KM = 1.5

export interface AssignedCourier {
  _id: string
  name: string
  phone: string
  lastAssignedAt?: string | null
  distanceKm?: number | null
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

export const TODAY_COMPLETED_ORDERS_FOR_FAIRNESS_QUERY = `*[_type == "order" && !(_id in path("drafts.**")) && orderCategory != "service" && status == "completed" && defined(courier._ref) && coalesce(completedAt, _updatedAt, _createdAt) >= $startOfDayIso]{ "courierId": courier._ref, status, completedAt, _updatedAt, _createdAt }`

export interface RoundRobinPickOptions {
  vendorPoints?: Array<
    | GeoPoint
    | {
        latitude?: number | null
        longitude?: number | null
        dusun?: string | null
        address?: string | null
      }
    | null
    | undefined
  >
  zoneRadiusKm?: number
  nowMs?: number
}

/**
 * Memilih kurir aktif secara adil berbasis antrean bergiliran & kedekatan penjual:
 * - Hanya kurir dengan `isActive === true`, `status === 'active'`, tidak terblokir kas, dan punya WA.
 * - Mengecualikan kurir yang sudah menolak/timeout (`excludedIds`) DAN kurir yang masih
 *   memegang order aktif (`accepted`/`shipped`/`delivering` atau penugasan definitif `processing`)
 *   saat pemilihan otomatis tanpa `preferredCourierId`.
 * - Jika `vendorPoints` tersedia:
 *   - Lapis 1 (Zona Dekat <= 1,5 km): diurutkan `todayCompletedCount` paling sedikit -> `lastAssignedAt` terlama.
 *   - Lapis 2 (Luar Radius > 1,5 km): diurutkan jarak terdekat -> `todayCompletedCount` -> `lastAssignedAt` terlama.
 *   - Lapis 3 (Kurir tanpa lokasi): diurutkan `todayCompletedCount` -> `lastAssignedAt` terlama.
 * - Jika tidak ada titik lokasi penjual/kurir valid, otomatis fallback aman ke Round-Robin `lastAssignedAt` terlama.
 */
export async function pickNextRoundRobinCourier(
  client: any,
  excludedIds: string[] = [],
  preferredCourierId?: string,
  options?: RoundRobinPickOptions
): Promise<{
  courier: AssignedCourier | null
  totalActiveCount: number
  remainingCount: number
  busyCount: number
}> {
  const cleanExcluded = new Set(excludedIds.map((id) => cleanDocId(id)))
  const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now()
  const zoneRadiusKm =
    typeof options?.zoneRadiusKm === 'number' && options.zoneRadiusKm > 0
      ? options.zoneRadiusKm
      : DEFAULT_COURIER_ZONE_RADIUS_KM
  const wibDateKey = getWibParts(nowMs).dateKey
  const startOfDayIso = wibDateHourToIso(wibDateKey, 0)
  const startOfDayMs = new Date(startOfDayIso).getTime()

  const vendorOrigin = options?.vendorPoints
    ? computeVendorOriginPoint(options.vendorPoints)
    : null

  const [rawCouriers, rawActiveOrders, rawTodayCompleted]: [any[], any[], any[]] =
    await Promise.all([
      client
        .fetch(
          `*[_type == "courier" && !(_id in path("drafts.**"))]{ _id, name, phone, address, dusun, latitude, longitude, isActive, status, isSettlementBlocked, lastAssignedAt, _createdAt }`,
          {},
          { cache: 'no-store' }
        )
        .then((res: any) => (Array.isArray(res) ? res : [])),
      client
        .fetch(LOCKING_COURIER_ORDERS_QUERY, {}, { cache: 'no-store' })
        .catch(() => [])
        .then((res: any) => (Array.isArray(res) ? res : [])),
      vendorOrigin
        ? client
            .fetch(
              TODAY_COMPLETED_ORDERS_FOR_FAIRNESS_QUERY,
              { startOfDayIso },
              { cache: 'no-store' }
            )
            .catch(() => [])
            .then((res: any) => (Array.isArray(res) ? res : []))
        : Promise.resolve([]),
    ])

  const busyMap = getCourierBusyOrderMap(rawActiveOrders)

  const todayCountByCourier = new Map<string, number>()
  for (const ord of rawTodayCompleted) {
    if (!ord) continue
    if (ord.status && ord.status !== 'completed') continue
    const cid = cleanDocId(ord.courierId || ord.courier?._ref || ord.courier?._id)
    if (!cid) continue
    const tsMs = new Date(
      ord.completedAt || ord._updatedAt || ord._createdAt || 0
    ).getTime()
    if (Number.isNaN(tsMs) || tsMs < startOfDayMs) continue
    todayCountByCourier.set(cid, (todayCountByCourier.get(cid) || 0) + 1)
  }

  const distanceByCourier = new Map<string, number | null>()
  if (vendorOrigin) {
    for (const c of rawCouriers) {
      if (!c?._id) continue
      const cid = cleanDocId(c._id)
      const pt = resolveLocationPoint(c)
      distanceByCourier.set(cid, pt ? estimateVillageRoadKm(vendorOrigin, pt) : null)
    }
  }

  const compareLastAssigned = (a: any, b: any) => {
    const ta = a.lastAssignedAt ? new Date(a.lastAssignedAt).getTime() : 0
    const tb = b.lastAssignedAt ? new Date(b.lastAssignedAt).getTime() : 0
    if (ta !== tb) return ta - tb
    const ca = a._createdAt ? new Date(a._createdAt).getTime() : 0
    const cb = b._createdAt ? new Date(b._createdAt).getTime() : 0
    return ca - cb
  }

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
      if (!vendorOrigin) return compareLastAssigned(a, b)

      const idA = cleanDocId(a._id)
      const idB = cleanDocId(b._id)
      const distA = distanceByCourier.get(idA) ?? null
      const distB = distanceByCourier.get(idB) ?? null

      const tierA = distA === null ? 2 : distA <= zoneRadiusKm ? 0 : 1
      const tierB = distB === null ? 2 : distB <= zoneRadiusKm ? 0 : 1
      if (tierA !== tierB) return tierA - tierB

      // Lapis 2 (luar radius): prioritaskan terdekat dulu
      if (tierA === 1 && distA !== null && distB !== null && distA !== distB) {
        return distA - distB
      }

      // Di dalam Lapis 1 (zona dekat) dan sebagai tie-breaker: pemerataan jumlah order hari ini
      const countA = todayCountByCourier.get(idA) || 0
      const countB = todayCountByCourier.get(idB) || 0
      if (countA !== countB) return countA - countB

      return compareLastAssigned(a, b)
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

  const nowIso = new Date(nowMs).toISOString()
  if (typeof client.patch === 'function') {
    await client
      .patch(cleanDocId(chosen._id))
      .set({ lastAssignedAt: nowIso })
      .commit()
      .catch(() => {})
  }

  const chosenDist = distanceByCourier.get(cleanDocId(chosen._id))
  return {
    courier: {
      _id: cleanDocId(chosen._id),
      name: chosen.name || 'Kurir PAWON',
      phone: chosen.phone,
      lastAssignedAt: nowIso,
      distanceKm: typeof chosenDist === 'number' ? Math.round(chosenDist * 100) / 100 : null,
    },
    totalActiveCount: activePool.length,
    remainingCount: idlePool.length,
    busyCount,
  }
}
