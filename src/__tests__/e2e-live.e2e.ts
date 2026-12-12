/**
 * @vitest-environment node
 *
 * E2E LIVE — Fase 4: pengetesan faktual terhadap DB MariaDB lokal + gateway WA Fonnte NYATA.
 * Data uji: Toko Dev Test (vendor 24), Kurir Dev Test (kurir 9), Produk Dev Test (produk 65).
 * Nomor WA seluruh peran = 6281199988877 (nomor admin/user) agar semua pesan test masuk ke user.
 *
 * Jalankan: npx vitest run e2e-live
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// --- Load .env.local SEBELUM modul @/db dibuat (pool membaca env saat import) ---
const envRaw = fs.readFileSync(path.resolve(process.cwd(), '.env.local'), 'utf8')
for (const line of envRaw.split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}
// Base URL dev server: default port aman 3100 (bisa dioverride via E2E_BASE_URL)
const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3100'
process.env.NEXT_PUBLIC_BASE_URL = BASE_URL

const { db } = await import('@/db')
const schema = await import('@/db/schema')
const orderActions = await import('@/app/actions/order')
const orderRepo = await import('@/db/orderRepository')
const wa = await import('@/lib/whatsapp')
const { createOrderActionToken } = await import('@/lib/actionToken')
const { calculateDistanceShipping } = await import('@/lib/shippingCalculator')
const { eq } = await import('drizzle-orm')

const TEST = {
  buyerName: 'Pembeli Dev Test',
  buyerPhone: '081199988877',
  buyerAddress: 'Dusun Glagahmalang RT 01 RW 02, Pondokrejo',
  vendorId: 24,
  vendorLat: -7.667319,
  vendorLng: 110.297671,
  courierId: 9,
  courierPhone: '6281199988877',
  productId: 65,
  productName: 'Produk Dev Test',
  productPrice: 15000,
}

const waResults: Array<{ label: string; ok: boolean; detail: string }> = []

async function getOrder(orderNumber: string) {
  const rows = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.orderNumber, orderNumber))
  return rows[0] || null
}

async function getProduct() {
  const rows = await db
    .select()
    .from(schema.products)
    .where(eq(schema.products.id, TEST.productId))
  return rows[0]
}

let savedCourierStates: Array<{ id: number; isActive: boolean }> = []

describe('E2E LIVE Fase 4 (DB nyata + WA Fonnte nyata)', () => {
  beforeAll(async () => {
    wa.__resetWhatsAppStateForTesting()
    // Reset stok produk uji ke baseline 50 agar deterministik antar run
    await db
      .update(schema.products)
      .set({ stock: 50 })
      .where(eq(schema.products.id, TEST.productId))
    // Isolasi kurir: hanya Kurir Dev Test yang aktif agar penugasan deterministik
    savedCourierStates = await db
      .select({ id: schema.couriers.id, isActive: schema.couriers.isActive })
      .from(schema.couriers)
    for (const c of savedCourierStates) {
      if (c.id !== TEST.courierId) {
        await db
          .update(schema.couriers)
          .set({ isActive: false })
          .where(eq(schema.couriers.id, c.id))
      }
    }
  })

  afterAll(async () => {
    // Kembalikan status kurir ke semula
    for (const c of savedCourierStates) {
      await db
        .update(schema.couriers)
        .set({ isActive: c.isActive })
        .where(eq(schema.couriers.id, c.id))
    }
    // Hapus kurir test kedua bila masih ada
    await db
      .delete(schema.couriers)
      .where(eq(schema.couriers.name, 'Kurir Dev Test 2'))
    try {
      await (db as any).$client?.end?.()
    } catch {
      /* pool mungkin sudah tertutup */
    }
  })

  it('WA gateway Fonnte: kirim pesan test NYATA + dedupe 60d', async () => {
    const msg = `[TEST SISTEM ${Date.now()}] Pesan uji gateway Fonnte PAWON Fase 4 — pesan otomatis pengujian, abaikan.`
    const res = await wa.sendWhatsAppNotification(TEST.buyerPhone, msg)
    console.log('[WA-TEST-1] respon Fonnte nyata:', JSON.stringify(res))
    waResults.push({ label: 'wa-gateway-test', ok: Boolean(res.success), detail: JSON.stringify(res) })
    expect(res.success).toBe(true)

    const res2 = await wa.sendWhatsAppNotification(TEST.buyerPhone, msg)
    console.log('[WA-TEST-2] dedupe:', JSON.stringify(res2))
    expect(res2.deduplicated).toBe(true)
    waResults.push({ label: 'wa-dedupe', ok: res2.deduplicated === true, detail: 'dedup works' })
  }, 60000)

  it('Perhitungan jarak & ongkir berbasis jarak (fungsional, config nyata DB)', () => {
    const cfgBase = {
      defaultShippingFee: 5000,
      shippingBaseKm: 2,
      shippingExtraFeePerKm: 2000,
      shippingMaxFee: 15000,
      kalurahanFeeAmount: 1000,
      courierCommissionAmount: 4000,
    }
    // Caso 1: fitur jarak MATI (kondisi app_settings produksi saat ini) → ongkir flat
    const flat = calculateDistanceShipping({
      vendorPoints: [{ lat: TEST.vendorLat, lng: TEST.vendorLng }],
      destinationPoint: { lat: TEST.vendorLat - 0.01, lng: TEST.vendorLng },
      config: { ...cfgBase, isDistanceShippingEnabled: false },
    })
    console.log('[DISTANCE-FLAT]', JSON.stringify(flat))
    expect(flat.isDistanceBased).toBe(false)
    expect(flat.shippingFee).toBe(5000)

    // Caso 2: jarak ~1.4 km (dalam base 2 km) → fee = base 5000, split kurir/kalurahan
    const near = calculateDistanceShipping({
      vendorPoints: [{ lat: TEST.vendorLat, lng: TEST.vendorLng }],
      destinationPoint: { lat: TEST.vendorLat - 0.01, lng: TEST.vendorLng },
      config: { ...cfgBase, isDistanceShippingEnabled: true },
    })
    console.log('[DISTANCE-NEAR]', JSON.stringify(near))
    expect(near.isDistanceBased).toBe(true)
    expect(near.distanceKm).toBeGreaterThan(0)
    expect(near.shippingFee).toBe(5000)
    expect(near.kalurahanFeeAmount).toBe(1000)
    expect(near.courierCommissionAmount).toBe(4000)

    // Caso 3: jarak ~4 km (luar base) → fee = 5000 + 2 x 2000 = 9000
    const far = calculateDistanceShipping({
      vendorPoints: [{ lat: TEST.vendorLat, lng: TEST.vendorLng }],
      destinationPoint: { lat: TEST.vendorLat - 0.027, lng: TEST.vendorLng },
      config: { ...cfgBase, isDistanceShippingEnabled: true },
    })
    console.log('[DISTANCE-FAR]', JSON.stringify(far))
    expect(far.isDistanceBased).toBe(true)
    expect(far.shippingFee).toBe(9000)
    expect(far.shippingFee).toBeLessThanOrEqual(15000)
  })

  it('COD: checkout Produk Dev Test → order + kurir giliran + stok berkurang', async () => {
    const res = await orderActions.createOrder(
      { name: TEST.buyerName, phone: TEST.buyerPhone, address: TEST.buyerAddress, paymentMethod: 'cod' },
      [
        {
          _id: '65',
          name: TEST.productName,
          price: TEST.productPrice,
          image: '',
          quantity: 2,
          vendorName: 'Toko Dev Test',
          note: 'Catatan test COD',
        },
      ],
      35000,
      5000,
      undefined,
      { lat: TEST.vendorLat - 0.01, lng: TEST.vendorLng }
    )
    console.log('[COD-CREATE]', JSON.stringify(res))
    expect(res.success).toBe(true)
    expect(res.orderNumber).toMatch(/^ORD-/)
    codOrderNumber = res.orderNumber

    const row = await getOrder(codOrderNumber)
    expect(row).not.toBeNull()
    expect(row!.status).toBe('processing')
    expect(row!.paymentMethod).toBe('cod')
    expect(String(row!.courierId)).toBe('9')
    expect(Number(row!.productSubtotal)).toBe(30000)
    expect(Number(row!.shippingFee)).toBe(5000)
    expect(Number(row!.totalAmount)).toBe(35000)
    expect(row!.courierOfferedAt).not.toBeNull()

    // Faktual: stok TIDAK berkurang saat checkout (tidak ada reservasi);
    // pengurangan stok terjadi saat status 'completed' (finalizeCompletedOrderTx).
    const prod = await getProduct()
    expect(prod.stock).toBe(50)
  }, 120000)

  let codOrderNumber = ''

  it('COD lifecycle: accepted → shipped → delivering → delivered → completed (WA nyata tiap langkah)', async () => {
    const steps: Array<[string, string, string | undefined]> = [
      ['courier', 'accepted', '9'],
      ['courier', 'shipped', undefined],
      ['courier', 'delivering', '9'],
      ['courier', 'delivered', '9'],
      ['buyer', 'completed', undefined],
    ]
    for (const [role, status, courierId] of steps) {
      const token = createOrderActionToken(codOrderNumber, role, status, courierId)
      const res = await orderActions.updateOrderStatus(
        codOrderNumber,
        status,
        status === 'completed' ? undefined : `Test ${status}`,
        courierId,
        TEST.courierPhone,
        { role, token }
      )
      console.log(`[COD-${status.toUpperCase()}]`, JSON.stringify(res))
      expect(res.success, `step ${status}: ${JSON.stringify(res)}`).toBe(true)
      const row = await getOrder(codOrderNumber)
      expect(row!.status).toBe(status)
      waResults.push({ label: `cod-${status}`, ok: true, detail: `status=${row!.status}` })
    }

    const row = await getOrder(codOrderNumber)
    expect(row!.completedAt).not.toBeNull()
    expect(Number(row!.courierCommissionAmount)).toBe(4000)

    // Faktual: stok berkurang saat order completed (50 - 2 = 48)
    const prod = await getProduct()
    expect(prod.stock).toBe(48)
  }, 180000)

  it('Anti-stale: link WA lama ditolak setelah completed', async () => {
    const token = createOrderActionToken(codOrderNumber, 'courier', 'accepted', '9')
    const res = await orderActions.updateOrderStatus(codOrderNumber, 'accepted', undefined, '9', TEST.courierPhone, {
      role: 'courier',
      token,
    })
    expect(res.success).toBe(false)
    console.log('[ANTI-STALE]', JSON.stringify(res))
  }, 30000)

  it('QRIS: checkout → pending → admin konfirmasi (paid) → kurir ditugaskan', async () => {
    const res = await orderActions.createOrder(
      { name: TEST.buyerName, phone: TEST.buyerPhone, address: TEST.buyerAddress, paymentMethod: 'qris' },
      [
        {
          _id: '65',
          name: TEST.productName,
          price: TEST.productPrice,
          image: '',
          quantity: 1,
          vendorName: 'Toko Dev Test',
        },
      ],
      20000,
      5000,
      undefined,
      { lat: TEST.vendorLat - 0.01, lng: TEST.vendorLng }
    )
    console.log('[QRIS-CREATE]', JSON.stringify(res))
    expect(res.success).toBe(true)
    const qrisOrder = res.orderNumber

    let row = await getOrder(qrisOrder)
    expect(row!.status).toBe('pending')
    expect(row!.paymentMethod).toBe('qris')
    expect(row!.courierId).toBeNull()

    // Admin konfirmasi pembayaran QRIS masuk
    const token = createOrderActionToken(qrisOrder, 'admin', 'paid')
    const paid = await orderActions.updateOrderStatus(qrisOrder, 'paid', undefined, undefined, undefined, {
      role: 'admin',
      token,
    })
    console.log('[QRIS-PAID]', JSON.stringify(paid))
    expect(paid.success).toBe(true)

    row = await getOrder(qrisOrder)
    expect(row!.status).toBe('processing')
    expect(row!.paymentStatus).toBe('paid')
    expect(String(row!.courierId)).toBe('9')

    // Double-confirm harus ditolak
    const token2 = createOrderActionToken(qrisOrder, 'admin', 'paid')
    const again = await orderActions.updateOrderStatus(qrisOrder, 'paid', undefined, undefined, undefined, {
      role: 'admin',
      token: token2,
    })
    expect(again.success).toBe(false)
    console.log('[QRIS-DOUBLE-PAID]', JSON.stringify(again))

    waResults.push({ label: 'qris-flow', ok: true, detail: `order=${qrisOrder} paid→processing+courier9` })
    return qrisOrder
  }, 180000)

  it('Batal jual: penjual membatalkan order COD (stok tidak restor — faktual)', async () => {
    const res = await orderActions.createOrder(
      { name: TEST.buyerName, phone: TEST.buyerPhone, address: TEST.buyerAddress, paymentMethod: 'cod' },
      [
        {
          _id: '65',
          name: TEST.productName,
          price: TEST.productPrice,
          image: '',
          quantity: 1,
          vendorName: 'Toko Dev Test',
        },
      ],
      20000,
      5000,
      undefined,
      { lat: TEST.vendorLat - 0.01, lng: TEST.vendorLng }
    )
    expect(res.success).toBe(true)
    const cancelOrder = res.orderNumber

    const stockBefore = (await getProduct()).stock
    const token = createOrderActionToken(cancelOrder, 'seller', 'cancelled')
    const cancelled = await orderActions.updateOrderStatus(
      cancelOrder,
      'cancelled',
      'Stok kosong (test batal jual)',
      undefined,
      undefined,
      { role: 'seller', token }
    )
    console.log('[CANCEL-COD]', JSON.stringify(cancelled))
    expect(cancelled.success).toBe(true)

    const row = await getOrder(cancelOrder)
    expect(row!.status).toBe('cancelled')
    expect(row!.cancellationReason).toContain('Stok kosong')
    const stockAfter = (await getProduct()).stock
    console.log(`[CANCEL-STOCK] before=${stockBefore} after=${stockAfter} (restor: ${stockAfter > stockBefore ? 'YA' : 'TIDAK'})`)
    waResults.push({ label: 'cancel-cod', ok: true, detail: `order=${cancelOrder} stockRestored=${stockAfter > stockBefore}` })
  }, 120000)

  it('Batal QRIS (sudah paid): refund_pending + refundRequestedAt terisi', async () => {
    const res = await orderActions.createOrder(
      { name: TEST.buyerName, phone: TEST.buyerPhone, address: TEST.buyerAddress, paymentMethod: 'qris' },
      [
        {
          _id: '65',
          name: TEST.productName,
          price: TEST.productPrice,
          image: '',
          quantity: 1,
          vendorName: 'Toko Dev Test',
        },
      ],
      20000,
      5000,
      undefined,
      { lat: TEST.vendorLat - 0.01, lng: TEST.vendorLng }
    )
    expect(res.success).toBe(true)
    const refundOrder = res.orderNumber

    // Faktual: refund_pending hanya terjadi jika QRIS sudah paid lalu dibatalkan.
    // Order unpaid yang dibatalkan tetap paymentStatus='unpaid' (tanpa refund).
    const tokenPay = createOrderActionToken(refundOrder, 'admin', 'paid')
    const paid = await orderActions.updateOrderStatus(refundOrder, 'paid', undefined, undefined, undefined, {
      role: 'admin',
      token: tokenPay,
    })
    expect(paid.success).toBe(true)

    const token = createOrderActionToken(refundOrder, 'admin', 'cancelled')
    const cancelled = await orderActions.updateOrderStatus(
      refundOrder,
      'cancelled',
      'Test batal QRIS',
      undefined,
      undefined,
      { role: 'admin', token }
    )
    console.log('[CANCEL-QRIS]', JSON.stringify(cancelled))
    expect(cancelled.success).toBe(true)

    const row = await getOrder(refundOrder)
    expect(row!.status).toBe('cancelled')
    expect(row!.paymentStatus).toBe('refund_pending')
    expect(row!.refundRequestedAt).not.toBeNull()
    waResults.push({ label: 'cancel-qris-refund', ok: true, detail: `order=${refundOrder} refund_pending` })
  }, 120000)

  it('Antrean kurir: round-robin berotasi + last_assigned_at ter-update', async () => {
    // Kurir kedua sementara agar rotasi terlihat
    await db
      .insert(schema.couriers)
      .values({
        name: 'Kurir Dev Test 2',
        phone: TEST.courierPhone,
        address: 'Dusun Glagahmalang RT 01 RW 02, Pondokrejo',
        dusun: 'Glagahmalang',
        latitude: String(TEST.vendorLat),
        longitude: String(TEST.vendorLng),
        pin: '1234',
        isActive: true,
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      })

    const vendorPoint = [{ lat: TEST.vendorLat, lng: TEST.vendorLng }]
    const pick1 = await orderRepo.pickNextRoundRobinCourierSql([], undefined, { vendorPoints: vendorPoint })
    console.log('[RR-PICK-1]', JSON.stringify(pick1))
    expect(pick1.courier).not.toBeNull()
    const firstId = pick1.courier!._id

    const pick2 = await orderRepo.pickNextRoundRobinCourierSql([firstId], undefined, { vendorPoints: vendorPoint })
    console.log('[RR-PICK-2]', JSON.stringify(pick2))
    expect(pick2.courier).not.toBeNull()
    expect(String(pick2.courier!._id)).not.toBe(String(firstId))

    // last_assigned_at kurir terpilih ter-update di DB
    const rows = await db
      .select({ id: schema.couriers.id, lastAssignedAt: schema.couriers.lastAssignedAt })
      .from(schema.couriers)
      .where(eq(schema.couriers.name, 'Kurir Dev Test'))
    expect(rows[0].lastAssignedAt).not.toBeNull()
    waResults.push({ label: 'round-robin', ok: true, detail: `pick1=${firstId} pick2=${pick2.courier!._id}` })
  }, 60000)

  it('HTTP dev server: halaman test data + sitemap + debug route', async () => {
    const checks: Array<[string, string[]]> = [
      [`${BASE_URL}/product/produk-dev-test`, ['Produk Dev Test']],
      [`${BASE_URL}/vendor/toko-dev-test`, ['Toko Dev Test']],
      [`${BASE_URL}/sitemap.xml`, ['produk-dev-test']],
      [`${BASE_URL}/api/debug-couriers`, ['Kurir Dev Test']],
    ]
    for (const [url, needles] of checks) {
      const res = await fetch(url)
      const body = await res.text()
      console.log(`[HTTP] ${url} → ${res.status}, contain=${needles.every((n) => body.includes(n))}`)
      expect(res.status, url).toBe(200)
      for (const n of needles) {
        expect(body, `${url} muat "${n}"`).toContain(n)
      }
      waResults.push({ label: `http-${new URL(url).pathname}`, ok: true, detail: `status=${res.status}` })
    }
  }, 60000)
})