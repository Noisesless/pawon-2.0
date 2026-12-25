/**
 * Write-path SQL (Drizzle) — Fase 2 (ADR-008).
 * Pengganti writeClient Sanity untuk operasi transaksional: order, customer,
 * review, registrasi vendor/kurir, dan round-robin kurir.
 *
 * Aturan:
 * - Semua mutasi multi-tulis dibungkus `db.transaction` (ACID).
 * - `_id` Sanity lama dipetakan ke `String(row.id)` agar kompatibel dengan
 *   kode yang sudah migrated (Fase 1).
 * - Guard konkurensi (pengganti `_rev` CAS): `patchOrder(..., expectedStatus)`
 *   memakai `WHERE status = ?` dan melaporkan konflik bila 0 baris terpengaruh.
 */
import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  orders,
  orderItems,
  customers,
  couriers,
  vendors,
  products,
  services,
  reviews,
  courierSettlements,
  appSettings,
} from '@/db/schema'
import { getAppSettings } from '@/db/queries'
import { getWibParts, wibDateHourToIso } from '@/lib/courierFinanceEngine'
import {
  GeoPoint,
  computeVendorOriginPoint,
  estimateVillageRoadKm,
  resolveDusunName,
  resolveLocationPoint,
} from '@/lib/shippingCalculator'
import { normalizePhoneTo62 } from '@/lib/actionToken'
import { computePartialCancel } from '@/lib/partialCancel'

export interface CancelVendorItemsResult {
  ok: boolean
  error?: string
  allCancelled?: boolean
  cancelledCount?: number
  refundAmount?: number
  /** Refund kumulatif sejak order dibuat (menjumlahkan pembatalan sebelumnya). */
  totalRefundAmount?: number
  shippingRefund?: number
  newProductSubtotal?: number
  newShippingFee?: number
  newTotalAmount?: number
  orderNumber?: string
  customerName?: string | null
  customerPhone?: string | null
  courierId?: number | null
  courierPhone?: string | null
  paymentMethod?: string
  paymentStatus?: string
  wasPaidQris?: boolean
  status?: string
  previousStatus?: string
  promotedToShipped?: boolean
  cancelledBy?: string
  reason?: string
  remainingDusuns?: string[]
}

const n = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v)
const b = (v: unknown): boolean => !!v
const cleanId = (id?: string | number | null): string =>
  String(id ?? '').replace(/^drafts\./, '')
const iso = (d?: Date | string | null): string | null => {
  if (!d) return null
  const x = d instanceof Date ? d : new Date(d)
  return Number.isNaN(x.getTime()) ? null : x.toISOString()
}
const dt = (v?: string | null): Date | null => (v ? new Date(v) : null)

// ---------------------------------------------------------------------------
// Settings (dipakai action layer)
// ---------------------------------------------------------------------------
export { getAppSettings }

// ---------------------------------------------------------------------------
// Product meta untuk checkout (status toko + stok + titik vendor)
// ---------------------------------------------------------------------------
export interface ProductOrderMeta {
  id: number
  name: string
  stock: number
  price?: number | null
  vendor: {
    id: number
    name: string
    phone: string
    address?: string | null
    dusun?: string | null
    isOpen: boolean
    closingMessage?: string | null
    latitude: number | null
    longitude: number | null
  }
}

export async function fetchProductOrderMeta(
  productIds: Array<string | number>
): Promise<ProductOrderMeta[]> {
  const ids = productIds.map((p) => Number(p)).filter((p) => Number.isFinite(p))
  if (ids.length === 0) return []
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      stock: products.stock,
      price: products.price,
      vendorId: vendors.id,
      vendorName: vendors.name,
      vendorPhone: vendors.phone,
      vendorAddress: vendors.address,
      vendorDusun: vendors.dusun,
      vendorIsOpen: vendors.isOpen,
      vendorClosingMessage: vendors.closingMessage,
      vendorLatitude: vendors.latitude,
      vendorLongitude: vendors.longitude,
    })
    .from(products)
    .innerJoin(vendors, eq(vendors.id, products.vendorId))
    .where(inArray(products.id, ids))
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    stock: r.stock,
    price: n(r.price),
    vendor: {
      id: r.vendorId,
      name: r.vendorName,
      phone: r.vendorPhone,
      address: r.vendorAddress,
      dusun: r.vendorDusun,
      isOpen: b(r.vendorIsOpen),
      closingMessage: r.vendorClosingMessage,
      latitude: n(r.vendorLatitude),
      longitude: n(r.vendorLongitude),
    },
  }))
}

export async function fetchVendorPointsForProducts(
  productIds: Array<string | number>
): Promise<GeoPoint[]> {
  const ids = productIds.map((p) => Number(p)).filter((p) => Number.isFinite(p))
  if (ids.length === 0) return []
  const rows = await db
    .selectDistinct({
      lat: vendors.latitude,
      lng: vendors.longitude,
    })
    .from(products)
    .innerJoin(vendors, eq(vendors.id, products.vendorId))
    .where(inArray(products.id, ids))
  return rows
    .map((r) => ({ lat: n(r.lat), lng: n(r.lng) }))
    .filter((p): p is GeoPoint => typeof p.lat === 'number' && typeof p.lng === 'number')
}

// ---------------------------------------------------------------------------
// Pembuatan order (transaksi: order + order_items)
// ---------------------------------------------------------------------------
export interface CreateOrderItemInput {
  productId: number | null
  quantity: number
  price: number
  sellerPrice?: number | null
  note?: string
  productName?: string
  vendorName?: string
  vendorId?: number | null
}

export interface CreateOrderInput {
  orderNumber: string
  orderCategory: 'product' | 'service'
  customerName: string
  customerPhone: string
  deliveryAddress: string
  totalAmount: number
  shippingFee: number
  productSubtotal: number
  courierCommissionAmount: number
  kalurahanFeeAmount: number
  exceededFloatCash: boolean
  paymentMethod: string
  status: string
  customerId?: string | number | null
  serviceId?: string | number | null
  serviceDate?: Date | null
  courierId?: string | number | null
  courierOfferedAt?: Date | null
  processingAt?: Date | null
  estimatedPrepMinutes?: number | null
  estimatedDeliveryMinutes?: number | null
  shippingDistanceKm?: number | null
  isDistanceBasedShipping?: boolean
  destinationLat?: number | null
  destinationLng?: number | null
  destinationDusun?: string | null
  items: CreateOrderItemInput[]
}

export async function createProductOrderTx(
  input: CreateOrderInput
): Promise<{ orderId: string; orderNumber: string }> {
  const result = await db.transaction(async (tx) => {
    const customerIdNum =
      input.customerId != null && input.customerId !== ''
        ? Number(input.customerId)
        : null
    const courierIdNum =
      input.courierId != null && input.courierId !== ''
        ? Number(input.courierId)
        : null
    const serviceIdNum =
      input.serviceId != null && input.serviceId !== ''
        ? Number(input.serviceId)
        : null
    const insRes: any = await tx.insert(orders).values({
      orderNumber: input.orderNumber,
      orderCategory: input.orderCategory,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      deliveryAddress: input.deliveryAddress,
      totalAmount: String(input.totalAmount),
      shippingFee: String(input.shippingFee),
      productSubtotal: String(input.productSubtotal),
      courierCommissionAmount: String(input.courierCommissionAmount),
      kalurahanFeeAmount: String(input.kalurahanFeeAmount),
      exceededFloatCash: input.exceededFloatCash,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'unpaid',
      status: input.status,
      customerId: customerIdNum != null && Number.isFinite(customerIdNum) ? customerIdNum : undefined,
      serviceId: serviceIdNum != null && Number.isFinite(serviceIdNum) ? serviceIdNum : undefined,
      serviceDate: input.serviceDate ?? undefined,
      courierId: courierIdNum != null && Number.isFinite(courierIdNum) ? courierIdNum : undefined,
      courierOfferedAt: input.courierOfferedAt ?? undefined,
      processingAt: input.processingAt ?? undefined,
      estimatedPrepMinutes: input.estimatedPrepMinutes ?? undefined,
      estimatedDeliveryMinutes: input.estimatedDeliveryMinutes ?? undefined,
      shippingDistanceKm:
        input.shippingDistanceKm !== null && input.shippingDistanceKm !== undefined
          ? String(input.shippingDistanceKm)
          : undefined,
      isDistanceBasedShipping: !!input.isDistanceBasedShipping,
      destinationLat:
        input.destinationLat !== null && input.destinationLat !== undefined
          ? String(input.destinationLat)
          : undefined,
      destinationLng:
        input.destinationLng !== null && input.destinationLng !== undefined
          ? String(input.destinationLng)
          : undefined,
      destinationDusun: input.destinationDusun ?? undefined,
      rejectedCourierIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    const orderId = Number(insRes?.insertId ?? insRes?.[0]?.insertId)
    if (!Number.isFinite(orderId)) {
      throw new Error('Gagal membuat order: insertId tidak valid')
    }

    if (input.items.length > 0) {
      await tx.insert(orderItems).values(
        input.items.map((it) => ({
          orderId,
          productId: it.productId,
          quantity: it.quantity,
          price: String(it.price),
          sellerPrice: it.sellerPrice != null ? String(it.sellerPrice) : null,
          note: it.note || null,
          productNameSnapshot: it.productName || null,
          vendorNameSnapshot: it.vendorName || null,
          vendorId: it.vendorId ?? null,
        }))
      )
    }
    return orderId
  })
  return { orderId: String(result), orderNumber: input.orderNumber }
}

// ---------------------------------------------------------------------------
// Patch order dengan guard status (pengganti _rev CAS)
// ---------------------------------------------------------------------------
const PATCHABLE_COLUMNS: Record<string, string> = {
  status: 'status',
  paymentStatus: 'payment_status',
  courierId: 'courier_id',
  courierOfferedAt: 'courier_offered_at',
  rejectedCourierIds: 'rejected_courier_ids',
  processingAt: 'processing_at',
  acceptedAt: 'accepted_at',
  deliveringAt: 'delivering_at',
  deliveredAt: 'delivered_at',
  completedAt: 'completed_at',
  cancellationReason: 'cancellation_reason',
  refundRequestedAt: 'refund_requested_at',
  refundNote: 'refund_note',
  refundedAt: 'refunded_at',
  refundAmount: 'refund_amount',
  productSubtotal: 'product_subtotal',
  courierCommissionAmount: 'courier_commission_amount',
  kalurahanFeeAmount: 'kalurahan_fee_amount',
  exceededFloatCash: 'exceeded_float_cash',
  estimatedPrepMinutes: 'estimated_prep_minutes',
  estimatedDeliveryMinutes: 'estimated_delivery_minutes',
  shippingDistanceKm: 'shipping_distance_km',
  isDistanceBasedShipping: 'is_distance_based_shipping',
  destinationLat: 'destination_lat',
  destinationLng: 'destination_lng',
  destinationDusun: 'destination_dusun',
  courierNotes: 'courier_notes',
  autoResolutionReason: 'auto_resolution_reason',
  settlementId: 'settlement_id',
  hasSubmittedReview: 'has_submitted_review',
}

function toDbValue(key: string, value: unknown): unknown {
  if (value === undefined) return null
  if (key === 'rejectedCourierIds') return JSON.stringify(Array.isArray(value) ? value : [])
  if (key === 'exceededFloatCash' || key === 'isDistanceBasedShipping') return !!value
  if (
    ['productSubtotal', 'courierCommissionAmount', 'kalurahanFeeAmount', 'shippingDistanceKm', 'destinationLat', 'destinationLng', 'refundAmount'].includes(key)
  ) {
    return value === null ? null : String(value)
  }
  if (
    ['courierOfferedAt', 'processingAt', 'acceptedAt', 'deliveringAt', 'deliveredAt', 'completedAt', 'refundRequestedAt', 'refundedAt'].includes(key)
  ) {
    return value === null ? null : dt(String(value)) ?? new Date(String(value))
  }
  return value
}

export async function patchOrder(
  orderId: string | number,
  updates: Record<string, unknown>,
  expectedStatus?: string | null
): Promise<{ ok: boolean; conflict?: boolean }> {
  const id = Number(cleanId(String(orderId)))
  if (!Number.isFinite(id)) return { ok: false }

  const fragments = []
  for (const [key, value] of Object.entries(updates)) {
    const col = PATCHABLE_COLUMNS[key]
    if (!col) continue
    fragments.push(sql`${sql.raw(col)} = ${toDbValue(key, value) as any}`)
  }
  if (fragments.length === 0) return { ok: false }

  const setSql = sql.join(fragments, sql`, `)
  const guard = expectedStatus ? sql`AND status = ${expectedStatus}` : sql``
  const result: any = await db.execute(
    sql`UPDATE orders SET ${setSql}, updated_at = ${new Date()} WHERE id = ${id} ${guard}`
  )
  const affected = result?.affectedRows ?? result?.[0]?.affectedRows ?? 0
  if (affected === 0) {
    return expectedStatus ? { ok: false, conflict: true } : { ok: false }
  }
  return { ok: true }
}

/**
 * Tandai item milik satu vendor siap diambil kurir. Hanya penanda per toko —
 * status order tidak diubah supaya toko lain pada order yang sama tidak ikut
 * terkunci dan kurir tetap tahu barang mana yang sudah siap.
 */
export async function markVendorItemsReadyTx(
  orderNumber: string,
  vendorId: string | number
): Promise<{ ok: boolean; error?: string; markedCount?: number; alreadyReady?: boolean }> {
  const targetId = cleanId(String(vendorId ?? ''))
  if (!targetId) return { ok: false, error: 'Vendor tidak valid.' }

  const [order] = await db
    .select({ id: orders.id, status: orders.status })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  if (!order) return { ok: false, error: 'Pesanan tidak ditemukan.' }
  if (['completed', 'cancelled'].includes(order.status)) {
    return { ok: false, error: 'Pesanan sudah selesai atau dibatalkan.' }
  }

  const candidateRows = await db
    .select({
      id: orderItems.id,
      itemVendorId: orderItems.vendorId,
      prodVendorId: products.vendorId,
      vendorReadyAt: orderItems.vendorReadyAt,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .where(
      and(
        eq(orderItems.orderId, order.id),
        isNull(orderItems.cancelledAt),
        isNull(orderItems.pickedUpAt)
      )
    )
  const targetItems = candidateRows.filter(
    (r) => String(r.itemVendorId ?? r.prodVendorId ?? '') === targetId
  )
  if (targetItems.length === 0) {
    return { ok: true, markedCount: 0, alreadyReady: false }
  }
  const unreadyIds = targetItems.filter((r) => r.vendorReadyAt == null).map((r) => r.id)
  if (unreadyIds.length === 0) {
    return { ok: true, markedCount: 0, alreadyReady: true }
  }

  const res = await db
    .update(orderItems)
    .set({ vendorReadyAt: new Date() })
    .where(
      and(
        inArray(orderItems.id, unreadyIds),
        isNull(orderItems.cancelledAt),
        isNull(orderItems.pickedUpAt),
        isNull(orderItems.vendorReadyAt)
      )
    )
  const markedCount = res?.[0]?.affectedRows ?? 0
  return { ok: true, markedCount, alreadyReady: markedCount === 0 }
}

/**
 * Mengembalikan ringkasan kesiapan per vendor pada sebuah pesanan
 * untuk mencegah 1 toko menaikkan status global atau membatalkan seluruh order multi-toko.
 */
export async function getOrderVendorReadiness(orderNumber: string): Promise<{
  orderId: number
  status: string
  orderCategory: string
  activeVendorIds: string[]
  readyVendorIds: string[]
  unreadyVendorIds: string[]
  isMultiVendor: boolean
  allReady: boolean
} | null> {
  const [order] = await db
    .select({ id: orders.id, status: orders.status, orderCategory: orders.orderCategory })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  if (!order) return null

  const rows = await db
    .select({
      itemVendorId: orderItems.vendorId,
      productVendorId: products.vendorId,
      vendorReadyAt: orderItems.vendorReadyAt,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .where(and(eq(orderItems.orderId, order.id), isNull(orderItems.cancelledAt)))

  const vendorReadyMap = new Map<string, boolean>()
  for (const r of rows) {
    const vid = r.itemVendorId ?? r.productVendorId
    if (vid == null) continue
    const key = String(vid)
    const itemReady = r.vendorReadyAt != null
    if (!vendorReadyMap.has(key)) {
      vendorReadyMap.set(key, itemReady)
    } else if (!itemReady) {
      vendorReadyMap.set(key, false)
    }
  }

  const activeVendorIds = Array.from(vendorReadyMap.keys())
  const readyVendorIds = activeVendorIds.filter((k) => vendorReadyMap.get(k) === true)
  const unreadyVendorIds = activeVendorIds.filter((k) => vendorReadyMap.get(k) === false)

  return {
    orderId: order.id,
    status: order.status,
    orderCategory: order.orderCategory,
    activeVendorIds,
    readyVendorIds,
    unreadyVendorIds,
    isMultiVendor: activeVendorIds.length > 1,
    allReady: activeVendorIds.length > 0 && unreadyVendorIds.length === 0,
  }
}

/**
 * Tandai barang sudah diambil kurir. Momen ini menutup pembatalan penjual:
 * barang yang sudah di tangan kurir tidak bisa dibatalkan lagi.
 */
export async function markOrderItemsPickedUpTx(
  orderNumber: string
): Promise<{ ok: boolean; error?: string; markedCount?: number }> {
  const [order] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  if (!order) return { ok: false, error: 'Pesanan tidak ditemukan.' }

  const res = await db
    .update(orderItems)
    .set({ pickedUpAt: new Date() })
    .where(and(eq(orderItems.orderId, order.id), isNull(orderItems.cancelledAt)))

  return { ok: true, markedCount: res?.[0]?.affectedRows ?? 0 }
}

/**
 * Pembatalan sebagian per toko dalam satu transaksi ACID:
 * tandai item milik satu vendor, hitung ulang ongkir multi-padukuhan untuk vendor
 * yang tersisa, catat refund proporsional, dan batalkan penuh bila tidak ada item tersisa.
 *
 * Guard: hanya boleh selama barang belum diambil kurir (`picked_up_at` kosong).
 */
export async function cancelVendorItemsTx(
  orderNumber: string,
  targetVendorId: string | number,
  reason: string,
  cancelledBy: string
): Promise<CancelVendorItemsResult> {
  const targetId = cleanId(String(targetVendorId ?? ''))
  if (!targetId) return { ok: false, error: 'Vendor tidak valid.' }
  const cleanReason = String(reason || '').trim()
  if (!cleanReason) return { ok: false, error: 'Alasan pembatalan wajib diisi.' }

  const settings = await getAppSettings()
  const nowIso = new Date().toISOString()

  // Seluruh read + validasi + kalkulasi + write dijalankan dalam SATU transaksi
  // dengan row-lock FOR UPDATE pada orders untuk mencegah double-refund / race condition
  // ketika 2 request batal masuk paralel (mis. klik ganda atau 2 toko bersamaan).
  const txOutcome = await db.transaction(async (tx) => {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, orderNumber))
      .limit(1)
      .for('update')
    if (!order) {
      return { ok: false as const, error: 'Pesanan tidak ditemukan.' }
    }
    if (['completed', 'cancelled'].includes(order.status)) {
      return {
        ok: false as const,
        error: 'Pesanan yang sudah selesai atau batal tidak bisa dibatalkan sebagian.',
      }
    }

    const itemRowsRaw = await tx
      .select({
        id: orderItems.id,
        vendorId: orderItems.vendorId,
        prodVendorId: products.vendorId,
        productId: orderItems.productId,
        quantity: orderItems.quantity,
        price: orderItems.price,
        sellerPrice: orderItems.sellerPrice,
        cancelledAt: orderItems.cancelledAt,
        pickedUpAt: orderItems.pickedUpAt,
        vendorReadyAt: orderItems.vendorReadyAt,
      })
      .from(orderItems)
      .leftJoin(products, eq(orderItems.productId, products.id))
      .where(eq(orderItems.orderId, order.id))
      .for('update')

    const itemRows = itemRowsRaw.map((it) => ({
      id: it.id,
      vendorId: it.vendorId ?? it.prodVendorId ?? null,
      productId: it.productId,
      quantity: it.quantity,
      price: it.price,
      sellerPrice: it.sellerPrice,
      cancelledAt: it.cancelledAt,
      pickedUpAt: it.pickedUpAt,
      vendorReadyAt: it.vendorReadyAt,
    }))

    const mine = itemRows.filter(
      (it) => String(it.vendorId ?? '') === targetId && !it.cancelledAt
    )
    if (mine.length === 0) {
      return {
        ok: false as const,
        error: 'Tidak ada item aktif milik toko ini pada pesanan tersebut.',
      }
    }

    if (mine.some((it) => it.pickedUpAt != null)) {
      return {
        ok: false as const,
        error: 'Barang sudah diambil kurir, pembatalan tidak bisa dilakukan lagi.',
      }
    }

    const vendorIds = [
      ...new Set(
        itemRows
          .map((it) => it.vendorId)
          .filter((v): v is number => v != null)
          .map(String)
      ),
    ]
    const dusunRows =
      vendorIds.length > 0
        ? await tx
            .select({
              id: vendors.id,
              dusun: vendors.dusun,
              address: vendors.address,
              latitude: vendors.latitude,
              longitude: vendors.longitude,
            })
            .from(vendors)
            .where(inArray(vendors.id, vendorIds.map(Number)))
        : []
    const vendorDusuns = new Map<string, string | null>(
      dusunRows.map((v) => [
        String(v.id),
        resolveDusunName({ dusun: v.dusun, address: v.address }),
      ])
    )
    const vendorPoints = new Map<string, GeoPoint | null>(
      dusunRows.map((v) => {
        const lat = n(v.latitude)
        const lng = n(v.longitude)
        return [
          String(v.id),
          lat !== null && lng !== null ? { lat, lng } : null,
        ]
      })
    )
    const destLat = n(order.destinationLat)
    const destLng = n(order.destinationLng)
    const destinationPoint: GeoPoint | null =
      destLat !== null && destLng !== null ? { lat: destLat, lng: destLng } : null

    const result = computePartialCancel({
      items: itemRows.map((it) => ({
        id: it.id,
        vendorId: it.vendorId != null ? String(it.vendorId) : null,
        quantity: it.quantity,
        price: n(it.price),
        sellerPrice: n(it.sellerPrice),
        cancelledAt: it.cancelledAt ? new Date(it.cancelledAt).toISOString() : null,
      })),
      targetVendorId: targetId,
      oldProductSubtotal: n(order.productSubtotal) ?? 0,
      oldShippingFee: n(order.shippingFee) ?? 0,
      oldTotalAmount: n(order.totalAmount) ?? 0,
      oldCourierCommissionAmount: n(order.courierCommissionAmount),
      oldKalurahanFeeAmount: n(order.kalurahanFeeAmount),
      vendorDusuns,
      vendorPoints,
      destinationPoint,
      isDistanceShippingEnabled: Boolean(settings.isDistanceShippingEnabled),
      shippingConfig: {
        defaultShippingFee: settings.defaultShippingFee,
        courierCommissionAmount: settings.courierCommissionAmount,
        kalurahanFeeAmount: settings.kalurahanFeeAmount,
        shippingBaseKm: settings.shippingBaseKm,
        shippingExtraFeePerKm: settings.shippingExtraFeePerKm,
        shippingMaxFee: settings.shippingMaxFee,
        shippingRoadFactor: settings.shippingRoadFactor,
      },
      reason: cleanReason,
      cancelledBy,
    })

    for (const it of mine) {
      const updRes = await tx
        .update(orderItems)
        .set({
          cancelledAt: new Date(nowIso),
          cancelledBy,
          cancelReason: cleanReason.slice(0, 255),
        })
        .where(
          and(
            eq(orderItems.id, it.id),
            isNull(orderItems.cancelledAt),
            isNull(orderItems.pickedUpAt)
          )
        )
      const affected = updRes?.[0]?.affectedRows ?? 0
      if (affected !== 1) {
        throw new Error('CANCEL_RACE_CONFLICT')
      }
    }

    const cumulativeRefund = (n(order.refundAmount) ?? 0) + result.refundAmount
    const wasPaidQris =
      order.paymentMethod === 'qris' &&
      ['paid', 'refund_pending', 'refunded'].includes(order.paymentStatus)

    // Bila masih ada toko tersisa dan seluruh toko tersisa sudah siap (vendor_ready_at),
    // naikkan status ke 'shipped' agar pesanan tidak tertahan di 'processing'.
    const remainingActive = itemRows.filter(
      (it) => !it.cancelledAt && String(it.vendorId ?? '') !== targetId
    )
    const remainingAllReady =
      remainingActive.length > 0 && remainingActive.every((it) => it.vendorReadyAt != null)
    const promotedToShipped =
      !result.allCancelled &&
      remainingAllReady &&
      ['processing', 'accepted'].includes(order.status)
    const nextOrderStatus = result.allCancelled
      ? 'cancelled'
      : promotedToShipped
        ? 'shipped'
        : order.status

    await tx
      .update(orders)
      .set({
        status: nextOrderStatus,
        productSubtotal: String(result.newProductSubtotal),
        shippingFee: String(result.newShippingFee),
        totalAmount: String(result.newTotalAmount),
        courierCommissionAmount: String(result.newCourierCommissionAmount),
        kalurahanFeeAmount: String(result.newKalurahanFeeAmount),
        refundAmount: String(cumulativeRefund),
        cancellationReason: result.allCancelled
          ? cleanReason
          : `Dibatalkan sebagian oleh penjual (${result.cancelledCount} item). Refund Rp${Math.round(result.refundAmount).toLocaleString('id-ID')}`,
        ...(result.allCancelled ? { courierOfferedAt: null } : {}),
        ...(wasPaidQris && result.refundAmount > 0
          ? {
              refundRequestedAt: new Date(nowIso),
              paymentStatus: 'refund_pending',
            }
          : {}),
        updatedAt: new Date(nowIso),
      })
      .where(eq(orders.id, order.id))

    return {
      ok: true as const,
      order,
      result,
      cumulativeRefund,
      wasPaidQris,
      nextOrderStatus,
      promotedToShipped,
    }
  }).catch((err: unknown) => {
    if ((err as Error)?.message === 'CANCEL_RACE_CONFLICT') {
      return {
        ok: false as const,
        error: 'Status item baru saja berubah oleh proses lain. Muat ulang dan coba lagi.',
      }
    }
    throw err
  })

  if (!txOutcome.ok) {
    return { ok: false, error: txOutcome.error }
  }

  const {
    order,
    result,
    cumulativeRefund,
    wasPaidQris,
    nextOrderStatus,
    promotedToShipped,
  } = txOutcome

  let courierPhone: string | null = null
  if (order.courierId) {
    const [c] = await db
      .select({ phone: couriers.phone })
      .from(couriers)
      .where(eq(couriers.id, order.courierId))
      .limit(1)
    courierPhone = c?.phone ?? null
  }

  return {
    ok: true,
    allCancelled: result.allCancelled,
    cancelledCount: result.cancelledCount,
    refundAmount: result.refundAmount,
    totalRefundAmount: cumulativeRefund,
    shippingRefund: result.shippingRefund,
    newProductSubtotal: result.newProductSubtotal,
    newShippingFee: result.newShippingFee,
    newTotalAmount: result.newTotalAmount,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    courierId: order.courierId,
    courierPhone,
    paymentMethod: order.paymentMethod,
    paymentStatus:
      wasPaidQris && result.refundAmount > 0 ? 'refund_pending' : order.paymentStatus,
    wasPaidQris,
    status: nextOrderStatus,
    previousStatus: order.status,
    promotedToShipped,
    cancelledBy,
    reason: cleanReason,
    remainingDusuns: result.remainingDusuns,
  }
}

/**
 * Finalisasi order selesai dalam satu transaksi ACID:
 * update status + finance snapshot, inkrementasi rekor transaksi pembeli,
 * dan pengurangan stok (GREATEST agar tidak pernah negatif).
 */
export async function finalizeCompletedOrderTx(
  orderId: string | number,
  updates: Record<string, unknown>,
  customerId: string | number | null,
  items: Array<{ productId: number | null; quantity: number }>,
  expectedStatus?: string | null
): Promise<{ ok: boolean; conflict?: boolean }> {
  const id = Number(cleanId(String(orderId)))
  if (!Number.isFinite(id)) return { ok: false }

  const fragments = []
  for (const [key, value] of Object.entries(updates)) {
    const col = PATCHABLE_COLUMNS[key]
    if (!col) continue
    fragments.push(sql`${sql.raw(col)} = ${toDbValue(key, value) as any}`)
  }
  if (fragments.length === 0) return { ok: false }
  const setSql = sql.join(fragments, sql`, `)

  const result = await db.transaction(async (tx) => {
    const now = new Date()
    const guard = expectedStatus ? sql`AND status = ${expectedStatus}` : sql``
    const upd: any = await tx.execute(
      sql`UPDATE orders SET ${setSql}, updated_at = ${now} WHERE id = ${id} ${guard}`
    )
    const affected = upd?.affectedRows ?? upd?.[0]?.affectedRows ?? 0
    if (affected === 0) return { ok: false, conflict: false }

    const custId = Number(customerId ?? 0)
    if (Number.isFinite(custId) && custId > 0) {
      await tx.execute(
        sql`UPDATE customers SET successful_orders = successful_orders + 1, updated_at = ${now} WHERE id = ${custId}`
      )
    }
    for (const it of items) {
      const pid = Number(it.productId ?? 0)
      const qty = Number(it.quantity) || 0
      if (Number.isFinite(pid) && pid > 0 && qty > 0) {
        await tx.execute(
          sql`UPDATE products SET stock = GREATEST(stock - ${qty}, 0) WHERE id = ${pid}`
        )
      }
    }
    return { ok: true, conflict: false }
  })
  return result as { ok: boolean; conflict?: boolean }
}

// ---------------------------------------------------------------------------
// Pembacaan order untuk lifecycle / track / pickup / review
// ---------------------------------------------------------------------------
export interface LifecycleItem {
  quantity: number
  price: number
  sellerPrice?: number | null
  note?: string
  product: {
    _id: string
    name: string
    stock: number
    vendor: {
      _id: string
      phone: string
      name: string
      address?: string | null
      latitude: number | null
      longitude: number | null
    }
  } | null
}

export interface LifecycleOrder {
  _id: string
  _createdAt: string
  _updatedAt: string
  orderNumber: string
  orderCategory: string
  customerName: string
  customerPhone: string
  deliveryAddress: string
  /** Titik GPS tujuan (opsional) untuk tautan maps di pesan WA kurir/admin. */
  destinationLat: number | null
  destinationLng: number | null
  totalAmount: number
  shippingFee: number
  productSubtotal: number | null
  courierCommissionAmount: number | null
  kalurahanFeeAmount: number | null
  exceededFloatCash: boolean
  paymentMethod: string
  paymentStatus: string
  refundAmount: number | null
  status: string
  courierOfferedAt: string | null
  rejectedCourierIds: string[]
  customerId: string | null
  courier: {
    _id: string
    phone: string
    name: string
    customFloatCash: number | null
    vehicleInfo: string | null
    plateNumber: string | null
  } | null
  items: LifecycleItem[]
  completedAt: string | null
}

export async function fetchLifecycleOrder(
  orderNumber: string
): Promise<LifecycleOrder | null> {
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  if (!order) return null

  const itemRows = await db
    .select({
      quantity: orderItems.quantity,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      note: orderItems.note,
      productId: products.id,
      productName: products.name,
      stock: products.stock,
      vendorId: vendors.id,
      vendorName: vendors.name,
      vendorPhone: vendors.phone,
      vendorAddress: vendors.address,
      vendorLat: vendors.latitude,
      vendorLng: vendors.longitude,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .where(and(eq(orderItems.orderId, order.id), isNull(orderItems.cancelledAt)))

  let courier = null
  if (order.courierId) {
    const [c] = await db
      .select({
        id: couriers.id,
        phone: couriers.phone,
        name: couriers.name,
        customFloatCash: couriers.customFloatCash,
        vehicleInfo: couriers.vehicleInfo,
        plateNumber: couriers.plateNumber,
      })
      .from(couriers)
      .where(eq(couriers.id, order.courierId))
      .limit(1)
    if (c) {
      courier = {
        _id: String(c.id),
        phone: c.phone,
        name: c.name,
        customFloatCash: n(c.customFloatCash),
        vehicleInfo: c.vehicleInfo,
        plateNumber: c.plateNumber,
      }
    }
  }

  const rejected = Array.isArray(order.rejectedCourierIds)
    ? order.rejectedCourierIds.map((v: unknown) => String(v))
    : []

  return {
    _id: String(order.id),
    _createdAt: iso(order.createdAt) || new Date().toISOString(),
    _updatedAt: iso(order.updatedAt) || new Date().toISOString(),
    orderNumber: order.orderNumber,
    orderCategory: order.orderCategory,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    deliveryAddress: order.deliveryAddress,
    destinationLat: n(order.destinationLat),
    destinationLng: n(order.destinationLng),
    totalAmount: n(order.totalAmount) ?? 0,
    shippingFee: n(order.shippingFee) ?? 0,
    productSubtotal: n(order.productSubtotal),
    courierCommissionAmount: n(order.courierCommissionAmount),
    kalurahanFeeAmount: n(order.kalurahanFeeAmount),
    exceededFloatCash: b(order.exceededFloatCash),
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    refundAmount: n(order.refundAmount),
    status: order.status,
    courierOfferedAt: iso(order.courierOfferedAt),
    rejectedCourierIds: rejected,
    customerId: order.customerId ? String(order.customerId) : null,
    courier,
    items: itemRows.map((r) => ({
      quantity: r.quantity,
      price: n(r.price) ?? 0,
      sellerPrice: n(r.sellerPrice),
      note: r.note || undefined,
      product: r.productId
        ? {
            _id: String(r.productId),
            name: r.productName || 'Produk',
            stock: r.stock ?? 0,
            vendor: {
              _id: r.vendorId ? String(r.vendorId) : '',
              phone: r.vendorPhone || '',
              name: r.vendorName || 'Lapak UMKM',
              address: r.vendorAddress,
              latitude: n(r.vendorLat),
              longitude: n(r.vendorLng),
            },
          }
        : null,
    })),
    completedAt: iso(order.completedAt),
  }
}

export async function fetchOrderOwnerById(
  orderId: string | number
): Promise<{
  orderNumber: string
  customerPhone: string
  status?: string
  orderCategory?: string
} | null> {
  const id = Number(cleanId(String(orderId)))
  if (!Number.isFinite(id)) return null
  const [row] = await db
    .select({
      orderNumber: orders.orderNumber,
      customerPhone: orders.customerPhone,
      status: orders.status,
      orderCategory: orders.orderCategory,
    })
    .from(orders)
    .where(eq(orders.id, id))
    .limit(1)
  return row ?? null
}

export async function fetchOrderPaymentStatus(
  orderNumber: string
): Promise<{
  status: string
  paymentStatus: string
  qrisClaimedAt: string | null
  qrisClaimCount: number
} | null> {
  const [row] = await db
    .select({
      status: orders.status,
      paymentStatus: orders.paymentStatus,
      qrisClaimedAt: orders.qrisClaimedAt,
      qrisClaimCount: orders.qrisClaimCount,
    })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  if (!row) return null
  return {
    status: row.status,
    paymentStatus: row.paymentStatus,
    qrisClaimedAt: iso(row.qrisClaimedAt),
    qrisClaimCount: Number(row.qrisClaimCount ?? 0),
  }
}

export interface PickupOrderView {
  orderNumber: string
  customerName: string
  customerPhone: string
  deliveryAddress: string
  paymentMethod: string
  totalAmount: number
  productSubtotal: number | null
  shippingDistanceKm: number | null
  items: Array<{
    quantity: number
    price: number
    sellerPrice?: number | null
    note?: string
    product: {
      name: string
      vendor: {
        name: string
        address?: string | null
        phone: string
        latitude: number | null
        longitude: number | null
      }
    } | null
  }>
}

export async function fetchOrderForPickup(
  orderNumber: string
): Promise<PickupOrderView | null> {
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  if (!order) return null
  const itemRows = await db
    .select({
      quantity: orderItems.quantity,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      note: orderItems.note,
      productName: products.name,
      vendorName: vendors.name,
      vendorAddress: vendors.address,
      vendorPhone: vendors.phone,
      vendorLat: vendors.latitude,
      vendorLng: vendors.longitude,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .where(and(eq(orderItems.orderId, order.id), isNull(orderItems.cancelledAt)))

  return {
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    deliveryAddress: order.deliveryAddress,
    paymentMethod: order.paymentMethod,
    totalAmount: n(order.totalAmount) ?? 0,
    productSubtotal: n(order.productSubtotal),
    shippingDistanceKm: n(order.shippingDistanceKm),
    items: itemRows.map((r) => ({
      quantity: r.quantity,
      price: n(r.price) ?? 0,
      sellerPrice: n(r.sellerPrice),
      note: r.note || undefined,
      product: r.productName
        ? {
            name: r.productName,
            vendor: {
              name: r.vendorName || 'Lapak UMKM',
              address: r.vendorAddress,
              phone: r.vendorPhone || '',
              latitude: n(r.vendorLat),
              longitude: n(r.vendorLng),
            },
          }
        : null,
    })),
  }
}

export interface ReviewOrderView {
  id: number
  orderNumber: string
  status: string
  orderCategory: string
  customerName: string
  customerPhone: string
  hasSubmittedReview: boolean
  courierId: number | null
}

export async function fetchOrderForReview(
  orderNumber: string
): Promise<ReviewOrderView | null> {
  const [row] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      orderCategory: orders.orderCategory,
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
      hasSubmittedReview: orders.hasSubmittedReview,
      courierId: orders.courierId,
    })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  return row ?? null
}

// ---------------------------------------------------------------------------
// Round-robin kurir (SQL) — pengganti pickNextRoundRobinCourier Sanity/_rev CAS
// ---------------------------------------------------------------------------
export interface RoundRobinCourier {
  _id: string
  name: string
  phone: string
  lastAssignedAt: string
  distanceKm: number | null
}

export interface RoundRobinResult {
  courier: RoundRobinCourier | null
  totalActiveCount: number
  remainingCount: number
  busyCount: number
}

export interface RoundRobinOptions {
  vendorPoints?: Array<GeoPoint | { latitude?: number | null; longitude?: number | null } | null | undefined>
  zoneRadiusKm?: number
  nowMs?: number
}

export async function pickNextRoundRobinCourierSql(
  excludedIds: string[] = [],
  preferredCourierId?: string,
  options?: RoundRobinOptions
): Promise<RoundRobinResult> {
  const cleanExcluded = new Set(excludedIds.map((id) => cleanId(id)))
  const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now()
  const zoneRadiusKm =
    typeof options?.zoneRadiusKm === 'number' && options.zoneRadiusKm > 0
      ? options.zoneRadiusKm
      : 1.5
  const wibDateKey = getWibParts(nowMs).dateKey
  const startOfDayIso = wibDateHourToIso(wibDateKey, 0)
  const startOfDayMs = new Date(startOfDayIso).getTime()

  const vendorOrigin = options?.vendorPoints
    ? computeVendorOriginPoint(options.vendorPoints as GeoPoint[])
    : null

  const allCouriers = await db
    .select({
      id: couriers.id,
      name: couriers.name,
      phone: couriers.phone,
      address: couriers.address,
      dusun: couriers.dusun,
      latitude: couriers.latitude,
      longitude: couriers.longitude,
      isActive: couriers.isActive,
      status: couriers.status,
      isSettlementBlocked: couriers.isSettlementBlocked,
      lastAssignedAt: couriers.lastAssignedAt,
      createdAt: couriers.createdAt,
    })
    .from(couriers)

  const activeOrders = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      orderCategory: orders.orderCategory,
      courierOfferedAt: orders.courierOfferedAt,
      courierId: orders.courierId,
    })
    .from(orders)
    .where(
      sql`order_category != 'service' AND courier_id IS NOT NULL AND (status IN ('accepted','shipped','delivering') OR (status = 'processing' AND courier_offered_at IS NULL))`
    )

  const busyMap = new Map<string, { id: number; orderNumber: string }>()
  for (const ord of activeOrders) {
    const cid = String(ord.courierId)
    if (!busyMap.has(cid)) busyMap.set(cid, ord)
  }

  const todayCountByCourier = new Map<string, number>()
  if (vendorOrigin) {
    const completedToday = await db
      .select({
        courierId: orders.courierId,
        completedAt: orders.completedAt,
        updatedAt: orders.updatedAt,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .where(
        sql`status = 'completed' AND order_category != 'service' AND courier_id IS NOT NULL`
      )
    for (const ord of completedToday) {
      const cid = String(ord.courierId)
      const tsMs = new Date(
        ord.completedAt || ord.updatedAt || ord.createdAt || 0
      ).getTime()
      if (Number.isNaN(tsMs) || tsMs < startOfDayMs) continue
      todayCountByCourier.set(cid, (todayCountByCourier.get(cid) || 0) + 1)
    }
  }

  const distanceByCourier = new Map<string, number | null>()
  if (vendorOrigin) {
    for (const c of allCouriers) {
      const pt = resolveLocationPoint({
        latitude: n(c.latitude),
        longitude: n(c.longitude),
        dusun: c.dusun,
        address: c.address,
      })
      distanceByCourier.set(
        String(c.id),
        pt ? estimateVillageRoadKm(vendorOrigin, pt) : null
      )
    }
  }

  const compareLastAssigned = (a: (typeof allCouriers)[number], b2: (typeof allCouriers)[number]) => {
    const ta = a.lastAssignedAt ? new Date(a.lastAssignedAt).getTime() : 0
    const tb = b2.lastAssignedAt ? new Date(b2.lastAssignedAt).getTime() : 0
    if (ta !== tb) return ta - tb
    const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0
    const cb = b2.createdAt ? new Date(b2.createdAt).getTime() : 0
    return ca - cb
  }

  const activePool = allCouriers
    .filter(
      (c) =>
        b(c.isActive) &&
        c.status !== 'inactive' &&
        !b(c.isSettlementBlocked) &&
        Boolean(normalizePhoneTo62(c.phone || ''))
    )
    .sort((a, c) => {
      if (!vendorOrigin) return compareLastAssigned(a, c)
      const idA = String(a.id)
      const idB = String(c.id)
      const distA = distanceByCourier.get(idA) ?? null
      const distB = distanceByCourier.get(idB) ?? null
      const tierA = distA === null ? 2 : distA <= zoneRadiusKm ? 0 : 1
      const tierB = distB === null ? 2 : distB <= zoneRadiusKm ? 0 : 1
      if (tierA !== tierB) return tierA - tierB
      if (tierA === 1 && distA !== null && distB !== null && distA !== distB) {
        return distA - distB
      }
      const countA = todayCountByCourier.get(idA) || 0
      const countB = todayCountByCourier.get(idB) || 0
      if (countA !== countB) return countA - countB
      return compareLastAssigned(a, c)
    })

  const availablePool = activePool.filter(
    (c) => !cleanExcluded.has(String(c.id))
  )
  const idlePool = availablePool.filter((c) => !busyMap.has(String(c.id)))
  const busyCount = activePool.filter((c) => busyMap.has(String(c.id))).length

  let chosen: (typeof allCouriers)[number] | null = null
  if (preferredCourierId) {
    const cleanPref = cleanId(preferredCourierId)
    chosen = availablePool.find((c) => String(c.id) === cleanPref) || null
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
  // Klaim atomik (CAS last_assigned_at): hanya menang bila tidak ada worker lain
  // yang menugaskan kurir yang sama di antara pembacaan & penulisan.
  const claimDate = new Date(nowMs)
  let claimed = false
  for (let attempt = 0; attempt < 3 && !claimed; attempt++) {
    const fresh = await db
      .select({ lastAssignedAt: couriers.lastAssignedAt })
      .from(couriers)
      .where(eq(couriers.id, chosen.id))
      .limit(1)
    const expected = fresh[0]?.lastAssignedAt ?? null
    const claimResult: any = expected
      ? await db.execute(
          sql`UPDATE couriers SET last_assigned_at = ${claimDate}
              WHERE id = ${chosen.id} AND last_assigned_at = ${expected}`
        )
      : await db.execute(
          sql`UPDATE couriers SET last_assigned_at = ${claimDate}
              WHERE id = ${chosen.id} AND last_assigned_at IS NULL`
        )
    const affected = claimResult?.affectedRows ?? claimResult?.[0]?.affectedRows ?? 0
    if (affected > 0) claimed = true
  }
  if (!claimed) {
    // Sangat jarang: 3 CAS gagal beruntun — paksa klaim agar penugasan tidak gagal
    await db
      .update(couriers)
      .set({ lastAssignedAt: claimDate })
      .where(eq(couriers.id, chosen.id))
  }

  const chosenDist = distanceByCourier.get(String(chosen.id))
  return {
    courier: {
      _id: String(chosen.id),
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

/**
 * Pesanan yang sedang mengunci kurir (untuk validasi "satu order aktif per kurir").
 */
export async function fetchLockingCourierOrders(): Promise<
  Array<{
    _id: string
    orderNumber: string
    status: string
    orderCategory: string
    courierOfferedAt: string | null
    courierId: string | null
  }>
> {
  const rows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      orderCategory: orders.orderCategory,
      courierOfferedAt: orders.courierOfferedAt,
      courierId: orders.courierId,
    })
    .from(orders)
    .where(
      sql`order_category != 'service' AND courier_id IS NOT NULL AND (status IN ('accepted','shipped','delivering') OR (status = 'processing' AND courier_offered_at IS NULL))`
    )
  return rows.map((r) => ({
    _id: String(r.id),
    orderNumber: r.orderNumber,
    status: r.status,
    orderCategory: r.orderCategory,
    courierOfferedAt: iso(r.courierOfferedAt),
    courierId: r.courierId ? String(r.courierId) : null,
  }))
}

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------
export interface CustomerRow {
  _id: string
  name: string
  phone: string
  address?: string | null
  pin?: string | null
  isVerified: boolean
  successfulOrders: number
  failedOrders: number
}

function mapCustomer(c: typeof customers.$inferSelect): CustomerRow {
  return {
    _id: String(c.id),
    name: c.name,
    phone: c.phone,
    address: c.address,
    pin: c.pin,
    isVerified: b(c.isVerified),
    successfulOrders: c.successfulOrders,
    failedOrders: c.failedOrders,
  }
}

export async function upsertCustomer(
  name: string,
  phone: string,
  address: string
): Promise<string> {
  const [existing] = await db
    .select()
    .from(customers)
    .where(eq(customers.phone, phone))
    .limit(1)
  if (existing) {
    if (existing.address !== address || existing.name !== name) {
      await db
        .update(customers)
        .set({ name, address, updatedAt: new Date() })
        .where(eq(customers.id, existing.id))
    }
    return String(existing.id)
  }
  const insRes: any = await db.insert(customers).values({
    name,
    phone,
    address,
    isVerified: false,
    successfulOrders: 0,
    failedOrders: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  return String(insRes?.insertId ?? insRes?.[0]?.insertId)
}

export async function getCustomerById(id: string | number): Promise<CustomerRow | null> {
  const cid = Number(cleanId(String(id)))
  if (!Number.isFinite(cid)) return null
  const [row] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, cid))
    .limit(1)
  return row ? mapCustomer(row) : null
}

export async function findCustomerByPhones(
  phones: string[]
): Promise<CustomerRow | null> {
  if (phones.length === 0) return null
  const [row] = await db
    .select()
    .from(customers)
    .where(inArray(customers.phone, phones))
    .limit(1)
  return row ? mapCustomer(row) : null
}

export async function findCustomerByExactPhone(
  phone: string
): Promise<CustomerRow | null> {
  const [row] = await db
    .select()
    .from(customers)
    .where(eq(customers.phone, phone))
    .limit(1)
  return row ? mapCustomer(row) : null
}

export async function updateCustomerPin(
  customerId: string | number,
  pin: string
): Promise<boolean> {
  const cid = Number(cleanId(String(customerId)))
  if (!Number.isFinite(cid)) return false
  await db
    .update(customers)
    .set({ pin, updatedAt: new Date() })
    .where(eq(customers.id, cid))
  return true
}

export async function createCustomerFromOrder(
  name: string,
  phone: string
): Promise<string> {
  const insRes: any = await db.insert(customers).values({
    name,
    phone,
    address: '-',
    pin: '123456',
    isVerified: false,
    successfulOrders: 0,
    failedOrders: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  return String(insRes?.insertId ?? insRes?.[0]?.insertId)
}

export async function findOrderCustomerByPhones(
  phones: string[]
): Promise<{ customerName: string; customerPhone: string } | null> {
  if (phones.length === 0) return null
  const [row] = await db
    .select({
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
    })
    .from(orders)
    .where(inArray(orders.customerPhone, phones))
    .limit(1)
  return row ?? null
}

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------
export async function insertReview(input: {
  orderId: number | null
  orderNumber: string
  targetType: 'vendor' | 'courier'
  vendorId?: number | null
  courierId?: number | null
  reviewerName: string
  reviewerPhone?: string | null
  rating: number
  comment?: string | null
}): Promise<void> {
  await db.insert(reviews).values({
    orderId: input.orderId,
    orderNumber: input.orderNumber,
    targetType: input.targetType,
    vendorId: input.vendorId ?? null,
    courierId: input.courierId ?? null,
    reviewerName: input.reviewerName,
    reviewerPhone: input.reviewerPhone ?? null,
    rating: input.rating,
    comment: input.comment ?? null,
    createdAt: new Date(),
  })
}

export async function recalcTargetRating(
  targetType: 'vendor' | 'courier',
  targetId: string | number
): Promise<void> {
  const id = Number(cleanId(String(targetId)))
  if (!Number.isFinite(id)) return
  const rows =
    targetType === 'vendor'
      ? await db
          .select({ rating: reviews.rating })
          .from(reviews)
          .where(eq(reviews.vendorId, id))
      : await db
          .select({ rating: reviews.rating })
          .from(reviews)
          .where(eq(reviews.courierId, id))
  const valid = rows
    .map((r) => Number(r.rating))
    .filter((x) => Number.isFinite(x) && x >= 1 && x <= 5)
  const ratingCount = valid.length
  const ratingAvg =
    ratingCount > 0
      ? Math.round((valid.reduce((acc, x) => acc + x, 0) / ratingCount) * 10) / 10
      : 0
  if (targetType === 'vendor') {
    await db
      .update(vendors)
      .set({ ratingAvg: String(ratingAvg), ratingCount, updatedAt: new Date() })
      .where(eq(vendors.id, id))
  } else {
    await db
      .update(couriers)
      .set({ ratingAvg: String(ratingAvg), ratingCount, updatedAt: new Date() })
      .where(eq(couriers.id, id))
  }
}

export async function markOrderReviewed(orderId: number): Promise<boolean> {
  const res: any = await db.execute(
    sql`UPDATE orders SET has_submitted_review = 1, updated_at = ${new Date()} WHERE id = ${orderId} AND has_submitted_review = 0`
  )
  const affected = res?.affectedRows ?? res?.[0]?.affectedRows ?? 0
  return affected > 0
}

// ---------------------------------------------------------------------------
// Registrasi vendor & kurir
// ---------------------------------------------------------------------------
export async function insertVendorRegistration(input: {
  name: string
  slug: string
  phone: string
  address?: string | null
  dusun?: string | null
  description?: string | null
  businessType: string
  logo?: string | null
}): Promise<string> {
  // Jaga slug unik: tambahkan suffix bila bentrok
  let slug = input.slug
  for (let i = 2; i < 100; i++) {
    const [dup] = await db
      .select({ id: vendors.id })
      .from(vendors)
      .where(eq(vendors.slug, slug))
      .limit(1)
    if (!dup) break
    slug = `${input.slug}-${i}`
  }
  const insRes: any = await db.insert(vendors).values({
    name: input.name,
    slug,
    phone: input.phone,
    address: input.address ?? undefined,
    dusun: input.dusun ?? undefined,
    description: input.description ?? undefined,
    logo: input.logo ?? undefined,
    businessType: input.businessType,
    isOpen: true,
    isVerified: false,
    pin: '123456',
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  return String(insRes?.insertId ?? insRes?.[0]?.insertId)
}

export async function insertCourierRegistration(input: {
  name: string
  phone: string
  dusun?: string | null
  address?: string | null
  latitude?: number | null
  longitude?: number | null
}): Promise<string> {
  const insRes: any = await db.insert(couriers).values({
    name: input.name,
    phone: input.phone,
    dusun: input.dusun || undefined,
    address: input.address || undefined,
    latitude: input.latitude != null ? String(input.latitude) : undefined,
    longitude: input.longitude != null ? String(input.longitude) : undefined,
    pin: '123456',
    isActive: false,
    status: 'inactive',
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  return String(insRes?.insertId ?? insRes?.[0]?.insertId)
}

// ---------------------------------------------------------------------------
// Service lookup untuk service order
// ---------------------------------------------------------------------------
export async function fetchServiceForOrder(serviceId: string | number) {
  const rawId = cleanId(String(serviceId))
  let row:
    | {
        id: number
        name: string
        price: string | null
        vendorName: string | null
        vendorPhone: string | null
      }
    | undefined
  const id = Number(rawId)
  if (Number.isFinite(id)) {
    ;[row] = await db
      .select({
        id: services.id,
        name: services.name,
        price: services.price,
        vendorName: vendors.name,
        vendorPhone: vendors.phone,
      })
      .from(services)
      .innerJoin(vendors, eq(vendors.id, services.vendorId))
      .where(eq(services.id, id))
      .limit(1)
  }
  if (!row) {
    // Fallback id legacy Sanity (non-numerik) via kolom legacy_id
    ;[row] = await db
      .select({
        id: services.id,
        name: services.name,
        price: services.price,
        vendorName: vendors.name,
        vendorPhone: vendors.phone,
      })
      .from(services)
      .innerJoin(vendors, eq(vendors.id, services.vendorId))
      .where(eq(services.legacyId, rawId))
      .limit(1)
  }
  if (!row) return null
  return {
    _id: String(row.id),
    name: row.name,
    price: n(row.price) ?? 0,
    vendor: {
      _id: '',
      name: row.vendorName,
      phone: row.vendorPhone,
    },
  }
}

// ---------------------------------------------------------------------------
// Fase 3: Worker SOP — data access untuk orderSopEngine & courierFinanceEngine.
// Pengganti client.fetch Sanity; guard konkurensi memakai CAS kolom (bukan _rev).
// ---------------------------------------------------------------------------

export interface SopOrderRow {
  _id: string
  orderNumber: string
  customerName: string
  customerPhone: string | null
  customerId: string | null
  courierId?: string | null
  paymentMethod: string
  paymentStatus: string
  orderCategory?: string
  totalAmount: number
  shippingFee?: number | null
  productSubtotal?: number | null
  courierCommissionAmount?: number | null
  kalurahanFeeAmount?: number | null
  refundAmount?: number | null
  status: string
  qrisClaimedAt?: string | null
  qrisClaimCount?: number
  qrisReminder10SentAt?: string | null
  _createdAt: string
  _updatedAt: string
}

function mapSopOrderRow(r: {
  id: number
  orderNumber: string
  customerName: string
  customerPhone: string | null
  customerId: number | null
  courierId?: number | null
  paymentMethod: string
  paymentStatus: string
  orderCategory?: string | null
  totalAmount: string | null
  shippingFee?: string | null
  productSubtotal?: string | null
  courierCommissionAmount?: string | null
  kalurahanFeeAmount?: string | null
  refundAmount?: string | null
  status: string
  qrisClaimedAt?: Date | null
  qrisClaimCount?: number | null
  qrisReminder10SentAt?: Date | null
  createdAt: Date | null
  updatedAt: Date | null
}): SopOrderRow {
  return {
    _id: String(r.id),
    orderNumber: r.orderNumber,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    customerId: r.customerId != null ? String(r.customerId) : null,
    courierId: r.courierId != null ? String(r.courierId) : null,
    paymentMethod: r.paymentMethod,
    paymentStatus: r.paymentStatus,
    orderCategory: r.orderCategory ?? 'product',
    totalAmount: n(r.totalAmount) ?? 0,
    shippingFee: n(r.shippingFee ?? null),
    productSubtotal: n(r.productSubtotal ?? null),
    courierCommissionAmount: n(r.courierCommissionAmount ?? null),
    kalurahanFeeAmount: n(r.kalurahanFeeAmount ?? null),
    refundAmount: n(r.refundAmount ?? null),
    status: r.status,
    qrisClaimedAt: iso(r.qrisClaimedAt ?? null),
    qrisClaimCount: Number(r.qrisClaimCount ?? 0),
    qrisReminder10SentAt: iso(r.qrisReminder10SentAt ?? null),
    _createdAt: iso(r.createdAt) ?? new Date().toISOString(),
    _updatedAt: iso(r.updatedAt) ?? iso(r.createdAt) ?? new Date().toISOString(),
  }
}

const SOP_ORDER_COLUMNS = {
  id: orders.id,
  orderNumber: orders.orderNumber,
  customerName: orders.customerName,
  customerPhone: orders.customerPhone,
  customerId: orders.customerId,
  courierId: orders.courierId,
  paymentMethod: orders.paymentMethod,
  paymentStatus: orders.paymentStatus,
  orderCategory: orders.orderCategory,
  totalAmount: orders.totalAmount,
  shippingFee: orders.shippingFee,
  productSubtotal: orders.productSubtotal,
  courierCommissionAmount: orders.courierCommissionAmount,
  kalurahanFeeAmount: orders.kalurahanFeeAmount,
  refundAmount: orders.refundAmount,
  status: orders.status,
  qrisClaimedAt: orders.qrisClaimedAt,
  qrisClaimCount: orders.qrisClaimCount,
  qrisReminder10SentAt: orders.qrisReminder10SentAt,
  createdAt: orders.createdAt,
  updatedAt: orders.updatedAt,
}

/** Verifikasi kepemilikan order (item produk atau layanan jasa) oleh seorang vendor. */
export async function verifyVendorOwnsOrder(
  orderNumber: string,
  vendorId: string | number
): Promise<boolean> {
  const vendorIdNum = Number(cleanId(String(vendorId)))
  if (!Number.isFinite(vendorIdNum)) return false
  const [ord] = await db
    .select({ id: orders.id, orderCategory: orders.orderCategory, serviceId: orders.serviceId })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)
  if (!ord) return false

  if (ord.orderCategory === 'service') {
    if (!ord.serviceId) return false
    const [svc] = await db
      .select({ vendorId: services.vendorId })
      .from(services)
      .where(eq(services.id, ord.serviceId))
      .limit(1)
    return svc?.vendorId === vendorIdNum
  }

  const rows = await db
    .select({ itemVendorId: orderItems.vendorId, prodVendorId: products.vendorId })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .where(eq(orderItems.orderId, ord.id))
  return rows.some((r) => (r.itemVendorId ?? r.prodVendorId) === vendorIdNum)
}

/** Membaca kas awal khusus kurir (bila disetel) untuk perhitungan flag talangan SOP. */
export async function fetchCourierFloatCash(
  courierId?: string | number | null
): Promise<number | undefined> {
  const id = Number(cleanId(String(courierId ?? '')))
  if (!Number.isFinite(id) || id <= 0) return undefined
  const [row] = await db
    .select({ customFloatCash: couriers.customFloatCash })
    .from(couriers)
    .where(eq(couriers.id, id))
    .limit(1)
  const val = n(row?.customFloatCash ?? null)
  return typeof val === 'number' ? val : undefined
}

/** Item aktif (belum dibatalkan penjual) untuk pengurangan stok saat auto-complete SOP. */
export async function fetchActiveOrderStockItems(
  orderId: string | number
): Promise<Array<{ productId: number | null; quantity: number }>> {
  const id = Number(cleanId(String(orderId)))
  if (!Number.isFinite(id)) return []
  const rows = await db
    .select({
      productId: orderItems.productId,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(and(eq(orderItems.orderId, id), isNull(orderItems.cancelledAt)))
  return rows.map((r) => ({
    productId: r.productId ?? null,
    quantity: Number(r.quantity) || 0,
  }))
}

/** Pesanan berstatus terbuka untuk evaluasi SLA SOP. */
export async function fetchSopOpenOrders(): Promise<SopOrderRow[]> {
  const rows = await db
    .select(SOP_ORDER_COLUMNS)
    .from(orders)
    .where(
      sql`status IN ('pending','accepted','processing','shipped','delivering','delivered')`
    )
  return rows.map(mapSopOrderRow)
}

/** Pesanan QRIS pending yang belum dibayar (untuk auto-cancel tepat waktu). */
export async function fetchPendingQrisOrders(): Promise<SopOrderRow[]> {
  const rows = await db
    .select(SOP_ORDER_COLUMNS)
    .from(orders)
    .where(
      sql`status = 'pending' AND payment_method = 'qris' AND payment_status != 'paid'`
    )
  return rows.map(mapSopOrderRow)
}

export interface OfferedCourierOrder {
  _id: string
  orderNumber: string
  customerName: string
  deliveryAddress: string
  /** Titik GPS tujuan (opsional) untuk tautan maps di pesan WA kurir. */
  destinationLat: number | null
  destinationLng: number | null
  paymentMethod: string
  paymentStatus: string
  totalAmount: number
  productSubtotal: number | null
  courierOfferedAt: string | null
  rejectedCourierIds: string[]
  courier: { _id: string; name: string; phone: string } | null
  items: Array<{
    quantity: number
    price: number
    sellerPrice?: number | null
    note: string | null
    product: {
      name: string
      vendor: {
        name: string
        address: string | null
        phone: string
        latitude: number | null
        longitude: number | null
      } | null
    } | null
  }>
}

/** Pesanan dengan penawaran kurir aktif (processing/shipped + courierOfferedAt terisi). */
export async function fetchOfferedCourierOrders(): Promise<OfferedCourierOrder[]> {
  const orderRows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      deliveryAddress: orders.deliveryAddress,
      destinationLat: orders.destinationLat,
      destinationLng: orders.destinationLng,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      totalAmount: orders.totalAmount,
      productSubtotal: orders.productSubtotal,
      courierOfferedAt: orders.courierOfferedAt,
      rejectedCourierIds: orders.rejectedCourierIds,
      courierId: orders.courierId,
      courierName: couriers.name,
      courierPhone: couriers.phone,
    })
    .from(orders)
    .leftJoin(couriers, eq(orders.courierId, couriers.id))
    // `couriers` ikut ter-join dan punya kolom `status` sendiri, jadi kolom harus dikualifikasi.
    .where(
      sql`${orders.status} IN ('processing','shipped') AND ${orders.courierOfferedAt} IS NOT NULL`
    )

  if (orderRows.length === 0) return []

  const itemRows = await db
    .select({
      orderId: orderItems.orderId,
      quantity: orderItems.quantity,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      note: orderItems.note,
      productName: products.name,
      vendorName: vendors.name,
      vendorAddress: vendors.address,
      vendorPhone: vendors.phone,
      vendorLat: vendors.latitude,
      vendorLng: vendors.longitude,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .where(and(inArray(orderItems.orderId, orderRows.map((r) => r.id)), isNull(orderItems.cancelledAt)))

  const itemsByOrder = new Map<number, OfferedCourierOrder['items']>()
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) || []
    list.push({
      quantity: it.quantity,
      price: Number(it.price || 0),
      sellerPrice: n(it.sellerPrice),
      note: it.note,
      product: it.productName
        ? {
            name: it.productName,
            vendor: it.vendorName
              ? {
                  name: it.vendorName,
                  address: it.vendorAddress ?? null,
                  phone: it.vendorPhone ?? '',
                  latitude: n(it.vendorLat),
                  longitude: n(it.vendorLng),
                }
              : null,
          }
        : null,
    })
    itemsByOrder.set(it.orderId, list)
  }

  return orderRows.map((r) => {
    let rejected: string[] = []
    if (Array.isArray(r.rejectedCourierIds)) {
      rejected = r.rejectedCourierIds.map((v: unknown) => String(v))
    } else if (typeof r.rejectedCourierIds === 'string') {
      try {
        const parsed = JSON.parse(r.rejectedCourierIds)
        if (Array.isArray(parsed)) rejected = parsed.map((v: unknown) => String(v))
      } catch {
        rejected = []
      }
    }
    return {
      _id: String(r.id),
      orderNumber: r.orderNumber,
      customerName: r.customerName,
      deliveryAddress: r.deliveryAddress,
      destinationLat: n(r.destinationLat),
      destinationLng: n(r.destinationLng),
      paymentMethod: r.paymentMethod,
      paymentStatus: r.paymentStatus,
      totalAmount: n(r.totalAmount) ?? 0,
      productSubtotal: n(r.productSubtotal),
      courierOfferedAt: iso(r.courierOfferedAt),
      rejectedCourierIds: rejected,
      courier:
        r.courierId != null
          ? { _id: String(r.courierId), name: r.courierName || 'Kurir', phone: r.courierPhone || '' }
          : null,
      items: itemsByOrder.get(r.id) || [],
    }
  })
}

export interface UnassignedCourierOrder {
  _id: string
  orderNumber: string
  customerName: string
  customerPhone: string | null
  deliveryAddress: string
  /** Titik GPS tujuan (opsional) untuk tautan maps di pesan WA kurir. */
  destinationLat: number | null
  destinationLng: number | null
  paymentMethod: string
  totalAmount: number
  productSubtotal: number | null
  rejectedCourierIds: string[]
  items: Array<{
    quantity: number
    price: number
    sellerPrice?: number | null
    note: string | null
    product: {
      name: string
      vendor: {
        name: string
        address: string | null
        phone: string
        latitude: number | null
        longitude: number | null
      } | null
    } | null
  }>
}

/**
 * Pesanan `processing` yang belum memiliki kurir (courier_id NULL) — kandidat
 * sweep penugasan ulang saat kurir giliran menjadi available.
 */
export async function fetchUnassignedCourierOrders(): Promise<UnassignedCourierOrder[]> {
  const orderRows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
      deliveryAddress: orders.deliveryAddress,
      destinationLat: orders.destinationLat,
      destinationLng: orders.destinationLng,
      paymentMethod: orders.paymentMethod,
      totalAmount: orders.totalAmount,
      productSubtotal: orders.productSubtotal,
      rejectedCourierIds: orders.rejectedCourierIds,
    })
    .from(orders)
    .where(
      sql`status = 'processing' AND courier_id IS NULL AND order_category != 'service'`
    )

  if (orderRows.length === 0) return []

  const itemRows = await db
    .select({
      orderId: orderItems.orderId,
      quantity: orderItems.quantity,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      note: orderItems.note,
      productName: products.name,
      vendorName: vendors.name,
      vendorAddress: vendors.address,
      vendorPhone: vendors.phone,
      vendorLat: vendors.latitude,
      vendorLng: vendors.longitude,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .where(and(inArray(orderItems.orderId, orderRows.map((r) => r.id)), isNull(orderItems.cancelledAt)))

  const itemsByOrder = new Map<number, UnassignedCourierOrder['items']>()
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) || []
    list.push({
      quantity: it.quantity,
      price: Number(it.price || 0),
      sellerPrice: n(it.sellerPrice),
      note: it.note,
      product: it.productName
        ? {
            name: it.productName,
            vendor: it.vendorName
              ? {
                  name: it.vendorName,
                  address: it.vendorAddress ?? null,
                  phone: it.vendorPhone ?? '',
                  latitude: n(it.vendorLat),
                  longitude: n(it.vendorLng),
                }
              : null,
          }
        : null,
    })
    itemsByOrder.set(it.orderId, list)
  }

  return orderRows.map((r) => {
    let rejected: string[] = []
    if (Array.isArray(r.rejectedCourierIds)) {
      rejected = r.rejectedCourierIds.map((v: unknown) => String(v))
    } else if (typeof r.rejectedCourierIds === 'string') {
      try {
        const parsed = JSON.parse(r.rejectedCourierIds)
        if (Array.isArray(parsed)) rejected = parsed.map((v: unknown) => String(v))
      } catch {
        rejected = []
      }
    }
    return {
      _id: String(r.id),
      orderNumber: r.orderNumber,
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      deliveryAddress: r.deliveryAddress,
      destinationLat: n(r.destinationLat),
      destinationLng: n(r.destinationLng),
      paymentMethod: r.paymentMethod,
      totalAmount: n(r.totalAmount) ?? 0,
      productSubtotal: n(r.productSubtotal),
      rejectedCourierIds: rejected,
      items: itemsByOrder.get(r.id) || [],
    }
  })
}

/**
 * Klaim atomik auto-skip kurir (pengganti _rev CAS): hanya menang bila
 * `courier_offered_at` masih persis sama dengan nilai yang dibaca worker.
 */
export async function claimCourierTimeoutSkip(
  orderId: string | number,
  nextCourierId: string | number | null,
  nextOfferedAt: Date | null,
  rejectedCourierIds: string[],
  expectedOfferedAt: Date
): Promise<{ ok: boolean; conflict?: boolean }> {
  const id = Number(cleanId(String(orderId)))
  if (!Number.isFinite(id)) return { ok: false }
  const nextCourierNum =
    nextCourierId != null && nextCourierId !== '' ? Number(nextCourierId) : null
  const result: any = await db.execute(
    sql`UPDATE orders SET
      courier_id = ${nextCourierNum != null && Number.isFinite(nextCourierNum) ? nextCourierNum : null},
      courier_offered_at = ${nextOfferedAt},
      rejected_courier_ids = ${JSON.stringify(rejectedCourierIds)},
      updated_at = ${new Date()}
      WHERE id = ${id} AND courier_offered_at = ${expectedOfferedAt}`
  )
  const affected = result?.affectedRows ?? result?.[0]?.affectedRows ?? 0
  if (affected === 0) return { ok: false, conflict: true }
  return { ok: true }
}

/** Batal otomatis pesanan QRIS pending (CAS: hanya bila masih pending & belum dibayar). */
export async function cancelPendingQrisOrder(
  orderId: string | number,
  reason: string
): Promise<{ ok: boolean; conflict?: boolean }> {
  const id = Number(cleanId(String(orderId)))
  if (!Number.isFinite(id)) return { ok: false }
  const result: any = await db.execute(
    sql`UPDATE orders SET
      status = 'cancelled',
      auto_resolution_reason = ${reason},
      courier_offered_at = NULL,
      updated_at = ${new Date()}
      WHERE id = ${id} AND status = 'pending' AND payment_method = 'qris' AND payment_status != 'paid'`
  )
  const affected = result?.affectedRows ?? result?.[0]?.affectedRows ?? 0
  if (affected === 0) return { ok: false, conflict: true }
  return { ok: true }
}

/** Klaim darurat pembeli "Saya Sudah Transfer QRIS" dengan guard maks 3x & cooldown 5 menit. */
export async function claimQrisPaymentTx(
  orderNumber: string,
  options: { maxClaims?: number; cooldownMs?: number; now?: Date } = {}
): Promise<
  | {
      ok: true
      order: {
        id: number
        orderNumber: string
        customerName: string
        totalAmount: number
        createdAt: string | null
        qrisClaimedAt: string
        qrisClaimCount: number
      }
    }
  | { ok: false; error: string; retryAfterSeconds?: number; maxReached?: boolean }
> {
  const maxClaims = options.maxClaims ?? 3
  const cooldownMs = options.cooldownMs ?? 5 * 60 * 1000
  const now = options.now ?? new Date()

  const [row] = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      totalAmount: orders.totalAmount,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      status: orders.status,
      qrisClaimedAt: orders.qrisClaimedAt,
      qrisClaimCount: orders.qrisClaimCount,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .where(eq(orders.orderNumber, orderNumber))
    .limit(1)

  if (!row) return { ok: false, error: 'Pesanan tidak ditemukan.' }
  if (row.paymentMethod !== 'qris') return { ok: false, error: 'Pesanan ini bukan pembayaran QRIS.' }
  if (row.paymentStatus === 'paid') return { ok: false, error: 'Pembayaran QRIS sudah diverifikasi lunas.' }
  if (row.status !== 'pending') return { ok: false, error: 'Pesanan sudah tidak dalam status menunggu pembayaran.' }

  const currentCount = Number(row.qrisClaimCount ?? 0)
  if (currentCount >= maxClaims) {
    return {
      ok: false,
      maxReached: true,
      error: `Batas pengingat darurat (${maxClaims}x) sudah tercapai. Silakan gunakan tombol Chat WA Admin.`,
    }
  }

  if (row.qrisClaimedAt) {
    const elapsedMs = now.getTime() - new Date(row.qrisClaimedAt).getTime()
    if (elapsedMs < cooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / 1000))
      const mins = Math.ceil(retryAfterSeconds / 60)
      return {
        ok: false,
        retryAfterSeconds,
        error: `Pengingat baru saja dikirim. Silakan coba lagi dalam ${mins} menit atau gunakan tombol Chat WA Admin.`,
      }
    }
  }

  const nextCount = currentCount + 1
  const cutoffDate = new Date(now.getTime() - cooldownMs)
  const result: any = await db.execute(
    sql`UPDATE orders SET
      qris_claimed_at = ${now},
      qris_claim_count = qris_claim_count + 1,
      updated_at = ${now}
      WHERE id = ${row.id}
        AND status = 'pending'
        AND payment_method = 'qris'
        AND payment_status != 'paid'
        AND qris_claim_count < ${maxClaims}
        AND (qris_claimed_at IS NULL OR qris_claimed_at <= ${cutoffDate})`
  )
  const affected = result?.affectedRows ?? result?.[0]?.affectedRows ?? 0
  if (affected === 0) {
    return {
      ok: false,
      error: 'Status pesanan baru saja berubah atau pengingat baru dikirim. Silakan segarkan halaman.',
    }
  }

  return {
    ok: true,
    order: {
      id: row.id,
      orderNumber: row.orderNumber,
      customerName: row.customerName,
      totalAmount: n(row.totalAmount) ?? 0,
      createdAt: iso(row.createdAt),
      qrisClaimedAt: now.toISOString(),
      qrisClaimCount: nextCount,
    },
  }
}

/** Klaim atomik pengiriman 1x pengingat otomatis QRIS menit ke-10. */
export async function markQrisReminder10SentTx(orderId: string | number): Promise<boolean> {
  const id = Number(cleanId(String(orderId)))
  if (!Number.isFinite(id)) return false
  const now = new Date()
  const result: any = await db.execute(
    sql`UPDATE orders SET
      qris_reminder_10_sent_at = ${now},
      updated_at = ${now}
      WHERE id = ${id}
        AND status = 'pending'
        AND payment_method = 'qris'
        AND payment_status != 'paid'
        AND qris_reminder_10_sent_at IS NULL`
  )
  const affected = result?.affectedRows ?? result?.[0]?.affectedRows ?? 0
  return affected > 0
}

/** Inkrementasi rekor transaksi pembeli (auto-complete SOP). */
export async function incrementCustomerSuccessfulOrders(
  customerId: string | number
): Promise<void> {
  const id = Number(cleanId(String(customerId)))
  if (!Number.isFinite(id)) return
  await db
    .update(customers)
    .set({ successfulOrders: sql`successful_orders + 1` })
    .where(eq(customers.id, id))
}

/** Catat waktu terakhir SOP berjalan (distribusi lock 9 menit antar worker). */
export async function updateSopLastRunAt(ranAt: Date): Promise<void> {
  await db
    .update(appSettings)
    .set({ sopLastRunAt: ranAt })
    .where(eq(appSettings.id, 1))
}

// ---------------------------------------------------------------------------
// Gateway WhatsApp (Fonnte): token dikelola dari menu Admin
// ---------------------------------------------------------------------------

export async function getFonnteSettings(): Promise<{ token: string | null }> {
  const [row] = await db
    .select({ fonnteToken: appSettings.fonnteToken })
    .from(appSettings)
    .where(eq(appSettings.id, 1))
    .limit(1)
  return { token: row?.fonnteToken ?? null }
}

export async function updateFonnteSettings(input: {
  token?: string | null
}): Promise<void> {
  if (input.token === undefined) return
  await db
    .update(appSettings)
    .set({ fonnteToken: input.token || null })
    .where(eq(appSettings.id, 1))
}

/**
 * Salin `FONNTE_TOKEN` dari environment ke DB, hanya bila kolomnya masih kosong
 * dan `SEED_FONNTE_TOKEN` memang dinyalakan.
 *
 * Fail-closed: tanpa flag eksplisit tidak ada yang ditulis, sehingga token yang
 * sudah diisi lewat panel admin tidak pernah tertimpa diam-diam oleh seed.
 */
export async function seedFonnteTokenFromEnv(): Promise<boolean> {
  if (process.env.SEED_FONNTE_TOKEN !== 'true') return false

  const token = (process.env.FONNTE_TOKEN || process.env.FONNTE_API_TOKEN || '').trim()
  if (!token) return false

  const current = await getFonnteSettings()
  if (current.token) return false

  await updateFonnteSettings({ token })
  return true
}

// ---------------------------------------------------------------------------
// Fase 3: Settlement kas kurir harian
// ---------------------------------------------------------------------------

export interface SettlementCourierRow {
  _id: string
  name: string
  phone: string
  isActive: boolean
  status: string
  customFloatCash: number | null
  isSettlementBlocked: boolean
}

export async function fetchSettlementCouriers(): Promise<SettlementCourierRow[]> {
  const rows = await db
    .select({
      id: couriers.id,
      name: couriers.name,
      phone: couriers.phone,
      isActive: couriers.isActive,
      status: couriers.status,
      customFloatCash: couriers.customFloatCash,
      isSettlementBlocked: couriers.isSettlementBlocked,
    })
    .from(couriers)
  return rows.map((r) => ({
    _id: String(r.id),
    name: r.name,
    phone: r.phone,
    isActive: b(r.isActive),
    status: r.status,
    customFloatCash: n(r.customFloatCash),
    isSettlementBlocked: b(r.isSettlementBlocked),
  }))
}

export interface UnsettledCompletedOrder {
  _id: string
  orderNumber: string
  orderCategory: string
  paymentMethod: string
  totalAmount: number
  shippingFee: number | null
  productSubtotal: number | null
  courierCommissionAmount: number | null
  kalurahanFeeAmount: number | null
  exceededFloatCash: boolean
  completedAt: string | null
  _updatedAt: string | null
  _createdAt: string | null
  courierId: string
  items: Array<{ price: number; sellerPrice: number | null; quantity: number }>
}

/** Order completed yang belum masuk buku settlement (belum punya settlement_id). */
export async function fetchUnsettledCompletedOrders(): Promise<UnsettledCompletedOrder[]> {
  const orderRows = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      orderCategory: orders.orderCategory,
      paymentMethod: orders.paymentMethod,
      totalAmount: orders.totalAmount,
      shippingFee: orders.shippingFee,
      productSubtotal: orders.productSubtotal,
      courierCommissionAmount: orders.courierCommissionAmount,
      kalurahanFeeAmount: orders.kalurahanFeeAmount,
      exceededFloatCash: orders.exceededFloatCash,
      completedAt: orders.completedAt,
      updatedAt: orders.updatedAt,
      createdAt: orders.createdAt,
      courierId: orders.courierId,
    })
    .from(orders)
    .where(
      sql`status = 'completed' AND order_category != 'service' AND settlement_id IS NULL AND courier_id IS NOT NULL`
    )

  if (orderRows.length === 0) return []

  const itemRows = await db
    .select({
      orderId: orderItems.orderId,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .where(and(inArray(orderItems.orderId, orderRows.map((r) => r.id)), isNull(orderItems.cancelledAt)))

  const itemsByOrder = new Map<number, UnsettledCompletedOrder['items']>()
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) || []
    list.push({
      price: Number(it.price || 0),
      sellerPrice: n(it.sellerPrice),
      quantity: it.quantity,
    })
    itemsByOrder.set(it.orderId, list)
  }

  return orderRows.map((r) => ({
    _id: String(r.id),
    orderNumber: r.orderNumber,
    orderCategory: r.orderCategory,
    paymentMethod: r.paymentMethod,
    totalAmount: n(r.totalAmount) ?? 0,
    shippingFee: n(r.shippingFee),
    productSubtotal: n(r.productSubtotal),
    courierCommissionAmount: n(r.courierCommissionAmount),
    kalurahanFeeAmount: n(r.kalurahanFeeAmount),
    exceededFloatCash: b(r.exceededFloatCash),
    completedAt: iso(r.completedAt),
    _updatedAt: iso(r.updatedAt),
    _createdAt: iso(r.createdAt),
    courierId: String(r.courierId),
    items: itemsByOrder.get(r.id) || [],
  }))
}

export interface ActiveSettlementRow {
  _id: string
  legacyId: string | null
  periodKey: string
  courierId: string | null
  courierName: string | null
  courierPhone: string | null
  cutoffAt: string | null
  dueAt: string | null
  openingFloatCash: number | null
  orderCount: number
  orderNumbers: string[]
  codOrderTotal: number | null
  qrisOrderTotal: number | null
  sellerCashPaid: number | null
  courierCommissionTotal: number | null
  kalurahanFeeTotal: number | null
  endingCashInHand: number | null
  kurirOutOfPocket: number | null
  netContinueNextDay: number | null
  netFullClose: number | null
  status: string
  warning24SentAt: string | null
  blocked48SentAt: string | null
}

function mapSettlementRow(r: typeof courierSettlements.$inferSelect): ActiveSettlementRow {
  let orderNumbers: string[] = []
  if (Array.isArray(r.orderNumbers)) {
    orderNumbers = r.orderNumbers.map((v: unknown) => String(v))
  } else if (typeof r.orderNumbers === 'string') {
    try {
      const parsed = JSON.parse(r.orderNumbers)
      if (Array.isArray(parsed)) orderNumbers = parsed.map((v: unknown) => String(v))
    } catch {
      orderNumbers = []
    }
  }
  return {
    _id: String(r.id),
    legacyId: r.legacyId ?? null,
    periodKey: r.periodKey,
    courierId: r.courierId != null ? String(r.courierId) : null,
    courierName: r.courierName,
    courierPhone: r.courierPhone,
    cutoffAt: iso(r.cutoffAt),
    dueAt: iso(r.dueAt),
    openingFloatCash: n(r.openingFloatCash),
    orderCount: r.orderCount,
    orderNumbers,
    codOrderTotal: n(r.codOrderTotal),
    qrisOrderTotal: n(r.qrisOrderTotal),
    sellerCashPaid: n(r.sellerCashPaid),
    courierCommissionTotal: n(r.courierCommissionTotal),
    kalurahanFeeTotal: n(r.kalurahanFeeTotal),
    endingCashInHand: n(r.endingCashInHand),
    kurirOutOfPocket: n(r.kurirOutOfPocket),
    netContinueNextDay: n(r.netContinueNextDay),
    netFullClose: n(r.netFullClose),
    status: r.status,
    warning24SentAt: iso(r.warning24SentAt),
    blocked48SentAt: iso(r.blocked48SentAt),
  }
}

/** Settlement aktif (belum 'settled') untuk pemantauan 24j/48j. */
export async function fetchActiveSettlements(): Promise<ActiveSettlementRow[]> {
  const rows = await db
    .select()
    .from(courierSettlements)
    .where(sql`status != 'settled'`)
  return rows.map(mapSettlementRow)
}

export interface InsertSettlementInput {
  legacyId: string
  periodKey: string
  courierId: number
  courierName: string
  courierPhone: string
  cutoffAt: Date
  dueAt: Date
  openingFloatCash: number
  orderCount: number
  orderNumbers: string[]
  codOrderTotal: number
  qrisOrderTotal: number
  sellerCashPaid: number
  courierCommissionTotal: number
  kalurahanFeeTotal: number
  endingCashInHand: number
  kurirOutOfPocket: number
  netContinueNextDay: number
  netFullClose: number
  status: string
}

export async function insertCourierSettlement(
  input: InsertSettlementInput
): Promise<string> {
  const findExistingId = async (): Promise<string | null> => {
    const existing = await db
      .select({ id: courierSettlements.id })
      .from(courierSettlements)
      .where(
        sql`${courierSettlements.legacyId} = ${input.legacyId} OR (${courierSettlements.courierId} = ${input.courierId} AND ${courierSettlements.periodKey} = ${input.periodKey})`
      )
      .limit(1)
    return existing[0] ? String(existing[0].id) : null
  }

  const alreadyId = await findExistingId()
  if (alreadyId) return alreadyId

  try {
    const insRes: any = await db.insert(courierSettlements).values({
      legacyId: input.legacyId,
      periodKey: input.periodKey,
      courierId: input.courierId,
      courierName: input.courierName,
      courierPhone: input.courierPhone,
      cutoffAt: input.cutoffAt,
      dueAt: input.dueAt,
      openingFloatCash: String(input.openingFloatCash),
      orderCount: input.orderCount,
      orderNumbers: JSON.stringify(input.orderNumbers),
      codOrderTotal: String(input.codOrderTotal),
      qrisOrderTotal: String(input.qrisOrderTotal),
      sellerCashPaid: String(input.sellerCashPaid),
      courierCommissionTotal: String(input.courierCommissionTotal),
      kalurahanFeeTotal: String(input.kalurahanFeeTotal),
      endingCashInHand: String(input.endingCashInHand),
      kurirOutOfPocket: String(input.kurirOutOfPocket),
      netContinueNextDay: String(input.netContinueNextDay),
      netFullClose: String(input.netFullClose),
      status: input.status,
      createdAt: new Date(),
    })
    const id = Number(insRes?.insertId ?? insRes?.[0]?.insertId)
    if (!Number.isFinite(id)) {
      throw new Error('Gagal membuat settlement: insertId tidak valid')
    }
    return String(id)
  } catch (err: any) {
    const code = err?.code || err?.cause?.code
    if (code === 'ER_DUP_ENTRY') {
      const existingId = await findExistingId()
      if (existingId) return existingId
    }
    throw err
  }
}

/** Tandai order yang sudah masuk buku settlement tertentu. */
export async function attachSettlementToOrders(
  settlementId: string,
  orderIds: Array<string | number>
): Promise<void> {
  const ids = orderIds.map((v) => Number(v)).filter((v) => Number.isFinite(v))
  if (ids.length === 0) return
  await db
    .update(orders)
    .set({ settlementId })
    .where(inArray(orders.id, ids))
}

/** Update status/timestamp peringatan settlement (CAS ringan tanpa guard). */
export async function updateSettlementFields(
  settlementDbId: string | number,
  fields: {
    status?: string
    warning24SentAt?: Date | null
    blocked48SentAt?: Date | null
  }
): Promise<void> {
  const id = Number(settlementDbId)
  if (!Number.isFinite(id)) return
  const updates: Record<string, unknown> = {}
  if (fields.status !== undefined) updates.status = fields.status
  if ('warning24SentAt' in fields) updates.warning24SentAt = fields.warning24SentAt ?? null
  if ('blocked48SentAt' in fields) updates.blocked48SentAt = fields.blocked48SentAt ?? null
  if (Object.keys(updates).length === 0) return
  await db.update(courierSettlements).set(updates).where(eq(courierSettlements.id, id))
}

/** Blokir/buka blokir antrean kurir akibat tunggakan kas > 48 jam. */
export async function setCourierSettlementBlocked(
  courierId: string | number,
  blocked: boolean,
  reason: string
): Promise<void> {
  const id = Number(cleanId(String(courierId)))
  if (!Number.isFinite(id)) return
  await db
    .update(couriers)
    .set({
      isSettlementBlocked: blocked,
      settlementBlockedReason: blocked ? reason : '',
    })
    .where(eq(couriers.id, id))
}