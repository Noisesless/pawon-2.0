import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  evaluateProductOrderTransition,
  canBuyerCompleteOrder,
} from '@/lib/orderStatus'
import { computeSquareCropGeometry } from '@/components/ImageCropModal'
import {
  resolveLocationPoint,
  computeVendorOriginPoint,
} from '@/lib/shippingCalculator'
import {
  hasAssignedCourier,
  isCourierConfirmedForOrder,
  isOrderLockingCourier,
  findCourierBlockingOrder,
  getCourierBusyOrderMap,
} from '@/lib/courierAssigner'
import { pickNextRoundRobinCourierSql } from '@/db/orderRepository'
import { sanitizeSlug, normalizeSlugSegments } from '@/lib/slug'
import { utcPeriodStart } from '@/lib/courierFinanceEngine'
import { detectPwaInstallPlatform, shouldHidePwaToast } from '@/lib/pwaInstall'
import { isTransientDbError, withDbRetry } from '@/lib/dbRetry'
import { buildSearchLikePattern } from '@/db/queries'
import { isChunkLoadError, tryAutoRecoverChunkError } from '@/lib/chunkRecovery'
import { sanitizeStoredCart } from '@/context/CartContext'
import {
  sendWhatsAppNotification,
  __resetWhatsAppStateForTesting,
} from '@/lib/whatsapp'

/**
 * `pickNextRoundRobinCourierSql` membaca DB lewat `db` dari `@/db`. Diisi tiap
 * tes lewat `seedRoundRobin()` di bawah; mock di bawah hanya menyajikannya.
 */
const roundRobinState = vi.hoisted(() => ({
  couriers: [] as any[],
  orderQueries: [] as any[][],
  orderQueryIndex: 0,
}))

vi.mock('@/db', async () => {
  const { couriers: courierTable, orders: orderTable } = await import('@/db/schema')

  const buildQuery = (table: any) => {
    const query: any = {
      where: () => query,
      limit: () => query,
      then: (resolve: any, reject: any) => {
        let rows: any[] = []
        if (table === courierTable) {
          rows = roundRobinState.couriers
        } else if (table === orderTable) {
          rows = roundRobinState.orderQueries[roundRobinState.orderQueryIndex++] ?? []
        }
        return Promise.resolve(rows).then(resolve, reject)
      },
    }
    return query
  }

  return {
    db: {
      select: () => ({ from: buildQuery }),
      // Klaim CAS selalu menang supaya jalur pemilihan yang diuji tercapai.
      execute: async () => ({ affectedRows: 1 }),
      update: () => ({ set: () => ({ where: async () => undefined }) }),
    },
  }
})

function seedRoundRobin(couriers: any[], orderQueries: any[][]) {
  roundRobinState.couriers = couriers
  roundRobinState.orderQueries = orderQueries
  roundRobinState.orderQueryIndex = 0
}

describe('Production Bug-Fix Regression Helpers', () => {
  beforeEach(() => {
    __resetWhatsAppStateForTesting()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('prevents monotonic status regression while allowing courier accept after seller ready', () => {
    // Late seller 'shipped' link after courier already moved to 'delivering' (ORD-12NXWB22V bug)
    const regressDelivering = evaluateProductOrderTransition({
      currentStatus: 'delivering',
      nextStatus: 'shipped',
      role: 'seller',
      courierOfferedAt: null,
    })
    expect(regressDelivering.allowed).toBe(false)

    // Seller cancellation after items are already on delivery
    const cancelDelivering = evaluateProductOrderTransition({
      currentStatus: 'delivering',
      nextStatus: 'cancelled',
      role: 'seller',
    })
    expect(cancelDelivering.allowed).toBe(false)

    // Courier accepts after seller already clicked 'Pesanan Siap' ('shipped')
    const acceptAfterReady = evaluateProductOrderTransition({
      currentStatus: 'shipped',
      nextStatus: 'accepted',
      role: 'courier',
      courierOfferedAt: '2026-12-08T10:00:00.000Z',
    })
    expect(acceptAfterReady.allowed).toBe(true)
    expect(acceptAfterReady.effectiveStatus).toBe('shipped')

    // Forward step accepted -> delivering
    const forward = evaluateProductOrderTransition({
      currentStatus: 'accepted',
      nextStatus: 'delivering',
      role: 'courier',
    })
    expect(forward.allowed).toBe(true)
    expect(forward.effectiveStatus).toBe('delivering')
  })

  it('distinguishes assigned/queued courier visibility from confirmed courier status', () => {
    const queuedOrder = {
      status: 'processing',
      courier: { name: 'Mas Bagus' },
      courierOfferedAt: '2026-12-08T10:00:00.000Z',
    }
    expect(hasAssignedCourier(queuedOrder)).toBe(true)
    expect(isCourierConfirmedForOrder(queuedOrder)).toBe(false)

    const confirmedOrder = {
      status: 'accepted',
      courier: { name: 'Mas Bagus' },
      courierOfferedAt: null,
    }
    expect(hasAssignedCourier(confirmedOrder)).toBe(true)
    expect(isCourierConfirmedForOrder(confirmedOrder)).toBe(true)

    const cancelledOrder = {
      status: 'cancelled',
      courier: { name: 'Mas Bagus' },
    }
    expect(hasAssignedCourier(cancelledOrder)).toBe(false)
  })

  it('sanitizes slashes in new slugs and decodes legacy multi-segment slugs', () => {
    const clean1 = sanitizeSlug('Tempura Geprek/Ori', true)
    expect(clean1).not.toContain('/')
    expect(clean1).toMatch(/^tempura-geprek-ori-[a-z0-9]+$/)

    const clean2 = sanitizeSlug('Nasi Chiken Katsu / Katsu Geprek', false)
    expect(clean2).toBe('nasi-chiken-katsu-katsu-geprek')

    expect(normalizeSlugSegments(['tempura-geprek', 'ori-5ue3b'])).toBe(
      'tempura-geprek/ori-5ue3b'
    )
    expect(normalizeSlugSegments(['nasi-chiken-katsu-', '-katsu-geprek-zil47'])).toBe(
      'nasi-chiken-katsu-/-katsu-geprek-zil47'
    )
  })

  it('sends Fonnte human-like typing params, enforces 60s dedup, and spaces queued sends', async () => {
    process.env.FONNTE_TOKEN = 'dummy-token'
    const calls: Array<{ body: URLSearchParams; at: number }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        calls.push({
          body: init.body as URLSearchParams,
          at: Date.now(),
        })
        return {
          ok: true,
          json: async () => ({ status: true, id: ['123'] }),
        } as any
      })
    )

    const res1 = await sendWhatsAppNotification('08123456789', 'Tes Pesan Aman')
    expect(res1.success).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0].body.get('typing')).toBe('true')
    expect(calls[0].body.get('duration')).toBe('2')
    expect(calls[0].body.get('delay')).toBe('2-5')
    expect(calls[0].body.get('countryCode')).toBe('62')

    // Identical payload within 60s window deduplicates without calling fetch again
    const resDup = await sendWhatsAppNotification('08123456789', 'Tes Pesan Aman')
    expect(resDup.success).toBe(true)
    expect((resDup as any).deduplicated).toBe(true)
    expect(calls).toHaveLength(1)

    // Different message enforces >= 600ms queue gap
    const res2 = await sendWhatsAppNotification('08123456789', 'Tes Pesan Kedua')
    expect(res2.success).toBe(true)
    expect(calls).toHaveLength(2)
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(550)
  })

  it('locks busy couriers from Round-Robin & second orders until delivered', async () => {
    expect(
      isOrderLockingCourier({
        _id: 'ord-1',
        status: 'accepted',
        courier: { _ref: 'c-1' },
      })
    ).toBe(true)
    expect(
      isOrderLockingCourier({
        _id: 'ord-1b',
        status: 'processing',
        courierOfferedAt: null,
        courier: { _ref: 'c-1' },
      })
    ).toBe(true)
    // Offered (unaccepted) orders or already delivered orders do NOT lock the courier
    expect(
      isOrderLockingCourier({
        _id: 'ord-2',
        status: 'processing',
        courierOfferedAt: '2026-12-09T03:00:00.000Z',
        courier: { _ref: 'c-1' },
      })
    ).toBe(false)
    expect(
      isOrderLockingCourier({
        _id: 'ord-3',
        status: 'delivered',
        courier: { _ref: 'c-1' },
      })
    ).toBe(false)

    const mockOrders = [
      {
        _id: 'ord-active',
        orderNumber: 'ORD-ACT1',
        status: 'delivering',
        orderCategory: 'product',
        courierId: 'c-busy',
      },
      {
        _id: 'ord-delivered',
        orderNumber: 'ORD-DEL1',
        status: 'delivered',
        orderCategory: 'product',
        courierId: 'c-free',
      },
    ]

    expect(findCourierBlockingOrder(mockOrders, 'c-busy')?.orderNumber).toBe('ORD-ACT1')
    expect(findCourierBlockingOrder(mockOrders, 'c-free')).toBeNull()
    expect(getCourierBusyOrderMap(mockOrders).has('c-busy')).toBe(true)
    expect(getCourierBusyOrderMap(mockOrders).has('c-free')).toBe(false)

    // Baris yang dikembalikan mock sudah melalui filter SQL `activeOrders`,
    // jadi hanya pesanan yang benar-benar mengunci yang ikut dikirim.
    const busyCouriers = [
      {
        id: 'c-busy',
        name: 'Kurir Sibuk',
        phone: '62811111111',
        isActive: true,
        status: 'active',
        lastAssignedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'c-free',
        name: 'Kurir Kosong',
        phone: '62822222222',
        isActive: true,
        status: 'active',
        lastAssignedAt: '2026-12-08T00:00:00.000Z',
      },
    ]
    const lockingOrders = [
      [
        {
          id: 1,
          orderNumber: 'ORD-ACT1',
          status: 'delivering',
          orderCategory: 'product',
          courierId: 'c-busy',
        },
      ],
    ]
    const seedBusyScenario = () => seedRoundRobin(busyCouriers, lockingOrders)

    // Even with oldest lastAssignedAt, busy courier is skipped by Round-Robin
    seedBusyScenario()
    const rr1 = await pickNextRoundRobinCourierSql([])
    expect(rr1.courier?._id).toBe('c-free')
    expect(rr1.busyCount).toBe(1)

    // When only busy courier remains (idle courier excluded), Round-Robin returns null
    seedBusyScenario()
    const rr2 = await pickNextRoundRobinCourierSql(['c-free'])
    expect(rr2.courier).toBeNull()

    // Explicit Admin override still allows selecting busy courier when conscious
    seedBusyScenario()
    const rrAdmin = await pickNextRoundRobinCourierSql([], 'c-busy')
    expect(rrAdmin.courier?._id).toBe('c-busy')
  })

  it('prioritizes fair near-zone couriers (<= 1.5km), expands outside radius when busy, and advances K5 next day', async () => {
    // Banjararjo center: (-7.66388, 110.30827)
    expect(resolveLocationPoint({ address: 'Banjarharjo RT 03/15' })).toEqual({
      lat: -7.66388,
      lng: 110.30827,
    })
    expect(resolveLocationPoint({ dusun: 'Plotengan' })?.lat).toBe(-7.65564)

    const centroid = computeVendorOriginPoint([
      { latitude: -7.66, longitude: 110.3 },
      { latitude: -7.67, longitude: 110.32 },
    ])
    expect(centroid?.lat).toBeCloseTo(-7.665, 5)
    expect(centroid?.lng).toBeCloseTo(110.31, 5)

    // Test Day 1 at 12:00 WIB (2026-12-09T05:00:00Z)
    const day1Ms = new Date('2026-12-09T05:00:00.000Z').getTime()
    // Test Day 2 at 08:00 WIB (2026-12-10T01:00:00Z)
    const day2Ms = new Date('2026-12-10T01:00:00.000Z').getTime()

    const couriers = [
      {
        id: 'c-near-many',
        name: 'Dekat Banyak Order',
        phone: '62811111111',
        dusun: 'Banjararjo', // ~0 km from vendor
        latitude: -7.6639,
        longitude: 110.3083,
        isActive: true,
        status: 'active',
        lastAssignedAt: '2026-12-09T04:00:00.000Z',
      },
      {
        id: 'c-near-few',
        name: 'Dekat Order Sedikit',
        phone: '62822222222',
        dusun: 'Glagahombo', // ~0.8 km road from Banjararjo (still <= 1.5km)
        latitude: -7.66948,
        longitude: 110.30856,
        isActive: true,
        status: 'active',
        lastAssignedAt: '2026-12-09T04:10:00.000Z',
      },
      {
        id: 'c-far-nearest',
        name: 'Luar Radius Lebih Dekat',
        phone: '62833333333',
        dusun: 'Wonokerto', // ~1.5+ km
        latitude: -7.65632,
        longitude: 110.31558,
        isActive: true,
        status: 'active',
        lastAssignedAt: '2026-12-09T04:20:00.000Z',
      },
      {
        id: 'c-k5-idle-yesterday',
        name: 'Kurir K5 Kemarin',
        phone: '62844444444',
        dusun: 'Banjararjo',
        latitude: -7.664,
        longitude: 110.3084,
        isActive: true,
        status: 'active',
        lastAssignedAt: '2026-12-08T08:00:00.000Z', // Older timestamp (yesterday)
      },
    ]

    const day1Completed = [
      { courierId: 'c-near-many', status: 'completed', completedAt: '2026-12-09T02:00:00.000Z' },
      { courierId: 'c-near-many', status: 'completed', completedAt: '2026-12-09T03:00:00.000Z' },
      { courierId: 'c-near-few', status: 'completed', completedAt: '2026-12-09T02:30:00.000Z' },
      { courierId: 'c-k5-idle-yesterday', status: 'completed', completedAt: '2026-12-09T01:00:00.000Z' },
      { courierId: 'c-k5-idle-yesterday', status: 'completed', completedAt: '2026-12-09T01:30:00.000Z' },
    ]

    // Urutan kueri orders mengikuti `pickNextRoundRobinCourierSql`:
    // [0] pesanan aktif yang mengunci kurir, [1] pesanan selesai hari ini.
    const seedFairness = (completed: any[]) =>
      seedRoundRobin(couriers, [[], completed])

    const vendorOpts = {
      vendorPoints: [{ address: 'Banjarharjo RT 03/15' }],
      nowMs: day1Ms,
    }

    // In Lapis 1 (<= 1.5km), c-near-few (1 order) beats c-near-many & c-k5 (2 orders each)
    seedFairness(day1Completed)
    const pick1 = await pickNextRoundRobinCourierSql([], undefined, vendorOpts)
    expect(pick1.courier?._id).toBe('c-near-few')

    // If all Lapis 1 couriers are excluded/busy, expands to Lapis 2 outside radius
    seedFairness(day1Completed)
    const pickOuter = await pickNextRoundRobinCourierSql(
      ['c-near-many', 'c-near-few', 'c-k5-idle-yesterday'],
      undefined,
      vendorOpts
    )
    expect(pickOuter.courier?._id).toBe('c-far-nearest')

    // Next day (day2Ms): todayCompletedCount resets to 0 for everyone -> oldest lastAssignedAt (c-k5) goes first
    seedFairness(day1Completed)
    const pickDay2 = await pickNextRoundRobinCourierSql([], undefined, {
      vendorPoints: [{ address: 'Banjarharjo RT 03/15' }],
      nowMs: day2Ms,
    })
    expect(pickDay2.courier?._id).toBe('c-k5-idle-yesterday')
  })

  // ISS-045: `orders.created_at` disimpan sebagai dinding jam UTC (mapper drizzle
  // selalu `toISOString()`; koneksi DB_TIMEZONE='Z'), jadi batas filter admin
  // harus dikonversi −7 jam dari dinding jam WIB agar sezona dengan data.
  it('ISS-045: batas periode filter admin dikonversi ke dinding jam UTC', () => {
    const originalTz = process.env.TZ
    process.env.TZ = 'UTC'
    try {
      // 14 Des 2026 19:30 UTC = 15 Des 2026 02:30 WIB (Selasa)
      const tuesdayMs = Date.parse('2026-12-14T19:30:00.000Z')
      expect(utcPeriodStart('today', tuesdayMs)).toBe('2026-12-14 17:00:00')
      expect(utcPeriodStart('week', tuesdayMs)).toBe('2026-12-13 17:00:00')
      expect(utcPeriodStart('month', tuesdayMs)).toBe('2026-11-30 17:00:00')

      // 20 Des 2026 02:00 WIB = 19 Des 2026 19:00 UTC (Minggu) -> minggu mulai Senin 14 Des
      const sundayMs = Date.parse('2026-12-19T19:00:00.000Z')
      expect(utcPeriodStart('today', sundayMs)).toBe('2026-12-19 17:00:00')
      expect(utcPeriodStart('week', sundayMs)).toBe('2026-12-13 17:00:00')
    } finally {
      process.env.TZ = originalTz
    }
  })

  // iOS tidak menembakkan `beforeinstallprompt`, jadi panduan manual harus
  // dipilih tanpa bergantung event; iPadOS modern melapor sebagai MacIntel.
  it('deteksi platform instal PWA: iOS, iPadOS, WebView, dan Chromium', () => {
    const iphoneSafari = detectPwaInstallPlatform({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    })
    expect(iphoneSafari.isIos).toBe(true)
    expect(iphoneSafari.mode).toBe('ios-safari')

    const ipadOs = detectPwaInstallPlatform({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    })
    expect(ipadOs.isIos).toBe(true)
    expect(ipadOs.mode).toBe('ios-safari')

    const inApp = detectPwaInstallPlatform({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBAV]',
    })
    expect(inApp.mode).toBe('ios-inapp')

    const chromeAndroid = detectPwaInstallPlatform({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    })
    expect(chromeAndroid.mode).toBe('prompt')
    expect(chromeAndroid.isIos).toBe(false)

    const desktopSafari = detectPwaInstallPlatform({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    })
    expect(desktopSafari.mode).toBe('manual-fallback')
  })

  it('menyembunyikan PWA toast pada rute transaksi/detail agar tidak menutupi tombol checkout & keranjang', () => {
    expect(shouldHidePwaToast('/cart')).toBe(true)
    expect(shouldHidePwaToast('/mobile/cart')).toBe(true)
    expect(shouldHidePwaToast('/checkout')).toBe(true)
    expect(shouldHidePwaToast('/mobile/checkout')).toBe(true)
    expect(shouldHidePwaToast('/product/nasi-goreng')).toBe(true)
    expect(shouldHidePwaToast('/mobile/product/nasi-goreng')).toBe(true)
    expect(shouldHidePwaToast('/service/servis-ac')).toBe(true)
    expect(shouldHidePwaToast('/admin')).toBe(true)
    expect(shouldHidePwaToast('/lapak')).toBe(true)
    expect(shouldHidePwaToast('/kurir')).toBe(true)

    expect(shouldHidePwaToast('/')).toBe(false)
    expect(shouldHidePwaToast('/products')).toBe(false)
    expect(shouldHidePwaToast('/categories')).toBe(false)
    expect(shouldHidePwaToast('/mobile/products')).toBe(false)
  })

  it('retry 1x pada transient ECONNRESET dan mencocokkan pencarian contains dengan escape aman', async () => {
    const wrappedReset = { message: 'Failed query', cause: { code: 'ECONNRESET' } }
    expect(isTransientDbError(wrappedReset)).toBe(true)
    expect(isTransientDbError({ code: 'ER_NO_SUCH_TABLE' })).toBe(false)

    let calls = 0
    const res = await withDbRetry(async () => {
      calls++
      if (calls === 1) throw wrappedReset
      return 'ok'
    })
    expect(res).toBe('ok')
    expect(calls).toBe(2)

    expect(buildSearchLikePattern('ayam')).toBe('%ayam%')
    expect(buildSearchLikePattern('  tempura  ')).toBe('%tempura%')
    expect(buildSearchLikePattern('100%_diskon')).toBe('%100\\%\\_diskon%')
    expect(buildSearchLikePattern('   ')).toBeNull()
  })

  it('mendeteksi ChunkLoadError/Server Action skew dan melindungi keranjang dari payload localStorage lama', () => {
    expect(isChunkLoadError({ name: 'ChunkLoadError', message: 'Loading chunk 123 failed' })).toBe(true)
    expect(isChunkLoadError(new Error('Failed to find Server Action "abc"'))).toBe(true)
    expect(isChunkLoadError(new Error('Network timeout'))).toBe(false)

    const sessionMap = new Map<string, string>()
    const prevWin = (globalThis as any).window
    ;(globalThis as any).window = {
      sessionStorage: {
        getItem: (k: string) => sessionMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          sessionMap.set(k, v)
        },
      },
    }
    try {
      let reloads = 0
      const err = new Error('Loading chunk xyz failed')
      expect(tryAutoRecoverChunkError(err, 100000, () => reloads++)).toBe(true)
      expect(reloads).toBe(1)
      // Masih dalam cooldown 15 detik: jangan loop reload
      expect(tryAutoRecoverChunkError(err, 105000, () => reloads++)).toBe(false)
      expect(reloads).toBe(1)
      // Lewat cooldown 15 detik: boleh pulih ulang
      expect(tryAutoRecoverChunkError(err, 120000, () => reloads++)).toBe(true)
      expect(reloads).toBe(2)
    } finally {
      ;(globalThis as any).window = prevWin
    }

    expect(sanitizeStoredCart(null)).toEqual([])
    expect(sanitizeStoredCart('corrupt')).toEqual([])
    expect(
      sanitizeStoredCart([
        null,
        { _id: '', name: 'Rusak', price: 1000, quantity: 1 },
        { _id: '1', name: 'Nasi Goreng', price: 15000, quantity: 0 },
        {
          _id: '2',
          name: 'Bakmi Godok',
          price: 15000,
          quantity: 2,
          image: { _type: 'image', asset: { _ref: 'legacy-sanity' } },
          vendorName: '',
        },
        {
          _id: '3',
          name: 'Teh Panas',
          price: 4000,
          quantity: 1,
          image: '/uploads/teh.jpg',
          vendorName: 'Warung Mbah',
          note: 'gula\nsedikit',
        },
      ])
    ).toEqual([
      {
        _id: '2',
        name: 'Bakmi Godok',
        price: 15000,
        quantity: 2,
        image: '',
        vendorName: 'UMKM Pondokrejo',
      },
      {
        _id: '3',
        name: 'Teh Panas',
        price: 4000,
        quantity: 1,
        image: '/uploads/teh.jpg',
        vendorName: 'Warung Mbah',
        note: 'gula sedikit',
      },
    ])
  })

  it('blocks premature buyer completion before courier delivery and computes square 1:1 crop cleanly', () => {
    expect(canBuyerCompleteOrder({ status: 'processing', orderCategory: 'product' })).toBe(false)
    expect(canBuyerCompleteOrder({ status: 'accepted', orderCategory: 'product' })).toBe(false)
    expect(canBuyerCompleteOrder({ status: 'shipped', orderCategory: 'product' })).toBe(false)
    expect(canBuyerCompleteOrder({ status: 'delivering', orderCategory: 'product' })).toBe(true)
    expect(canBuyerCompleteOrder({ status: 'delivered', orderCategory: 'product' })).toBe(true)
    expect(canBuyerCompleteOrder({ status: 'processing', orderCategory: 'service' })).toBe(true)

    const blockedBuyer = evaluateProductOrderTransition({
      currentStatus: 'processing',
      nextStatus: 'completed',
      role: 'buyer',
      orderCategory: 'product',
    })
    expect(blockedBuyer.allowed).toBe(false)

    const allowedBuyer = evaluateProductOrderTransition({
      currentStatus: 'delivering',
      nextStatus: 'completed',
      role: 'buyer',
      orderCategory: 'product',
    })
    expect(allowedBuyer.allowed).toBe(true)

    const landscape = computeSquareCropGeometry(
      { naturalWidth: 1600, naturalHeight: 900 },
      1,
      { x: 500, y: 500 },
      260
    )
    expect(Math.round(landscape.srcSize)).toBe(900)
    expect(landscape.clampedY).toBe(0)
    expect(landscape.srcX + landscape.srcSize).toBeLessThanOrEqual(1600)
  })
})
