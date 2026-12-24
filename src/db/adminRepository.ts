/**
 * Repository layer Admin (Fase 4.1): pengganti seluruh akses writeClient Sanity
 * di src/app/actions/admin.ts. Bentuk data dikembalikan identik dengan proyeksi
 * GROQ lama agar komponen UI tidak perlu diubah.
 */
import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  appSettings,
  articles,
  banners,
  categories,
  courierSettlements,
  couriers,
  customers,
  incubatorSettings,
  incubatorServices,
  orderItems,
  orders,
  productCategories,
  products,
  reviews,
  serviceCategories,
  services,
  vendors,
} from '@/db/schema'
import { utcPeriodStart } from '@/lib/courierFinanceEngine'

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))
const b = (v: unknown): boolean => !!v
const iso = (v: unknown): string | null =>
  v === null || v === undefined ? null : new Date(v as any).toISOString()

/** Ukuran halaman default daftar pesanan. */
export const ORDER_PAGE_SIZE = 25

// ---------------------------------------------------------------------------
// Pembacaan: daftar pesanan (Pusat Kendali)
// ---------------------------------------------------------------------------

export interface AdminOrderItemView {
  _key: string
  quantity: number
  price: number | null
  sellerPrice?: number | null
  note: string | null
  product: {
    _id: string | null
    name: string
    vendorName: string | null
    vendorPhone: string | null
  }
}

/**
 * Saringan daftar pesanan yang dipakai bersama oleh paginasi dan ekspor CSV.
 * Dipetakan ke SQL supaya jumlah baris yang dikirim ke browser terbatas,
 * sementara angka ringkasan tetap dihitung dari seluruh pesanan.
 */
export interface AdminOrderListQuery {
  page?: number
  pageSize?: number
  statusFilter?: string
  periodFilter?: 'all' | 'today' | 'week' | 'month'
  selectedMonth?: string
  search?: string
  hideTestOrders?: boolean
  sopStuckWarningHours?: number
}

/** Terjemahkan saringan panel admin ke kondisi SQL. Satu-satunya tempat aturannya. */
function buildOrderListFilters(q: AdminOrderListQuery) {
  const conditions = []

  if (q.hideTestOrders) {
    conditions.push(sql`LOWER(${orders.customerName}) NOT LIKE '%test%'`)
  }

  if (q.periodFilter && q.periodFilter !== 'all') {
    conditions.push(sql`${orders.createdAt} >= ${utcPeriodStart(q.periodFilter, Date.now())}`)
  }

  if (q.selectedMonth && q.selectedMonth !== 'all') {
    conditions.push(sql`DATE_FORMAT(${orders.createdAt}, '%Y-%m') = ${q.selectedMonth}`)
  }

  const activeStatuses = ['accepted', 'processing', 'shipped', 'delivering', 'delivered']
  switch (q.statusFilter) {
    case 'needs_action':
      conditions.push(
        sql`(
          (${orders.paymentMethod} = 'qris' AND ${orders.paymentStatus} = 'unpaid' AND ${orders.status} <> 'cancelled')
          OR ${orders.status} = 'pending'
        )`
      )
      break
    case 'pending_qris':
      conditions.push(
        sql`(${orders.paymentMethod} = 'qris' AND ${orders.paymentStatus} = 'unpaid' AND ${orders.status} <> 'cancelled')`
      )
      break
    case 'pending_cod':
      conditions.push(sql`(${orders.paymentMethod} <> 'qris' AND ${orders.status} = 'pending')`)
      break
    case 'active_delivery':
      conditions.push(inArray(orders.status, activeStatuses))
      break
    case 'missing_courier':
      conditions.push(
        sql`(
          ${inArray(orders.status, activeStatuses)}
          AND ${orders.orderCategory} <> 'service'
          AND ${orders.courierId} IS NULL
        )`
      )
      break
    case 'stuck': {
      const hours = Math.max(0, Number(q.sopStuckWarningHours ?? 24))
      conditions.push(
        sql`(
          ${inArray(orders.status, activeStatuses)}
          AND TIMESTAMPDIFF(HOUR, COALESCE(${orders.updatedAt}, ${orders.createdAt}), UTC_TIMESTAMP()) >= ${hours}
        )`
      )
      break
    }
    case 'refund_pending':
      conditions.push(
        sql`(
          ${orders.paymentMethod} = 'qris'
          AND (${orders.paymentStatus} = 'refund_pending' OR (${orders.status} = 'cancelled' AND ${orders.paymentStatus} = 'paid'))
        )`
      )
      break
    case 'completed':
      conditions.push(sql`${orders.status} = 'completed'`)
      break
    case 'problem':
      conditions.push(sql`${orders.status} IN ('problem', 'cancelled')`)
      break
  }

  const term = (q.search || '').trim()
  if (term) {
    const like = `%${term}%`
    conditions.push(
      sql`(
        LOWER(${orders.orderNumber}) LIKE LOWER(${like})
        OR LOWER(${orders.customerName}) LIKE LOWER(${like})
        OR LOWER(${orders.customerPhone}) LIKE LOWER(${like})
        OR LOWER(${orders.deliveryAddress}) LIKE LOWER(${like})
        OR LOWER(${couriers.name}) LIKE LOWER(${like})
        OR EXISTS (
          SELECT 1 FROM order_items oi
          JOIN products p ON p.id = oi.product_id
          LEFT JOIN vendors v ON v.id = p.vendor_id
          WHERE oi.order_id = ${orders.id}
            AND (LOWER(p.name) LIKE LOWER(${like}) OR LOWER(v.name) LIKE LOWER(${like}))
        )
      )`
    )
  }

  return conditions
}

export interface AdminOrderView {
  _id: string
  orderNumber: string
  orderCategory: string
  _createdAt: string | null
  _updatedAt: string | null
  customerName: string
  customerPhone: string
  deliveryAddress: string
  totalAmount: number | null
  shippingFee: number | null
  refundAmount: number | null
  shippingDistanceKm: number | null
  isDistanceBasedShipping: boolean
  paymentMethod: string
  paymentStatus: string
  qrisClaimedAt: string | null
  qrisClaimCount: number
  status: string
  courierOfferedAt: string | null
  courierNotes: string | null
  autoResolutionReason: string | null
  cancellationReason: string | null
  refundRequestedAt: string | null
  refundedAt: string | null
  refundNote: string | null
  completedAt: string | null
  productSubtotal: number | null
  courierCommissionAmount: number | null
  kalurahanFeeAmount: number | null
  exceededFloatCash: boolean
  settlementId: string | null
  serviceDate: string | null
  serviceItem: {
    _id: string | null
    name: string
    price: number | null
    vendorName: string | null
    vendorPhone: string | null
  } | null
  items: AdminOrderItemView[]
  courier: { _id: string | null; name: string; phone: string | null } | null
}

export type AdminOrderRow = {
  o: typeof orders.$inferSelect
  c: typeof couriers.$inferSelect | null
  svc: typeof services.$inferSelect | null
  svcVendor: typeof vendors.$inferSelect | null
}

/** Ubah baris mentah menjadi tampilan admin. Dipakai bersama oleh daftar penuh dan paginasi. */
export async function mapAdminOrderRows(orderRows: AdminOrderRow[]): Promise<AdminOrderView[]> {
  if (orderRows.length === 0) return []

  const itemRows = await db
    .select({
      id: orderItems.id,
      orderId: orderItems.orderId,
      quantity: orderItems.quantity,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      note: orderItems.note,
      productNameSnapshot: orderItems.productNameSnapshot,
      vendorNameSnapshot: orderItems.vendorNameSnapshot,
      p: products,
      pVendor: vendors,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .where(inArray(orderItems.orderId, orderRows.map((r) => r.o.id)))

  const itemsByOrder = new Map<number, AdminOrderItemView[]>()
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) || []
    list.push({
      _key: String(it.id),
      quantity: it.quantity,
      price: n(it.price),
      sellerPrice: n(it.sellerPrice),
      note: it.note,
      product: it.p
        ? {
            _id: String(it.p.id),
            name: it.p.name,
            vendorName: it.pVendor?.name ?? null,
            vendorPhone: it.pVendor?.phone ?? null,
          }
        : {
            _id: null,
            name: it.productNameSnapshot || 'Produk',
            vendorName: it.vendorNameSnapshot,
            vendorPhone: null,
          },
    })
    itemsByOrder.set(it.orderId, list)
  }

  return orderRows.map(({ o, c, svc, svcVendor }) => ({
    _id: String(o.id),
    orderNumber: o.orderNumber,
    orderCategory: o.orderCategory,
    _createdAt: iso(o.createdAt),
    _updatedAt: iso(o.updatedAt),
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    deliveryAddress: o.deliveryAddress,
    totalAmount: n(o.totalAmount),
    shippingFee: n(o.shippingFee),
    refundAmount: n(o.refundAmount),
    shippingDistanceKm: n(o.shippingDistanceKm),
    isDistanceBasedShipping: b(o.isDistanceBasedShipping),
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    qrisClaimedAt: iso(o.qrisClaimedAt),
    qrisClaimCount: Number(o.qrisClaimCount ?? 0),
    status: o.status,
    courierOfferedAt: iso(o.courierOfferedAt),
    courierNotes: o.courierNotes,
    autoResolutionReason: o.autoResolutionReason,
    cancellationReason: o.cancellationReason,
    refundRequestedAt: iso(o.refundRequestedAt),
    refundedAt: iso(o.refundedAt),
    refundNote: o.refundNote,
    completedAt: iso(o.completedAt),
    productSubtotal: n(o.productSubtotal),
    courierCommissionAmount: n(o.courierCommissionAmount),
    kalurahanFeeAmount: n(o.kalurahanFeeAmount),
    exceededFloatCash: b(o.exceededFloatCash),
    settlementId: o.settlementId,
    serviceDate: iso(o.serviceDate),
    serviceItem: svc
      ? {
          _id: String(svc.id),
          name: svc.name,
          price: n(svc.price),
          vendorName: svcVendor?.name ?? null,
          vendorPhone: svcVendor?.phone ?? null,
        }
      : o.serviceNameSnapshot
        ? {
            _id: null,
            name: o.serviceNameSnapshot,
            price: n(o.productSubtotal),
            vendorName: o.vendorNameSnapshot,
            vendorPhone: null,
          }
        : null,
    items: itemsByOrder.get(o.id) || [],
    courier: c
      ? { _id: String(c.id), name: c.name, phone: c.phone }
      : o.courierNameSnapshot
        ? { _id: null, name: o.courierNameSnapshot, phone: null }
        : null,
  }))
}

function selectOrderBase() {
  return db
    .select({ o: orders, c: couriers, svc: services, svcVendor: vendors })
    .from(orders)
    .leftJoin(couriers, eq(orders.courierId, couriers.id))
    .leftJoin(services, eq(orders.serviceId, services.id))
    .leftJoin(vendors, eq(services.vendorId, vendors.id))
}

/**
 * Satu halaman daftar pesanan. Jumlah baris yang dikirim ke browser dibatasi,
 * sementara `total` dihitung dari seluruh baris yang cocok dengan saringan.
 */
export async function fetchAdminOrdersPage(
  q: AdminOrderListQuery
): Promise<AdminPage<AdminOrderView>> {
  const page = Math.max(1, Math.floor(Number(q.page) || 1))
  const pageSize = Math.max(1, Math.floor(Number(q.pageSize) || ORDER_PAGE_SIZE))
  const conditions = buildOrderListFilters(q)
  const where = conditions.length ? sql.join(conditions, sql` AND `) : undefined

  const [rows, countRows] = await Promise.all([
    selectOrderBase()
      .where(where)
      .orderBy(desc(orders.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: sql<number>`COUNT(*)` }).from(orders).where(where),
  ])

  return {
    items: await mapAdminOrderRows(rows),
    total: Number(countRows[0]?.total ?? 0),
    page,
    pageSize,
  }
}

/**
 * Jumlah pesanan yang perlu tindakan, untuk lencana navigasi. Hanya satu angka,
 * jadi tidak perlu memuat barisnya.
 */
export async function countAdminOrdersNeedingAction(): Promise<number> {
  const [row] = await db
    .select({
      total: sql<number>`SUM(CASE WHEN (${orders.paymentMethod} = 'qris' AND ${orders.paymentStatus} = 'unpaid' AND ${orders.status} <> 'cancelled') OR ${orders.status} = 'pending' THEN 1 ELSE 0 END)`,
    })
    .from(orders)
  return Number(row?.total ?? 0)
}

/** Periode laporan kas: harian, bulanan, atau tahunan. */
export interface AdminReportPeriod {
  type: 'daily' | 'monthly' | 'yearly'
  code: string
}

/**
 * Pesanan yang dibutuhkan Tab Keuangan: yang sedang berjalan, yang sudah selesai
 * tapi belum dibukukan, dan yang selesai pada periode laporan yang sedang
 * dilihat. Riwayat selesai di luar itu tidak dikirim ke browser — dulu seluruh
 * riwayat ikut dimuat hanya untuk mengisi laporan kas.
 *
 * Perbandingan tanggal memakai kolom yang sudah tersimpan dalam waktu WIB, jadi
 * `DATE()`/`YEAR()` cocok dengan periode yang dipilih admin.
 */
export async function fetchAdminFinanceOrders(
  report?: AdminReportPeriod
): Promise<{ orders: AdminOrderView[]; years: string[] }> {
  const activeStatuses = ['accepted', 'processing', 'shipped', 'delivering', 'delivered']
  const conditions = [
    inArray(orders.status, activeStatuses),
    sql`(${orders.status} = 'completed' AND ${orders.settlementId} IS NULL)`,
  ]

  if (report?.code) {
    const periodCondition =
      report.type === 'daily'
        ? sql`DATE(${orders.completedAt}) = ${report.code}`
        : report.type === 'monthly'
          ? sql`DATE_FORMAT(${orders.completedAt}, '%Y-%m') = ${report.code}`
          : sql`YEAR(${orders.completedAt}) = ${Number(report.code)}`
    conditions.push(
      sql`(${orders.status} = 'completed' AND ${periodCondition})`
    )
  }

  const [rows, yearRows] = await Promise.all([
    selectOrderBase()
      .where(sql.join(conditions, sql` OR `))
      .orderBy(desc(orders.createdAt)),
    db
      .select({ key: sql<string>`YEAR(${orders.completedAt})` })
      .from(orders)
      .where(isNotNull(orders.completedAt))
      .groupBy(sql`YEAR(${orders.completedAt})`),
  ])

  return {
    orders: await mapAdminOrderRows(rows),
    years: yearRows.map((y) => String(y.key)),
  }
}

export interface AdminOrderSummary {
  needsAction: number
  pendingQris: number
  pendingCod: number
  activeDelivery: number
  missingCourier: number
  stuck: number
  completed: number
  completedOmzet: number
  problem: number
  refundPending: number
  sopEligible: number
  months: Array<{ key: string; label: string }>
  years: string[]
  /** Pesanan aktif yang mengunci kurir, untuk indikator "sedang tugas". */
  busyOrders: Array<{
    _id: string
    orderNumber: string
    status: string
    orderCategory: string | null
    courierId: string
  }>
}

/** Status yang bisa menghasilkan kandidat SOP — sisanya pasti tidak dihitung. */
const SOP_ELIGIBLE_STATUSES = [
  'pending',
  'accepted',
  'processing',
  'shipped',
  'delivering',
  'delivered',
]

/**
 * Angka ringkasan dihitung di SQL dengan agregasi bersyarat, jadi halaman
 * tidak perlu memuat seluruh riwayat pesanan hanya untuk mengisi kartu KPI.
 * Aturannya sengaja ditaruh bersebelahan dengan `buildOrderListFilters` supaya
 * angka ringkasan dan hasil saringan tidak pernah berbeda makna.
 */
export async function fetchAdminOrderSummary(sop: {
  sopStuckWarningHours?: number
  sopPendingCancelHours?: number
  sopDeliveredCompleteHours?: number
  sopProcessingCancelHours?: number
  sopQrisTimeoutMinutes?: number
} = {}): Promise<AdminOrderSummary> {
  const stuckHours = Math.max(0, Number(sop.sopStuckWarningHours) || 4)
  const activeStatuses = ['accepted', 'processing', 'shipped', 'delivering', 'delivered']

  const [agg] = await db
    .select({
      pendingQris: sql<number>`SUM(CASE WHEN ${orders.paymentMethod} = 'qris' AND ${orders.paymentStatus} = 'unpaid' AND ${orders.status} <> 'cancelled' THEN 1 ELSE 0 END)`,
      pendingCod: sql<number>`SUM(CASE WHEN ${orders.status} = 'pending' AND NOT (${orders.paymentMethod} = 'qris' AND ${orders.paymentStatus} = 'unpaid') THEN 1 ELSE 0 END)`,
      activeDelivery: sql<number>`SUM(CASE WHEN ${inArray(orders.status, activeStatuses)} THEN 1 ELSE 0 END)`,
      missingCourier: sql<number>`SUM(CASE WHEN ${inArray(orders.status, activeStatuses)} AND ${orders.orderCategory} <> 'service' AND ${orders.courierId} IS NULL THEN 1 ELSE 0 END)`,
      stuck: sql<number>`SUM(CASE WHEN ${inArray(orders.status, activeStatuses)} AND TIMESTAMPDIFF(HOUR, COALESCE(${orders.updatedAt}, ${orders.createdAt}), UTC_TIMESTAMP()) >= ${stuckHours} THEN 1 ELSE 0 END)`,
      completed: sql<number>`SUM(CASE WHEN ${orders.status} = 'completed' THEN 1 ELSE 0 END)`,
      completedOmzet: sql<number>`COALESCE(SUM(CASE WHEN ${orders.status} = 'completed' THEN ${orders.totalAmount} ELSE 0 END), 0)`,
      problem: sql<number>`SUM(CASE WHEN ${orders.status} IN ('problem', 'cancelled') THEN 1 ELSE 0 END)`,
      refundPending: sql<number>`SUM(CASE WHEN ${orders.paymentMethod} = 'qris' AND (${orders.paymentStatus} = 'refund_pending' OR (${orders.status} = 'cancelled' AND ${orders.paymentStatus} = 'paid')) THEN 1 ELSE 0 END)`,
    })
    .from(orders)

  // Hitung SOP memakai klasifier yang sama dengan aksi otomatis, bukan salinan
  // aturan kedua. Hanya status yang mungkin menghasilkan kandidat yang dibaca.
  const sopRows = await db
    .select({
      _id: orders.id,
      orderNumber: orders.orderNumber,
      customerName: orders.customerName,
      customerPhone: orders.customerPhone,
      customerId: orders.customerId,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      totalAmount: orders.totalAmount,
      status: orders.status,
      _createdAt: orders.createdAt,
      _updatedAt: orders.updatedAt,
    })
    .from(orders)
    .where(inArray(orders.status, SOP_ELIGIBLE_STATUSES))

  const classifier = await import('@/lib/sopClassifier')
  const sopEligible = sopRows.filter((o) =>
    classifier.classifyOrderForSop(o, sop as any)
  ).length

  const [months, years] = await Promise.all([
    db
      .select({ key: sql<string>`DATE_FORMAT(${orders.createdAt}, '%Y-%m')` })
      .from(orders)
      .groupBy(sql`DATE_FORMAT(${orders.createdAt}, '%Y-%m')`),
    db
      .select({ key: sql<string>`DATE_FORMAT(${orders.completedAt}, '%Y')` })
      .from(orders)
      .where(isNotNull(orders.completedAt))
      .groupBy(sql`DATE_FORMAT(${orders.completedAt}, '%Y')`),
  ])

  // Indikator "kurir sedang tugas" harus melihat seluruh pesanan aktif. Kalau
  // dihitung dari halaman yang sedang tampil, kurir yang sedang menempati
  // pesanan di halaman lain akan tampak tersedia.
  const busyRows = await db
    .select({
      _id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      orderCategory: orders.orderCategory,
      courierId: orders.courierId,
    })
    .from(orders)
    .where(
      sql`${inArray(orders.status, activeStatuses)} AND ${orders.courierId} IS NOT NULL`
    )
  const busyOrders = busyRows.map((r) => ({
    _id: String(r._id),
    orderNumber: r.orderNumber,
    status: r.status,
    orderCategory: r.orderCategory ?? null,
    courierId: String(r.courierId),
  }))

  return {
    needsAction: Number(agg?.pendingQris ?? 0) + Number(agg?.pendingCod ?? 0),
    pendingQris: Number(agg?.pendingQris ?? 0),
    pendingCod: Number(agg?.pendingCod ?? 0),
    activeDelivery: Number(agg?.activeDelivery ?? 0),
    missingCourier: Number(agg?.missingCourier ?? 0),
    stuck: Number(agg?.stuck ?? 0),
    completed: Number(agg?.completed ?? 0),
    completedOmzet: Number(agg?.completedOmzet ?? 0),
    problem: Number(agg?.problem ?? 0),
    refundPending: Number(agg?.refundPending ?? 0),
    sopEligible,
    months: months.map((m) => ({ key: m.key, label: formatMonthLabel(m.key) })),
    years: years.map((y) => y.key),
    busyOrders,
  }
}

/** Label bulan yang sama dengan yang dipakai daftar dropdown filter. */
function formatMonthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number)
  if (!y || !m) return key
  return new Date(y, m - 1, 1).toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  })
}

// ---------------------------------------------------------------------------
// Pembacaan: pesanan tunggal untuk aksi transisi (lengkap + koordinat vendor)
// ---------------------------------------------------------------------------

export interface AdminOrderForAction {
  _id: string
  _createdAt: string | null
  orderNumber: string
  orderCategory: string
  customerName: string
  customerPhone: string
  deliveryAddress: string
  /** Titik GPS tujuan (opsional) untuk tautan maps di pesan WA kurir. */
  destinationLat: number | null
  destinationLng: number | null
  totalAmount: number | null
  productSubtotal: number | null
  shippingFee: number | null
  refundAmount: number | null
  paymentMethod: string
  paymentStatus: string
  qrisClaimedAt: string | null
  qrisClaimCount: number
  status: string
  statusGuard: string
  processingAt: string | null
  acceptedAt: string | null
  courierOfferedAt: string | null
  courierId: string | null
  courierPhone: string | null
  courierName: string | null
  rejectedCourierIds: number[]
  estimatedPrepMinutes: number | null
  estimatedDeliveryMinutes: number | null
  items: Array<{
    quantity: number
    price: number | null
    note: string | null
    product: {
      _id: string
      name: string
      vendor: {
        _id: string
        name: string
        phone: string
        address: string | null
        latitude: number | null
        longitude: number | null
      } | null
    } | null
  }>
}

export async function fetchAdminOrderForAction(
  orderId: string | number
): Promise<AdminOrderForAction | null> {
  const id = Number(String(orderId).replace(/^drafts\./, ''))
  if (!Number.isFinite(id)) return null

  const [row] = await db
    .select({ o: orders, c: couriers })
    .from(orders)
    .leftJoin(couriers, eq(orders.courierId, couriers.id))
    .where(eq(orders.id, id))
    .limit(1)
  if (!row) return null
  const { o, c } = row

  const itemRows = await db
    .select({
      quantity: orderItems.quantity,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      note: orderItems.note,
      p: products,
      pVendor: vendors,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .where(and(eq(orderItems.orderId, o.id), isNull(orderItems.cancelledAt)))

  let rejected: number[] = []
  if (Array.isArray(o.rejectedCourierIds)) {
    rejected = o.rejectedCourierIds.map((v: unknown) => Number(v)).filter(Number.isFinite)
  } else if (typeof o.rejectedCourierIds === 'string') {
    try {
      const parsed = JSON.parse(o.rejectedCourierIds)
      if (Array.isArray(parsed)) rejected = parsed.map(Number).filter(Number.isFinite)
    } catch {
      rejected = []
    }
  }

  return {
    _id: String(o.id),
    _createdAt: iso(o.createdAt),
    orderNumber: o.orderNumber,
    orderCategory: o.orderCategory,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    deliveryAddress: o.deliveryAddress,
    destinationLat: n(o.destinationLat),
    destinationLng: n(o.destinationLng),
    totalAmount: n(o.totalAmount),
    productSubtotal: n(o.productSubtotal),
    shippingFee: n(o.shippingFee),
    refundAmount: n(o.refundAmount),
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    qrisClaimedAt: iso(o.qrisClaimedAt),
    qrisClaimCount: Number(o.qrisClaimCount ?? 0),
    status: o.status,
    statusGuard: o.status,
    processingAt: iso(o.processingAt),
    acceptedAt: iso(o.acceptedAt),
    courierOfferedAt: iso(o.courierOfferedAt),
    courierId: o.courierId != null ? String(o.courierId) : null,
    courierPhone: c?.phone ?? null,
    courierName: c?.name ?? null,
    rejectedCourierIds: rejected,
    estimatedPrepMinutes: o.estimatedPrepMinutes,
    estimatedDeliveryMinutes: o.estimatedDeliveryMinutes,
    items: itemRows.map((it) => ({
      quantity: it.quantity,
      price: n(it.price),
      sellerPrice: n(it.sellerPrice),
      note: it.note,
      product: it.p
        ? {
            _id: String(it.p.id),
            name: it.p.name,
            vendor: it.pVendor
              ? {
                  _id: String(it.pVendor.id),
                  name: it.pVendor.name,
                  phone: it.pVendor.phone,
                  address: it.pVendor.address,
                  latitude: n(it.pVendor.latitude),
                  longitude: n(it.pVendor.longitude),
                }
              : null,
          }
        : null,
    })),
  }
}

// ---------------------------------------------------------------------------
// Pembacaan: koleksi dashboard (bentuk sama dengan proyeksi GROQ lama)
// ---------------------------------------------------------------------------

export async function fetchAdminVendors() {
  return db
    .select()
    .from(vendors)
    .orderBy(desc(vendors.createdAt))
    .then((rows) =>
      rows.map((v) => ({
        _id: String(v.id),
        name: v.name,
        slug: v.slug,
        phone: v.phone,
        pin: v.pin,
        address: v.address,
        dusun: v.dusun,
        description: v.description,
        businessType: v.businessType,
        isOpen: b(v.isOpen),
        closingMessage: v.closingMessage,
        isVerified: b(v.isVerified),
        latitude: n(v.latitude),
        longitude: n(v.longitude),
        ratingAvg: n(v.ratingAvg) ?? 0,
        ratingCount: v.ratingCount,
        logoAssetId: v.logo,
        logoUrl: v.logo,
      }))
    )
}

export async function fetchAdminCouriers() {
  return db
    .select()
    .from(couriers)
    .orderBy(desc(couriers.createdAt))
    .then((rows) =>
      rows.map((c) => ({
        _id: String(c.id),
        name: c.name,
        phone: c.phone,
        address: c.address,
        dusun: c.dusun,
        latitude: n(c.latitude),
        longitude: n(c.longitude),
        pin: c.pin,
        isActive: b(c.isActive),
        status: c.status,
        statusMessage: c.statusMessage,
        customFloatCash: n(c.customFloatCash),
        isSettlementBlocked: b(c.isSettlementBlocked),
        settlementBlockedReason: c.settlementBlockedReason,
        lastSettledAt: iso(c.lastSettledAt),
        vehicleInfo: c.vehicleInfo,
        plateNumber: c.plateNumber,
        ratingAvg: n(c.ratingAvg) ?? 0,
        ratingCount: c.ratingCount,
        photoAssetId: c.photo,
        photoUrl: c.photo,
      }))
    )
}

export async function fetchAdminCustomers() {
  return db
    .select()
    .from(customers)
    .orderBy(desc(customers.createdAt))
    .then((rows) =>
      rows.map((c) => ({
        _id: String(c.id),
        name: c.name,
        phone: c.phone,
        address: c.address,
        pin: c.pin,
        isVerified: b(c.isVerified),
        successfulOrders: c.successfulOrders,
        failedOrders: c.failedOrders,
      }))
    )
}

async function fetchCategoryMap(kind: 'product' | 'service'): Promise<Map<number, string[]>> {
  const map = new Map<number, string[]>()
  if (kind === 'product') {
    const links = await db.select().from(productCategories)
    for (const l of links) {
      const arr = map.get(l.productId) || []
      arr.push(String(l.categoryId))
      map.set(l.productId, arr)
    }
  } else {
    const links = await db.select().from(serviceCategories)
    for (const l of links) {
      const arr = map.get(l.serviceId) || []
      arr.push(String(l.categoryId))
      map.set(l.serviceId, arr)
    }
  }
  return map
}

export async function fetchAdminProducts() {
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      price: products.price,
      stock: products.stock,
      description: products.description,
      isBestSeller: products.isBestSeller,
      isPromo: products.isPromo,
      promoDiscount: products.promoDiscount,
      vendorId: products.vendorId,
      vendorName: vendors.name,
      image: products.image,
      createdAt: products.createdAt,
    })
    .from(products)
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .orderBy(desc(products.createdAt))

  const catMap = await fetchCategoryMap('product')
  return rows.map((r) => ({
    _id: String(r.id),
    name: r.name,
    slug: r.slug,
    price: n(r.price),
    stock: r.stock,
    priceType: null as string | null,
    description: r.description,
    isBestSeller: b(r.isBestSeller),
    isPromo: b(r.isPromo),
    promoDiscount: r.promoDiscount,
    vendorId: String(r.vendorId),
    vendorName: r.vendorName,
    categoryIds: catMap.get(r.id) || [],
    imageAssetId: r.image,
    imageUrl: r.image,
  }))
}

export async function fetchAdminServices() {
  const rows = await db
    .select({
      id: services.id,
      name: services.name,
      slug: services.slug,
      price: services.price,
      priceType: services.priceType,
      description: services.description,
      isBestSeller: services.isBestSeller,
      isPromo: services.isPromo,
      promoDiscount: services.promoDiscount,
      vendorId: services.vendorId,
      vendorName: vendors.name,
      image: services.image,
      createdAt: services.createdAt,
    })
    .from(services)
    .leftJoin(vendors, eq(services.vendorId, vendors.id))
    .orderBy(desc(services.createdAt))

  const catMap = await fetchCategoryMap('service')
  return rows.map((r) => ({
    _id: String(r.id),
    name: r.name,
    slug: r.slug,
    price: n(r.price),
    stock: null as number | null,
    priceType: r.priceType,
    description: r.description,
    isBestSeller: b(r.isBestSeller),
    isPromo: b(r.isPromo),
    promoDiscount: r.promoDiscount,
    vendorId: String(r.vendorId),
    vendorName: r.vendorName,
    categoryIds: catMap.get(r.id) || [],
    imageAssetId: r.image,
    imageUrl: r.image,
  }))
}

export async function fetchAdminCategories() {
  return db
    .select()
    .from(categories)
    .orderBy(categories.name)
    .then((rows) =>
      rows.map((c) => ({
        _id: String(c.id),
        name: c.name,
        slug: c.slug,
        description: c.description,
        targetType: c.targetType,
        imageAssetId: c.image,
        imageUrl: c.image,
      }))
    )
}

export async function fetchAdminBanners() {
  return db
    .select()
    .from(banners)
    .orderBy(desc(banners.createdAt))
    .then((rows) =>
      rows.map((bn) => ({
        _id: String(bn.id),
        title: bn.title,
        link: bn.link,
        isActive: b(bn.isActive),
        desktopAssetId: bn.imageDesktop,
        desktopUrl: bn.imageDesktop,
        mobileAssetId: bn.imageMobile,
        mobileUrl: bn.imageMobile,
      }))
    )
}

export async function fetchAdminArticles() {
  return db
    .select()
    .from(articles)
    .orderBy(desc(articles.publishedAt))
    .then((rows) =>
      rows.map((a) => ({
        _id: String(a.id),
        title: a.title,
        slug: a.slug,
        publishedAt: iso(a.publishedAt),
        category: a.category,
        excerpt: a.excerpt,
        content: a.content,
        imageAssetId: a.image,
        imageUrl: a.image,
      }))
    )
}

export async function fetchAdminIncubator() {
  const svcRows = await db
    .select()
    .from(incubatorServices)
    .orderBy(incubatorServices.sortOrder)
  const settingsRows = await db.select().from(incubatorSettings).limit(1)
  const s = settingsRows[0]
  return {
    services: svcRows.map((sv) => ({
      _id: String(sv.id),
      title: sv.title,
      slug: sv.slug,
      description: sv.description,
      iconName: sv.iconName,
      order: sv.sortOrder,
    })),
    settings: s
      ? {
          _id: String(s.id),
          heroTitle: s.heroTitle,
          heroAssetId: s.heroImage,
          heroImageUrl: s.heroImage,
        }
      : null,
  }
}

function mapSettlementRow(st: typeof courierSettlements.$inferSelect) {
  let orderNumbers: string[] = []
  if (Array.isArray(st.orderNumbers)) {
    orderNumbers = st.orderNumbers.map((v: unknown) => String(v))
  } else if (typeof st.orderNumbers === 'string') {
    try {
      const parsed = JSON.parse(st.orderNumbers)
      if (Array.isArray(parsed)) orderNumbers = parsed.map((v: unknown) => String(v))
    } catch {
      orderNumbers = []
    }
  }
  return {
    _id: String(st.id),
    periodKey: st.periodKey,
    courierId: st.courierId != null ? String(st.courierId) : null,
    courierName: st.courierName,
    courierPhone: st.courierPhone,
    cutoffAt: iso(st.cutoffAt),
    dueAt: iso(st.dueAt),
    openingFloatCash: n(st.openingFloatCash),
    orderCount: st.orderCount,
    orderNumbers,
    codOrderTotal: n(st.codOrderTotal),
    qrisOrderTotal: n(st.qrisOrderTotal),
    sellerCashPaid: n(st.sellerCashPaid),
    courierCommissionTotal: n(st.courierCommissionTotal),
    kalurahanFeeTotal: n(st.kalurahanFeeTotal),
    endingCashInHand: n(st.endingCashInHand),
    kurirOutOfPocket: n(st.kurirOutOfPocket),
    netContinueNextDay: n(st.netContinueNextDay),
    netFullClose: n(st.netFullClose),
    settlementMode: st.settlementMode,
    status: st.status,
    settledAt: iso(st.settledAt),
    settledAmount: n(st.settledAmount),
    notes: st.notes,
  }
}

export type AdminSettlement = ReturnType<typeof mapSettlementRow>

/** Rekap yang masih berjalan (belum lunas). Jumlahnya terbatas, jadi aman dimuat penuh. */
export async function fetchAdminSettlements() {
  return db
    .select()
    .from(courierSettlements)
    .where(sql`${courierSettlements.status} <> 'settled'`)
    .orderBy(desc(courierSettlements.cutoffAt))
    .then((rows) => rows.map(mapSettlementRow))
}

export interface AdminPage<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

/**
 * Riwayat setoran yang sudah lunas. Baris ini menumpuk terus (setiap kurir
 * menghasilkan satu baris per hari), jadi dibaca per halaman — bukan diam-diam
 * dipotong 100 teratas seperti sebelumnya.
 */
export async function fetchAdminSettledHistoryPage(
  page: number,
  pageSize = 25
): Promise<AdminPage<AdminSettlement>> {
  const safePage = Math.max(1, Math.floor(page))
  const safeSize = Math.max(1, Math.floor(pageSize))
  const offset = (safePage - 1) * safeSize

  const [rows, countRows] = await Promise.all([
    db
      .select()
      .from(courierSettlements)
      .where(eq(courierSettlements.status, 'settled'))
      .orderBy(desc(courierSettlements.settledAt))
      .limit(safeSize)
      .offset(offset),
    db
      .select({ total: sql<number>`COUNT(*)` })
      .from(courierSettlements)
      .where(eq(courierSettlements.status, 'settled')),
  ])

  return {
    items: rows.map(mapSettlementRow),
    total: Number(countRows[0]?.total ?? 0),
    page: safePage,
    pageSize: safeSize,
  }
}

function mapReviewRow(row: {
  r: typeof reviews.$inferSelect
  vendorName: string | null
  courierName: string | null
}) {
  return {
    _id: String(row.r.id),
    orderNumber: row.r.orderNumber,
    targetType: row.r.targetType,
    reviewerName: row.r.reviewerName,
    rating: row.r.rating,
    comment: row.r.comment,
    _createdAt: iso(row.r.createdAt),
    vendorId: row.r.vendorId != null ? String(row.r.vendorId) : null,
    vendorName: row.vendorName,
    courierId: row.r.courierId != null ? String(row.r.courierId) : null,
    courierName: row.courierName,
  }
}

export type AdminReview = ReturnType<typeof mapReviewRow>

/** Jumlah ulasan, dipakai untuk label tab agar tidak perlu memuat seluruh baris. */
async function countAdminReviews(): Promise<number> {
  const rows = await db.select({ total: sql<number>`COUNT(*)` }).from(reviews)
  return Number(rows[0]?.total ?? 0)
}

/**
 * Ulasan dibaca per halaman. Sebelumnya dipotong 100 teratas secara diam-diam,
 * sehingga ulasan ke-101 dan seterusnya tidak pernah terlihat oleh admin.
 */
export async function fetchAdminReviewsPage(
  page: number,
  pageSize = 25
): Promise<AdminPage<AdminReview>> {
  const safePage = Math.max(1, Math.floor(page))
  const safeSize = Math.max(1, Math.floor(pageSize))

  const rows = await db
    .select({
      r: reviews,
      vendorName: vendors.name,
      courierName: couriers.name,
    })
    .from(reviews)
    .leftJoin(vendors, eq(reviews.vendorId, vendors.id))
    .leftJoin(couriers, eq(reviews.courierId, couriers.id))
    .orderBy(desc(reviews.createdAt))
    .limit(safeSize)
    .offset((safePage - 1) * safeSize)

  const total = await countAdminReviews()
  return { items: rows.map(mapReviewRow), total, page: safePage, pageSize: safeSize }
}

// ---------------------------------------------------------------------------
// Tulis: app settings & entitas katalog
// ---------------------------------------------------------------------------

export async function updateAppSettingsRow(updates: Record<string, unknown>): Promise<void> {
  await db.update(appSettings).set(updates).where(eq(appSettings.id, 1))
}

export async function upsertVendor(input: {
  _id?: string | null
  name: string
  slug: string
  phone: string
  pin: string
  address: string
  dusun?: string | null
  description: string
  businessType: string
  isOpen: boolean
  closingMessage: string
  isVerified: boolean
  latitude: number | null
  longitude: number | null
  logo?: string | null
}): Promise<string> {
  if (input._id) {
    const id = Number(input._id)
    await db
      .update(vendors)
      .set({
        name: input.name,
        slug: input.slug,
        phone: input.phone,
        pin: input.pin,
        address: input.address,
        dusun: input.dusun ?? null,
        description: input.description,
        businessType: input.businessType,
        isOpen: input.isOpen,
        closingMessage: input.closingMessage,
        isVerified: input.isVerified,
        latitude: input.latitude != null ? String(input.latitude) : null,
        longitude: input.longitude != null ? String(input.longitude) : null,
        logo: input.logo ?? undefined,
        updatedAt: new Date(),
      })
      .where(eq(vendors.id, id))
    return String(id)
  }
  const res: any = await db.insert(vendors).values({
    name: input.name,
    slug: input.slug,
    phone: input.phone,
    pin: input.pin,
    address: input.address,
    dusun: input.dusun ?? null,
    description: input.description,
    businessType: input.businessType,
    isOpen: input.isOpen,
    closingMessage: input.closingMessage,
    isVerified: input.isVerified,
    latitude: input.latitude != null ? String(input.latitude) : null,
    longitude: input.longitude != null ? String(input.longitude) : null,
    logo: input.logo ?? null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  return String(res?.insertId ?? res?.[0]?.insertId)
}

export async function upsertCourier(input: {
  _id?: string | null
  name?: string
  phone?: string
  address?: string | null
  dusun?: string | null
  latitude?: number | null
  longitude?: number | null
  pin?: string
  isActive?: boolean
  statusMessage?: string
  vehicleInfo?: string | null
  plateNumber?: string | null
  photo?: string | null
}): Promise<string> {
  if (input._id) {
    // Mode update: field undefined dipertahankan (semantik patch lama)
    const id = Number(input._id)
    const patch: Record<string, unknown> = { updatedAt: new Date() }
    if (input.name !== undefined) patch.name = input.name
    if (input.phone !== undefined) patch.phone = input.phone
    if (input.address !== undefined) patch.address = input.address
    if (input.dusun !== undefined) patch.dusun = input.dusun
    if (input.latitude !== undefined)
      patch.latitude = input.latitude != null ? String(input.latitude) : null
    if (input.longitude !== undefined)
      patch.longitude = input.longitude != null ? String(input.longitude) : null
    if (input.pin !== undefined) patch.pin = input.pin
    if (input.isActive !== undefined) {
      patch.isActive = input.isActive
      patch.status = input.isActive ? 'active' : 'inactive'
    }
    if (input.statusMessage !== undefined) patch.statusMessage = input.statusMessage
    if (input.vehicleInfo !== undefined) patch.vehicleInfo = input.vehicleInfo
    if (input.plateNumber !== undefined) patch.plateNumber = input.plateNumber
    if (input.photo !== undefined) patch.photo = input.photo
    await db.update(couriers).set(patch).where(eq(couriers.id, id))
    return String(id)
  }
  const active = input.isActive ?? true
  const res: any = await db.insert(couriers).values({
    name: input.name || '',
    phone: input.phone || '',
    address: input.address ?? null,
    dusun: input.dusun ?? null,
    latitude: input.latitude != null ? String(input.latitude) : null,
    longitude: input.longitude != null ? String(input.longitude) : null,
    pin: input.pin || '123456',
    isActive: active,
    status: active ? 'active' : 'inactive',
    statusMessage: input.statusMessage ?? '',
    vehicleInfo: input.vehicleInfo ?? null,
    plateNumber: input.plateNumber ?? null,
    photo: input.photo ?? null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  return String(res?.insertId ?? res?.[0]?.insertId)
}

export async function upsertCustomer(input: {
  _id?: string | null
  name: string
  phone: string
  address: string
  pin: string
  isVerified: boolean
}): Promise<string> {
  if (input._id) {
    const id = Number(input._id)
    await db
      .update(customers)
      .set({
        name: input.name,
        phone: input.phone,
        address: input.address,
        pin: input.pin,
        isVerified: input.isVerified,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id))
    return String(id)
  }
  const res: any = await db.insert(customers).values({
    name: input.name,
    phone: input.phone,
    address: input.address,
    pin: input.pin,
    isVerified: input.isVerified,
    successfulOrders: 0,
    failedOrders: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  return String(res?.insertId ?? res?.[0]?.insertId)
}

async function upsertCatalogEntity(
  kind: 'product' | 'service',
  input: {
    _id?: string | null
    name: string
    slug: string
    vendorId: number
    categoryIds: number[]
    price: number
    description: string
    isBestSeller: boolean
    isPromo: boolean
    promoDiscount: number | null
    image?: string | null
    priceType?: string
    stock?: number
  }
): Promise<string> {
  const isProduct = kind === 'product'
  const base = {
    name: input.name,
    slug: input.slug,
    vendorId: input.vendorId,
    price: String(input.price),
    description: input.description,
    isBestSeller: input.isBestSeller,
    isPromo: input.isPromo,
    promoDiscount: input.promoDiscount,
    image: input.image ?? undefined,
    updatedAt: new Date(),
  }
  let id: number
  if (input._id) {
    id = Number(input._id)
    if (isProduct) {
      await db
        .update(products)
        .set({ ...base, stock: input.stock ?? 0 })
        .where(eq(products.id, id))
    } else {
      await db
        .update(services)
        .set({ ...base, priceType: input.priceType || 'starting_from' })
        .where(eq(services.id, id))
    }
  } else if (isProduct) {
    const res: any = await db.insert(products).values({
      ...base,
      stock: input.stock ?? 0,
      createdAt: new Date(),
    })
    id = Number(res?.insertId ?? res?.[0]?.insertId)
  } else {
    const res: any = await db.insert(services).values({
      ...base,
      priceType: input.priceType || 'starting_from',
      createdAt: new Date(),
    })
    id = Number(res?.insertId ?? res?.[0]?.insertId)
  }

  // Sinkronkan junction kategori dalam satu alur
  await db
    .delete(isProduct ? productCategories : serviceCategories)
    .where(
      isProduct
        ? eq(productCategories.productId, id)
        : eq(serviceCategories.serviceId, id)
    )
  if (input.categoryIds.length > 0) {
    await db.insert(isProduct ? productCategories : serviceCategories).values(
      input.categoryIds.map((cid) =>
        isProduct
          ? { productId: id, categoryId: cid }
          : { serviceId: id, categoryId: cid }
      )
    )
  }
  return String(id)
}

export async function upsertProduct(input: {
  _id?: string | null
  name: string
  slug: string
  vendorId: number
  categoryIds: number[]
  price: number
  stock: number
  description: string
  isBestSeller: boolean
  isPromo: boolean
  promoDiscount: number | null
  image?: string | null
}): Promise<string> {
  return upsertCatalogEntity('product', input)
}

export async function upsertService(input: {
  _id?: string | null
  name: string
  slug: string
  vendorId: number
  categoryIds: number[]
  price: number
  priceType: string
  description: string
  isBestSeller: boolean
  isPromo: boolean
  promoDiscount: number | null
  image?: string | null
}): Promise<string> {
  return upsertCatalogEntity('service', input)
}

export async function upsertCategory(input: {
  _id?: string | null
  name: string
  slug: string
  description: string
  targetType: string
  image?: string | null
}): Promise<string> {
  if (input._id) {
    const id = Number(input._id)
    await db
      .update(categories)
      .set({
        name: input.name,
        slug: input.slug,
        description: input.description,
        targetType: input.targetType,
        image: input.image ?? undefined,
      })
      .where(eq(categories.id, id))
    return String(id)
  }
  const res: any = await db.insert(categories).values({
    name: input.name,
    slug: input.slug,
    description: input.description,
    targetType: input.targetType,
    image: input.image ?? null,
  })
  return String(res?.insertId ?? res?.[0]?.insertId)
}

export async function upsertBanner(input: {
  _id?: string | null
  title: string
  link: string
  isActive: boolean
  imageDesktop?: string | null
  imageMobile?: string | null
}): Promise<string> {
  if (input._id) {
    const id = Number(input._id)
    await db
      .update(banners)
      .set({
        title: input.title,
        link: input.link,
        isActive: input.isActive,
        imageDesktop: input.imageDesktop ?? undefined,
        imageMobile: input.imageMobile ?? undefined,
      })
      .where(eq(banners.id, id))
    return String(id)
  }
  const res: any = await db.insert(banners).values({
    title: input.title,
    link: input.link,
    isActive: input.isActive,
    imageDesktop: input.imageDesktop ?? null,
    imageMobile: input.imageMobile ?? null,
    createdAt: new Date(),
  })
  return String(res?.insertId ?? res?.[0]?.insertId)
}

export async function upsertArticle(input: {
  _id?: string | null
  title: string
  slug: string
  category: string
  publishedAt: Date
  excerpt: string
  content: unknown
  image?: string | null
}): Promise<string> {
  if (input._id) {
    const id = Number(input._id)
    await db
      .update(articles)
      .set({
        title: input.title,
        slug: input.slug,
        category: input.category,
        publishedAt: input.publishedAt,
        excerpt: input.excerpt,
        content: input.content as any,
        image: input.image ?? undefined,
        updatedAt: new Date(),
      })
      .where(eq(articles.id, id))
    return String(id)
  }
  const res: any = await db.insert(articles).values({
    title: input.title,
    slug: input.slug,
    category: input.category,
    publishedAt: input.publishedAt,
    excerpt: input.excerpt,
    content: input.content as any,
    image: input.image ?? null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  return String(res?.insertId ?? res?.[0]?.insertId)
}

export async function upsertIncubatorService(input: {
  _id?: string | null
  title: string
  slug: string
  description: string
  iconName: string
  sortOrder: number
}): Promise<string> {
  if (input._id) {
    const id = Number(input._id)
    await db
      .update(incubatorServices)
      .set({
        title: input.title,
        slug: input.slug,
        description: input.description,
        iconName: input.iconName,
        sortOrder: input.sortOrder,
      })
      .where(eq(incubatorServices.id, id))
    return String(id)
  }
  const res: any = await db.insert(incubatorServices).values({
    title: input.title,
    slug: input.slug,
    description: input.description,
    iconName: input.iconName,
    sortOrder: input.sortOrder,
  })
  return String(res?.insertId ?? res?.[0]?.insertId)
}

export async function upsertIncubatorSettings(input: {
  heroTitle: string
  heroImage?: string | null
}): Promise<void> {
  const existing = await db.select({ id: incubatorSettings.id }).from(incubatorSettings).limit(1)
  if (existing[0]) {
    await db
      .update(incubatorSettings)
      .set({
        heroTitle: input.heroTitle,
        heroImage: input.heroImage ?? undefined,
      })
      .where(eq(incubatorSettings.id, existing[0].id))
    return
  }
  await db.insert(incubatorSettings).values({
    id: 1,
    heroTitle: input.heroTitle,
    heroImage: input.heroImage ?? null,
  })
}

export async function markCourierAssigned(courierId: number): Promise<void> {
  await db
    .update(couriers)
    .set({ lastAssignedAt: new Date() })
    .where(eq(couriers.id, courierId))
}

export async function updateVendorLocation(vendorId: number, lat: number, lng: number): Promise<void> {
  await db
    .update(vendors)
    .set({
      latitude: String(lat.toFixed(6)),
      longitude: String(lng.toFixed(6)),
      updatedAt: new Date(),
    })
    .where(eq(vendors.id, vendorId))
}

// ---------------------------------------------------------------------------
// Hapus dokumen dengan pelepasan referensi (pengganti adminDeleteDocument)
// ---------------------------------------------------------------------------

export interface DeleteRefCheck {
  refCount: number
}

async function countRefsFor(kind: string, id: number): Promise<number> {
  switch (kind) {
    case 'vendor': {
      const prodCount: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(products)
        .where(eq(products.vendorId, id))
      const svcCount: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(services)
        .where(eq(services.vendorId, id))
      return (prodCount[0]?.c ?? 0) + (svcCount[0]?.c ?? 0)
    }
    case 'product': {
      const res: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(orderItems)
        .where(eq(orderItems.productId, id))
      return res[0]?.c ?? 0
    }
    case 'service': {
      const res: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(orders)
        .where(eq(orders.serviceId, id))
      return res[0]?.c ?? 0
    }
    case 'courier': {
      const ordRes: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(orders)
        .where(eq(orders.courierId, id))
      const stRes: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(courierSettlements)
        .where(eq(courierSettlements.courierId, id))
      return (ordRes[0]?.c ?? 0) + (stRes[0]?.c ?? 0)
    }
    case 'customer': {
      const res: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(orders)
        .where(eq(orders.customerId, id))
      return res[0]?.c ?? 0
    }
    case 'category': {
      const prodRes: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(productCategories)
        .where(eq(productCategories.categoryId, id))
      const svcRes: any = await db
        .select({ c: sql`COUNT(*)`.mapWith(Number) })
        .from(serviceCategories)
        .where(eq(serviceCategories.categoryId, id))
      return (prodRes[0]?.c ?? 0) + (svcRes[0]?.c ?? 0)
    }
    default:
      return 0
  }
}

/**
 * Lepaskan referensi dokumen katalog dari histori order (snapshot nama,
 * kosongkan FK) agar riwayat transaksi tetap terbaca setelah penghapusan.
 */
async function detachCatalogRefs(kind: 'product' | 'service', id: number, name: string, vendorName: string) {
  if (kind === 'product') {
    await db
      .update(orderItems)
      .set({
        productId: null,
        productNameSnapshot: sql`COALESCE(product_name_snapshot, ${`${name} (Arsip)`})`,
        vendorNameSnapshot: sql`COALESCE(vendor_name_snapshot, ${vendorName})`,
      })
      .where(eq(orderItems.productId, id))
    return
  }
  // service: order jasa menyimpan snapshot di tabel order sendiri
  await db
    .update(orders)
    .set({
      serviceId: null,
      serviceNameSnapshot: sql`COALESCE(service_name_snapshot, ${`${name} (Arsip)`})`,
      vendorNameSnapshot: sql`COALESCE(vendor_name_snapshot, ${vendorName})`,
    })
    .where(eq(orders.serviceId, id))
}

export async function deleteAdminDocument(
  kind: string,
  id: number,
  force: boolean
): Promise<{ success: boolean; requiresForce?: boolean; refCount?: number; detachedOrders?: boolean }> {
  const refCount = await countRefsFor(kind, id)
  if (!force && refCount > 0) {
    return {
      success: false,
      requiresForce: true,
      refCount,
    }
  }

  switch (kind) {
    case 'vendor': {
      const [vendorRow] = await db.select({ name: vendors.name }).from(vendors).where(eq(vendors.id, id))
      const vendorName = vendorRow?.name || 'UMKM'
      const ownedProducts = await db
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(eq(products.vendorId, id))
      const ownedServices = await db
        .select({ id: services.id, name: services.name })
        .from(services)
        .where(eq(services.vendorId, id))
      for (const p of ownedProducts) {
        await detachCatalogRefs('product', p.id, p.name, vendorName)
        await db.delete(productCategories).where(eq(productCategories.productId, p.id))
        await db.delete(products).where(eq(products.id, p.id))
      }
      for (const s of ownedServices) {
        await detachCatalogRefs('service', s.id, s.name, vendorName)
        await db.delete(serviceCategories).where(eq(serviceCategories.serviceId, s.id))
        await db.delete(services).where(eq(services.id, s.id))
      }
      await db.delete(vendors).where(eq(vendors.id, id))
      return { success: true, detachedOrders: true }
    }
    case 'product':
    case 'service': {
      const table = kind === 'product' ? products : services
      const [row] = await db
        .select({ name: table.name, vendorId: table.vendorId })
        .from(table)
        .where(eq(table.id, id))
      const vendorRow = row ? await db.select({ name: vendors.name }).from(vendors).where(eq(vendors.id, row.vendorId)) : []
      await detachCatalogRefs(kind, id, row?.name || 'Dokumen', vendorRow[0]?.name || 'UMKM')
      await db.delete(table).where(eq(table.id, id))
      return { success: true, detachedOrders: true }
    }
    case 'courier': {
      const [cRow] = await db.select({ name: couriers.name }).from(couriers).where(eq(couriers.id, id))
      const archiveName = `${cRow?.name || 'Kurir'} (Arsip)`
      await db
        .update(orders)
        .set({ courierId: null, courierNameSnapshot: archiveName })
        .where(eq(orders.courierId, id))
      await db
        .update(courierSettlements)
        .set({ courierId: null })
        .where(eq(courierSettlements.courierId, id))
      await db.delete(couriers).where(eq(couriers.id, id))
      return { success: true, detachedOrders: true }
    }
    case 'customer': {
      await db.update(orders).set({ customerId: null }).where(eq(orders.customerId, id))
      await db.delete(customers).where(eq(customers.id, id))
      return { success: true, detachedOrders: true }
    }
    case 'category': {
      await db.delete(productCategories).where(eq(productCategories.categoryId, id))
      await db.delete(serviceCategories).where(eq(serviceCategories.categoryId, id))
      await db.delete(categories).where(eq(categories.id, id))
      return { success: true }
    }
    case 'banner': {
      await db.delete(banners).where(eq(banners.id, id))
      return { success: true }
    }
    case 'article': {
      await db.delete(articles).where(eq(articles.id, id))
      return { success: true }
    }
    case 'incubatorService': {
      await db.delete(incubatorServices).where(eq(incubatorServices.id, id))
      return { success: true }
    }
    case 'order': {
      await db.delete(orderItems).where(eq(orderItems.orderId, id))
      await db.delete(orders).where(eq(orders.id, id))
      return { success: true }
    }
    default:
      return { success: true }
  }
}

// ---------------------------------------------------------------------------
// Operasional kurir / settlement (aksi Admin)
// ---------------------------------------------------------------------------

export async function fetchCourierForAdmin(courierId: number) {
  const [row] = await db
    .select({
      id: couriers.id,
      name: couriers.name,
      phone: couriers.phone,
      vehicleInfo: couriers.vehicleInfo,
      plateNumber: couriers.plateNumber,
      customFloatCash: couriers.customFloatCash,
    })
    .from(couriers)
    .where(eq(couriers.id, courierId))
    .limit(1)
  if (!row) return null
  return {
    _id: String(row.id),
    name: row.name,
    phone: row.phone,
    vehicleInfo: row.vehicleInfo,
    plateNumber: row.plateNumber,
    customFloatCash: n(row.customFloatCash),
  }
}

export async function fetchSettlementForAdmin(settlementId: number) {
  const [row] = await db
    .select()
    .from(courierSettlements)
    .where(eq(courierSettlements.id, settlementId))
    .limit(1)
  if (!row) return null
  return {
    _id: String(row.id),
    periodKey: row.periodKey,
    status: row.status,
    netContinueNextDay: n(row.netContinueNextDay),
    netFullClose: n(row.netFullClose),
  }
}

export async function insertAdminSettlement(doc: {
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
  settlementMode: string
  notes?: string
}): Promise<string> {
  const settledAmountStr = String(
    doc.settlementMode === 'continue_float' ? doc.netContinueNextDay : doc.netFullClose
  )
  const existing = await db
    .select({ id: courierSettlements.id })
    .from(courierSettlements)
    .where(
      sql`${courierSettlements.courierId} = ${doc.courierId} AND ${courierSettlements.periodKey} = ${doc.periodKey}`
    )
    .limit(1)
  if (existing[0]) {
    await db
      .update(courierSettlements)
      .set({
        settlementMode: doc.settlementMode,
        status: 'settled',
        settledAt: new Date(),
        settledAmount: settledAmountStr,
        notes: doc.notes ?? '',
      })
      .where(eq(courierSettlements.id, existing[0].id))
    return String(existing[0].id)
  }

  try {
    const res: any = await db.insert(courierSettlements).values({
      periodKey: doc.periodKey,
      courierId: doc.courierId,
      courierName: doc.courierName,
      courierPhone: doc.courierPhone,
      cutoffAt: doc.cutoffAt,
      dueAt: doc.dueAt,
      openingFloatCash: String(doc.openingFloatCash),
      orderCount: doc.orderCount,
      orderNumbers: JSON.stringify(doc.orderNumbers),
      codOrderTotal: String(doc.codOrderTotal),
      qrisOrderTotal: String(doc.qrisOrderTotal),
      sellerCashPaid: String(doc.sellerCashPaid),
      courierCommissionTotal: String(doc.courierCommissionTotal),
      kalurahanFeeTotal: String(doc.kalurahanFeeTotal),
      endingCashInHand: String(doc.endingCashInHand),
      kurirOutOfPocket: String(doc.kurirOutOfPocket),
      netContinueNextDay: String(doc.netContinueNextDay),
      netFullClose: String(doc.netFullClose),
      settlementMode: doc.settlementMode,
      status: 'settled',
      settledAt: new Date(),
      settledAmount: settledAmountStr,
      notes: doc.notes ?? '',
      createdAt: new Date(),
    })
    return String(res?.insertId ?? res?.[0]?.insertId)
  } catch (err: any) {
    const code = err?.code || err?.cause?.code
    if (code === 'ER_DUP_ENTRY') {
      const retry = await db
        .select({ id: courierSettlements.id })
        .from(courierSettlements)
        .where(
          sql`${courierSettlements.courierId} = ${doc.courierId} AND ${courierSettlements.periodKey} = ${doc.periodKey}`
        )
        .limit(1)
      if (retry[0]) {
        await db
          .update(courierSettlements)
          .set({
            settlementMode: doc.settlementMode,
            status: 'settled',
            settledAt: new Date(),
            settledAmount: settledAmountStr,
            notes: doc.notes ?? '',
          })
          .where(eq(courierSettlements.id, retry[0].id))
        return String(retry[0].id)
      }
    }
    throw err
  }
}

export async function updateAdminSettlement(
  settlementId: number,
  updates: {
    status?: string
    settlementMode?: string
    settledAt?: Date | null
    settledAmount?: string | null
    notes?: string | null
  }
): Promise<void> {
  await db.update(courierSettlements).set(updates).where(eq(courierSettlements.id, settlementId))
}

export async function countBlockedOverdueSettlements(courierId: number): Promise<number> {
  const res: any = await db
    .select({ c: sql`COUNT(*)`.mapWith(Number) })
    .from(courierSettlements)
    .where(
      sql`courier_id = ${courierId} AND status = 'blocked_overdue'`
    )
  return res[0]?.c ?? 0
}

export async function updateCourierSettlementState(
  courierId: number,
  updates: {
    lastSettledAt?: Date | null
    isSettlementBlocked?: boolean
    settlementBlockedReason?: string
  }
): Promise<void> {
  await db.update(couriers).set(updates).where(eq(couriers.id, courierId))
}

export async function resetCourierFinanceLedger(): Promise<void> {
  await db.delete(courierSettlements)
  await db
    .update(couriers)
    .set({
      isSettlementBlocked: false,
      settlementBlockedReason: '',
      lastSettledAt: null,
    })
  await db
    .update(appSettings)
    .set({ financeLedgerStartedAt: new Date() })
    .where(eq(appSettings.id, 1))
}

// ---------------------------------------------------------------------------
// Review & upload gambar
// ---------------------------------------------------------------------------

export async function fetchReviewForAdmin(reviewId: number) {
  const [row] = await db
    .select({
      id: reviews.id,
      targetType: reviews.targetType,
      vendorId: reviews.vendorId,
      courierId: reviews.courierId,
    })
    .from(reviews)
    .where(eq(reviews.id, reviewId))
    .limit(1)
  return row ?? null
}

export async function deleteReviewById(reviewId: number): Promise<void> {
  await db.delete(reviews).where(eq(reviews.id, reviewId))
}
