import { describe, it, expect } from 'vitest'
import { buildFinanceCashReport } from '@/lib/financeReport'

const SAMPLE_ORDERS = [
  {
    _id: 'ord-1',
    orderNumber: 'ORD-001',
    orderCategory: 'product',
    status: 'completed',
    paymentMethod: 'cod',
    totalAmount: 36000,
    productSubtotal: 30000,
    shippingFee: 6000,
    courierCommissionAmount: 4000,
    kalurahanFeeAmount: 2000,
    completedAt: '2026-12-08T04:14:49.046Z', // 11:14 WIB Dec 08
    customerName: 'sri sukapti',
    courier: { _id: 'c1', name: 'ADI ENDARTO' },
    items: [{ product: { vendorName: 'JAJAJAN NUMANI' } }],
  },
  {
    _id: 'ord-2',
    orderNumber: 'ORD-002',
    orderCategory: 'product',
    status: 'completed',
    paymentMethod: 'qris',
    totalAmount: 19000,
    productSubtotal: 13000,
    shippingFee: 6000,
    courierCommissionAmount: 4000,
    kalurahanFeeAmount: 2000,
    completedAt: '2026-12-09T03:07:08.919Z', // 10:07 WIB Dec 09
    customerName: 'Budi',
    courier: { _id: 'c2', name: 'Nur rohmad' },
    items: [{ product: { vendorName: 'KEDAI JAJANAN HITS' } }],
  },
  {
    _id: 'ord-3',
    orderNumber: 'ORD-003',
    orderCategory: 'product',
    status: 'completed',
    paymentMethod: 'cod',
    totalAmount: 41000,
    productSubtotal: 35000,
    shippingFee: 6000,
    courierCommissionAmount: 4000,
    kalurahanFeeAmount: 2000,
    completedAt: '2026-12-09T07:37:33.356Z', // 14:37 WIB Dec 09
    customerName: 'Rina',
    courier: { _id: 'c1', name: 'ADI ENDARTO' },
    items: [{ product: { vendorName: 'Ratu Pepes' } }],
  },
  {
    _id: 'ord-4',
    orderNumber: 'ORD-004',
    orderCategory: 'product',
    status: 'cancelled', // Must be excluded
    paymentMethod: 'cod',
    totalAmount: 50000,
    completedAt: '2026-12-09T07:37:33.356Z',
  },
]

describe('buildFinanceCashReport (daily, monthly, yearly)', () => {
  it('builds daily report with courier breakdown and formatted transaction rows', () => {
    const report = buildFinanceCashReport({
      orders: SAMPLE_ORDERS,
      periodType: 'daily',
      dateValue: '2026-12-09',
    })

    expect(report.totals.orderCount).toBe(2)
    expect(report.totals.codTotal).toBe(41000)
    expect(report.totals.qrisTotal).toBe(19000)
    expect(report.totals.productSubtotal).toBe(48000)
    expect(report.totals.courierCommissionTotal).toBe(8000)
    expect(report.totals.kalurahanFeeTotal).toBe(4000)
    expect(report.totals.grandTotal).toBe(60000)
    expect(report.detailRows).toHaveLength(2)
    expect(report.detailRows[0].courierName).toBe('Nur Rohmad')
    expect(report.detailRows[0].vendorSummary).toBe('Kedai Jajanan Hits')
  })

  it('builds monthly report grouped by WIB dates and couriers', () => {
    const report = buildFinanceCashReport({
      orders: SAMPLE_ORDERS,
      periodType: 'monthly',
      monthValue: '2026-12',
    })

    expect(report.totals.orderCount).toBe(3)
    expect(report.totals.grandTotal).toBe(96000)
    expect(report.totals.kalurahanFeeTotal).toBe(6000)
    expect(report.summaryRows.map((r) => r.key)).toEqual(['2026-12-08', '2026-12-09'])
    expect(report.courierRows).toHaveLength(2)
  })

  it('builds 12-month yearly report table with matching annual grand totals', () => {
    const report = buildFinanceCashReport({
      orders: SAMPLE_ORDERS,
      periodType: 'yearly',
      yearValue: '2026',
    })

    expect(report.summaryRows).toHaveLength(12)
    expect(report.summaryRows[11].key).toBe('2026-12')
    expect(report.summaryRows[11].grandTotal).toBe(96000)
    expect(report.totals.orderCount).toBe(3)
    expect(report.totals.courierCommissionTotal).toBe(12000)
    expect(report.totals.kalurahanFeeTotal).toBe(6000)
  })
})
