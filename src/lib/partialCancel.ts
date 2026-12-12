import { calculateDusunShipping, DusunShippingConfig, DusunShippingResult } from '@/lib/shippingCalculator'

export interface PartialCancelItem {
  id?: number | null
  vendorId?: string | number | null
  quantity?: number | null
  price?: number | null
  cancelledAt?: string | null
}

export interface PartialCancelInput {
  items: PartialCancelItem[]
  /** Vendor yang item-nya dibatalkan. */
  targetVendorId: string
  oldProductSubtotal: number
  oldShippingFee: number
  oldTotalAmount: number
  oldCourierCommissionAmount?: number | null
  oldKalurahanFeeAmount?: number | null
  /** Padukuhan tiap vendor, dipakai menghitung ulang ongkir multi-padukuhan. */
  vendorDusuns?: Map<string, string | null>
  shippingConfig?: DusunShippingConfig | null
  reason: string
  cancelledBy?: string
  nowIso?: string
}

export interface PartialCancelResult {
  /** true bila tidak ada item tersisa sehingga order harus dibatalkan penuh. */
  allCancelled: boolean
  cancelledCount: number
  newProductSubtotal: number
  newShippingFee: number
  newTotalAmount: number
  newCourierCommissionAmount: number
  newKalurahanFeeAmount: number
  /** Nominal yang dikembalikan: barang batal + selisih ongkir (jika ongkir turun). */
  refundAmount: number
  /** Ongkir lama yang tidak terpakai (selisih yang dikembalikan ke pembeli). */
  shippingRefund: number
  remainingDusuns: string[]
  shipping: DusunShippingResult
}

const round2 = (v: number): number => Math.round(v * 100) / 100

/**
 * Nominal yang wajib dikembalikan ke pembeli.
 *
 * Setelah pembatalan sebagian, totalAmount sudah turun ke sisa pesanan yang
 * berlaku — bukan nominal refund. Nominal refund ada di orders.refund_amount
 * (kumulatif). Tanpa pembatalan sama sekali, refund = totalAmount penuh.
 */
export function resolveRefundDue(order: {
  refundAmount?: number | string | null
  totalAmount?: number | string | null
}): number {
  const refunded = Number(order.refundAmount) || 0
  if (refunded > 0) return Math.round(refunded)
  return Math.round(Number(order.totalAmount) || 0)
}

const itemTotal = (it: PartialCancelItem): number =>
  (Number(it.price) || 0) * (Math.max(1, Number(it.quantity) || 1))

/**
 * Pembatalan sebagian: tandai item milik satu vendor, hitung ulang subtotal dan
 * ongkir multi-padukuhan untuk vendor yang tersisa, lalu tentukan refund proporsional.
 *
 * Refund = subtotal barang yang dibatalkan + selisih ongkir (bila ongkir turun).
 * Ongkir tidak pernah dinaikkan setelah dibatalkan — pembeli tidak kena rugi.
 */
export function computePartialCancel(params: PartialCancelInput): PartialCancelResult {
  const nowIso = params.nowIso || new Date().toISOString()
  const targetId = String(params.targetVendorId ?? '')
  const items = params.items || []

  const isMine = (it: PartialCancelItem): boolean =>
    String(it.vendorId ?? '') === targetId && !it.cancelledAt

  const toCancel = items.filter(isMine)
  const nextItems = items.map((it) =>
    isMine(it)
      ? { ...it, cancelledAt: nowIso }
      : it
  )

  const remaining = nextItems.filter((it) => !it.cancelledAt)
  const cancelledSubtotal = round2(
    toCancel.reduce((sum, it) => sum + itemTotal(it), 0)
  )

  if (remaining.length === 0) {
    // Semua item batal: refund = seluruh subtotal + seluruh ongkir (= totalAmount lama)
    const fullShipping = Number(params.oldShippingFee) || 0
    return {
      allCancelled: true,
      cancelledCount: toCancel.length,
      newProductSubtotal: 0,
      newShippingFee: 0,
      newTotalAmount: 0,
      newCourierCommissionAmount: 0,
      newKalurahanFeeAmount: 0,
      refundAmount: round2(cancelledSubtotal + fullShipping),
      shippingRefund: fullShipping,
      remainingDusuns: [],
      shipping: calculateDusunShipping([], params.shippingConfig),
    }
  }

  const dusuns = params.vendorDusuns
    ? remaining.map((it) => params.vendorDusuns!.get(String(it.vendorId ?? '')) ?? null)
    : []

  const shipping = calculateDusunShipping(dusuns, params.shippingConfig)

  const newSubtotal = round2(remaining.reduce((sum, it) => sum + itemTotal(it), 0))
  // Ongkir tidak boleh naik: pakai yang lebih kecil antara hasil hitung ulang dan ongkir lama
  const newShipping = round2(Math.min(shipping.shippingFee, Number(params.oldShippingFee) || 0))
  const shippingRefund = round2(Math.max(0, (Number(params.oldShippingFee) || 0) - newShipping))

  return {
    allCancelled: false,
    cancelledCount: toCancel.length,
    newProductSubtotal: newSubtotal,
    newShippingFee: newShipping,
    newTotalAmount: round2(newSubtotal + newShipping),
    newCourierCommissionAmount: round2(shipping.courierCommissionAmount),
    newKalurahanFeeAmount: round2(shipping.kalurahanFeeAmount),
    refundAmount: round2(cancelledSubtotal + shippingRefund),
    shippingRefund,
    remainingDusuns: shipping.dusuns,
    shipping,
  }
}