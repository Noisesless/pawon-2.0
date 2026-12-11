import { describe, expect, it } from 'vitest'
import { computePartialCancel } from '@/lib/orderPartialCancel'

describe('computePartialCancel', () => {
  it('cancels only target vendor items and reduces cross-dusun shipping fee', () => {
    const res = computePartialCancel({
      items: [
        { _key: 'a', price: 15000, quantity: 2, vendorId: 'v1', vendorDusun: 'Dukuh' },
        { _key: 'b', price: 10000, quantity: 1, vendorId: 'v2', vendorDusun: 'Ngentak' },
      ],
      targetVendorId: 'v2',
      buyerDusun: 'Dukuh',
      oldShippingFee: 8000,
      shippingMode: 'dusun',
      config: { defaultShippingFee: 6000, shippingCrossDusunFee: 2000, shippingMaxFee: 15000, kalurahanFeeAmount: 2000 },
      cancelledBy: 'vendor',
      reason: 'Stok habis',
      nowIso: '2026-12-11T10:00:00.000Z',
    })

    expect(res.allCancelled).toBe(false)
    expect(res.cancelledCount).toBe(1)
    expect(res.newProductSubtotal).toBe(30000)
    expect(res.newShippingFee).toBe(6000)
    expect(res.newTotalAmount).toBe(36000)
    expect(res.nextItems[1].cancelledAt).toBe('2026-12-11T10:00:00.000Z')
    expect(res.nextItems[0].cancelledAt).toBeUndefined()
  })

  it('returns allCancelled=true when last remaining store is cancelled', () => {
    const res = computePartialCancel({
      items: [
        { _key: 'a', price: 15000, quantity: 1, vendorId: 'v1', vendorDusun: 'Dukuh' },
        { _key: 'b', price: 10000, quantity: 1, vendorId: 'v2', vendorDusun: 'Ngentak', cancelledAt: '2026-12-11T09:00:00.000Z' },
      ],
      targetVendorId: 'v1',
      buyerDusun: 'Dukuh',
      oldShippingFee: 6000,
      shippingMode: 'dusun',
      cancelledBy: 'admin',
      reason: 'Tutup',
    })

    expect(res.allCancelled).toBe(true)
    expect(res.cancelledCount).toBe(1)
  })
})
