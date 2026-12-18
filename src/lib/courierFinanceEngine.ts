// Helper finance kas kurir — MURNI (tanpa DB/network) agar aman dipakai
// komponen client (AdminFinanceTab). Fungsi sinkronisasi SQL ada di
// src/lib/courierSettlementSync.ts.

export interface FinanceConfig {
  defaultShippingFee: number
  courierCommissionAmount: number
  kalurahanFeeAmount: number
  kalurahanItemFee?: number
  defaultCourierFloatCash: number
  dailySettlementCutoffHour: number
  maxSettlementDelayHours: number
  financeLedgerStartedAt?: string | null
  adminPhone?: string
}

export const DEFAULT_KALURAHAN_ITEM_FEE = 0

export function toStorefrontProductPrice(
  sellerPrice: number,
  itemFee: number = DEFAULT_KALURAHAN_ITEM_FEE
): number {
  const safeSeller = Number.isFinite(sellerPrice) ? Math.max(0, Math.round(sellerPrice)) : 0
  const safeFee = Number.isFinite(itemFee) ? Math.max(0, Math.round(itemFee)) : 0
  return safeSeller + safeFee
}

export const DEFAULT_FINANCE_CONFIG: FinanceConfig = {
  defaultShippingFee: 6000,
  courierCommissionAmount: 4000,
  kalurahanFeeAmount: 2000,
  kalurahanItemFee: DEFAULT_KALURAHAN_ITEM_FEE,
  defaultCourierFloatCash: 100000,
  dailySettlementCutoffHour: 16,
  maxSettlementDelayHours: 48,
  financeLedgerStartedAt: null,
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

export function isOrderEligibleForCashLedger(
  order: {
    completedAt?: string | null
    _updatedAt?: string | null
    _createdAt?: string | null
  },
  ledgerStartedAt?: string | null
): boolean {
  if (!ledgerStartedAt) return true
  const startMs = new Date(ledgerStartedAt).getTime()
  if (Number.isNaN(startMs)) return true
  const ordMs = new Date(order.completedAt || order._updatedAt || order._createdAt || 0).getTime()
  if (Number.isNaN(ordMs)) return false
  return ordMs >= startMs
}

export function resolveFinanceConfig(rawSettings: any): FinanceConfig {
  const shippingFee =
    typeof rawSettings?.defaultShippingFee === 'number'
      ? Math.max(0, rawSettings.defaultShippingFee)
      : DEFAULT_FINANCE_CONFIG.defaultShippingFee

  const commission =
    typeof rawSettings?.courierCommissionAmount === 'number'
      ? Math.max(0, rawSettings.courierCommissionAmount)
      : Math.min(DEFAULT_FINANCE_CONFIG.courierCommissionAmount, shippingFee)

  const kalurahanFee =
    typeof rawSettings?.kalurahanFeeAmount === 'number'
      ? Math.max(0, rawSettings.kalurahanFeeAmount)
      : Math.max(0, shippingFee - commission)

  return {
    defaultShippingFee: shippingFee,
    courierCommissionAmount: commission,
    kalurahanFeeAmount: kalurahanFee,
    kalurahanItemFee:
      typeof rawSettings?.kalurahanItemFee === 'number'
        ? Math.max(0, rawSettings.kalurahanItemFee)
        : DEFAULT_KALURAHAN_ITEM_FEE,
    defaultCourierFloatCash:
      typeof rawSettings?.defaultCourierFloatCash === 'number'
        ? Math.max(0, rawSettings.defaultCourierFloatCash)
        : DEFAULT_FINANCE_CONFIG.defaultCourierFloatCash,
    dailySettlementCutoffHour: Math.min(
      23,
      Math.max(0, Number(rawSettings?.dailySettlementCutoffHour ?? 16))
    ),
    maxSettlementDelayHours: Math.max(
      1,
      Number(rawSettings?.maxSettlementDelayHours ?? 48)
    ),
    financeLedgerStartedAt: rawSettings?.financeLedgerStartedAt || null,
    adminPhone: rawSettings?.adminPhone || '+62895325586281',
  }
}

export function getWibParts(tsMs: number): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  dateKey: string
} {
  const shifted = new Date(tsMs + WIB_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = shifted.getUTCMonth() + 1
  const day = shifted.getUTCDate()
  const hour = shifted.getUTCHours()
  const minute = shifted.getUTCMinutes()
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    year,
    month,
    day,
    hour,
    minute,
    dateKey: `${year}-${pad(month)}-${pad(day)}`,
  }
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const baseUtc = Date.UTC(y, m - 1, d, 12, 0, 0) + days * 86400000
  const next = new Date(baseUtc)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`
}

export function wibDateHourToIso(dateKey: string, hourWib: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const utcMs = Date.UTC(y, m - 1, d, hourWib, 0, 0) - WIB_OFFSET_MS
  return new Date(utcMs).toISOString()
}

/**
 * Batas awal periode sebagai literal `'YYYY-MM-DD HH:MM:SS'` dalam **UTC
 * wall-clock** untuk perbandingan kolom `datetime`.
 *
 * Kolom datetime DB menyimpan dinding jam UTC (mapper drizzle selalu memakai
 * `toISOString()`), sehingga batas periode yang dihitung dari dinding jam WIB
 * dikonversi −7 jam agar sezona dengan data tersimpan.
 */
export function utcPeriodStart(
  period: 'today' | 'week' | 'month',
  nowMs: number
): string {
  const wib = getWibParts(nowMs)
  let wibBoundary: string
  if (period === 'month') {
    wibBoundary = `${wib.dateKey.slice(0, 8)}01 00:00:00`
  } else if (period === 'week') {
    const [y, m, d] = wib.dateKey.split('-').map(Number)
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
    const back = dow === 0 ? 6 : dow - 1
    wibBoundary = `${addDaysToDateKey(wib.dateKey, -back)} 00:00:00`
  } else {
    wibBoundary = `${wib.dateKey} 00:00:00`
  }
  // Konversi dinding jam WIB → dinding jam UTC (−7 jam).
  const [datePart, timePart] = wibBoundary.split(' ')
  const [wy, wm, wd] = datePart.split('-').map(Number)
  const [whh, wmm, wss] = timePart.split(':').map(Number)
  const instantMs = Date.UTC(wy, wm - 1, wd, whh, wmm, wss) - WIB_OFFSET_MS
  const u = new Date(instantMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${u.getUTCFullYear()}-${pad(u.getUTCMonth() + 1)}-${pad(u.getUTCDate())} ${pad(u.getUTCHours())}:${pad(u.getUTCMinutes())}:${pad(u.getUTCSeconds())}`
}

/**
 * Menentukan periode buku harian (WIB) untuk pesanan selesai.
 * Pesanan selesai sebelum jam cutoff (default 16.00 WIB) masuk periode hari itu;
 * pesanan >= 16:00 WIB otomatis masuk buku periode esok hari.
 */
export function assignOrderSettlementPeriodKey(
  completedIso: string | null | undefined,
  cutoffHourWib = 16
): string {
  const ts = new Date(completedIso ?? '').getTime()
  const safeMs = Number.isNaN(ts) ? Date.now() : ts
  const wib = getWibParts(safeMs)
  if (wib.hour >= cutoffHourWib) {
    return addDaysToDateKey(wib.dateKey, 1)
  }
  return wib.dateKey
}

export function isCutoffPassedForPeriod(
  periodKey: string,
  nowMs: number,
  cutoffHourWib = 16
): boolean {
  const cutoffMs = new Date(wibDateHourToIso(periodKey, cutoffHourWib)).getTime()
  return nowMs >= cutoffMs
}

export function computeOrderFinanceSnapshot(
  order: {
    orderCategory?: string
    totalAmount?: number | null
    shippingFee?: number | null
    productSubtotal?: number | null
    courierCommissionAmount?: number | null
    kalurahanFeeAmount?: number | null
    items?: Array<{ price?: number | null; sellerPrice?: number | null; quantity?: number | null }>
  },
  config: FinanceConfig,
  courierFloatCash?: number
): {
  productSubtotal: number
  shippingFee: number
  courierCommissionAmount: number
  kalurahanFeeAmount: number
  exceededFloatCash: boolean
} {
  if (order.orderCategory === 'service') {
    return {
      productSubtotal: Number(order.totalAmount || 0),
      shippingFee: 0,
      courierCommissionAmount: 0,
      kalurahanFeeAmount: 0,
      exceededFloatCash: false,
    }
  }

  const shippingFee = Number(order.shippingFee ?? config.defaultShippingFee)
  const itemsSum = Array.isArray(order.items)
    ? order.items.reduce(
        (acc, it) => acc + Number(it?.sellerPrice ?? it?.price ?? 0) * Number(it?.quantity || 0),
        0
      )
    : 0
  const itemFeeDelta = Array.isArray(order.items)
    ? order.items.reduce((acc, it) => {
        if (typeof it?.sellerPrice !== 'number') return acc
        return acc + Math.max(0, Number(it?.price || 0) - it.sellerPrice) * Number(it?.quantity || 0)
      }, 0)
    : 0

  const productSubtotal =
    typeof order.productSubtotal === 'number'
      ? Math.max(0, order.productSubtotal)
      : itemsSum > 0
        ? itemsSum
        : Math.max(0, Number(order.totalAmount || 0) - shippingFee)

  let courierCommissionAmount: number
  let kalurahanFeeAmount: number

  if (typeof order.courierCommissionAmount === 'number') {
    courierCommissionAmount = Math.max(0, order.courierCommissionAmount)
    kalurahanFeeAmount =
      typeof order.kalurahanFeeAmount === 'number'
        ? Math.max(0, order.kalurahanFeeAmount)
        : Math.max(0, shippingFee - courierCommissionAmount) + itemFeeDelta
  } else if (shippingFee <= 0) {
    courierCommissionAmount = 0
    kalurahanFeeAmount = itemFeeDelta
  } else if (shippingFee === config.defaultShippingFee) {
    courierCommissionAmount = Math.min(config.courierCommissionAmount, shippingFee)
    kalurahanFeeAmount = Math.max(0, shippingFee - courierCommissionAmount) + itemFeeDelta
  } else {
    // Jika ongkir order lama berbeda (mis. 5000), proporsional atau ikuti batas aman
    courierCommissionAmount = Math.min(config.courierCommissionAmount, shippingFee)
    kalurahanFeeAmount = Math.max(0, shippingFee - courierCommissionAmount) + itemFeeDelta
  }

  const floatRef = courierFloatCash ?? config.defaultCourierFloatCash
  return {
    productSubtotal,
    shippingFee,
    courierCommissionAmount,
    kalurahanFeeAmount,
    exceededFloatCash: productSubtotal > floatRef,
  }
}

export interface CourierLedgerSummary {
  openingFloatCash: number
  orderCount: number
  orderNumbers: string[]
  codOrderTotal: number
  qrisOrderTotal: number
  sellerCashPaid: number
  courierCommissionTotal: number
  kalurahanFeeTotal: number
  endingCashInHand: number
  kurirOutOfPocket: number
  netContinueNextDay: number
  netFullClose: number
  hasTalanganOrder: boolean
}

export function computeCourierLedgerSummary(
  orders: any[],
  openingFloatCash: number,
  config: FinanceConfig
): CourierLedgerSummary {
  let codOrderTotal = 0
  let qrisOrderTotal = 0
  let sellerCashPaid = 0
  let courierCommissionTotal = 0
  let kalurahanFeeTotal = 0
  let hasTalanganOrder = false
  const orderNumbers: string[] = []

  for (const ord of orders) {
    if (!ord || ord.orderCategory === 'service') continue
    if (ord.orderNumber) orderNumbers.push(ord.orderNumber)

    const snap = computeOrderFinanceSnapshot(ord, config, openingFloatCash)
    const grandTotal = Number(ord.totalAmount ?? snap.productSubtotal + snap.shippingFee)

    sellerCashPaid += snap.productSubtotal
    courierCommissionTotal += snap.courierCommissionAmount
    kalurahanFeeTotal += snap.kalurahanFeeAmount
    if (snap.exceededFloatCash) hasTalanganOrder = true

    if (ord.paymentMethod === 'qris') {
      qrisOrderTotal += grandTotal
    } else {
      codOrderTotal += grandTotal
    }
  }

  const endingCashInHand = openingFloatCash - sellerCashPaid + codOrderTotal
  const kurirOutOfPocket = Math.max(0, -endingCashInHand)
  if (kurirOutOfPocket > 0) hasTalanganOrder = true

  const netContinueNextDay = codOrderTotal - sellerCashPaid - courierCommissionTotal
  const netFullClose = endingCashInHand - courierCommissionTotal

  return {
    openingFloatCash,
    orderCount: orderNumbers.length,
    orderNumbers,
    codOrderTotal,
    qrisOrderTotal,
    sellerCashPaid,
    courierCommissionTotal,
    kalurahanFeeTotal,
    endingCashInHand,
    kurirOutOfPocket,
    netContinueNextDay,
    netFullClose,
    hasTalanganOrder,
  }
}