import {
  computeOrderFinanceSnapshot,
  FinanceConfig,
  getWibParts,
  isOrderEligibleForCashLedger,
  resolveFinanceConfig,
} from '@/lib/courierFinanceEngine'
import { formatDisplayTitle } from '@/lib/formatDisplay'

export type FinanceReportPeriodType = 'daily' | 'monthly' | 'yearly'
export type FinanceReportPaperSize = 'A4' | 'A4-landscape' | 'F4'

export interface FinanceReportRow {
  key: string
  label: string
  orderCount: number
  codCount: number
  qrisCount: number
  codTotal: number
  qrisTotal: number
  productSubtotal: number
  shippingFeeTotal: number
  courierCommissionTotal: number
  kalurahanFeeTotal: number
  grandTotal: number
}

export interface FinanceReportOrderDetailRow {
  orderNumber: string
  timeWib: string
  vendorSummary: string
  customerName: string
  courierName: string
  paymentMethod: 'cod' | 'qris'
  productSubtotal: number
  shippingFee: number
  courierCommissionAmount: number
  kalurahanFeeAmount: number
  totalAmount: number
}

export interface FinanceCashReport {
  periodType: FinanceReportPeriodType
  periodCode: string
  periodTitle: string
  generatedAtLabel: string
  summaryRows: FinanceReportRow[]
  courierRows: FinanceReportRow[]
  detailRows: FinanceReportOrderDetailRow[]
  totals: FinanceReportRow
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]

function emptyRow(key: string, label: string): FinanceReportRow {
  return {
    key,
    label,
    orderCount: 0,
    codCount: 0,
    qrisCount: 0,
    codTotal: 0,
    qrisTotal: 0,
    productSubtotal: 0,
    shippingFeeTotal: 0,
    courierCommissionTotal: 0,
    kalurahanFeeTotal: 0,
    grandTotal: 0,
  }
}

function accumulateRow(
  row: FinanceReportRow,
  snap: {
    paymentMethod: 'cod' | 'qris'
    productSubtotal: number
    shippingFee: number
    courierCommissionAmount: number
    kalurahanFeeAmount: number
    totalAmount: number
  }
) {
  row.orderCount += 1
  if (snap.paymentMethod === 'qris') {
    row.qrisCount += 1
    row.qrisTotal += snap.totalAmount
  } else {
    row.codCount += 1
    row.codTotal += snap.totalAmount
  }
  row.productSubtotal += snap.productSubtotal
  row.shippingFeeTotal += snap.shippingFee
  row.courierCommissionTotal += snap.courierCommissionAmount
  row.kalurahanFeeTotal += snap.kalurahanFeeAmount
  row.grandTotal += snap.totalAmount
}

function formatWibDateLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (!y || !m || !d) return dateKey
  return `${String(d).padStart(2, '0')} ${MONTH_NAMES_ID[m - 1] || m} ${y}`
}

function formatWibMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  if (!y || !m) return monthKey
  return `${MONTH_NAMES_ID[m - 1] || m} ${y}`
}

function getVendorSummary(ord: any): string {
  const names = new Set<string>()
  for (const it of ord.items || []) {
    const vn = it?.product?.vendorName || it?.product?.vendor?.name
    if (vn) names.add(formatDisplayTitle(vn))
  }
  if (names.size === 0 && ord.serviceItem?.vendorName) {
    names.add(formatDisplayTitle(ord.serviceItem.vendorName))
  }
  return names.size > 0 ? Array.from(names).join(', ') : '-'
}

export function getDefaultReportSelectors(nowMs: number = Date.now()): {
  dateValue: string
  monthValue: string
  yearValue: string
} {
  const wib = getWibParts(nowMs)
  return {
    dateValue: wib.dateKey,
    monthValue: `${wib.year}-${String(wib.month).padStart(2, '0')}`,
    yearValue: String(wib.year),
  }
}

export function buildFinanceCashReport(params: {
  orders: any[]
  periodType: FinanceReportPeriodType
  dateValue?: string
  monthValue?: string
  yearValue?: string
  appSettings?: any
  nowMs?: number
}): FinanceCashReport {
  const nowMs = params.nowMs ?? Date.now()
  const defaults = getDefaultReportSelectors(nowMs)
  const finConfig: FinanceConfig = resolveFinanceConfig(params.appSettings)

  const periodCode =
    params.periodType === 'daily'
      ? params.dateValue || defaults.dateValue
      : params.periodType === 'monthly'
        ? params.monthValue || defaults.monthValue
        : params.yearValue || defaults.yearValue

  const periodTitle =
    params.periodType === 'daily'
      ? `Harian — ${formatWibDateLabel(periodCode)}`
      : params.periodType === 'monthly'
        ? `Bulanan — ${formatWibMonthLabel(periodCode)}`
        : `Tahunan — Tahun ${periodCode}`

  const totals = emptyRow('total', 'JUMLAH TOTAL')
  const courierMap = new Map<string, FinanceReportRow>()
  const summaryMap = new Map<string, FinanceReportRow>()
  const detailRows: FinanceReportOrderDetailRow[] = []

  if (params.periodType === 'yearly') {
    for (let m = 1; m <= 12; m++) {
      const mKey = `${periodCode}-${String(m).padStart(2, '0')}`
      summaryMap.set(mKey, emptyRow(mKey, `${MONTH_NAMES_ID[m - 1]} ${periodCode}`))
    }
  }

  const sortedOrders = [...(params.orders || [])].sort((a, b) => {
    const ta = new Date(a?.completedAt || a?._updatedAt || a?._createdAt || 0).getTime()
    const tb = new Date(b?.completedAt || b?._updatedAt || b?._createdAt || 0).getTime()
    return ta - tb
  })

  for (const ord of sortedOrders) {
    if (!ord || ord.orderCategory === 'service' || ord.status !== 'completed') continue
    if (!isOrderEligibleForCashLedger(ord, finConfig.financeLedgerStartedAt)) continue

    const tsIso = ord.completedAt || ord._updatedAt || ord._createdAt
    const tsMs = new Date(tsIso).getTime()
    if (Number.isNaN(tsMs)) continue

    const wib = getWibParts(tsMs)
    const monthKey = `${wib.year}-${String(wib.month).padStart(2, '0')}`
    const yearKey = String(wib.year)

    const inPeriod =
      params.periodType === 'daily'
        ? wib.dateKey === periodCode
        : params.periodType === 'monthly'
          ? monthKey === periodCode
          : yearKey === periodCode

    if (!inPeriod) continue

    const snap = computeOrderFinanceSnapshot(ord, finConfig)
    const orderTotal = Number(ord.totalAmount ?? snap.productSubtotal + snap.shippingFee) || 0
    const paymentMethod: 'cod' | 'qris' = ord.paymentMethod === 'qris' ? 'qris' : 'cod'
    const entry = {
      paymentMethod,
      productSubtotal: snap.productSubtotal,
      shippingFee: snap.shippingFee,
      courierCommissionAmount: snap.courierCommissionAmount,
      kalurahanFeeAmount: snap.kalurahanFeeAmount,
      totalAmount: orderTotal,
    }

    accumulateRow(totals, entry)

    const courierName = formatDisplayTitle(ord.courier?.name || 'Tanpa Kurir')
    const courierKey = ord.courier?._id
      ? String(ord.courier._id).replace(/^drafts\./, '')
      : `name:${courierName}`

    if (!courierMap.has(courierKey)) {
      courierMap.set(courierKey, emptyRow(courierKey, courierName))
    }
    accumulateRow(courierMap.get(courierKey)!, entry)

    if (params.periodType === 'monthly') {
      if (!summaryMap.has(wib.dateKey)) {
        summaryMap.set(wib.dateKey, emptyRow(wib.dateKey, formatWibDateLabel(wib.dateKey)))
      }
      accumulateRow(summaryMap.get(wib.dateKey)!, entry)
    } else if (params.periodType === 'yearly') {
      if (summaryMap.has(monthKey)) {
        accumulateRow(summaryMap.get(monthKey)!, entry)
      }
    }

    if (params.periodType === 'daily') {
      detailRows.push({
        orderNumber: ord.orderNumber || '-',
        timeWib: `${String(wib.hour).padStart(2, '0')}:${String(wib.minute).padStart(2, '0')} WIB`,
        vendorSummary: getVendorSummary(ord),
        customerName: formatDisplayTitle(ord.customerName || 'Warga'),
        courierName,
        paymentMethod,
        productSubtotal: snap.productSubtotal,
        shippingFee: snap.shippingFee,
        courierCommissionAmount: snap.courierCommissionAmount,
        kalurahanFeeAmount: snap.kalurahanFeeAmount,
        totalAmount: orderTotal,
      })
    }
  }

  const courierRows = Array.from(courierMap.values()).sort(
    (a, b) => b.orderCount - a.orderCount || a.label.localeCompare(b.label)
  )

  const summaryRows =
    params.periodType === 'daily'
      ? courierRows
      : Array.from(summaryMap.values()).sort((a, b) => a.key.localeCompare(b.key))

  const nowWib = getWibParts(nowMs)
  const generatedAtLabel = `${formatWibDateLabel(nowWib.dateKey)}, ${String(nowWib.hour).padStart(2, '0')}:${String(nowWib.minute).padStart(2, '0')} WIB`

  return {
    periodType: params.periodType,
    periodCode,
    periodTitle,
    generatedAtLabel,
    summaryRows,
    courierRows,
    detailRows,
    totals,
  }
}
