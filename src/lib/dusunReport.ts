import { PONDOKREJO_PADUKUHAN, resolvePadukuhan } from '@/lib/shippingCalculator'

export interface DusunReportOrder {
  _id: string
  orderNumber?: string
  status?: string
  dusun?: string | null
  deliveryAddress?: string | null
  customerName?: string | null
  customerPhone?: string | null
  totalAmount?: number
  shippingFee?: number
  _createdAt?: string
  completedAt?: string
}

export interface DusunSummaryRow {
  padukuhan: string
  orderCount: number
  completedCount: number
  cancelledCount: number
  omzet: number
  shippingTotal: number
  uniqueCustomers: number
}

export interface CustomerDailyRow {
  dateWib: string
  customerName: string
  customerPhone: string
  padukuhan: string
  orderCount: number
  totalSpent: number
}

export interface DusunReportResult {
  byDusun: DusunSummaryRow[]
  customerDaily: CustomerDailyRow[]
  totalOrders: number
  totalOmzet: number
}

function toWibDate(iso?: string): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

export function buildDusunReport(orders: DusunReportOrder[]): DusunReportResult {
  const dusunMap = new Map<
    string,
    {
      orderCount: number
      completedCount: number
      cancelledCount: number
      omzet: number
      shippingTotal: number
      customers: Set<string>
    }
  >()

  for (const p of PONDOKREJO_PADUKUHAN) {
    dusunMap.set(p.name, {
      orderCount: 0,
      completedCount: 0,
      cancelledCount: 0,
      omzet: 0,
      shippingTotal: 0,
      customers: new Set(),
    })
  }
  dusunMap.set('Lainnya', {
    orderCount: 0,
    completedCount: 0,
    cancelledCount: 0,
    omzet: 0,
    shippingTotal: 0,
    customers: new Set(),
  })

  const dailyMap = new Map<string, CustomerDailyRow>()
  let totalOrders = 0
  let totalOmzet = 0

  for (const ord of orders || []) {
    const padukuhan =
      resolvePadukuhan({ dusun: ord.dusun, address: ord.deliveryAddress }) || 'Lainnya'
    const bucket = dusunMap.get(padukuhan) || dusunMap.get('Lainnya')!
    const isCancelled = ord.status === 'cancelled'
    const isCompleted = ord.status === 'completed'
    const phone = (ord.customerPhone || '').trim() || '-'
    const name = (ord.customerName || '').trim() || 'Pelanggan'

    bucket.orderCount++
    if (isCancelled) {
      bucket.cancelledCount++
    } else {
      if (isCompleted) bucket.completedCount++
      const amt = Number(ord.totalAmount || 0)
      const ship = Number(ord.shippingFee || 0)
      bucket.omzet += amt
      bucket.shippingTotal += ship
      totalOmzet += amt
    }
    if (phone !== '-') bucket.customers.add(phone)
    totalOrders++

    if (!isCancelled) {
      const dateWib = toWibDate(ord._createdAt || ord.completedAt)
      const key = `${dateWib}__${phone}`
      const existing = dailyMap.get(key)
      if (existing) {
        existing.orderCount++
        existing.totalSpent += Number(ord.totalAmount || 0)
      } else {
        dailyMap.set(key, {
          dateWib,
          customerName: name,
          customerPhone: phone,
          padukuhan,
          orderCount: 1,
          totalSpent: Number(ord.totalAmount || 0),
        })
      }
    }
  }

  const byDusun: DusunSummaryRow[] = Array.from(dusunMap.entries()).map(([padukuhan, b]) => ({
    padukuhan,
    orderCount: b.orderCount,
    completedCount: b.completedCount,
    cancelledCount: b.cancelledCount,
    omzet: b.omzet,
    shippingTotal: b.shippingTotal,
    uniqueCustomers: b.customers.size,
  }))

  const customerDaily = Array.from(dailyMap.values()).sort((a, b) => {
    if (a.dateWib !== b.dateWib) return b.dateWib.localeCompare(a.dateWib)
    return b.orderCount - a.orderCount
  })

  return { byDusun, customerDaily, totalOrders, totalOmzet }
}
