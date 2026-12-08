import { describe, it, expect } from 'vitest'
import { computeOrderEtaInfo } from '@/lib/orderEta'

describe('orderEta computeOrderEtaInfo', () => {
  it('returns preparing ETA for processing/accepted product orders', () => {
    const res = computeOrderEtaInfo({
      orderCategory: 'product',
      status: 'processing',
      paymentMethod: 'cod',
      paymentStatus: 'unpaid',
      processingAt: '2026-12-08T06:00:00.000Z',
      estimatedPrepMinutes: 15,
      estimatedDeliveryMinutes: 20,
    })

    expect(res?.stage).toBe('preparing')
    expect(res?.minutes).toBe(15)
    expect(res?.estimatedFinishWib).toBe('13.15')
    expect(res?.summaryText).toContain('~15 menit')
  })

  it('returns delivering ETA for shipped/delivering product orders', () => {
    const res = computeOrderEtaInfo({
      orderCategory: 'product',
      status: 'delivering',
      paymentMethod: 'qris',
      paymentStatus: 'paid',
      deliveringAt: '2026-12-08T06:20:00.000Z',
      estimatedPrepMinutes: 15,
      estimatedDeliveryMinutes: 25,
    })

    expect(res?.stage).toBe('delivering')
    expect(res?.minutes).toBe(25)
    expect(res?.estimatedFinishWib).toBe('13.45')
    expect(res?.summaryText).toContain('~25 menit')
  })

  it('returns null for unpaid QRIS orders or service bookings', () => {
    expect(
      computeOrderEtaInfo({
        orderCategory: 'product',
        status: 'pending',
        paymentMethod: 'qris',
        paymentStatus: 'unpaid',
      })
    ).toBeNull()

    expect(
      computeOrderEtaInfo({
        orderCategory: 'service',
        status: 'accepted',
      })
    ).toBeNull()
  })
})
