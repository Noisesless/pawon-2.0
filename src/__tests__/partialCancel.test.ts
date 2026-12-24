import { describe, it, expect } from 'vitest'
import { computePartialCancel, resolveRefundDue } from '@/lib/partialCancel'
import { calculateDusunShipping } from '@/lib/shippingCalculator'

const ITEMS_JAPAN_KARANGLO = [
  { id: 1, vendorId: '1', quantity: 2, price: 5000 }, // Jlapan (toko A) = 10.000
  { id: 2, vendorId: '2', quantity: 1, price: 7000 }, // Karanglo (toko B) = 7.000
]
const DUSUNS = new Map<string, string | null>([
  ['1', 'Jlapan'],
  ['2', 'Karanglo'],
])
const LEGACY_SHIPPING_CFG = {
  defaultShippingFee: 6000,
  courierCommissionAmount: 4000,
  kalurahanFeeAmount: 2000,
}

describe('computePartialCancel — ongkir multi-padukuhan', () => {
  it('membatalkan hanya item milik vendor target', () => {
    const r = computePartialCancel({
      items: ITEMS_JAPAN_KARANGLO,
      targetVendorId: '1',
      oldProductSubtotal: 17000,
      oldShippingFee: 12000,
      oldTotalAmount: 29000,
      vendorDusuns: DUSUNS,
      shippingConfig: LEGACY_SHIPPING_CFG,
      reason: 'Stok kosong',
    })
    expect(r.cancelledCount).toBe(1)
    expect(r.allCancelled).toBe(false)
    // Sisa hanya Karanglo -> 1 padukuhan -> flat 6.000
    expect(r.newProductSubtotal).toBe(7000)
    expect(r.newShippingFee).toBe(6000)
  })

  it('mengembalikan ongkir ke 6.000 saat padukuhan tinggal satu', () => {
    const r = computePartialCancel({
      items: ITEMS_JAPAN_KARANGLO,
      targetVendorId: '1',
      oldProductSubtotal: 17000,
      oldShippingFee: 12000,
      oldTotalAmount: 29000,
      vendorDusuns: DUSUNS,
      shippingConfig: LEGACY_SHIPPING_CFG,
      reason: 'Stok kosong',
    })
    // Refund = barang batal (10.000) + selisih ongkir (12.000 - 6.000)
    expect(r.shippingRefund).toBe(6000)
    expect(r.refundAmount).toBe(16000)
    expect(r.newTotalAmount).toBe(13000)
  })

  it('tidak pernah menaikkan ongkir saat pembatalan', () => {
    const r = computePartialCancel({
      items: ITEMS_JAPAN_KARANGLO,
      targetVendorId: '1',
      // Ongkir lama sudah lebih murah dari hasil hitung ulang 2 padukuhan
      oldProductSubtotal: 17000,
      oldShippingFee: 6000,
      oldTotalAmount: 23000,
      vendorDusuns: DUSUNS,
      shippingConfig: LEGACY_SHIPPING_CFG,
      reason: 'Stok kosong',
    })
    expect(r.newShippingFee).toBe(6000)
    expect(r.shippingRefund).toBe(0)
    expect(r.refundAmount).toBe(10000) // hanya barang batal
  })

  it('tidak mengubah apa pun saat vendor target tidak punya item', () => {
    const r = computePartialCancel({
      items: [
        { id: 1, vendorId: '1', quantity: 1, price: 5000 },
        { id: 2, vendorId: '2', quantity: 1, price: 7000 },
      ],
      targetVendorId: '3', // vendor lain yang sebenarnya tidak ada itemnya
      oldProductSubtotal: 12000,
      oldShippingFee: 12000,
      oldTotalAmount: 24000,
      vendorDusuns: DUSUNS,
      shippingConfig: LEGACY_SHIPPING_CFG,
      reason: 'Salah target',
    })
    expect(r.cancelledCount).toBe(0)
    expect(r.newShippingFee).toBe(12000)
    expect(r.refundAmount).toBe(0)
  })

  it('menghitung selisih ongkir saat padukuhan terjauh hilang', () => {
    const full = calculateDusunShipping(['Jlapan', 'Karanglo', 'Ngentak'], null)
    const r = computePartialCancel({
      items: [
        { id: 1, vendorId: '1', quantity: 1, price: 5000 },
        { id: 2, vendorId: '2', quantity: 1, price: 7000 },
        { id: 3, vendorId: '3', quantity: 1, price: 3000 },
      ],
      targetVendorId: '3',
      oldProductSubtotal: 15000,
      oldShippingFee: full.shippingFee,
      oldTotalAmount: 15000 + full.shippingFee,
      vendorDusuns: new Map([
        ['1', 'Jlapan'],
        ['2', 'Karanglo'],
        ['3', 'Ngentak'],
      ]),
      reason: 'Stok kosong',
    })
    const after = calculateDusunShipping(['Jlapan', 'Karanglo'], null)
    expect(r.newShippingFee).toBe(after.shippingFee)
    expect(r.shippingRefund).toBe(full.shippingFee - after.shippingFee)
    // Barang batal 3.000 + selisih ongkir
    expect(r.refundAmount).toBe(3000 + (full.shippingFee - after.shippingFee))
  })

  it('tidak membatalkan dua kali item yang sudah batal', () => {
    const alreadyCancelled = [
      { id: 1, vendorId: '1', quantity: 2, price: 5000, cancelledAt: '2026-12-12T01:00:00.000Z' },
      { id: 2, vendorId: '2', quantity: 1, price: 7000 },
    ]
    const r = computePartialCancel({
      items: alreadyCancelled,
      targetVendorId: '1',
      oldProductSubtotal: 7000,
      oldShippingFee: 6000,
      oldTotalAmount: 13000,
      vendorDusuns: DUSUNS,
      shippingConfig: LEGACY_SHIPPING_CFG,
      reason: 'Coba lagi',
    })
    expect(r.cancelledCount).toBe(0)
    expect(r.allCancelled).toBe(false)
    expect(r.refundAmount).toBe(0)
  })

  it('membatalkan penuh saat vendor terakhir dibatalkan', () => {
    const r = computePartialCancel({
      items: [{ id: 1, vendorId: '1', quantity: 2, price: 5000 }],
      targetVendorId: '1',
      oldProductSubtotal: 10000,
      oldShippingFee: 6000,
      oldTotalAmount: 16000,
      vendorDusuns: DUSUNS,
      reason: 'Stok habis total',
    })
    expect(r.allCancelled).toBe(true)
    expect(r.cancelledCount).toBe(1)
    // Refund penuh: barang 10.000 + ongkir 6.000
    expect(r.refundAmount).toBe(16000)
    expect(r.shippingRefund).toBe(6000)
    expect(r.newTotalAmount).toBe(0)
  })

  it('tetap bekerja tanpa data dusun (fallback flat)', () => {
    const r = computePartialCancel({
      items: ITEMS_JAPAN_KARANGLO,
      targetVendorId: '1',
      oldProductSubtotal: 17000,
      oldShippingFee: 12000,
      oldTotalAmount: 29000,
      reason: 'Stok kosong',
    })
    // Tanpa dusun, calculateDusunShipping mengembalikan ongkir dasar
    expect(r.newShippingFee).toBeLessThanOrEqual(12000)
    expect(r.refundAmount).toBeGreaterThanOrEqual(10000)
  })

  it('memperbaiki split kurir vs kas kalurahan pada ongkir baru', () => {
    const r = computePartialCancel({
      items: ITEMS_JAPAN_KARANGLO,
      targetVendorId: '1',
      oldProductSubtotal: 17000,
      oldShippingFee: 12000,
      oldTotalAmount: 29000,
      vendorDusuns: DUSUNS,
      shippingConfig: LEGACY_SHIPPING_CFG,
      reason: 'Stok kosong',
    })
    expect(r.newCourierCommissionAmount + r.newKalurahanFeeAmount).toBe(r.newShippingFee)
    expect(r.newKalurahanFeeAmount).toBe(2000)
    expect(r.newCourierCommissionAmount).toBe(4000)
  })

  it('memisahkan sellerPrice, refund pembeli, dan kas kalurahan bila memakai override fee item 1.500', () => {
    const r = computePartialCancel({
      items: [
        { id: 1, vendorId: '1', quantity: 1, price: 11500, sellerPrice: 10000 },
        { id: 2, vendorId: '2', quantity: 1, price: 11500, sellerPrice: 10000 },
      ],
      targetVendorId: '1',
      oldProductSubtotal: 20000,
      oldShippingFee: 8000,
      oldTotalAmount: 31000,
      vendorDusuns: DUSUNS,
      shippingConfig: {
        defaultShippingFee: 4000,
        courierCommissionAmount: 4000,
        kalurahanFeeAmount: 0,
      },
      reason: 'Stok toko 1 habis',
    })
    expect(r.allCancelled).toBe(false)
    expect(r.newShippingFee).toBe(4000)
    expect(r.shippingRefund).toBe(4000)
    expect(r.refundAmount).toBe(15500) // 11.500 barang batal + 4.000 selisih ongkir
    expect(r.newProductSubtotal).toBe(10000) // net untuk toko 2
    expect(r.newTotalAmount).toBe(15500) // 11.500 harga etalase + 4.000 ongkir
    expect(r.newCourierCommissionAmount).toBe(4000)
    expect(r.newKalurahanFeeAmount).toBe(1500) // 1 item sisa * 1.500
  })
})

describe('resolveRefundDue — nominal yang harus dikembalikan', () => {
  it('memakai refundAmount saat ada pembatalan sebagian', () => {
    // Total tinggal 13.000 setelah Banjararjo batal, tapi yang dikembalikan 69.000
    expect(resolveRefundDue({ refundAmount: '69000', totalAmount: '13000' })).toBe(69000)
  })

  it('memakai refundAmount setelah pembatalan penuh (totalAmount jadi 0)', () => {
    expect(resolveRefundDue({ refundAmount: '75000', totalAmount: '0' })).toBe(75000)
  })

  it('jatuh ke totalAmount saat tidak ada pembatalan', () => {
    expect(resolveRefundDue({ refundAmount: null, totalAmount: '63000' })).toBe(63000)
    expect(resolveRefundDue({ refundAmount: undefined, totalAmount: '63000' })).toBe(63000)
  })

  it('mengembalikan 0 untuk order kosong', () => {
    expect(resolveRefundDue({ refundAmount: null, totalAmount: null })).toBe(0)
  })
})

describe('computePartialCancel — mempertahankan ongkir jarak luar desa', () => {
  it('tidak memangkas ongkir luar desa (5,1 km) ke Rp6.000 saat 1 toko batal', () => {
    const r = computePartialCancel({
      items: [
        { id: 1, vendorId: 'v1', quantity: 1, price: 15000, sellerPrice: 15000 },
        { id: 2, vendorId: 'v2', quantity: 1, price: 10000, sellerPrice: 10000 },
      ],
      targetVendorId: 'v1',
      oldProductSubtotal: 25000,
      oldShippingFee: 15000,
      oldTotalAmount: 40000,
      vendorDusuns: new Map([
        ['v1', 'Banjarharjo'],
        ['v2', 'Glagahombo'],
      ]),
      vendorPoints: new Map([
        ['v1', { lat: -7.66388, lng: 110.30827 }],
        ['v2', { lat: -7.670623, lng: 110.308533 }],
      ]),
      destinationPoint: { lat: -7.706, lng: 110.308533 }, // ~5,1 km jalan dari Glagahombo
      isDistanceShippingEnabled: true,
      shippingConfig: {
        defaultShippingFee: 6000,
        courierCommissionAmount: 4000,
        kalurahanFeeAmount: 2000,
        shippingBaseKm: 1.5,
        shippingExtraFeePerKm: 2000,
        shippingMaxFee: 15000,
        shippingRoadFactor: 1.3,
      },
      reason: 'Stok habis',
    })
    expect(r.allCancelled).toBe(false)
    expect(r.newShippingFee).toBe(13500)
    expect(r.newCourierCommissionAmount).toBe(11500)
    expect(r.newKalurahanFeeAmount).toBe(2000)
    expect(r.shippingRefund).toBe(1500)
    expect(r.refundAmount).toBe(16500)
    expect(r.newTotalAmount).toBe(23500)
  })
})