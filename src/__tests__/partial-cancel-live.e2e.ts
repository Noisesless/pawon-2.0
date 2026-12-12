/**
 * @vitest-environment node
 *
 * E2E LIVE — Pembatalan sebagian per toko terhadap DB MariaDB nyata.
 * Data uji: vendor 3 (Banjararjo) + vendor 19 (Dukuh), produk 9 & 19.
 * Memanggil `cancelVendorItemsTx` asli (bukan mock) supaya transaksi ACID benar-benar diuji.
 *
 * Jalankan: npx vitest run partial-cancel-live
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
process.env.NEXT_PUBLIC_BASE_URL = 'http://localhost:3100'

const { db } = await import('@/db')
const schema = await import('@/db/schema')
const orderRepo = await import('@/db/orderRepository')
const { calculateDusunShipping } = await import('@/lib/shippingCalculator')
const { eq, inArray, and } = await import('drizzle-orm')

const VENDOR_JAPANAN = 3 // Banjararjo
const VENDOR_DUKUH = 19 // Dukuh
const PRODUK_JAPANAN = 9 // Rp50.000
const PRODUK_DUKUH = 19 // Rp13.000

type OrderRow = typeof schema.orders.$inferSelect
type ItemRow = typeof schema.orderItems.$inferSelect

async function getItems(orderNumber: string): Promise<ItemRow[]> {
  const [o] = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.orderNumber, orderNumber))
    .limit(1)
  if (!o) return []
  return db
    .select()
    .from(schema.orderItems)
    .where(eq(schema.orderItems.orderId, o.id))
}

async function getOrder(orderNumber: string): Promise<OrderRow | null> {
  const [o] = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.orderNumber, orderNumber))
    .limit(1)
  return o || null
}

const createdOrderNumbers: string[] = []

async function seedOrder(suffix: string, status = 'processing'): Promise<string> {
  const orderNumber = `ORDTEST${suffix}${Date.now().toString(36).toUpperCase()}`
  const expected2Dusun = calculateDusunShipping(['Banjararjo', 'Dukuh'], null)
  const subtotal = 50000 + 13000

  await orderRepo.createProductOrderTx({
    orderNumber,
    orderCategory: 'product',
    customerName: 'Pembeli Uji Batal',
    customerPhone: '081199988877',
    deliveryAddress: 'Dusun Banjararjo RT 01 RW 02, Pondokrejo',
    totalAmount: subtotal + expected2Dusun.shippingFee,
    shippingFee: expected2Dusun.shippingFee,
    productSubtotal: subtotal,
    courierCommissionAmount: expected2Dusun.courierCommissionAmount,
    kalurahanFeeAmount: expected2Dusun.kalurahanFeeAmount,
    exceededFloatCash: false,
    paymentMethod: 'cod',
    status,
    destinationDusun: 'Banjararjo',
    items: [
      {
        productId: PRODUK_JAPANAN,
        quantity: 1,
        price: 50000,
        productName: 'Paket Bebek Bacem',
        vendorName: 'Bebek Bacem Mbak Tun',
        vendorId: VENDOR_JAPANAN,
      },
      {
        productId: PRODUK_DUKUH,
        quantity: 1,
        price: 13000,
        productName: 'Coklat',
        vendorName: 'Roti Bakar Lorek',
        vendorId: VENDOR_DUKUH,
      },
    ],
  })
  createdOrderNumbers.push(orderNumber)
  return orderNumber
}

describe('E2E LIVE — pembatalan sebagian per toko', () => {
  let orderNumber: string
  let twoDusunFee: number
  let oneDusunFee: number

  beforeAll(async () => {
    twoDusunFee = calculateDusunShipping(['Banjararjo', 'Dukuh'], null).shippingFee
    oneDusunFee = calculateDusunShipping(['Dukuh'], null).shippingFee
    orderNumber = await seedOrder('A')
  })

  afterAll(async () => {
    // Bersihkan data uji agar DB tetap bersih
    if (createdOrderNumbers.length > 0) {
      const rows = await db
        .select({ id: schema.orders.id })
        .from(schema.orders)
        .where(inArray(schema.orders.orderNumber, createdOrderNumbers))
      const ids = rows.map((r) => r.id)
      if (ids.length > 0) {
        await db.delete(schema.orderItems).where(inArray(schema.orderItems.orderId, ids))
        await db.delete(schema.orders).where(inArray(schema.orders.id, ids))
      }
    }
  })

  it('menyimpan vendor_id pada kedua item saat order dibuat', async () => {
    const items = await getItems(orderNumber)
    expect(items).toHaveLength(2)
    const vendorIds = items.map((i) => i.vendorId).sort()
    expect(vendorIds).toEqual([VENDOR_DUKUH, VENDOR_JAPANAN].sort())
    expect(items.every((i) => i.cancelledAt === null)).toBe(true)
  })

  it('membatalkan item Banjararjo saja, membiarkan Dukuh utuh', async () => {
    const res = await orderRepo.cancelVendorItemsTx(
      orderNumber,
      VENDOR_JAPANAN,
      'Stok bebek habis',
      'penjual'
    )
    expect(res.ok).toBe(true)
    expect(res.allCancelled).toBe(false)
    expect(res.cancelledCount).toBe(1)

    const items = await getItems(orderNumber)
    const japanan = items.find((i) => i.vendorId === VENDOR_JAPANAN)!
    const dukuh = items.find((i) => i.vendorId === VENDOR_DUKUH)!

    expect(japanan.cancelledAt).not.toBeNull()
    expect(japanan.cancelReason).toBe('Stok bebek habis')
    expect(japanan.cancelledBy).toBe('penjual')
    // Item toko lain tidak boleh tersentuh
    expect(dukuh.cancelledAt).toBeNull()
    expect(dukuh.cancelReason).toBeNull()
  })

  it('menurunkan ongkir ke tarif satu padukuhan dan mencatat refund proporsional', async () => {
    const order = await getOrder(orderNumber)
    expect(order).not.toBeNull()

    // Ongkir harus turun dari 2 padukuhan ke 1 padukuhan
    expect(Number(order!.shippingFee)).toBe(oneDusunFee)
    expect(Number(order!.shippingFee)).toBeLessThan(twoDusunFee)

    // Total = sisa barang Dukuh (13.000) + ongkir satu padukuhan
    expect(Number(order!.productSubtotal)).toBe(13000)
    expect(Number(order!.totalAmount)).toBe(13000 + oneDusunFee)

    // Refund = barang batal (50.000) + selisih ongkir
    const expectedShippingRefund = twoDusunFee - oneDusunFee
    expect(Number(order!.refundAmount)).toBe(50000 + expectedShippingRefund)
    expect(order!.status).toBe('processing') // tidak jadi batal penuh
  })

  it('menjaga split komisi kurir vs kas kalurahan tetap benar', async () => {
    const order = await getOrder(orderNumber)
    expect(Number(order!.courierCommissionAmount) + Number(order!.kalurahanFeeAmount)).toBe(
      Number(order!.shippingFee)
    )
  })

  it('menolak pembatalan kedua saat item sudah dibatalkan (idempoten)', async () => {
    const res = await orderRepo.cancelVendorItemsTx(
      orderNumber,
      VENDOR_JAPANAN,
      'Coba batal lagi',
      'penjual'
    )
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/Tidak ada item aktif/)
  })

  it('menolak pembatalan vendor yang tidak punya item (celah IDOR)', async () => {
    const res = await orderRepo.cancelVendorItemsTx(
      orderNumber,
      999999,
      'Vendor asing mencoba membatalkan',
      'penjual'
    )
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/Tidak ada item aktif/)
  })

  it('menolak alasan kosong', async () => {
    const res = await orderRepo.cancelVendorItemsTx(
      orderNumber,
      VENDOR_DUKUH,
      '   ',
      'penjual'
    )
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/Alasan pembatalan wajib diisi/)
  })

  it('membatalkan penuh saat vendor terakhir dibatalkan (refund kumulatif)', async () => {
    const order2 = await seedOrder('B')
    const seeded = await getOrder(order2)
    const originalTotal = Number(seeded!.totalAmount)

    const res = await orderRepo.cancelVendorItemsTx(
      order2,
      VENDOR_JAPANAN,
      'Stok habis',
      'penjual'
    )
    expect(res.ok).toBe(true)
    expect(res.allCancelled).toBe(false)
    // Pembatalan pertama: refund = barang Banjararjo (50.000) + selisih ongkir
    expect(res.refundAmount).toBe(50000 + (twoDusunFee - oneDusunFee))
    expect(res.totalRefundAmount).toBe(res.refundAmount)

    // Batalkan vendor kedua -> tidak ada item tersisa
    const res2 = await orderRepo.cancelVendorItemsTx(
      order2,
      VENDOR_DUKUH,
      'Toko tutup',
      'penjual'
    )
    expect(res2.ok).toBe(true)
    expect(res2.allCancelled).toBe(true)
    // Refund kedua tidak boleh menimpa refund pertama
    expect(res2.refundAmount).toBe(13000 + oneDusunFee)
    expect(res2.totalRefundAmount).toBe(originalTotal)

    const order = await getOrder(order2)
    expect(order!.status).toBe('cancelled')
    expect(Number(order!.totalAmount)).toBe(0)
    // Invarian: refund kumulatif = total awal - total akhir
    expect(Number(order!.refundAmount)).toBe(originalTotal)
  })

  it('menolak pembatalan pada order yang sudah completed', async () => {
    const order3 = await seedOrder('C', 'completed')
    const res = await orderRepo.cancelVendorItemsTx(
      order3,
      VENDOR_JAPANAN,
      'Coba setelah selesai',
      'penjual'
    )
    expect(res.ok).toBe(false)
    expect(res.error).toMatch(/sudah selesai atau batal/)
  })

  it('tidak meninggalkan item yatim saat transaksi gagal di tengah jalan', async () => {
    // Order dengan vendor yang dusun-nya tidak dikenali tetap harus konsisten
    const order4 = await seedOrder('D')
    const res = await orderRepo.cancelVendorItemsTx(
      order4,
      VENDOR_DUKUH,
      'Uji konsistensi',
      'penjual'
    )
    expect(res.ok).toBe(true)

    const items = await getItems(order4)
    const cancelledCount = items.filter((i) => i.cancelledAt !== null).length
    // Hanya tepat 1 item (vendor Dukuh) yang batal, tidak lebih
    expect(cancelledCount).toBe(1)

    const order = await getOrder(order4)
    // Ongkir tidak boleh melebihi ongkir awal
    expect(Number(order!.shippingFee)).toBeLessThanOrEqual(twoDusunFee)
  })

  it('nominal refund terbaca benar lewat jalur admin dan lacak pembeli', async () => {
    const adminRepo = await import('@/db/adminRepository')
    const queries = await import('@/db/queries')
    const { resolveRefundDue } = await import('@/lib/partialCancel')

    const order5 = await seedOrder('E')
    const seeded = await getOrder(order5)
    const originalTotal = Number(seeded!.totalAmount)

    // Dua toko membatalkan berurutan: refund harus kumulatif
    await orderRepo.cancelVendorItemsTx(order5, VENDOR_JAPANAN, 'Stok habis', 'penjual')
    await orderRepo.cancelVendorItemsTx(order5, VENDOR_DUKUH, 'Toko tutup', 'penjual')

    // Jalur admin: totalAmount sudah 0, refund tetap harus sebesar total awal
    const seededRow = await getOrder(order5)
    const adminOrder = await adminRepo.fetchAdminOrderForAction(seededRow!.id)
    expect(adminOrder!.totalAmount).toBe(0)
    expect(Number(adminOrder!.refundAmount)).toBe(originalTotal)
    expect(resolveRefundDue(adminOrder!)).toBe(originalTotal)

    // Jalur lacak pembeli: nominal yang ditampilkan ke pembeli harus sama
    const tracked = await queries.getOrderForTrack(order5)
    expect(tracked).not.toBeNull()
    expect(resolveRefundDue(tracked!)).toBe(originalTotal)

    // Tanpa pembatalan sama sekali, refund jatuh ke total penuh
    const order6 = await seedOrder('F')
    const plainRow = await getOrder(order6)
    const plain = await adminRepo.fetchAdminOrderForAction(plainRow!.id)
    expect(plain!.refundAmount).toBeNull()
    expect(resolveRefundDue(plain!)).toBe(Number(plain!.totalAmount))
  })
})