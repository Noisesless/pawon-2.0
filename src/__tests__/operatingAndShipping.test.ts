import { describe, it, expect } from 'vitest'
import { getStoreOperatingStatus } from '@/lib/operatingHours'
import { calculateDistanceShipping, PONDOKREJO_DUSUNS } from '@/lib/shippingCalculator'
import { createPortalSessionToken, verifyPortalSessionToken } from '@/lib/actionToken'

describe('operatingHours', () => {
  it('blocks store when isMaintenance is true', () => {
    const res = getStoreOperatingStatus({ isMaintenance: true })
    expect(res.isOpen).toBe(false)
    expect(res.reason).toContain('pemeliharaan')
  })

  it('stays open when isOperatingHoursEnabled is false', () => {
    const midnightUtc = new Date('2026-12-04T20:00:00Z') // 03:00 WIB
    const res = getStoreOperatingStatus(
      { isOperatingHoursEnabled: false, operatingOpenHour: 7, operatingCloseHour: 16 },
      midnightUtc
    )
    expect(res.isOpen).toBe(true)
  })

  it('enforces WIB operating window accurately', () => {
    const openAt10Wib = new Date('2026-12-04T03:00:00Z') // 10:00 WIB
    const closedAt17Wib = new Date('2026-12-04T10:00:00Z') // 17:00 WIB
    const cfg = { isOperatingHoursEnabled: true, operatingOpenHour: 7, operatingCloseHour: 16 }

    expect(getStoreOperatingStatus(cfg, openAt10Wib).isOpen).toBe(true)
    expect(getStoreOperatingStatus(cfg, closedAt17Wib).isOpen).toBe(false)
  })
})

describe('shippingCalculator', () => {
  it('falls back to flat fee when distance mode is disabled or destination missing', () => {
    const res = calculateDistanceShipping({
      vendorPoints: [{ lat: -7.66388, lng: 110.30827 }],
      destinationPoint: null,
      config: { isDistanceShippingEnabled: true, defaultShippingFee: 6000, courierCommissionAmount: 4000, kalurahanFeeAmount: 2000 },
    })
    expect(res.isDistanceBased).toBe(false)
    expect(res.shippingFee).toBe(6000)
    expect(res.courierCommissionAmount).toBe(4000)
    expect(res.kalurahanFeeAmount).toBe(2000)
  })

  it('adds extra km fee to courier commission while keeping kalurahan fee stable', () => {
    const watupecah = PONDOKREJO_DUSUNS.find((d) => d.name === 'Watupecah')!
    const ngentak = PONDOKREJO_DUSUNS.find((d) => d.name === 'Ngentak')!
    const res = calculateDistanceShipping({
      vendorPoints: [{ lat: watupecah.lat, lng: watupecah.lng }],
      destinationPoint: { lat: ngentak.lat, lng: ngentak.lng },
      config: {
        isDistanceShippingEnabled: true,
        defaultShippingFee: 6000,
        courierCommissionAmount: 4000,
        kalurahanFeeAmount: 2000,
        shippingBaseKm: 2,
        shippingExtraFeePerKm: 2000,
        shippingMaxFee: 15000,
      },
    })
    expect(res.isDistanceBased).toBe(true)
    expect(res.distanceKm).toBeGreaterThan(2)
    expect(res.shippingFee).toBeGreaterThan(6000)
    expect(res.kalurahanFeeAmount).toBe(2000)
    expect(res.courierCommissionAmount).toBe(res.shippingFee - 2000)
    expect((res.shippingFee - 6000) % 500).toBe(0)
  })

  it('menghormati shippingBaseKm < 0.5 dan pembulatan Rp500 konsisten dengan calculateDusunShipping', () => {
    const res = calculateDistanceShipping({
      vendorPoints: [{ lat: -7.670623, lng: 110.308533 }],
      destinationPoint: { lat: -7.675, lng: 110.308533 }, // ~0.49 km lurus * 1.3 ≈ 0.6 km jalan
      config: {
        isDistanceShippingEnabled: true,
        defaultShippingFee: 6000,
        courierCommissionAmount: 4000,
        kalurahanFeeAmount: 2000,
        shippingBaseKm: 0.2,
        shippingExtraFeePerKm: 2000,
        shippingMaxFee: 15000,
        shippingRoadFactor: 1.3,
      },
    })
    expect(res.isDistanceBased).toBe(true)
    expect(res.distanceKm).toBeCloseTo(0.6, 1)
    expect(res.shippingFee).toBe(7000)
    expect(res.courierCommissionAmount).toBe(5000)
    expect(res.kalurahanFeeAmount).toBe(2000)
  })
})

describe('portalSessionToken', () => {
  it('validates HMAC portal session token for exact role and subject', () => {
    const token = createPortalSessionToken('vendor', 'vendor-123')
    expect(verifyPortalSessionToken(token, 'vendor', 'vendor-123')).toBe(true)
    expect(verifyPortalSessionToken(token, 'courier', 'vendor-123')).toBe(false)
    expect(verifyPortalSessionToken(token, 'vendor', 'vendor-999')).toBe(false)
    expect(verifyPortalSessionToken(token + 'x', 'vendor', 'vendor-123')).toBe(false)
  })
})
