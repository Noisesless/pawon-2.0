import { describe, expect, it } from 'vitest'
import { buildDusunReport } from '@/lib/dusunReport'

describe('buildDusunReport', () => {
  it('aggregates orders by 9 official padukuhan and customer orders per day', () => {
    const report = buildDusunReport([
      {
        _id: '1',
        status: 'completed',
        dusun: 'Dukuh',
        customerName: 'Budi',
        customerPhone: '08123',
        totalAmount: 26000,
        shippingFee: 6000,
        _createdAt: '2026-12-11T03:00:00.000Z',
      },
      {
        _id: '2',
        status: 'processing',
        deliveryAddress: 'Banjararjo RT 01',
        customerName: 'Budi',
        customerPhone: '08123',
        totalAmount: 16000,
        shippingFee: 6000,
        _createdAt: '2026-12-11T04:00:00.000Z',
      },
      {
        _id: '3',
        status: 'cancelled',
        dusun: 'Ngentak',
        customerName: 'Siti',
        customerPhone: '08456',
        totalAmount: 20000,
        shippingFee: 6000,
        _createdAt: '2026-12-11T05:00:00.000Z',
      },
    ])

    expect(report.totalOrders).toBe(3)
    expect(report.totalOmzet).toBe(42000)

    const dukuh = report.byDusun.find((r) => r.padukuhan === 'Dukuh')!
    expect(dukuh.orderCount).toBe(1)
    expect(dukuh.omzet).toBe(26000)

    const banjar = report.byDusun.find((r) => r.padukuhan === 'Banjarharjo')!
    expect(banjar.orderCount).toBe(1)
    expect(banjar.omzet).toBe(16000)

    const ngentak = report.byDusun.find((r) => r.padukuhan === 'Ngentak')!
    expect(ngentak.cancelledCount).toBe(1)
    expect(ngentak.omzet).toBe(0)

    expect(report.customerDaily.length).toBe(1)
    expect(report.customerDaily[0].orderCount).toBe(2)
  })
})
