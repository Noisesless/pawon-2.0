/**
 * Repository layer Portal Kurir & Vendor (Fase 4): pengganti akses writeClient
 * Sanity di src/app/actions/{courier-portal,vendor-portal,vendor-products,vendor-services}.ts.
 * Bentuk data dikembalikan kompatibel dengan proyeksi GROQ lama agar UI portal
 * tidak perlu diubah.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  courierSettlements,
  couriers,
  orderItems,
  orders,
  productCategories,
  products,
  serviceCategories,
  services,
  vendors,
} from '@/db/schema'

const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))
const b = (v: unknown): boolean => !!v
const iso = (v: unknown): string | null =>
  v === null || v === undefined ? null : new Date(v as any).toISOString()

/** Normalisasi ID (mendukung prefix drafts.* lama & string numerik). */
function toId(id: string | number): number | null {
  const s = typeof id === 'number' ? String(id) : String(id).replace(/^drafts\./, '').trim()
  const num = Number(s)
  return Number.isFinite(num) ? num : null
}

// ---------------------------------------------------------------------------
// Kurir: login & profil portal
// ---------------------------------------------------------------------------

export interface PortalCourier {
  _id: string
  name: string
  phone: string
  isActive: boolean
  status: string
  statusMessage: string | null
  customFloatCash: number | null
  isSettlementBlocked: boolean
  settlementBlockedReason: string | null
  lastSettledAt: string | null
  ratingAvg: number
  ratingCount: number
}

export type PortalCourierAuth = PortalCourier & { pin: string | null }

const courierProjection = {
  id: couriers.id,
  name: couriers.name,
  phone: couriers.phone,
  pin: couriers.pin,
  isActive: couriers.isActive,
  status: couriers.status,
  statusMessage: couriers.statusMessage,
  customFloatCash: couriers.customFloatCash,
  isSettlementBlocked: couriers.isSettlementBlocked,
  settlementBlockedReason: couriers.settlementBlockedReason,
  lastSettledAt: couriers.lastSettledAt,
  ratingAvg: couriers.ratingAvg,
  ratingCount: couriers.ratingCount,
}

function mapCourierAuth(r: any): PortalCourierAuth {
  return {
    _id: String(r.id),
    name: r.name,
    phone: r.phone,
    pin: r.pin ?? null,
    isActive: b(r.isActive),
    status: r.status,
    statusMessage: r.statusMessage ?? null,
    customFloatCash: n(r.customFloatCash),
    isSettlementBlocked: b(r.isSettlementBlocked),
    settlementBlockedReason: r.settlementBlockedReason ?? null,
    lastSettledAt: iso(r.lastSettledAt),
    ratingAvg: n(r.ratingAvg) ?? 0,
    ratingCount: r.ratingCount ?? 0,
  }
}

/** Login portal: cari kurir berdasarkan varian nomor WhatsApp. */
export async function fetchCourierByPhone(variants: string[]): Promise<PortalCourierAuth | null> {
  if (!variants.length) return null
  const [row] = await db
    .select(courierProjection)
    .from(couriers)
    .where(inArray(couriers.phone, variants))
    .limit(1)
  return row ? mapCourierAuth(row) : null
}

/** Resume sesi: profil kurir tanpa mengekspos PIN. */
export async function fetchCourierPortal(courierId: string | number): Promise<PortalCourier | null> {
  const id = toId(courierId)
  if (id === null) return null
  const [row] = await db
    .select(courierProjection)
    .from(couriers)
    .where(eq(couriers.id, id))
    .limit(1)
  if (!row) return null
  const { pin: _pin, ...rest } = mapCourierAuth(row)
  return rest
}

/** Update status operasional kurir (aktif/istirahat). */
export async function updateCourierPortalStatus(
  courierId: string | number,
  data: { isActive: boolean; statusMessage?: string }
): Promise<void> {
  const id = toId(courierId)
  if (id === null) return
  await db
    .update(couriers)
    .set({
      isActive: data.isActive,
      status: data.isActive ? 'active' : 'inactive',
      statusMessage: data.statusMessage || '',
      updatedAt: new Date(),
    })
    .where(eq(couriers.id, id))
}

// ---------------------------------------------------------------------------
// Kurir: pesanan aktif & buku kas
// ---------------------------------------------------------------------------

export interface PortalCourierOrderItem {
  quantity: number
  price: number | null
  sellerPrice?: number | null
  note: string | null
  product: {
    name: string | null
    vendorName: string | null
    vendorAddress: string | null
    vendorPhone: string | null
    vendorLat: number | null
    vendorLng: number | null
  } | null
}

export interface PortalCourierOrder {
  _id: string
  orderNumber: string
  orderCategory: string
  customerName: string
  customerPhone: string
  deliveryAddress: string
  totalAmount: number | null
  shippingFee: number | null
  productSubtotal: number | null
  shippingDistanceKm: number | null
  isDistanceBasedShipping: boolean
  paymentMethod: string
  paymentStatus: string
  status: string
  courierOfferedAt: string | null
  _createdAt: string | null
  items: PortalCourierOrderItem[]
}

/** Pesanan aktif (belum selesai/batal) yang ditugaskan ke kurir. */
export async function fetchCourierPortalOrders(courierId: string | number): Promise<PortalCourierOrder[]> {
  const id = toId(courierId)
  if (id === null) return []
  const orderRows = await db
    .select({ o: orders })
    .from(orders)
    .where(and(eq(orders.courierId, id), sql`status NOT IN ('completed', 'cancelled')`))
    .orderBy(desc(orders.createdAt))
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
    // Item yang dibatalkan penjual tidak ikut diantar, jadi tidak boleh
    // muncul di daftar tugas kurir.
    .where(
      and(
        inArray(orderItems.orderId, orderRows.map((r) => r.o.id)),
        isNull(orderItems.cancelledAt)
      )
    )

  const itemsByOrder = new Map<number, PortalCourierOrderItem[]>()
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) || []
    list.push({
      quantity: it.quantity,
      price: n(it.price),
      sellerPrice: n(it.sellerPrice),
      note: it.note ?? null,
      product: it.productName
        ? {
            name: it.productName,
            vendorName: it.vendorName ?? null,
            vendorAddress: it.vendorAddress ?? null,
            vendorPhone: it.vendorPhone ?? null,
            vendorLat: n(it.vendorLat),
            vendorLng: n(it.vendorLng),
          }
        : null,
    })
    itemsByOrder.set(it.orderId, list)
  }

  return orderRows.map(({ o }) => ({
    _id: String(o.id),
    orderNumber: o.orderNumber,
    orderCategory: o.orderCategory,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    deliveryAddress: o.deliveryAddress,
    totalAmount: n(o.totalAmount),
    shippingFee: n(o.shippingFee),
    productSubtotal: n(o.productSubtotal),
    shippingDistanceKm: n(o.shippingDistanceKm),
    isDistanceBasedShipping: b(o.isDistanceBasedShipping),
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    status: o.status,
    courierOfferedAt: iso(o.courierOfferedAt),
    _createdAt: iso(o.createdAt),
    items: itemsByOrder.get(o.id) || [],
  }))
}

export interface PortalCourierOpenSettlement {
  _id: string
  periodKey: string
  cutoffAt: string | null
  dueAt: string | null
  openingFloatCash: number | null
  orderCount: number
  codOrderTotal: number | null
  qrisOrderTotal: number | null
  sellerCashPaid: number | null
  courierCommissionTotal: number | null
  endingCashInHand: number | null
  kurirOutOfPocket: number | null
  netContinueNextDay: number | null
  netFullClose: number | null
  status: string
}

export interface PortalCourierFinanceData {
  customFloatCash: number | null
  isSettlementBlocked: boolean
  settlementBlockedReason: string | null
  openOrders: Array<{
    _id: string
    orderNumber: string
    paymentMethod: string
    totalAmount: number | null
    shippingFee: number | null
    productSubtotal: number | null
    courierCommissionAmount: number | null
    kalurahanFeeAmount: number | null
    exceededFloatCash: boolean
    completedAt: string | null
    _updatedAt: string | null
    _createdAt: string | null
    items: Array<{ quantity: number; price: number; sellerPrice: number | null }>
  }>
  openSettlements: PortalCourierOpenSettlement[]
}

/** Data buku kas kurir: order selesai belum disettle + settlement terbuka. */
export async function fetchCourierFinanceData(
  courierId: string | number
): Promise<PortalCourierFinanceData> {
  const id = toId(courierId)
  const empty: PortalCourierFinanceData = {
    customFloatCash: null,
    isSettlementBlocked: false,
    settlementBlockedReason: null,
    openOrders: [],
    openSettlements: [],
  }
  if (id === null) return empty

  const [courierRow] = await db
    .select({
      customFloatCash: couriers.customFloatCash,
      isSettlementBlocked: couriers.isSettlementBlocked,
      settlementBlockedReason: couriers.settlementBlockedReason,
    })
    .from(couriers)
    .where(eq(couriers.id, id))
    .limit(1)

  const orderRows = await db
    .select({ o: orders })
    .from(orders)
    .where(
      and(
        eq(orders.courierId, id),
        sql`status = 'completed' AND order_category != 'service' AND settlement_id IS NULL`
      )
    )

  let openOrders: PortalCourierFinanceData['openOrders'] = []
  if (orderRows.length > 0) {
    const itemRows = await db
      .select({
        orderId: orderItems.orderId,
        quantity: orderItems.quantity,
        price: orderItems.price,
        sellerPrice: orderItems.sellerPrice,
      })
      .from(orderItems)
      // Sama seperti daftar tugas: item batal tidak dihitung dalam kas kurir.
      .where(
        and(
          inArray(orderItems.orderId, orderRows.map((r) => r.o.id)),
          isNull(orderItems.cancelledAt)
        )
      )

    const itemsByOrder = new Map<
      number,
      Array<{ quantity: number; price: number; sellerPrice: number | null }>
    >()
    for (const it of itemRows) {
      const list = itemsByOrder.get(it.orderId) || []
      list.push({
        quantity: it.quantity,
        price: Number(it.price || 0),
        sellerPrice: n(it.sellerPrice),
      })
      itemsByOrder.set(it.orderId, list)
    }

    openOrders = orderRows.map(({ o }) => ({
      _id: String(o.id),
      orderNumber: o.orderNumber,
      paymentMethod: o.paymentMethod,
      totalAmount: n(o.totalAmount),
      shippingFee: n(o.shippingFee),
      productSubtotal: n(o.productSubtotal),
      courierCommissionAmount: n(o.courierCommissionAmount),
      kalurahanFeeAmount: n(o.kalurahanFeeAmount),
      exceededFloatCash: b(o.exceededFloatCash),
      completedAt: iso(o.completedAt),
      _updatedAt: iso(o.updatedAt),
      _createdAt: iso(o.createdAt),
      items: itemsByOrder.get(o.id) || [],
    }))
  }

  const settlementRows = await db
    .select()
    .from(courierSettlements)
    .where(and(eq(courierSettlements.courierId, id), sql`status != 'settled'`))
    .orderBy(asc(courierSettlements.cutoffAt))

  const openSettlements: PortalCourierOpenSettlement[] = settlementRows.map((s) => ({
    _id: String(s.id),
    periodKey: s.periodKey,
    cutoffAt: iso(s.cutoffAt),
    dueAt: iso(s.dueAt),
    openingFloatCash: n(s.openingFloatCash),
    orderCount: s.orderCount,
    codOrderTotal: n(s.codOrderTotal),
    qrisOrderTotal: n(s.qrisOrderTotal),
    sellerCashPaid: n(s.sellerCashPaid),
    courierCommissionTotal: n(s.courierCommissionTotal),
    endingCashInHand: n(s.endingCashInHand),
    kurirOutOfPocket: n(s.kurirOutOfPocket),
    netContinueNextDay: n(s.netContinueNextDay),
    netFullClose: n(s.netFullClose),
    status: s.status,
  }))

  return {
    customFloatCash: courierRow ? n(courierRow.customFloatCash) : null,
    isSettlementBlocked: courierRow ? b(courierRow.isSettlementBlocked) : false,
    settlementBlockedReason: courierRow?.settlementBlockedReason ?? null,
    openOrders,
    openSettlements,
  }
}

/** Pesanan selesai/batal hari ini (WIB) untuk riwayat kurir. */
export async function fetchCourierTodayOrders(
  courierId: string | number,
  startOfDayIso: string
): Promise<any[]> {
  const id = toId(courierId)
  if (id === null) return []
  const orderRows = await db
    .select({ o: orders })
    .from(orders)
    .where(
      and(
        eq(orders.courierId, id),
        sql`status IN ('completed', 'cancelled')`,
        sql`COALESCE(completed_at, updated_at, created_at) >= ${startOfDayIso}`
      )
    )
    .orderBy(sql`COALESCE(completed_at, updated_at, created_at) DESC`)
  if (orderRows.length === 0) return []

  const itemRows = await db
    .select({
      orderId: orderItems.orderId,
      quantity: orderItems.quantity,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      note: orderItems.note,
      productName: products.name,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    // Riwayat kas ikut menyembunyikan item yang dibatalkan penjual.
    .where(and(inArray(orderItems.orderId, orderRows.map((r) => r.o.id)), isNull(orderItems.cancelledAt)))

  const itemsByOrder = new Map<
    number,
    Array<{
      quantity: number
      price: number | null
      sellerPrice: number | null
      note: string | null
      product: { name: string | null } | null
    }>
  >()
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) || []
    list.push({
      quantity: it.quantity,
      price: n(it.price),
      sellerPrice: n(it.sellerPrice),
      note: it.note ?? null,
      product: it.productName ? { name: it.productName } : null,
    })
    itemsByOrder.set(it.orderId, list)
  }

  return orderRows.map(({ o }) => ({
    _id: String(o.id),
    orderNumber: o.orderNumber,
    orderCategory: o.orderCategory,
    customerName: o.customerName,
    paymentMethod: o.paymentMethod,
    totalAmount: n(o.totalAmount),
    shippingFee: n(o.shippingFee),
    productSubtotal: n(o.productSubtotal),
    courierCommissionAmount: n(o.courierCommissionAmount),
    kalurahanFeeAmount: n(o.kalurahanFeeAmount),
    status: o.status,
    completedAt: iso(o.completedAt),
    _updatedAt: iso(o.updatedAt),
    _createdAt: iso(o.createdAt),
    items: itemsByOrder.get(o.id) || [],
  }))
}

// ---------------------------------------------------------------------------
// Vendor: login & profil portal
// ---------------------------------------------------------------------------

export interface PortalVendor {
  _id: string
  name: string
  phone: string
  address: string | null
  dusun: string | null
  description: string | null
  isOpen: boolean
  closingMessage: string | null
  businessType: string
  latitude: number | null
  longitude: number | null
  ratingAvg: number
  ratingCount: number
  slug: string
}

export type PortalVendorAuth = PortalVendor & { pin: string | null }

const vendorProjection = {
  id: vendors.id,
  name: vendors.name,
  phone: vendors.phone,
  pin: vendors.pin,
  address: vendors.address,
  dusun: vendors.dusun,
  description: vendors.description,
  isOpen: vendors.isOpen,
  closingMessage: vendors.closingMessage,
  businessType: vendors.businessType,
  latitude: vendors.latitude,
  longitude: vendors.longitude,
  ratingAvg: vendors.ratingAvg,
  ratingCount: vendors.ratingCount,
  slug: vendors.slug,
}

function mapVendorAuth(r: any): PortalVendorAuth {
  return {
    _id: String(r.id),
    name: r.name,
    phone: r.phone,
    pin: r.pin ?? null,
    address: r.address ?? null,
    dusun: r.dusun ?? null,
    description: r.description ?? null,
    isOpen: b(r.isOpen),
    closingMessage: r.closingMessage ?? null,
    businessType: r.businessType,
    latitude: n(r.latitude),
    longitude: n(r.longitude),
    ratingAvg: n(r.ratingAvg) ?? 0,
    ratingCount: r.ratingCount ?? 0,
    slug: r.slug,
  }
}

/** Login portal: cari vendor berdasarkan varian nomor WhatsApp. */
export async function fetchVendorByPhone(variants: string[]): Promise<PortalVendorAuth | null> {
  if (!variants.length) return null
  const [row] = await db
    .select(vendorProjection)
    .from(vendors)
    .where(inArray(vendors.phone, variants))
    .limit(1)
  return row ? mapVendorAuth(row) : null
}

/** Resume sesi: profil vendor tanpa mengekspos PIN. */
export async function fetchVendorPortal(vendorId: string | number): Promise<PortalVendor | null> {
  const id = toId(vendorId)
  if (id === null) return null
  const [row] = await db
    .select(vendorProjection)
    .from(vendors)
    .where(eq(vendors.id, id))
    .limit(1)
  if (!row) return null
  const { pin: _pin, ...rest } = mapVendorAuth(row)
  return rest
}

/** Update profil operasional vendor (Buka/Tutup & Deskripsi & dusun & koordinat). */
export async function updateVendorPortalProfile(
  vendorId: string | number,
  data: {
    isOpen: boolean
    closingMessage?: string
    description?: string
    dusun?: string | null
    latitude?: number | null
    longitude?: number | null
  }
): Promise<void> {
  const id = toId(vendorId)
  if (id === null) return
  await db
    .update(vendors)
    .set({
      isOpen: data.isOpen,
      closingMessage: data.closingMessage || '',
      description: data.description || '',
      dusun: data.dusun ?? undefined,
      latitude: data.latitude != null ? String(data.latitude) : undefined,
      longitude: data.longitude != null ? String(data.longitude) : undefined,
      updatedAt: new Date(),
    })
    .where(eq(vendors.id, id))
}

// ---------------------------------------------------------------------------
// Vendor: pesanan masuk & riwayat harian
// ---------------------------------------------------------------------------

export interface PortalVendorOrderItem {
  quantity: number
  price: number | null
  note: string | null
  productNameSnapshot: string | null
  vendorNameSnapshot: string | null
  /** Asal item — dasar pembatalan sebagian per toko. */
  vendorId: string | null
  cancelledAt: string | null
  cancelReason: string | null
  vendorReadyAt: string | null
  pickedUpAt: string | null
  product: {
    _id: string | null
    name: string | null
    vendorId: string | null
    vendorName?: string | null
  } | null
}

export interface PortalVendorOrder {
  _id: string
  orderNumber: string
  orderCategory: string
  customerName: string
  customerPhone: string
  deliveryAddress: string
  paymentMethod: string
  paymentStatus: string
  status: string
  courierOfferedAt: string | null
  serviceDate: string | null
  _createdAt: string | null
  serviceNameSnapshot: string | null
  vendorNameSnapshot: string | null
  totalPrice: number | null
  totalAmount: number | null
  serviceItem: {
    name: string
    price: number | null
    vendorId?: string
    vendorName?: string | null
  } | null
  courier: {
    name: string
    phone: string | null
    photoUrl: string | null
    vehicleInfo: string | null
    plateNumber: string | null
  } | null
  items: PortalVendorOrderItem[]
}

async function buildVendorOrderView(
  orderRows: Array<{ o: typeof orders.$inferSelect }>
): Promise<PortalVendorOrder[]> {
  if (orderRows.length === 0) return []

  const serviceIds = orderRows
    .map((r) => r.o.serviceId)
    .filter((v): v is number => v != null)
  const svcMap = new Map<number, { name: string; price: number | null; vendorId: string }>()
  if (serviceIds.length > 0) {
    const svcRows = await db
      .select({
        id: services.id,
        name: services.name,
        price: services.price,
        vendorId: services.vendorId,
      })
      .from(services)
      .where(inArray(services.id, serviceIds))
    for (const s of svcRows) {
      svcMap.set(s.id, { name: s.name, price: n(s.price), vendorId: String(s.vendorId) })
    }
  }

  const courierIds = Array.from(
    new Set(orderRows.map((r) => r.o.courierId).filter((v): v is number => v != null))
  )
  const courierMap = new Map<
    number,
    { name: string; phone: string | null; photoUrl: string | null; vehicleInfo: string | null; plateNumber: string | null }
  >()
  if (courierIds.length > 0) {
    const courierRows = await db
      .select({
        id: couriers.id,
        name: couriers.name,
        phone: couriers.phone,
        photo: couriers.photo,
        vehicleInfo: couriers.vehicleInfo,
        plateNumber: couriers.plateNumber,
      })
      .from(couriers)
      .where(inArray(couriers.id, courierIds))
    for (const c of courierRows) {
      courierMap.set(c.id, {
        name: c.name,
        phone: c.phone ?? null,
        photoUrl: c.photo ?? null,
        vehicleInfo: c.vehicleInfo ?? null,
        plateNumber: c.plateNumber ?? null,
      })
    }
  }

  const orderIds = orderRows.map((r) => r.o.id)
  const itemRows = await db
    .select({
      orderId: orderItems.orderId,
      quantity: orderItems.quantity,
      price: orderItems.price,
      sellerPrice: orderItems.sellerPrice,
      note: orderItems.note,
      productNameSnapshot: orderItems.productNameSnapshot,
      vendorNameSnapshot: orderItems.vendorNameSnapshot,
      vendorId: orderItems.vendorId,
      cancelledAt: orderItems.cancelledAt,
      cancelReason: orderItems.cancelReason,
      vendorReadyAt: orderItems.vendorReadyAt,
      pickedUpAt: orderItems.pickedUpAt,
      productId: orderItems.productId,
      prodName: products.name,
      prodVendorId: products.vendorId,
      vendName: vendors.name,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .leftJoin(vendors, eq(products.vendorId, vendors.id))
    .where(inArray(orderItems.orderId, orderIds))

  const itemsByOrder = new Map<number, PortalVendorOrderItem[]>()
  for (const it of itemRows) {
    const list = itemsByOrder.get(it.orderId) || []
    list.push({
      quantity: it.quantity,
      // Portal penjual menampilkan harga bersih penjual (fallback ke price untuk order lama).
      price: n(it.sellerPrice) ?? n(it.price),
      note: it.note ?? null,
      productNameSnapshot: it.productNameSnapshot ?? null,
      vendorNameSnapshot: it.vendorNameSnapshot ?? null,
      // vendor_id yang disimpan saat checkout jadi sumber utama; join produk hanya fallback
      vendorId:
        it.vendorId != null
          ? String(it.vendorId)
          : it.prodVendorId != null
            ? String(it.prodVendorId)
            : null,
      cancelledAt: iso(it.cancelledAt),
      cancelReason: it.cancelReason ?? null,
      vendorReadyAt: iso(it.vendorReadyAt),
      pickedUpAt: iso(it.pickedUpAt),
      product: it.productId != null && it.prodName
        ? {
            _id: String(it.productId),
            name: it.prodName,
            vendorId: it.prodVendorId != null ? String(it.prodVendorId) : null,
            vendorName: it.vendName ?? null,
          }
        : it.productNameSnapshot
          ? { _id: null, name: it.productNameSnapshot, vendorId: null, vendorName: it.vendorNameSnapshot }
          : null,
    })
    itemsByOrder.set(it.orderId, list)
  }

  return orderRows.map(({ o }) => {
    const svc = o.serviceId != null ? svcMap.get(o.serviceId) : undefined
    return {
      _id: String(o.id),
      orderNumber: o.orderNumber,
      orderCategory: o.orderCategory,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      deliveryAddress: o.deliveryAddress,
      paymentMethod: o.paymentMethod,
      paymentStatus: o.paymentStatus,
      status: o.status,
      courierOfferedAt: iso(o.courierOfferedAt),
      serviceDate: iso(o.serviceDate),
      _createdAt: iso(o.createdAt),
      serviceNameSnapshot: o.serviceNameSnapshot ?? null,
      vendorNameSnapshot: o.vendorNameSnapshot ?? null,
      totalPrice: n(o.totalAmount),
      totalAmount: n(o.totalAmount),
      serviceItem: svc
        ? { name: svc.name, price: svc.price, vendorId: svc.vendorId }
        : o.serviceNameSnapshot
          ? {
              name: o.serviceNameSnapshot,
              price: n(o.totalAmount),
              vendorName: o.vendorNameSnapshot ?? null,
            }
          : null,
      courier: o.courierId != null ? courierMap.get(o.courierId) ?? null : null,
      items: itemsByOrder.get(o.id) || [],
    }
  })
}

/** Pesanan aktif (belum selesai/batal) yang memuat produk/jasa vendor ini. */
export async function fetchVendorPortalOrders(vendorId: string | number): Promise<PortalVendorOrder[]> {
  const orderRows = await db
    .select({ o: orders })
    .from(orders)
    .where(sql`status NOT IN ('completed', 'cancelled')`)
    .orderBy(desc(orders.createdAt))
  return buildVendorOrderView(orderRows)
}

/** Pesanan selesai/batal hari ini (WIB) untuk riwayat vendor. */
export async function fetchVendorTodayOrders(
  vendorId: string | number,
  startOfDayIso: string
): Promise<PortalVendorOrder[]> {
  const orderRows = await db
    .select({ o: orders })
    .from(orders)
    .where(
      sql`status IN ('completed', 'cancelled') AND COALESCE(completed_at, updated_at, created_at) >= ${startOfDayIso}`
    )
    .orderBy(sql`COALESCE(completed_at, updated_at, created_at) DESC`)
  return buildVendorOrderView(orderRows)
}

// ---------------------------------------------------------------------------
// Katalog vendor: produk & jasa (lapak)
// ---------------------------------------------------------------------------

export interface PortalCatalogItem {
  _id: string
  name: string
  price: number
  stock?: number
  priceType?: string
  description: string | null
  image: string | null
  categories: string[]
  slug: string
}

async function fetchCatalogRows(
  kind: 'product' | 'service',
  vendorId: string | number
): Promise<PortalCatalogItem[]> {
  const id = toId(vendorId)
  if (id === null) return []

  let rows: Array<{
    id: number
    name: string
    slug: string
    price: string
    description: string | null
    image: string | null
    stock: number
    priceType: string
    createdAt: Date | null
  }>
  if (kind === 'product') {
    const productRows = await db
      .select()
      .from(products)
      .where(eq(products.vendorId, id))
      .orderBy(desc(products.createdAt))
    rows = productRows.map((r) => ({ ...r, priceType: 'starting_from' }))
  } else {
    const serviceRows = await db
      .select()
      .from(services)
      .where(eq(services.vendorId, id))
      .orderBy(desc(services.createdAt))
    rows = serviceRows.map((r) => ({ ...r, stock: 0 }))
  }
  if (rows.length === 0) return []

  const junction = kind === 'product' ? productCategories : serviceCategories
  const catRows = await db
    .select(
      kind === 'product'
        ? { refId: productCategories.productId, categoryId: productCategories.categoryId }
        : { refId: serviceCategories.serviceId, categoryId: serviceCategories.categoryId }
    )
    .from(junction)
    .where(
      inArray(
        kind === 'product' ? productCategories.productId : serviceCategories.serviceId,
        rows.map((r) => r.id)
      )
    )

  const catsByRef = new Map<number, string[]>()
  for (const c of catRows) {
    const list = catsByRef.get(c.refId) || []
    list.push(String(c.categoryId))
    catsByRef.set(c.refId, list)
  }

  return rows.map((r) => ({
    _id: String(r.id),
    name: r.name,
    price: Number(r.price),
    ...(kind === 'product' ? { stock: r.stock } : { priceType: r.priceType }),
    description: r.description ?? null,
    image: r.image ?? null,
    categories: catsByRef.get(r.id) || [],
    slug: r.slug,
  }))
}

export async function fetchVendorProducts(vendorId: string | number): Promise<PortalCatalogItem[]> {
  return fetchCatalogRows('product', vendorId)
}

export async function fetchVendorServices(vendorId: string | number): Promise<PortalCatalogItem[]> {
  return fetchCatalogRows('service', vendorId)
}

/** Owner (vendorId) sebuah produk/jasa — untuk validasi kepemilikan (IDOR guard). */
export async function getCatalogVendorId(
  kind: 'product' | 'service',
  id: string | number
): Promise<string | null> {
  const idNum = toId(id)
  if (idNum === null) return null
  const table = kind === 'product' ? products : services
  const [row] = await db
    .select({ vendorId: table.vendorId })
    .from(table)
    .where(eq(table.id, idNum))
    .limit(1)
  return row ? String(row.vendorId) : null
}

async function syncCatalogCategories(
  kind: 'product' | 'service',
  refId: number,
  categoryIds: Array<string | number>
): Promise<void> {
  const junction = kind === 'product' ? productCategories : serviceCategories
  await db
    .delete(junction)
    .where(
      kind === 'product'
        ? eq(productCategories.productId, refId)
        : eq(serviceCategories.serviceId, refId)
    )
  if (categoryIds.length > 0) {
    await db.insert(junction).values(
      categoryIds
        .map((cid) => Number(cid))
        .filter((cid) => Number.isFinite(cid))
        .map((cid) =>
          kind === 'product'
            ? { productId: refId, categoryId: cid }
            : { serviceId: refId, categoryId: cid }
        )
    )
  }
}

export async function createVendorProduct(
  vendorId: string | number,
  data: {
    name: string
    slug: string
    price: number
    stock?: number
    description?: string
    image?: string | null
    categoryIds?: Array<string | number>
  }
): Promise<string> {
  const vid = toId(vendorId)
  if (vid === null) throw new Error('Vendor tidak valid.')
  const res: any = await db.insert(products).values({
    name: data.name,
    slug: data.slug,
    vendorId: vid,
    price: String(data.price),
    stock: data.stock ?? 0,
    description: data.description ?? '',
    image: data.image ?? null,
    isBestSeller: false,
    isPromo: false,
    promoDiscount: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  const id = Number(res?.insertId ?? res?.[0]?.insertId)
  await syncCatalogCategories('product', id, data.categoryIds || [])
  return String(id)
}

export async function createVendorService(
  vendorId: string | number,
  data: {
    name: string
    slug: string
    price: number
    priceType?: string
    description?: string
    image?: string | null
    categoryIds?: Array<string | number>
  }
): Promise<string> {
  const vid = toId(vendorId)
  if (vid === null) throw new Error('Vendor tidak valid.')
  const res: any = await db.insert(services).values({
    name: data.name,
    slug: data.slug,
    vendorId: vid,
    price: String(data.price),
    priceType: data.priceType || 'starting_from',
    description: data.description ?? '',
    image: data.image ?? null,
    isBestSeller: false,
    isPromo: false,
    promoDiscount: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  const id = Number(res?.insertId ?? res?.[0]?.insertId)
  await syncCatalogCategories('service', id, data.categoryIds || [])
  return String(id)
}

export async function patchVendorProduct(
  productId: string | number,
  updates: {
    name?: string
    price?: number
    stock?: number
    description?: string
    image?: string | null
  },
  categoryIds?: Array<string | number>
): Promise<void> {
  const id = toId(productId)
  if (id === null) return
  const patch: Record<string, unknown> = { updatedAt: new Date() }
  if (updates.name !== undefined) patch.name = updates.name
  if (updates.price !== undefined) patch.price = String(updates.price)
  if (updates.stock !== undefined) patch.stock = updates.stock
  if (updates.description !== undefined) patch.description = updates.description
  if (updates.image !== undefined) patch.image = updates.image
  await db.update(products).set(patch).where(eq(products.id, id))
  if (categoryIds !== undefined) await syncCatalogCategories('product', id, categoryIds)
}

export async function patchVendorService(
  serviceId: string | number,
  updates: {
    name?: string
    price?: number
    priceType?: string
    description?: string
    image?: string | null
  },
  categoryIds?: Array<string | number>
): Promise<void> {
  const id = toId(serviceId)
  if (id === null) return
  const patch: Record<string, unknown> = { updatedAt: new Date() }
  if (updates.name !== undefined) patch.name = updates.name
  if (updates.price !== undefined) patch.price = String(updates.price)
  if (updates.priceType !== undefined) patch.priceType = updates.priceType
  if (updates.description !== undefined) patch.description = updates.description
  if (updates.image !== undefined) patch.image = updates.image
  await db.update(services).set(patch).where(eq(services.id, id))
  if (categoryIds !== undefined) await syncCatalogCategories('service', id, categoryIds)
}

/**
 * Hapus produk/jasa milik vendor. Jika masih direferensikan histori transaksi
 * dan `force !== true`, kembalikan requiresForce agar UI meminta konfirmasi.
 * Force delete melepas referensi sambil menyimpan snapshot nama (histori utuh).
 */
export async function deleteVendorCatalogEntry(
  kind: 'product' | 'service',
  id: string | number,
  force: boolean
): Promise<{
  success: boolean
  requiresForce?: boolean
  refCount?: number
  detachedOrders?: boolean
}> {
  const idNum = toId(id)
  if (idNum === null) return { success: false }

  const countRes: any = await db
    .select({ c: sql`COUNT(*)`.mapWith(Number) })
    .from(kind === 'product' ? orderItems : orders)
    .where(
      kind === 'product'
        ? eq(orderItems.productId, idNum)
        : eq(orders.serviceId, idNum)
    )
  const refCount = countRes[0]?.c ?? 0
  if (!force && refCount > 0) {
    return { success: false, requiresForce: true, refCount }
  }

  if (kind === 'product') {
    const [p] = await db
      .select({ name: products.name, vendorId: products.vendorId })
      .from(products)
      .where(eq(products.id, idNum))
    const vendorRow = p
      ? await db
          .select({ name: vendors.name })
          .from(vendors)
          .where(eq(vendors.id, p.vendorId))
          .limit(1)
      : []
    const vendorName = vendorRow[0]?.name || 'UMKM'
    await db
      .update(orderItems)
      .set({
        productId: null,
        productNameSnapshot: sql`COALESCE(product_name_snapshot, ${(p?.name || 'Dokumen')} || ' (Arsip)')`,
        vendorNameSnapshot: sql`COALESCE(vendor_name_snapshot, ${vendorName})`,
      })
      .where(eq(orderItems.productId, idNum))
    await db.delete(productCategories).where(eq(productCategories.productId, idNum))
    await db.delete(products).where(eq(products.id, idNum))
  } else {
    const [s] = await db
      .select({ name: services.name, vendorId: services.vendorId })
      .from(services)
      .where(eq(services.id, idNum))
    const vendorRow = s
      ? await db
          .select({ name: vendors.name })
          .from(vendors)
          .where(eq(vendors.id, s.vendorId))
          .limit(1)
      : []
    const vendorName = vendorRow[0]?.name || 'UMKM'
    await db
      .update(orders)
      .set({
        serviceId: null,
        serviceNameSnapshot: sql`COALESCE(service_name_snapshot, ${(s?.name || 'Dokumen')} || ' (Arsip)')`,
        vendorNameSnapshot: sql`COALESCE(vendor_name_snapshot, ${vendorName})`,
      })
      .where(eq(orders.serviceId, idNum))
    await db.delete(serviceCategories).where(eq(serviceCategories.serviceId, idNum))
    await db.delete(services).where(eq(services.id, idNum))
  }
  return { success: true, detachedOrders: true }
}