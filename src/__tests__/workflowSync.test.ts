import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DEFAULT_PAWON_STATIC_QRIS, generateDynamicQRIS, parseQRIS, validateCRC16 } from '@/lib/qrisEngine'

// In-memory Sanity database & WhatsApp outbox for factual E2E simulation
const mockDb = new Map<string, any>()
const waOutbox: Array<{ target: string; message: string }> = []

function resetSimulationState() {
  mockDb.clear()
  waOutbox.length = 0

  // Seed initial state
  mockDb.set('appSettings', {
    _id: 'appSettings',
    _type: 'appSettings',
    siteName: 'PAWON PONDOKREJO',
    adminPhone: '081328128315',
    adminPin: '12341',
    defaultShippingFee: 5000,
    isMaintenance: false,
    isQrisEnabled: true,
    // Simulasi mode audit: log progres admin tetap terkirim agar alur penuh terverifikasi
    isAdminWaLogEnabled: true,
    qrisMerchantName: 'PAWON PONDOKREJO',
    qrisNmid: 'ID1026574925990',
    qrisStaticPayload: DEFAULT_PAWON_STATIC_QRIS,
  })

  mockDb.set('vendor-1', {
    _id: 'vendor-1',
    _type: 'vendor',
    name: 'Warung Mak Mur',
    phone: '085611112222',
    pin: '1122',
    isOpen: true,
    isVerified: true,
    businessType: 'product',
  })

  mockDb.set('product-1', {
    _id: 'product-1',
    _type: 'product',
    name: 'Lanting Singkong Super Gurih',
    price: 18000,
    stock: 25,
    vendor: { _type: 'reference', _ref: 'vendor-1' },
  })

  mockDb.set('courier-active', {
    _id: 'courier-active',
    _type: 'courier',
    name: 'Mas Bagus Kurir',
    phone: '087733334444',
    pin: '3344',
    isActive: true,
    status: 'active',
  })

  mockDb.set('courier-resting', {
    _id: 'courier-resting',
    _type: 'courier',
    name: 'Mas Budi Libur',
    phone: '087799990000',
    pin: '9900',
    isActive: true,
    status: 'active',
  })

  mockDb.set('customer-1', {
    _id: 'customer-1',
    _type: 'customer',
    name: 'Ibu Siti Warga',
    phone: '081277778888',
    address: 'Dusun Glagahmalang RT 01 RW 02',
    pin: '123456',
    isVerified: true,
    successfulOrders: 0,
    failedOrders: 0,
  })
}

vi.mock('@/lib/whatsapp', async () => {
  const actual = await vi.importActual<typeof import('@/lib/whatsapp')>(
    '@/lib/whatsapp'
  )
  return {
    ...actual,
    sendWhatsAppNotification: vi.fn(async (target: string, message: string) => {
      let clean = target.replace(/\D/g, '')
      if (clean.startsWith('0')) clean = '62' + clean.slice(1)
      waOutbox.push({ target: clean, message })
      return { success: true }
    }),
    // Mengikuti perilaku asli: log info admin hanya terkirim bila toggle aktif
    sendAdminLogNotification: vi.fn(
      async (target: string, message: string, isEnabled: boolean) => {
        if (!isEnabled) return { success: true, skipped: true }
        let clean = target.replace(/\D/g, '')
        if (clean.startsWith('0')) clean = '62' + clean.slice(1)
        waOutbox.push({ target: clean, message })
        return { success: true }
      }
    ),
  }
})

// SECURITY FIX [AUD-001]: mock cookie sesi admin agar server action admin lolos guard.
// Token di-seed secara lazy (saat cookies() dipanggil) karena factory vi.mock tereksekusi
// sebelum env .env.local dimuat — secret signing harus sama dengan runtime.
vi.mock('next/headers', async () => {
  const store = new Map<string, string>()
  let seeded = false
  const seedSession = async () => {
    if (seeded) return
    seeded = true
    const { createPortalSessionToken } = await import('@/lib/actionToken')
    store.set('pawon_admin_session', createPortalSessionToken('admin', 'admin-root'))
  }
  return {
    cookies: async () => {
      await seedSession()
      return {
        get: (name: string) => (store.has(name) ? { value: store.get(name) } : undefined),
        set: (name: string, value: string) => {
          store.set(name, value)
        },
      }
    },
    headers: async () => new Headers(),
  }
})


// ---------------------------------------------------------------------------
// Fase 2 (ADR-008): write-path order/customer/review pindah ke SQL (Drizzle).
// Mock @/db/orderRepository di atas mockDb in-memory agar alur E2E tetap
// menguji action nyata dengan storage yang sama (struktur dokumen Sanity-like).
// ---------------------------------------------------------------------------
let simOrderSeq = 0
let simRevSeq = 0
let simCourierSeq = 0

function findOrderDoc(orderNumber: string) {
  return Array.from(mockDb.values()).find(
    (d: any) => d._type === 'order' && d.orderNumber === orderNumber
  )
}

function mapLifecycleOrder(doc: any) {
  const courierDoc = doc.courier?._ref ? mockDb.get(doc.courier._ref) : null
  const items = (doc.items || []).map((it: any) => {
    const prod = it.product?._ref ? mockDb.get(it.product._ref) : null
    const vend = prod?.vendor?._ref ? mockDb.get(prod.vendor._ref) : null
    return {
      quantity: it.quantity,
      price: Number(it.price || 0),
      note: it.note,
      product: prod
        ? {
            _id: prod._id,
            name: prod.name,
            stock: prod.stock ?? 0,
            vendor: vend
              ? {
                  _id: vend._id,
                  phone: vend.phone || '',
                  name: vend.name || '',
                  address: vend.address ?? null,
                  latitude: typeof vend.latitude === 'number' ? vend.latitude : null,
                  longitude: typeof vend.longitude === 'number' ? vend.longitude : null,
                }
              : { _id: '', phone: '', name: '', address: null, latitude: null, longitude: null },
          }
        : null,
    }
  })
  return {
    _id: doc._id,
    _createdAt: doc._createdAt || new Date().toISOString(),
    _updatedAt: doc._updatedAt || new Date().toISOString(),
    orderNumber: doc.orderNumber,
    orderCategory: doc.orderCategory || 'product',
    customerName: doc.customerName,
    customerPhone: doc.customerPhone,
    deliveryAddress: doc.deliveryAddress,
    totalAmount: Number(doc.totalAmount || 0),
    shippingFee: Number(doc.shippingFee || 0),
    productSubtotal: doc.productSubtotal ?? null,
    courierCommissionAmount: doc.courierCommissionAmount ?? null,
    kalurahanFeeAmount: doc.kalurahanFeeAmount ?? null,
    exceededFloatCash: !!doc.exceededFloatCash,
    paymentMethod: doc.paymentMethod || 'cod',
    paymentStatus: doc.paymentStatus || 'unpaid',
    status: doc.status || 'pending',
    courierOfferedAt: doc.courierOfferedAt ?? null,
    rejectedCourierIds: doc.rejectedCourierIds || [],
    customerId: doc.customer?._ref ?? null,
    courier: courierDoc
      ? {
          _id: courierDoc._id,
          phone: courierDoc.phone,
          name: courierDoc.name,
          customFloatCash: courierDoc.customFloatCash ?? null,
          vehicleInfo: courierDoc.vehicleInfo ?? null,
          plateNumber: courierDoc.plateNumber ?? null,
        }
      : null,
    items,
    completedAt: doc.completedAt ?? null,
  }
}

function applyPatchToOrder(doc: any, updates: Record<string, any>) {
  if ('status' in updates) doc.status = updates.status
  if ('paymentStatus' in updates) doc.paymentStatus = updates.paymentStatus
  if ('courierId' in updates) {
    doc.courier =
      updates.courierId == null
        ? undefined
        : { _type: 'reference', _ref: String(updates.courierId) }
  }
  if ('courierOfferedAt' in updates) doc.courierOfferedAt = updates.courierOfferedAt ?? null
  if ('rejectedCourierIds' in updates) doc.rejectedCourierIds = updates.rejectedCourierIds
  if ('processingAt' in updates) doc.processingAt = updates.processingAt ?? null
  if ('acceptedAt' in updates) doc.acceptedAt = updates.acceptedAt ?? null
  if ('deliveringAt' in updates) doc.deliveringAt = updates.deliveringAt ?? null
  if ('deliveredAt' in updates) doc.deliveredAt = updates.deliveredAt ?? null
  if ('completedAt' in updates) doc.completedAt = updates.completedAt ?? null
  if ('cancellationReason' in updates) doc.cancellationReason = updates.cancellationReason ?? null
  if ('refundRequestedAt' in updates) doc.refundRequestedAt = updates.refundRequestedAt ?? null
  if ('productSubtotal' in updates) doc.productSubtotal = updates.productSubtotal ?? null
  if ('courierCommissionAmount' in updates) doc.courierCommissionAmount = updates.courierCommissionAmount ?? null
  if ('kalurahanFeeAmount' in updates) doc.kalurahanFeeAmount = updates.kalurahanFeeAmount ?? null
  if ('exceededFloatCash' in updates) doc.exceededFloatCash = !!updates.exceededFloatCash
  if ('estimatedPrepMinutes' in updates) doc.estimatedPrepMinutes = updates.estimatedPrepMinutes ?? null
  if ('estimatedDeliveryMinutes' in updates) doc.estimatedDeliveryMinutes = updates.estimatedDeliveryMinutes ?? null
  if ('courierNotes' in updates) doc.courierNotes = updates.courierNotes ?? null
  if ('refundNote' in updates) doc.refundNote = updates.refundNote ?? null
  if ('refundedAt' in updates) doc.refundedAt = updates.refundedAt ?? null
  if ('autoResolutionReason' in updates) doc.autoResolutionReason = updates.autoResolutionReason ?? null
  doc._rev = `rev-${++simRevSeq}`
  doc._updatedAt = new Date().toISOString()
}

vi.mock('@/db/orderRepository', () => ({
  fetchProductOrderMeta: async (productIds: Array<string | number>) => {
    const out: any[] = []
    for (const pid of productIds) {
      const prod = mockDb.get(String(pid))
      if (!prod || prod._type !== 'product') continue
      const vend = prod.vendor?._ref ? mockDb.get(prod.vendor._ref) : null
      // NOTE: test fixtures use string ids (e.g. 'product-1'); keep them as-is
      // so productMetaById lookup by String(p.id) matches in createOrder.
      out.push({
        id: prod._id as any,
        name: prod.name,
        stock: prod.stock ?? 0,
        vendor: {
          id: (vend?._id ?? 0) as any,
          name: vend?.name || '',
          phone: vend?.phone || '',
          address: vend?.address ?? null,
          isOpen: vend?.isOpen !== false,
          closingMessage: vend?.closingMessage ?? null,
          latitude: typeof vend?.latitude === 'number' ? vend.latitude : null,
          longitude: typeof vend?.longitude === 'number' ? vend.longitude : null,
        },
      })
    }
    return out
  },
  fetchVendorPointsForProducts: async () => [],
  pickNextRoundRobinCourierSql: async (excludedIds: string[] = []) => {
    const couriers = Array.from(mockDb.values()).filter(
      (d: any) =>
        d._type === 'courier' &&
        !d._id.startsWith('drafts.') &&
        d.isActive !== false &&
        d.status !== 'inactive' &&
        !excludedIds.includes(d._id)
    )
    const sorted = [...couriers].sort((a: any, b: any) => {
      const ta = a.lastAssignedAt ? new Date(a.lastAssignedAt).getTime() : 0
      const tb = b.lastAssignedAt ? new Date(b.lastAssignedAt).getTime() : 0
      if (ta !== tb) return ta - tb
      const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0
      const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0
      return ca - cb
    })
    const chosen = sorted[0] || null
    if (chosen) {
      chosen.lastAssignedAt = new Date().toISOString()
      mockDb.set(chosen._id, chosen)
    }
    return {
      courier: chosen
        ? {
            _id: chosen._id,
            name: chosen.name,
            phone: chosen.phone,
            lastAssignedAt: chosen.lastAssignedAt,
            distanceKm: null,
          }
        : null,
      totalActiveCount: couriers.length,
      remainingCount: Math.max(0, couriers.length - 1),
      busyCount: 0,
    }
  },
  createProductOrderTx: async (input: any) => {
    const id = `order-${++simOrderSeq}`
    const doc: any = {
      _id: id,
      _rev: 'rev-1',
      _type: 'order',
      _createdAt: new Date().toISOString(),
      _updatedAt: new Date().toISOString(),
      orderNumber: input.orderNumber,
      orderCategory: input.orderCategory,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      deliveryAddress: input.deliveryAddress,
      totalAmount: input.totalAmount,
      shippingFee: input.shippingFee,
      productSubtotal: input.productSubtotal,
      courierCommissionAmount: input.courierCommissionAmount,
      kalurahanFeeAmount: input.kalurahanFeeAmount,
      exceededFloatCash: input.exceededFloatCash,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'unpaid',
      status: input.status,
      customer: input.customerId
        ? { _type: 'reference', _ref: String(input.customerId) }
        : undefined,
      courier: input.courierId
        ? { _type: 'reference', _ref: String(input.courierId) }
        : undefined,
      courierOfferedAt: input.courierOfferedAt
        ? new Date(input.courierOfferedAt).toISOString()
        : null,
      processingAt: input.processingAt ? new Date(input.processingAt).toISOString() : null,
      estimatedPrepMinutes: input.estimatedPrepMinutes ?? null,
      estimatedDeliveryMinutes: input.estimatedDeliveryMinutes ?? null,
      shippingDistanceKm: input.shippingDistanceKm ?? null,
      isDistanceBasedShipping: !!input.isDistanceBasedShipping,
      destinationCoords:
        input.destinationLat != null && input.destinationLng != null
          ? { lat: input.destinationLat, lng: input.destinationLng }
          : undefined,
      rejectedCourierIds: [],
      items: (input.items || []).map((it: any) => {
        // Fixture memakai id string non-numerik ('product-1'); fallback by name
        let prodRef: string | null =
          it.productId != null ? String(it.productId) : null
        if (!prodRef && it.productName) {
          const match = Array.from(mockDb.values()).find(
            (d: any) => d._type === 'product' && d.name === it.productName
          )
          prodRef = match?._id ?? null
        }
        return {
          quantity: it.quantity,
          price: it.price,
          note: it.note,
          product: prodRef
            ? { _type: 'reference', _ref: prodRef }
            : null,
        }
      }),
    }
    mockDb.set(id, doc)
    return { orderId: id, orderNumber: input.orderNumber }
  },
  fetchLifecycleOrder: async (orderNumber: string) => {
    const doc = findOrderDoc(orderNumber)
    return doc ? mapLifecycleOrder(doc) : null
  },
  patchOrder: async (orderId: string | number, updates: Record<string, any>, expectedStatus?: string | null) => {
    const doc = mockDb.get(String(orderId))
    if (!doc || doc._type !== 'order') return { ok: false }
    if (expectedStatus && doc.status !== expectedStatus) {
      return { ok: false, conflict: true }
    }
    applyPatchToOrder(doc, updates)
    mockDb.set(String(orderId), doc)
    return { ok: true }
  },
  // ---- Fase 3: fungsi SOP engine (worker) di atas mockDb ----
  fetchSopOpenOrders: async () =>
    Array.from(mockDb.values())
      .filter(
        (d: any) =>
          d._type === 'order' &&
          !d._id.startsWith('drafts.') &&
          ['pending', 'accepted', 'processing', 'shipped', 'delivering', 'delivered'].includes(d.status)
      )
      .map((d: any) => ({
        _id: d._id,
        orderNumber: d.orderNumber,
        customerName: d.customerName,
        customerPhone: d.customerPhone,
        customerId: d.customer?._ref ?? null,
        paymentMethod: d.paymentMethod,
        paymentStatus: d.paymentStatus,
        totalAmount: Number(d.totalAmount || 0),
        status: d.status,
        _createdAt: d._createdAt,
        _updatedAt: d._updatedAt || d._createdAt,
      })),
  fetchPendingQrisOrders: async () =>
    Array.from(mockDb.values())
      .filter(
        (d: any) =>
          d._type === 'order' &&
          !d._id.startsWith('drafts.') &&
          d.status === 'pending' &&
          d.paymentMethod === 'qris' &&
          d.paymentStatus !== 'paid'
      )
      .map((d: any) => ({
        _id: d._id,
        orderNumber: d.orderNumber,
        customerName: d.customerName,
        customerPhone: d.customerPhone,
        customerId: d.customer?._ref ?? null,
        paymentMethod: d.paymentMethod,
        paymentStatus: d.paymentStatus,
        totalAmount: Number(d.totalAmount || 0),
        status: d.status,
        _createdAt: d._createdAt,
        _updatedAt: d._updatedAt || d._createdAt,
      })),
  fetchOfferedCourierOrders: async () =>
    Array.from(mockDb.values())
      .filter(
        (d: any) =>
          d._type === 'order' &&
          !d._id.startsWith('drafts.') &&
          (d.status === 'processing' || d.status === 'shipped') &&
          Boolean(d.courierOfferedAt)
      )
      .map((ord: any) => {
        const c = ord.courier?._ref ? mockDb.get(ord.courier._ref) : null
        return {
          _id: ord._id,
          orderNumber: ord.orderNumber,
          customerName: ord.customerName,
          deliveryAddress: ord.deliveryAddress,
          paymentMethod: ord.paymentMethod,
          paymentStatus: ord.paymentStatus,
          totalAmount: Number(ord.totalAmount || 0),
          productSubtotal: ord.productSubtotal ?? null,
          courierOfferedAt: ord.courierOfferedAt,
          rejectedCourierIds: ord.rejectedCourierIds || [],
          courier: c ? { _id: c._id, name: c.name, phone: c.phone } : null,
          items: (ord.items || []).map((it: any) => {
            const prod = it.product?._ref ? mockDb.get(it.product._ref) : null
            const vend = prod?.vendor?._ref ? mockDb.get(prod.vendor._ref) : null
            return {
              quantity: it.quantity,
              price: Number(it.price || 0),
              note: it.note ?? null,
              product: prod
                ? {
                    name: prod.name,
                    vendor: vend
                      ? {
                          name: vend.name,
                          address: vend.address ?? null,
                          phone: vend.phone || '',
                          latitude: typeof vend.latitude === 'number' ? vend.latitude : null,
                          longitude: typeof vend.longitude === 'number' ? vend.longitude : null,
                        }
                      : null,
                  }
                : null,
            }
          }),
        }
      }),
  claimCourierTimeoutSkip: async (
    orderId: string | number,
    nextCourierId: string | number | null,
    nextOfferedAt: Date | null,
    rejectedCourierIds: string[],
    expectedOfferedAt: Date
  ) => {
    const doc = mockDb.get(String(orderId))
    if (!doc || doc._type !== 'order') return { ok: false }
    const expectedMs = new Date(expectedOfferedAt).getTime()
    const actualMs = doc.courierOfferedAt ? new Date(doc.courierOfferedAt).getTime() : NaN
    if (Number.isNaN(actualMs) || actualMs !== expectedMs) {
      return { ok: false, conflict: true }
    }
    doc.courier =
      nextCourierId != null
        ? { _type: 'reference', _ref: String(nextCourierId) }
        : undefined
    doc.courierOfferedAt = nextOfferedAt ? new Date(nextOfferedAt).toISOString() : null
    doc.rejectedCourierIds = rejectedCourierIds
    doc._rev = `rev-${++simRevSeq}`
    mockDb.set(String(orderId), doc)
    return { ok: true }
  },
  cancelPendingQrisOrder: async (orderId: string | number, reason: string) => {
    const doc = mockDb.get(String(orderId))
    if (!doc || doc._type !== 'order') return { ok: false }
    if (doc.status !== 'pending' || doc.paymentMethod !== 'qris' || doc.paymentStatus === 'paid') {
      return { ok: false, conflict: true }
    }
    doc.status = 'cancelled'
    doc.autoResolutionReason = reason
    doc.courierOfferedAt = null
    doc._rev = `rev-${++simRevSeq}`
    mockDb.set(String(orderId), doc)
    return { ok: true }
  },
  incrementCustomerSuccessfulOrders: async (customerId: string | number) => {
    const cust = mockDb.get(String(customerId))
    if (cust && cust._type === 'customer') {
      cust.successfulOrders = (cust.successfulOrders || 0) + 1
      mockDb.set(String(customerId), cust)
    }
  },
  updateSopLastRunAt: async () => {},
  finalizeCompletedOrderTx: async (
    orderId: string | number,
    updates: Record<string, any>,
    customerId: string | number | null,
    items: Array<{ productId: number | null; quantity: number }>,
    expectedStatus?: string | null
  ) => {
    const doc = mockDb.get(String(orderId))
    if (!doc || doc._type !== 'order') return { ok: false }
    if (expectedStatus && doc.status !== expectedStatus) {
      return { ok: false, conflict: true }
    }
    applyPatchToOrder(doc, updates)
    if (customerId != null) {
      const cust = mockDb.get(String(customerId))
      if (cust && cust._type === 'customer') {
        cust.successfulOrders = (cust.successfulOrders || 0) + 1
        mockDb.set(String(customerId), cust)
      }
    }
    // productId bisa null untuk fixture id string; fallback ke item doc order (index sama)
    const docItems = doc.items || []
    items.forEach((it, idx) => {
      const ref =
        it.productId != null ? String(it.productId) : docItems[idx]?.product?._ref
      const prod = ref ? mockDb.get(String(ref)) : null
      if (prod && prod._type === 'product') {
        prod.stock = Math.max(0, (prod.stock || 0) - (Number(it.quantity) || 0))
        mockDb.set(String(ref), prod)
      }
    })
    mockDb.set(String(orderId), doc)
    return { ok: true, conflict: false }
  },
  fetchOrderOwnerById: async (orderId: string | number) => {
    const doc = mockDb.get(String(orderId))
    return doc?._type === 'order'
      ? { orderNumber: doc.orderNumber, customerPhone: doc.customerPhone }
      : null
  },
  fetchOrderPaymentStatus: async (orderNumber: string) => {
    const doc = findOrderDoc(orderNumber)
    return doc ? { status: doc.status, paymentStatus: doc.paymentStatus } : null
  },
  fetchOrderForPickup: async (orderNumber: string) => {
    const doc = findOrderDoc(orderNumber)
    if (!doc) return null
    return {
      orderNumber: doc.orderNumber,
      customerName: doc.customerName,
      customerPhone: doc.customerPhone,
      deliveryAddress: doc.deliveryAddress,
      paymentMethod: doc.paymentMethod,
      totalAmount: Number(doc.totalAmount || 0),
      productSubtotal: doc.productSubtotal ?? null,
      shippingDistanceKm: doc.shippingDistanceKm ?? null,
      items: (doc.items || []).map((it: any) => {
        const prod = it.product?._ref ? mockDb.get(it.product._ref) : null
        const vend = prod?.vendor?._ref ? mockDb.get(prod.vendor._ref) : null
        return {
          quantity: it.quantity,
          price: Number(it.price || 0),
          note: it.note,
          product: prod
            ? {
                name: prod.name,
                vendor: {
                  name: vend?.name || 'Lapak UMKM',
                  address: vend?.address ?? null,
                  phone: vend?.phone || '',
                  latitude: typeof vend?.latitude === 'number' ? vend.latitude : null,
                  longitude: typeof vend?.longitude === 'number' ? vend.longitude : null,
                },
              }
            : null,
        }
      }),
    }
  },
  fetchOrderForReview: async (orderNumber: string) => {
    const doc = findOrderDoc(orderNumber)
    if (!doc) return null
    return {
      id: Number(doc._id.replace(/\D/g, '')) || 0,
      orderNumber: doc.orderNumber,
      status: doc.status,
      orderCategory: doc.orderCategory || 'product',
      customerName: doc.customerName,
      customerPhone: doc.customerPhone,
      hasSubmittedReview: !!doc.hasSubmittedReview,
      courierId: doc.courier?._ref ? Number(String(doc.courier._ref).replace(/\D/g, '')) : null,
    }
  },
  fetchLockingCourierOrders: async () => {
    return Array.from(mockDb.values())
      .filter(
        (d: any) =>
          d._type === 'order' &&
          !d._id.startsWith('drafts.') &&
          d.orderCategory !== 'service' &&
          d.courier?._ref &&
          (['accepted', 'shipped', 'delivering'].includes(d.status) ||
            (d.status === 'processing' && !d.courierOfferedAt))
      )
      .map((d: any) => ({
        _id: d._id,
        orderNumber: d.orderNumber,
        status: d.status,
        orderCategory: d.orderCategory || 'product',
        courierOfferedAt: d.courierOfferedAt ?? null,
        courierId: d.courier._ref,
      }))
  },
  markOrderItemsPickedUpTx: async () => ({ ok: true, markedCount: 0 }),
  markVendorItemsReadyTx: async (orderNumber: string, vendorId: string) => {
    const ord = Array.from(mockDb.values()).find(
      (d: any) => d._type === 'order' && d.orderNumber === orderNumber
    )
    if (!ord) return { ok: false, error: 'Pesanan tidak ditemukan.' }
    let count = 0
    for (const it of ord.items || []) {
      const prod = mockDb.get(it.product?._ref)
      const vid = prod?.vendor?._ref || it.vendorId
      if (!vendorId || String(vid) === String(vendorId)) {
        it.vendorReadyAt = new Date().toISOString()
        count++
      }
    }
    return { ok: true, markedCount: count }
  },
  getOrderVendorReadiness: async (orderNumber: string) => {
    const ord = Array.from(mockDb.values()).find(
      (d: any) => d._type === 'order' && d.orderNumber === orderNumber
    )
    if (!ord) return null
    const map = new Map<string, boolean>()
    for (const it of ord.items || []) {
      if (it.cancelledAt) continue
      const prod = mockDb.get(it.product?._ref)
      const vid = String(prod?.vendor?._ref || it.vendorId || '')
      if (!vid) continue
      const ready = Boolean(it.vendorReadyAt)
      if (!map.has(vid)) map.set(vid, ready)
      else if (!ready) map.set(vid, false)
    }
    const activeVendorIds = Array.from(map.keys())
    const readyVendorIds = activeVendorIds.filter((k) => map.get(k))
    const unreadyVendorIds = activeVendorIds.filter((k) => !map.get(k))
    return {
      orderId: 1,
      status: ord.status,
      orderCategory: ord.orderCategory || 'product',
      activeVendorIds,
      readyVendorIds,
      unreadyVendorIds,
      isMultiVendor: activeVendorIds.length > 1,
      allReady: activeVendorIds.length > 0 && unreadyVendorIds.length === 0,
    }
  },
  cancelVendorItemsTx: async (orderNumber: string, vendorId: string, reason: string) => {
    const ord = Array.from(mockDb.values()).find(
      (d: any) => d._type === 'order' && d.orderNumber === orderNumber
    )
    if (!ord) return { ok: false, error: 'Pesanan tidak ditemukan.' }
    let cancelledCount = 0
    for (const it of ord.items || []) {
      const prod = mockDb.get(it.product?._ref)
      const vid = String(prod?.vendor?._ref || it.vendorId || '')
      if (vid === String(vendorId) && !it.cancelledAt) {
        it.cancelledAt = new Date().toISOString()
        it.cancelReason = reason
        cancelledCount++
      }
    }
    const remaining = (ord.items || []).filter((it: any) => !it.cancelledAt)
    const allCancelled = remaining.length === 0
    if (allCancelled) {
      ord.status = 'cancelled'
      ord.courierOfferedAt = null
      ord.cancellationReason = reason
    }
    return {
      ok: true,
      allCancelled,
      cancelledCount,
      refundAmount: allCancelled ? ord.totalAmount : 0,
      totalRefundAmount: allCancelled ? ord.totalAmount : 0,
      shippingRefund: 0,
      newTotalAmount: allCancelled ? 0 : ord.totalAmount,
      orderNumber: ord.orderNumber,
      customerName: ord.customerName,
      customerPhone: ord.customerPhone,
      paymentMethod: ord.paymentMethod,
      wasPaidQris: ord.paymentMethod === 'qris' && ord.paymentStatus === 'paid',
      reason,
    }
  },
  upsertCustomer: async (name: string, phone: string, address: string) => {
    const existing = Array.from(mockDb.values()).find(
      (d: any) => d._type === 'customer' && d.phone === phone
    )
    if (existing) {
      existing.name = name
      existing.address = address
      mockDb.set(existing._id, existing)
      return existing._id
    }
    const id = `customer-${++simOrderSeq}`
    mockDb.set(id, {
      _id: id,
      _type: 'customer',
      name,
      phone,
      address,
      pin: '123456',
      isVerified: false,
      successfulOrders: 0,
      failedOrders: 0,
    })
    return id
  },
  getCustomerById: async (id: string | number) => {
    const doc = mockDb.get(String(id))
    if (!doc || doc._type !== 'customer') return null
    return {
      _id: doc._id,
      name: doc.name,
      phone: doc.phone,
      address: doc.address ?? null,
      pin: doc.pin ?? null,
      isVerified: !!doc.isVerified,
      successfulOrders: doc.successfulOrders || 0,
      failedOrders: doc.failedOrders || 0,
    }
  },
  findCustomerByPhones: async (phones: string[]) => {
    const doc = Array.from(mockDb.values()).find(
      (d: any) => d._type === 'customer' && phones.includes(d.phone)
    )
    return doc
      ? {
          _id: doc._id,
          name: doc.name,
          phone: doc.phone,
          address: doc.address ?? null,
          pin: doc.pin ?? null,
          isVerified: !!doc.isVerified,
          successfulOrders: doc.successfulOrders || 0,
          failedOrders: doc.failedOrders || 0,
        }
      : null
  },
  findCustomerByExactPhone: async (phone: string) => {
    const doc = Array.from(mockDb.values()).find(
      (d: any) => d._type === 'customer' && d.phone === phone
    )
    return doc
      ? {
          _id: doc._id,
          name: doc.name,
          phone: doc.phone,
          address: doc.address ?? null,
          pin: doc.pin ?? null,
          isVerified: !!doc.isVerified,
          successfulOrders: doc.successfulOrders || 0,
          failedOrders: doc.failedOrders || 0,
        }
      : null
  },
  createCustomerFromOrder: async (name: string, phone: string) => {
    const id = `customer-${++simOrderSeq}`
    mockDb.set(id, {
      _id: id,
      _type: 'customer',
      name,
      phone,
      address: '-',
      pin: '123456',
      isVerified: false,
      successfulOrders: 0,
      failedOrders: 0,
    })
    return id
  },
  findOrderCustomerByPhones: async (phones: string[]) => {
    const doc = Array.from(mockDb.values()).find(
      (d: any) => d._type === 'order' && phones.includes(d.customerPhone)
    )
    return doc ? { customerName: doc.customerName, customerPhone: doc.customerPhone } : null
  },
  updateCustomerPin: async (customerId: string | number, pin: string) => {
    const doc = mockDb.get(String(customerId))
    if (doc && doc._type === 'customer') {
      doc.pin = pin
      mockDb.set(String(customerId), doc)
    }
    return true
  },
  insertReview: async () => {},
  recalcTargetRating: async () => {},
  markOrderReviewed: async (orderId: number) => {
    const doc = mockDb.get(String(orderId))
    if (doc) {
      doc.hasSubmittedReview = true
      mockDb.set(String(orderId), doc)
    }
  },
  insertVendorRegistration: async (input: any) => {
    const id = `vendor-${++simOrderSeq}`
    mockDb.set(id, {
      _id: id,
      _type: 'vendor',
      name: input.name,
      slug: { _type: 'slug', current: input.slug },
      phone: input.phone,
      address: input.address ?? null,
      description: input.description ?? null,
      businessType: input.businessType,
      pin: '123456',
      isOpen: true,
      isVerified: false,
    })
    return id
  },
  insertCourierRegistration: async (input: any) => {
    const id = `courier-${++simOrderSeq}`
    mockDb.set(id, {
      _id: id,
      _type: 'courier',
      name: input.name,
      phone: input.phone,
      pin: '123456',
      isActive: false,
      status: 'inactive',
    })
    return id
  },
  fetchServiceForOrder: async (serviceId: string | number) => {
    const doc = mockDb.get(String(serviceId))
    if (!doc || doc._type !== 'service') return null
    const vend = doc.vendor?._ref ? mockDb.get(doc.vendor._ref) : null
    return {
      _id: String(doc._id),
      name: doc.name,
      price: Number(doc.price || 0),
      vendor: { _id: vend?._id || '', name: vend?.name || '', phone: vend?.phone || '' },
    }
  },
}))

// Fase 4: aksi admin kini baca/tulis lewat repo Drizzle — mock di atas mockDb
vi.mock('@/db/adminRepository', () => ({
  fetchAdminOrderForAction: async (orderId: string | number) => {
    const doc = mockDb.get(String(orderId))
    if (!doc || doc._type !== 'order') return null
    const courierDoc = doc.courier?._ref ? mockDb.get(doc.courier._ref) : null
    const items = (doc.items || []).map((it: any) => {
      const prod = it.product?._ref ? mockDb.get(it.product._ref) : null
      const vend = prod?.vendor?._ref ? mockDb.get(prod.vendor._ref) : null
      return {
        quantity: it.quantity,
        price: Number(it.price || 0),
        note: it.note ?? null,
        product: prod
          ? {
              _id: prod._id,
              name: prod.name,
              vendor: vend
                ? {
                    _id: vend._id,
                    name: vend.name || '',
                    phone: vend.phone || '',
                    address: vend.address ?? null,
                    latitude: typeof vend.latitude === 'number' ? vend.latitude : null,
                    longitude: typeof vend.longitude === 'number' ? vend.longitude : null,
                  }
                : null,
            }
          : null,
      }
    })
    return {
      _id: doc._id,
      _createdAt: doc._createdAt || new Date().toISOString(),
      orderNumber: doc.orderNumber,
      orderCategory: doc.orderCategory || 'product',
      customerName: doc.customerName,
      customerPhone: doc.customerPhone,
      deliveryAddress: doc.deliveryAddress,
      totalAmount: Number(doc.totalAmount || 0),
      productSubtotal: doc.productSubtotal ?? null,
      shippingFee: Number(doc.shippingFee || 0),
      paymentMethod: doc.paymentMethod || 'cod',
      paymentStatus: doc.paymentStatus || 'unpaid',
      status: doc.status,
      statusGuard: doc.status,
      processingAt: doc.processingAt ?? null,
      acceptedAt: doc.acceptedAt ?? null,
      courierOfferedAt: doc.courierOfferedAt ?? null,
      courierId: doc.courier?._ref ?? null,
      courierPhone: courierDoc?.phone ?? null,
      courierName: courierDoc?.name ?? null,
      rejectedCourierIds: doc.rejectedCourierIds || [],
      estimatedPrepMinutes: doc.estimatedPrepMinutes ?? null,
      estimatedDeliveryMinutes: doc.estimatedDeliveryMinutes ?? null,
      items,
    }
  },
  fetchCourierForAdmin: async (courierId: string | number) => {
    const doc = mockDb.get(String(courierId))
    if (!doc || doc._type !== 'courier') return null
    return {
      _id: doc._id,
      name: doc.name,
      phone: doc.phone,
      vehicleInfo: doc.vehicleInfo ?? null,
      plateNumber: doc.plateNumber ?? null,
      customFloatCash: doc.customFloatCash ?? null,
    }
  },
  markCourierAssigned: async (courierId: string | number) => {
    const doc = mockDb.get(String(courierId))
    if (doc && doc._type === 'courier') {
      doc.lastAssignedAt = new Date().toISOString()
      mockDb.set(String(courierId), doc)
    }
  },
  upsertCourier: async (input: any) => {
    if (input._id) {
      const doc = mockDb.get(String(input._id))
      if (doc && doc._type === 'courier') {
        if (input.name !== undefined) doc.name = input.name
        if (input.phone !== undefined) doc.phone = input.phone
        if (input.pin !== undefined && input.pin !== null) doc.pin = input.pin
        if (input.isActive !== undefined) {
          doc.isActive = input.isActive
          doc.status = input.isActive ? 'active' : 'inactive'
        }
        if (input.statusMessage !== undefined) doc.statusMessage = input.statusMessage
        if (input.vehicleInfo !== undefined) doc.vehicleInfo = input.vehicleInfo
        if (input.plateNumber !== undefined) doc.plateNumber = input.plateNumber
        mockDb.set(String(input._id), doc)
      }
      return String(input._id)
    }
    const id = `courier-sim-${++simCourierSeq}`
    const active = input.isActive ?? true
    mockDb.set(id, {
      _id: id,
      _type: 'courier',
      name: input.name || '',
      phone: input.phone || '',
      pin: input.pin || '123456',
      isActive: active,
      status: active ? 'active' : 'inactive',
      statusMessage: input.statusMessage ?? '',
      vehicleInfo: input.vehicleInfo ?? null,
      plateNumber: input.plateNumber ?? null,
      createdAt: new Date().toISOString(),
    })
    return id
  },
  updateAppSettingsRow: async (updates: Record<string, unknown>) => {
    const s: any = Array.from(mockDb.values()).find((d: any) => d._type === 'appSettings')
    if (s) {
      Object.assign(s, updates)
      mockDb.set('appSettings', s)
    }
  },
}))

// Portal kurir/vendor (Fase 4): implementasi in-memory di atas mockDb
function mapSimPortalOrder(ord: any) {
  const courierDoc = ord.courier?._ref ? mockDb.get(ord.courier._ref) : null
  return {
    _id: ord._id,
    orderNumber: ord.orderNumber,
    orderCategory: ord.orderCategory || 'product',
    customerName: ord.customerName,
    customerPhone: ord.customerPhone,
    deliveryAddress: ord.deliveryAddress,
    paymentMethod: ord.paymentMethod,
    paymentStatus: ord.paymentStatus,
    status: ord.status,
    courierOfferedAt: ord.courierOfferedAt ?? null,
    serviceDate: ord.serviceDate ?? null,
    _createdAt: ord._createdAt ?? null,
    serviceNameSnapshot: ord.serviceNameSnapshot ?? null,
    vendorNameSnapshot: ord.vendorNameSnapshot ?? null,
    totalPrice: Number(ord.totalAmount || 0),
    totalAmount: Number(ord.totalAmount || 0),
    serviceItem: ord.serviceNameSnapshot
      ? {
          name: ord.serviceNameSnapshot,
          price: Number(ord.totalAmount || 0),
          vendorName: ord.vendorNameSnapshot ?? null,
        }
      : null,
    courier: courierDoc
      ? {
          name: courierDoc.name,
          phone: courierDoc.phone ?? null,
          photoUrl: courierDoc.photo ?? null,
          vehicleInfo: courierDoc.vehicleInfo ?? null,
          plateNumber: courierDoc.plateNumber ?? null,
        }
      : null,
    items: (ord.items || []).map((it: any) => {
      const prod = it.product?._ref ? mockDb.get(it.product._ref) : null
      const vend = prod?.vendor?._ref ? mockDb.get(prod.vendor._ref) : null
      return {
        quantity: it.quantity,
        price: it.price ?? null,
        note: it.note ?? null,
        productNameSnapshot: it.productNameSnapshot ?? null,
        vendorNameSnapshot: it.vendorNameSnapshot ?? null,
        product: prod
          ? {
              _id: prod._id,
              name: prod.name,
              vendorId: prod.vendor?._ref ?? null,
              vendorName: vend?.name ?? null,
            }
          : it.productNameSnapshot
            ? {
                _id: null,
                name: it.productNameSnapshot,
                vendorId: null,
                vendorName: it.vendorNameSnapshot ?? null,
              }
            : null,
      }
    }),
  }
}

function simOrderMatchesDay(ord: any, startIso: string) {
  if (!['completed', 'cancelled'].includes(ord.status)) return false
  const ts = new Date(ord.completedAt || ord._updatedAt || ord._createdAt || 0).getTime()
  return ts >= new Date(startIso).getTime()
}

vi.mock('@/db/portalRepository', () => ({
  fetchCourierByPhone: async (variants: string[]) => {
    const found = Array.from(mockDb.values()).find(
      (d: any) =>
        d._type === 'courier' && !d._id.startsWith('drafts.') && variants.includes(d.phone)
    )
    if (!found) return null
    return {
      _id: found._id,
      name: found.name,
      phone: found.phone,
      pin: found.pin ?? null,
      isActive: found.isActive !== false,
      status: found.status || 'active',
      statusMessage: found.statusMessage ?? null,
      customFloatCash: found.customFloatCash ?? null,
      isSettlementBlocked: !!found.isSettlementBlocked,
      settlementBlockedReason: found.settlementBlockedReason ?? null,
      lastSettledAt: found.lastSettledAt ?? null,
      ratingAvg: Number(found.ratingAvg ?? 0),
      ratingCount: found.ratingCount ?? 0,
    }
  },
  fetchCourierPortal: async (courierId: string | number) => {
    const doc = mockDb.get(String(courierId))
    if (!doc || doc._type !== 'courier') return null
    return {
      _id: doc._id,
      name: doc.name,
      phone: doc.phone,
      isActive: doc.isActive !== false,
      status: doc.status || 'active',
      statusMessage: doc.statusMessage ?? null,
      customFloatCash: doc.customFloatCash ?? null,
      isSettlementBlocked: !!doc.isSettlementBlocked,
      settlementBlockedReason: doc.settlementBlockedReason ?? null,
      lastSettledAt: doc.lastSettledAt ?? null,
      ratingAvg: Number(doc.ratingAvg ?? 0),
      ratingCount: doc.ratingCount ?? 0,
    }
  },
  updateCourierPortalStatus: async (courierId: string | number, data: { isActive: boolean; statusMessage?: string }) => {
    const doc = mockDb.get(String(courierId))
    if (doc && doc._type === 'courier') {
      doc.isActive = data.isActive
      doc.status = data.isActive ? 'active' : 'inactive'
      doc.statusMessage = data.statusMessage || ''
      mockDb.set(String(courierId), doc)
    }
  },
  fetchCourierPortalOrders: async () =>
    Array.from(mockDb.values())
      .filter(
        (d: any) =>
          d._type === 'order' && !d._id.startsWith('drafts.') &&
          d.status !== 'completed' && d.status !== 'cancelled'
      )
      .map(mapSimPortalOrder),
  fetchCourierFinanceData: async () => ({
    customFloatCash: null,
    isSettlementBlocked: false,
    settlementBlockedReason: null,
    openOrders: [],
    openSettlements: [],
  }),
  fetchCourierTodayOrders: async (courierId: string | number, startIso: string) =>
    Array.from(mockDb.values())
      .filter(
        (d: any) =>
          d._type === 'order' &&
          !d._id.startsWith('drafts.') &&
          d.courier?._ref === String(courierId) &&
          simOrderMatchesDay(d, startIso)
      )
      .map(mapSimPortalOrder),
  fetchVendorByPhone: async (variants: string[]) => {
    const found = Array.from(mockDb.values()).find(
      (d: any) =>
        d._type === 'vendor' && !d._id.startsWith('drafts.') && variants.includes(d.phone)
    )
    if (!found) return null
    return {
      _id: found._id,
      name: found.name,
      phone: found.phone,
      pin: found.pin ?? null,
      description: found.description ?? null,
      isOpen: found.isOpen !== false,
      closingMessage: found.closingMessage ?? null,
      businessType: found.businessType || 'product',
      latitude: typeof found.latitude === 'number' ? found.latitude : null,
      longitude: typeof found.longitude === 'number' ? found.longitude : null,
      ratingAvg: Number(found.ratingAvg ?? 0),
      ratingCount: found.ratingCount ?? 0,
      slug: found.slug ?? '',
    }
  },
  fetchVendorPortal: async () => null,
  updateVendorPortalProfile: async () => {},
  fetchVendorPortalOrders: async () =>
    Array.from(mockDb.values())
      .filter(
        (d: any) =>
          d._type === 'order' && !d._id.startsWith('drafts.') &&
          d.status !== 'completed' && d.status !== 'cancelled'
      )
      .map(mapSimPortalOrder),
  fetchVendorTodayOrders: async (_vendorId: string | number, startIso: string) =>
    Array.from(mockDb.values())
      .filter(
        (d: any) =>
          d._type === 'order' && !d._id.startsWith('drafts.') && simOrderMatchesDay(d, startIso)
      )
      .map(mapSimPortalOrder),
  fetchVendorProducts: async () => [],
  fetchVendorServices: async () => [],
  getCatalogVendorId: async () => null,
  createVendorProduct: async () => 'sim-product',
  createVendorService: async () => 'sim-service',
  patchVendorProduct: async () => {},
  patchVendorService: async () => {},
  deleteVendorCatalogEntry: async () => ({ success: true }),
}))

// getAppSettings baca dari mockDb (registrasi vendor/kurir pakai settings dinamis)
vi.mock('@/db/queries', async () => {
  const actual = await vi.importActual<typeof import('@/db/queries')>('@/db/queries')
  return {
    ...actual,
    getAppSettings: vi.fn(async () => {
      const s: any = Array.from(mockDb.values()).find((d: any) => d._type === 'appSettings')
      return {
        adminPhone: s?.adminPhone ?? null,
        adminPin: s?.adminPin ?? null,
        siteName: s?.siteName ?? null,
        defaultShippingFee: Number(s?.defaultShippingFee ?? 5000),
        courierCommissionAmount: Number(s?.courierCommissionAmount ?? 4000),
        kalurahanFeeAmount: Number(s?.kalurahanFeeAmount ?? 2000),
        defaultCourierFloatCash: Number(s?.defaultCourierFloatCash ?? 100000),
        dailySettlementCutoffHour: Number(s?.dailySettlementCutoffHour ?? 16),
        maxSettlementDelayHours: Number(s?.maxSettlementDelayHours ?? 48),
        financeLedgerStartedAt: s?.financeLedgerStartedAt ?? null,
        isMaintenance: !!s?.isMaintenance,
        isOperatingHoursEnabled: !!s?.isOperatingHoursEnabled,
        operatingOpenHour: Number(s?.operatingOpenHour ?? 0),
        operatingCloseHour: Number(s?.operatingCloseHour ?? 0),
        operatingClosedMessage: s?.operatingClosedMessage ?? null,
        isDistanceShippingEnabled: !!s?.isDistanceShippingEnabled,
        shippingBaseKm: Number(s?.shippingBaseKm ?? 0),
        shippingExtraFeePerKm: Number(s?.shippingExtraFeePerKm ?? 0),
        shippingMaxFee: Number(s?.shippingMaxFee ?? 0),
        isSopAutoEnabled: s?.isSopAutoEnabled !== false,
        isAdminWaLogEnabled: s?.isAdminWaLogEnabled === true,
        sopPendingCancelHours: Number(s?.sopPendingCancelHours ?? 0),
        sopStuckWarningHours: Number(s?.sopStuckWarningHours ?? 0),
        sopDeliveredCompleteHours: Number(s?.sopDeliveredCompleteHours ?? 0),
        sopProcessingCancelHours: Number(s?.sopProcessingCancelHours ?? 0),
        sopCourierTimeoutMinutes: Number(s?.sopCourierTimeoutMinutes ?? 0),
        sopQrisTimeoutMinutes: Number(s?.sopQrisTimeoutMinutes ?? 0),
        estimatedPrepMinutes: Number(s?.estimatedPrepMinutes ?? 15),
        estimatedDeliveryMinutes: Number(s?.estimatedDeliveryMinutes ?? 20),
        sopLastRunAt: s?.sopLastRunAt ?? null,
        isQrisEnabled: !!s?.isQrisEnabled,
        qrisMerchantName: s?.qrisMerchantName ?? null,
        qrisNmid: s?.qrisNmid ?? null,
        qrisStaticPayload: s?.qrisStaticPayload ?? null,
      }
    }),
  }
})

process.env.NEXT_PUBLIC_SANITY_PROJECT_ID = 'sim-project'
process.env.NEXT_PUBLIC_SANITY_DATASET = 'production'
process.env.SANITY_API_WRITE_TOKEN = 'sim-write-token'

import {
  saveAppSettings,
  verifyAdminPin,
  adminConfirmAndAssignOrder,
  adminDirectAssignCourier,
  adminUpdateOrderDirect,
} from '@/app/actions/admin'
import { createOrder, getPublicPaymentSettings, updateOrderStatus } from '@/app/actions/order'
import { updateCourierStatus, getCourierByPhone, getCourierDailyHistory } from '@/app/actions/courier-portal'
import { getVendorByPhone, getVendorOrders, getVendorDailyHistory } from '@/app/actions/vendor-portal'
import { registerVendor } from '@/app/actions/vendor'
import { registerCourier } from '@/app/actions/courier'
import { completeOrder } from '@/app/actions/buyer-order'
import { runCourierTimeoutCheck } from '@/lib/orderSopEngine'
import {
  createOrderActionToken,
  createPortalSessionToken,
  normalizePhoneTo62,
} from '@/lib/actionToken'

describe('Factual E2E Simulation: Admin Center, Dynamic QRIS, Courier Sync & WhatsApp Dynamics', () => {
  beforeEach(() => {
    resetSimulationState()
  })

  it('1. Syncs Admin Settings (Admin Phone, PIN, Shipping Fee & Dynamic QRIS) tanpa konsep draft', async () => {
    const saveRes = await saveAppSettings({
      siteName: 'PAWON PONDOKREJO',
      adminPhone: '081199988877',
      adminPin: '77889',
      defaultShippingFee: 6000,
      isMaintenance: false,
      isQrisEnabled: true,
      qrisMerchantName: 'BUMKAL PONDOKREJO',
      qrisNmid: 'ID1026574925990',
      qrisStaticPayload: DEFAULT_PAWON_STATIC_QRIS,
    })

    expect(saveRes.success).toBe(true)
    // MySQL: tidak ada konsep draft Sanity — settings tersimpan di baris app_settings
    expect(mockDb.get('appSettings').adminPin).toBe('77889')

    // Dynamic PIN verification reflects new PIN immediately
    const oldPinCheck = await verifyAdminPin('12341')
    const newPinCheck = await verifyAdminPin('77889')
    expect(oldPinCheck.success).toBe(false)
    expect(newPinCheck.success).toBe(true)

    // Public payment settings reflect new shipping fee & merchant name
    const pubSettings = await getPublicPaymentSettings()
    expect(pubSettings.data.defaultShippingFee).toBe(6000)
    expect(pubSettings.data.qrisMerchantName).toBe('BUMKAL PONDOKREJO')

    // Dynamic QRIS payload locks exact transaction nominal
    const lockedPayload = generateDynamicQRIS(
      pubSettings.data.qrisStaticPayload,
      24000,
      { merchantNameOverride: pubSettings.data.qrisMerchantName }
    )
    expect(validateCRC16(lockedPayload)).toBe(true)
    const parsed = parseQRIS(lockedPayload)
    expect(parsed.summary?.amount).toBe(24000)
    expect(parsed.summary?.merchantName).toBe('BUMKAL PONDOKREJO')
  })

  it('2. Registers new UMKM & Courier without drafts.* trap and syncs Courier resting status', async () => {
    // Update adminPhone first to confirm notifications use dynamic phone
    await saveAppSettings({
      siteName: 'PAWON PONDOKREJO',
      adminPhone: '081199988877',
      adminPin: '12341',
      defaultShippingFee: 5000,
      isMaintenance: false,
      isQrisEnabled: true,
      qrisMerchantName: 'PAWON PONDOKREJO',
      qrisNmid: 'ID1026574925990',
      qrisStaticPayload: DEFAULT_PAWON_STATIC_QRIS,
    })

    const fd = new FormData()
    fd.append('name', 'Bakpia Mbak Sri')
    fd.append('phone', '085712341234')
    fd.append('address', 'Dusun Banjarharjo')
    fd.append('description', 'Bakpia hangat setiap pagi')
    fd.append('businessType', 'product')

    const vRes = await registerVendor(fd)
    expect(vRes.success).toBe(true)
    // Must NOT be created as a hidden draft
    expect(vRes.vendorId?.startsWith('drafts.')).toBe(false)
    const savedVendor = mockDb.get(vRes.vendorId!)
    expect(savedVendor.isVerified).toBe(false)
    expect(savedVendor.pin).toBe('123456')

    const cRes = await registerCourier({ name: 'Kang Joko', phone: '087811112222' })
    expect(cRes.success).toBe(true)
    const savedCourier = mockDb.get(cRes.courierId!)
    expect(savedCourier.isActive).toBe(false)
    expect(savedCourier.status).toBe('inactive')

    // Both registrations notified the dynamic Admin WA (6281199988877)
    expect(waOutbox.some((m) => m.target === '6281199988877' && m.message.includes('Bakpia Mbak Sri'))).toBe(true)
    expect(waOutbox.some((m) => m.target === '6281199988877' && m.message.includes('Kang Joko'))).toBe(true)

    // When courier-resting toggles off in Courier Portal, both isActive and status become inactive
    await updateCourierStatus(
      'courier-resting',
      {
        isActive: false,
        statusMessage: 'Sedang istirahat makan siang',
      },
      createPortalSessionToken('courier', 'courier-resting')
    )
    expect(mockDb.get('courier-resting').isActive).toBe(false)
    expect(mockDb.get('courier-resting').status).toBe('inactive')
  })

  it('3. Executes full Dynamic QRIS Order Lifecycle: Checkout -> Admin Confirm -> Seller/Courier WA -> Delivery -> Buyer Completion', async () => {
    // 1. Set dynamic Admin phone & turn off courier-resting
    await saveAppSettings({
      siteName: 'PAWON PONDOKREJO',
      adminPhone: '081199988877',
      adminPin: '12341',
      defaultShippingFee: 5000,
      isMaintenance: false,
      isQrisEnabled: true,
      isAdminWaLogEnabled: true,
      qrisMerchantName: 'PAWON PONDOKREJO',
      qrisNmid: 'ID1026574925990',
      qrisStaticPayload: DEFAULT_PAWON_STATIC_QRIS,
    })
    await updateCourierStatus(
      'courier-resting',
      { isActive: false },
      createPortalSessionToken('courier', 'courier-resting')
    )

    // 2. Buyer checks out with QRIS (Rp 18.000 + Rp 5.000 ongkir = Rp 23.000)
    const checkoutRes = await createOrder(
      {
        name: 'Ibu Siti Warga',
        phone: '081277778888',
        address: 'Dusun Glagahmalang RT 01 RW 02',
        paymentMethod: 'qris',
      },
      [
        {
          _id: 'product-1',
          name: 'Lanting Singkong Super Gurih',
          price: 18000,
          quantity: 1,
          image: {} as any,
          vendorName: 'Warung Mak Mur',
        },
      ],
      23000,
      5000,
      'customer-1'
    )

    expect(checkoutRes.success).toBe(true)
    const orderId = checkoutRes.orderId!
    const orderNumber = checkoutRes.orderNumber!

    // Check Admin WA notification:
    // - Sent to dynamic admin phone 6281199988877
    // - Contains Hybrid QRIS verification link (without manual courier selection spam)
    const adminCheckoutMsg = waOutbox.find(
      (m) => m.target === '6281199988877' && m.message.includes(orderNumber)
    )
    expect(adminCheckoutMsg).toBeDefined()
    expect(adminCheckoutMsg?.message).toContain('VERIFIKASI PEMBAYARAN QRIS')
    expect(adminCheckoutMsg?.message).toContain('Konfirmasi Pembayaran QRIS Masuk')

    waOutbox.length = 0

    // 3. Admin confirms QRIS payment & assigns Mas Bagus Kurir via Admin Dashboard
    const confirmRes = await adminConfirmAndAssignOrder({
      orderId,
      orderNumber,
      actionMode: 'paid',
      courierId: 'courier-active',
      courierNotes: 'Titip di teras rumah cat hijau',
    })
    expect(confirmRes.success).toBe(true)

    const orderAfterConfirm = mockDb.get(orderId)
    expect(orderAfterConfirm.paymentStatus).toBe('paid')
    expect(orderAfterConfirm.status).toBe('processing')
    expect(orderAfterConfirm.courierNotes).toBe('Titip di teras rumah cat hijau')

    // Verify 3 WhatsApp broadcasts fired accurately without any hardcoded fallback phones or emojis:
    // a) Buyer (6281277778888) - kurir giliran tampil disertai keterangan menunggu konfirmasi
    const buyerPaidWa = waOutbox.find((m) => m.target === '6281277778888')
    expect(buyerPaidWa?.message).toContain('Pembayaran QRIS Anda sudah diterima')
    expect(buyerPaidWa?.message).toContain('Mas Bagus Kurir')
    expect(buyerPaidWa?.message).toContain('menunggu konfirmasi')

    // b) Seller UMKM Warung Mak Mur (6285611112222) - info kurir + tunai dari kurir tanpa istilah QRIS
    const sellerWa = waOutbox.find((m) => m.target === '6285611112222')
    expect(sellerWa?.message).toContain('PESANAN MASUK PENJUAL')
    expect(sellerWa?.message).toContain('Lanting Singkong Super Gurih')
    expect(sellerWa?.message).toContain('Mas Bagus Kurir')
    expect(sellerWa?.message).toContain('Menunggu Konfirmasi')
    expect(sellerWa?.message).toContain('Dibayar tunai kurir saat ambil')
    expect(sellerWa?.message).not.toContain('QRIS')

    // c) Courier Mas Bagus (6287733334444) -> Explicitly states Lunas via QRIS + Accept/Reject buttons
    const courierWa = waOutbox.find((m) => m.target === '6287733334444')
    expect(courierWa?.message).toContain('Lunas via QRIS (Rp 0 - Jangan tagih tunai ke pembeli)')
    expect(courierWa?.message).toContain('Terima Order')
    expect(courierWa?.message).toContain('Tolak Order')

    waOutbox.length = 0

    // 4. Courier starts delivery ('delivering')
    const delivRes = await updateOrderStatus(
      orderNumber,
      'delivering',
      undefined,
      undefined,
      undefined,
      {
        role: 'courier',
        token: createOrderActionToken(orderNumber, 'courier', 'delivering'),
      }
    )
    expect(delivRes.success).toBe(true)
    const buyerDelivWa = waOutbox.find((m) => m.target === '6281277778888')
    expect(buyerDelivWa?.message).toContain('SUDAH LUNAS VIA QRIS')
    expect(buyerDelivWa?.message).not.toContain('Harap siapkan uang tunai')

    waOutbox.length = 0

    // 5. Buyer clicks Complete Order on Web Tracking Page -> stock decrements & clean log sent
    // SECURITY FIX [AUD-002]: token sesi pembeli wajib valid & cocok dengan nomor HP pemilik order.
    const rejectRes = await completeOrder(orderId, 'invalid-token')
    expect(rejectRes.success).toBe(false)
    const buyerSessionToken = createPortalSessionToken(
      'buyer',
      normalizePhoneTo62('081277778888')
    )
    const completeRes = await completeOrder(orderId, buyerSessionToken)
    expect(completeRes.success).toBe(true)
    expect(mockDb.get(orderId).status).toBe('completed')
    expect(mockDb.get('product-1').stock).toBe(24)
    expect(mockDb.get('customer-1').successfulOrders).toBe(1)
    expect(
      waOutbox.some(
        (m) => m.target === '6281199988877' && m.message.includes('Pesanan Selesai')
      )
    ).toBe(true)
  })

  it('4. Executes COD Automatic Flow (Admin Log-Only), Round-Robin Rotation, Courier Reject/Auto-Skip, & Zero Raw Emojis', async () => {
    // Both couriers active: courier-active (Mas Bagus) and courier-resting (Mas Budi -> active now)
    // Phone normalization test: login via 628... or 08...
    const vLogin = await getVendorByPhone('6285611112222', '1122')
    const cLogin = await getCourierByPhone('6287733334444', '3344')
    expect(vLogin.success).toBe(true)
    expect(cLogin.success).toBe(true)

    const checkoutRes = await createOrder(
      {
        name: 'Ibu Siti Warga',
        phone: '081277778888',
        address: 'Dusun Glagahmalang RT 01 RW 02',
        paymentMethod: 'cod',
      },
      [
        {
          _id: 'product-1',
          name: 'Lanting Singkong Super Gurih',
          price: 18000,
          quantity: 2,
          image: {} as any,
          vendorName: 'Warung Mak Mur',
        },
      ],
      41000,
      5000,
      'customer-1'
    )

    expect(checkoutRes.success).toBe(true)
    const ordId = checkoutRes.orderId!
    const ordNum = checkoutRes.orderNumber!
    const savedOrder = mockDb.get(ordId)

    // COD jumps directly to processing with Round-Robin courier #1 assigned
    expect(savedOrder.status).toBe('processing')
    expect(savedOrder.courier._ref).toBe('courier-active')

    // Admin received pure LOG message without any action link
    const adminCodLog = waOutbox.find((m) => m.target === '6281328128315')
    expect(adminCodLog).toBeDefined()
    expect(adminCodLog?.message).toContain('LOG PROGRES OTOMATIS')
    expect(adminCodLog?.message).not.toContain('/action?')

    // Seller received ONLY seller notification on Warung Mak Mur phone (6285611112222)
    const sellerCodWa = waOutbox.find((m) => m.target === '6285611112222')
    expect(sellerCodWa?.message).toContain('PESANAN MASUK PENJUAL')
    expect(sellerCodWa?.message).toContain('Lanting Singkong Super Gurih')

    // Vendor portal can list the active order
    const vendorOrdersRes = await getVendorOrders(
      'vendor-1',
      createPortalSessionToken('vendor', 'vendor-1')
    )
    expect(vendorOrdersRes.success).toBe(true)
    expect(vendorOrdersRes.data?.some((o: any) => o.orderNumber === ordNum)).toBe(true)

    // Even if seller marks 'shipped' before courier accepts, courierOfferedAt stays active for auto-skip
    // while assigned courier identity is already visible as waiting confirmation
    const { hasAssignedCourier, isCourierConfirmedForOrder } = await import('@/lib/courierAssigner')
    expect(hasAssignedCourier(mockDb.get(ordId))).toBe(true)
    expect(isCourierConfirmedForOrder(mockDb.get(ordId))).toBe(false)

    waOutbox.length = 0
    await updateOrderStatus(ordNum, 'shipped', 'Penjual siap', undefined, undefined, {
      role: 'seller',
      token: (await import('@/lib/actionToken')).createOrderActionToken(ordNum, 'seller', 'shipped'),
    })
    expect(mockDb.get(ordId).status).toBe('shipped')
    expect(mockDb.get(ordId).courierOfferedAt).toBeTruthy()
    expect(hasAssignedCourier(mockDb.get(ordId))).toBe(true)
    expect(isCourierConfirmedForOrder(mockDb.get(ordId))).toBe(false)
    const buyerWaitWa = waOutbox.find((m) => m.target === '6281277778888')
    expect(buyerWaitWa?.message).toContain('menunggu konfirmasi kurir')

    // Courier #1 rejects -> auto-rotates to Courier #2 (courier-resting)
    const rejectRes = await updateOrderStatus(
      ordNum,
      'reject',
      'Ban bocor',
      'courier-active',
      undefined,
      {
        role: 'courier',
        token: createOrderActionToken(ordNum, 'courier', 'reject', 'courier-active'),
      }
    )
    expect(rejectRes.success).toBe(true)
    expect(mockDb.get(ordId).courier._ref).toBe('courier-resting')
    expect(mockDb.get(ordId).rejectedCourierIds).toContain('courier-active')

    // If Courier #2 doesn't respond past timeout (e.g. +10 mins) -> Auto-Skip alerts Admin when no pool left
    mockDb.set(ordId, {
      ...mockDb.get(ordId),
      courierOfferedAt: new Date(Date.now() - 10 * 60000).toISOString(),
    })
    const skipRes = await runCourierTimeoutCheck({ dryRun: false })
    expect(skipRes.skippedCount).toBe(1)
    expect(mockDb.get(ordId).courier).toBeUndefined()

    // Ensure ZERO raw emoji symbols across all WhatsApp messages sent during E2E
    const rawEmojiPattern = /[📦🛍️🆔👤📞📍💰📝⚠️✅❌🔔🛵🚚👍🏁🔄🤖🕒🍳✨🛠️🗓️💼🏃🏪]/u
    for (const msg of waOutbox) {
      expect(rawEmojiPattern.test(msg.message)).toBe(false)
    }
  })

  it('5. Handles Null-Safe saveCourier, Monotonic Status Guard, Paid QRIS Cancellation Refund & Late QRIS Recovery', async () => {
    const { saveCourier, adminMarkOrderRefunded, adminRecoverCancelledQrisOrder } =
      await import('@/app/actions/admin')
    const { createOrder, updateOrderStatus } = await import('@/app/actions/order')
    const { createOrderActionToken } = await import('@/lib/actionToken')

    // a) Null fields on toggle/save courier never throw null.trim TypeError
    const nullSaveRes = await saveCourier({
      _id: 'courier-active',
      name: 'Mas Bagus Kurir',
      phone: '087733334444',
      pin: null,
      isActive: true,
      vehicleInfo: null,
      plateNumber: null,
      statusMessage: null,
    })
    expect(nullSaveRes.success).toBe(true)

    // b) Paid QRIS cancellation -> automatic refund_pending + Admin Refund Alert, then adminMarkOrderRefunded
    const qrisOrderRes = await createOrder(
      {
        name: 'Ibu Ani QRIS',
        phone: '081255556666',
        address: 'Dusun Karanganyar',
        paymentMethod: 'qris',
      },
      [
        {
          _id: 'product-1',
          name: 'Lanting Singkong Super Gurih',
          price: 18000,
          quantity: 1,
          image: {} as any,
          vendorName: 'Warung Mak Mur',
        },
      ],
      24000,
      6000,
      'customer-1',
      { lat: -7.6512, lng: 110.3335 }
    )
    expect(qrisOrderRes.success).toBe(true)
    const ordId = qrisOrderRes.orderId!
    const ordNum = qrisOrderRes.orderNumber!
    expect(mockDb.get(ordId).shippingDistanceKm).not.toBeUndefined()

    await updateOrderStatus(ordNum, 'paid', undefined, undefined, undefined, {
      role: 'admin',
      token: createOrderActionToken(ordNum, 'admin', 'paid'),
    })
    waOutbox.length = 0

    // Courier accepts and starts delivering, then stale seller 'shipped' link must NOT regress status
    await updateOrderStatus(ordNum, 'accepted', undefined, 'courier-active', undefined, {
      role: 'courier',
      token: createOrderActionToken(ordNum, 'courier', 'accepted', 'courier-active'),
    })
    await updateOrderStatus(ordNum, 'delivering', undefined, 'courier-active', undefined, {
      role: 'courier',
      token: createOrderActionToken(ordNum, 'courier', 'delivering', 'courier-active'),
    })
    const staleShippedRes = await updateOrderStatus(ordNum, 'shipped', undefined, undefined, undefined, {
      role: 'seller',
      token: createOrderActionToken(ordNum, 'seller', 'shipped'),
    })
    expect(staleShippedRes.success).toBe(false)
    expect(mockDb.get(ordId).status).toBe('delivering')

    // Paid QRIS cancelled by buyer/admin -> paymentStatus becomes refund_pending + alerts buyer & admin
    waOutbox.length = 0
    const cancelRes = await updateOrderStatus(
      ordNum,
      'cancelled',
      'Barang rusak di jalan',
      undefined,
      undefined,
      {
        role: 'admin',
        token: createOrderActionToken(ordNum, 'admin', 'cancelled'),
      }
    )
    expect(cancelRes.success).toBe(true)
    expect(mockDb.get(ordId).paymentStatus).toBe('refund_pending')
    expect(mockDb.get(ordId).cancellationReason).toBe('Barang rusak di jalan')
    expect(
      waOutbox.some(
        (m) => m.target === '6281328128315' && m.message.includes('PERLU REFUND QRIS')
      )
    ).toBe(true)
    expect(
      waOutbox.some(
        (m) => m.target === '6281255556666' && m.message.includes('antrean refund')
      )
    ).toBe(true)

    waOutbox.length = 0
    const markRefundRes = await adminMarkOrderRefunded({
      orderId: ordId,
      orderNumber: ordNum,
      refundNote: 'Ditransfer balik via BRI',
    })
    expect(markRefundRes.success).toBe(true)
    expect(mockDb.get(ordId).paymentStatus).toBe('refunded')
    expect(mockDb.get(ordId).refundNote).toBe('Ditransfer balik via BRI')
    expect(
      waOutbox.some(
        (m) => m.target === '6281255556666' && m.message.includes('REFUND QRIS SELESAI')
      )
    ).toBe(true)

    // c) Recover late-verified cancelled unpaid QRIS order back into processing
    mockDb.set('ord-late-qris', {
      _id: 'ord-late-qris',
      _rev: 'rev-1',
      _type: 'order',
      orderNumber: 'ORD-LATEQRIS',
      orderCategory: 'product',
      customerName: 'Pak Budi Late',
      customerPhone: '081299991111',
      deliveryAddress: 'Dusun Glagahmalang',
      paymentMethod: 'qris',
      paymentStatus: 'unpaid',
      status: 'cancelled',
      autoResolutionReason: 'Batal otomatis 20 menit',
      totalAmount: 24000,
      productSubtotal: 18000,
      items: [
        {
          quantity: 1,
          price: 18000,
          product: { _type: 'reference', _ref: 'product-1' },
        },
      ],
    })

    waOutbox.length = 0
    const recoverRes = await adminRecoverCancelledQrisOrder({
      orderId: 'ord-late-qris',
      orderNumber: 'ORD-LATEQRIS',
      mode: 'proceed',
    })
    expect(recoverRes.success).toBe(true)
    const recovered = mockDb.get('ord-late-qris')
    expect(recovered.status).toBe('processing')
    expect(recovered.paymentStatus).toBe('paid')
    expect(recovered.courier?._ref).toBeTruthy()
    expect(
      waOutbox.some((m) => m.target === '6285611112222' && m.message.includes('PESANAN MASUK PENJUAL'))
    ).toBe(true)
    expect(
      waOutbox.some((m) => m.target === '6281299991111' && m.message.includes('DIPULIHKAN'))
    ).toBe(true)

    // d) Strict busy-courier lock: courier with an active accepted order cannot accept a second order until marking delivered
    for (const [k, v] of mockDb.entries()) {
      if (v._type === 'order') mockDb.delete(k)
    }
    mockDb.set('ord-first', {
      _id: 'ord-first',
      _rev: 'r1',
      _type: 'order',
      orderNumber: 'ORD-FIRST',
      orderCategory: 'product',
      customerName: 'Warga Satu',
      customerPhone: '081200001111',
      deliveryAddress: 'Dusun Satu',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      status: 'processing',
      totalAmount: 26000,
      productSubtotal: 20000,
      courier: { _type: 'reference', _ref: 'courier-active' },
      courierOfferedAt: '2026-12-09T03:00:00.000Z',
      items: [
        { quantity: 1, price: 20000, product: { _type: 'reference', _ref: 'product-1' } },
      ],
    })
    mockDb.set('ord-second', {
      _id: 'ord-second',
      _rev: 'r1',
      _type: 'order',
      orderNumber: 'ORD-SECOND',
      orderCategory: 'product',
      customerName: 'Warga Dua',
      customerPhone: '081200002222',
      deliveryAddress: 'Dusun Dua',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      status: 'processing',
      totalAmount: 26000,
      productSubtotal: 20000,
      courier: { _type: 'reference', _ref: 'courier-active' },
      courierOfferedAt: '2026-12-09T03:05:00.000Z',
      items: [
        { quantity: 1, price: 20000, product: { _type: 'reference', _ref: 'product-1' } },
      ],
    })

    const acceptFirst = await updateOrderStatus(
      'ORD-FIRST',
      'accepted',
      undefined,
      'courier-active',
      undefined,
      {
        role: 'courier',
        token: createOrderActionToken('ORD-FIRST', 'courier', 'accepted', 'courier-active'),
      }
    )
    expect(acceptFirst.success).toBe(true)

    const acceptSecondBlocked = await updateOrderStatus(
      'ORD-SECOND',
      'accepted',
      undefined,
      'courier-active',
      undefined,
      {
        role: 'courier',
        token: createOrderActionToken('ORD-SECOND', 'courier', 'accepted', 'courier-active'),
      }
    )
    expect(acceptSecondBlocked.success).toBe(false)
    expect(acceptSecondBlocked.error).toContain('ORD-FIRST')

    // Marking first order delivered immediately frees courier for second order (without waiting for buyer completed)
    await updateOrderStatus(
      'ORD-FIRST',
      'delivering',
      undefined,
      'courier-active',
      undefined,
      {
        role: 'courier',
        token: createOrderActionToken('ORD-FIRST', 'courier', 'delivering', 'courier-active'),
      }
    )
    await updateOrderStatus(
      'ORD-FIRST',
      'delivered',
      undefined,
      'courier-active',
      undefined,
      {
        role: 'courier',
        token: createOrderActionToken('ORD-FIRST', 'courier', 'delivered', 'courier-active'),
      }
    )

    const acceptSecondAfterDelivered = await updateOrderStatus(
      'ORD-SECOND',
      'accepted',
      undefined,
      'courier-active',
      undefined,
      {
        role: 'courier',
        token: createOrderActionToken('ORD-SECOND', 'courier', 'accepted', 'courier-active'),
      }
    )
    expect(acceptSecondAfterDelivered.success).toBe(true)

    // e) Poin 2: Admin direct-assign cuts queue before courierOfferedAt timeout & clears courierOfferedAt
    mockDb.set('901', {
      _id: '901',
      _type: 'courier',
      name: 'Kurir Pengganti',
      phone: '081987654321',
      vehicleInfo: 'Honda Supra',
      plateNumber: 'AB 9999 XX',
      isActive: true,
      status: 'active',
    })
    mockDb.set('ord-cut-queue', {
      _id: 'ord-cut-queue',
      _rev: 'rev-q1',
      _type: 'order',
      orderNumber: 'ORD-CUTQ',
      orderCategory: 'product',
      customerName: 'Warga Tiga',
      customerPhone: '081200003333',
      deliveryAddress: 'Dusun Tiga',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      status: 'processing',
      totalAmount: 26000,
      productSubtotal: 20000,
      courier: { _type: 'reference', _ref: 'courier-active' },
      courierOfferedAt: '2026-12-09T04:00:00.000Z',
      items: [
        { quantity: 1, price: 20000, product: { _type: 'reference', _ref: 'product-1' } },
      ],
    })

    waOutbox.length = 0
    const directRes = await adminDirectAssignCourier({
      orderId: 'ord-cut-queue',
      orderNumber: 'ORD-CUTQ',
      courierId: '901',
      courierNotes: 'Order darurat langsung antar',
    })
    expect(directRes.success).toBe(true)
    const cutOrd = mockDb.get('ord-cut-queue')
    expect(cutOrd.status).toBe('accepted')
    expect(cutOrd.courier?._ref).toBe('901')
    expect(cutOrd.courierOfferedAt).toBeNull()
    expect(cutOrd.courierNotes).toBe('Order darurat langsung antar')

    // New courier receives Ambil & Antar directly, old courier gets reassignment notice, seller & buyer get info
    expect(
      waOutbox.some(
        (m) =>
          m.target === '6281987654321' &&
          m.message.includes('Barang Diambil & Mulai Jalan Antar ke Pembeli')
      )
    ).toBe(true)
    expect(
      waOutbox.some(
        (m) => m.target === '6287733334444' && m.message.includes('PENGALIHAN PENUGASAN')
      )
    ).toBe(true)
    expect(
      waOutbox.some(
        (m) => m.target === '6281200003333' && m.message.includes('Kurir Pengganti')
      )
    ).toBe(true)

    // Admin direct edit via Kelola clears stale courierOfferedAt too
    mockDb.set('ord-kelola', {
      _id: 'ord-kelola',
      _rev: 'rev-k1',
      _type: 'order',
      orderNumber: 'ORD-KELOLA',
      status: 'processing',
      paymentStatus: 'unpaid',
      courier: { _type: 'reference', _ref: 'courier-active' },
      courierOfferedAt: '2026-12-09T04:01:00.000Z',
    })
    await adminUpdateOrderDirect({
      orderId: 'ord-kelola',
      orderNumber: 'ORD-KELOLA',
      status: 'processing',
      paymentStatus: 'unpaid',
      courierId: '901',
      courierNotes: 'Ganti manual',
    })
    expect(mockDb.get('ord-kelola').courierOfferedAt).toBeNull()

    // f) Daily transaction history for Lapak (/lapak) & Kurir (/kurir)
    const nowRef = new Date('2026-12-09T08:00:00.000Z').getTime()
    mockDb.set('ord-hist-done', {
      _id: 'ord-hist-done',
      _type: 'order',
      orderNumber: 'ORD-HIST1',
      orderCategory: 'product',
      customerName: 'Pembeli Selesai',
      paymentMethod: 'cod',
      totalAmount: 42000,
      shippingFee: 6000,
      productSubtotal: 36000,
      status: 'completed',
      completedAt: '2026-12-09T06:00:00.000Z',
      courier: { _type: 'reference', _ref: '901' },
      items: [
        { quantity: 2, price: 18000, product: { _type: 'reference', _ref: 'product-1' } },
      ],
    })
    mockDb.set('ord-hist-cancel', {
      _id: 'ord-hist-cancel',
      _type: 'order',
      orderNumber: 'ORD-HIST2',
      orderCategory: 'product',
      customerName: 'Pembeli Batal',
      paymentMethod: 'cod',
      totalAmount: 24000,
      shippingFee: 6000,
      productSubtotal: 18000,
      status: 'cancelled',
      _updatedAt: '2026-12-09T07:00:00.000Z',
      courier: { _type: 'reference', _ref: '901' },
      items: [
        { quantity: 1, price: 18000, product: { _type: 'reference', _ref: 'product-1' } },
      ],
    })

    const vHist = await getVendorDailyHistory(
      'vendor-1',
      nowRef,
      createPortalSessionToken('vendor', 'vendor-1')
    )
    expect(vHist.success).toBe(true)
    expect(vHist.data).toHaveLength(2)
    expect(vHist.summary?.completedCount).toBe(1)
    expect(vHist.summary?.cancelledCount).toBe(1)
    expect(vHist.summary?.totalRevenue).toBe(36000)

    const cHist = await getCourierDailyHistory(
      '901',
      nowRef,
      createPortalSessionToken('courier', '901')
    )
    expect(cHist.success).toBe(true)
    expect(cHist.data).toHaveLength(2)
    const doneRow = cHist.data!.find((r: any) => r.orderNumber === 'ORD-HIST1')
    const cancelRow = cHist.data!.find((r: any) => r.orderNumber === 'ORD-HIST2')
    expect(doneRow.courierCommission).toBeGreaterThan(0)
    expect(cancelRow.courierCommission).toBe(0)
  })
})
