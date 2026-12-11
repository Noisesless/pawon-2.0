import { calculateDusunShipping, DusunShippingConfig, ShippingMode } from '@/lib/shippingCalculator'

export interface PartialCancelItem {
  _key: string
  quantity?: number
  price?: number
  vendorId?: string | null
  vendorDusun?: string | null
  cancelledAt?: string | null
  cancelledBy?: string | null
  cancelReason?: string | null
  [key: string]: unknown
}

export interface PartialCancelResult {
  allCancelled: boolean
  cancelledCount: number
  nextItems: PartialCancelItem[]
  newProductSubtotal: number
  newShippingFee: number
  newTotalAmount: number
  newCourierCommissionAmount: number
  newKalurahanFeeAmount: number
}

export function computePartialCancel(params: {
  items: PartialCancelItem[]
  targetVendorId: string
  buyerDusun?: string | null
  oldShippingFee: number
  shippingMode: ShippingMode
  config?: DusunShippingConfig | null
  cancelledBy: string
  reason: string
  nowIso?: string
}): PartialCancelResult {
  const nowIso = params.nowIso || new Date().toISOString()
  let cancelledCount = 0

  const nextItems = (params.items || []).map((it) => {
    if (!it.cancelledAt && it.vendorId === params.targetVendorId) {
      cancelledCount++
      return {
        ...it,
        cancelledAt: nowIso,
        cancelledBy: params.cancelledBy,
        cancelReason: params.reason,
      }
    }
    return it
  })

  const remaining = nextItems.filter((it) => !it.cancelledAt)
  if (remaining.length === 0) {
    return {
      allCancelled: true,
      cancelledCount,
      nextItems,
      newProductSubtotal: 0,
      newShippingFee: 0,
      newTotalAmount: 0,
      newCourierCommissionAmount: 0,
      newKalurahanFeeAmount: 0,
    }
  }

  const newProductSubtotal = remaining.reduce(
    (sum, it) => sum + Number(it.price || 0) * Number(it.quantity || 1),
    0
  )

  const oldFee = Math.max(0, Number(params.oldShippingFee || 0))
  const kalurahanBase = Math.max(0, Number(params.config?.kalurahanFeeAmount ?? 2000))

  let newShippingFee = oldFee
  if (params.shippingMode === 'dusun') {
    const recomputed = calculateDusunShipping({
      vendorDusuns: remaining.map((it) => it.vendorDusun),
      buyerDusun: params.buyerDusun,
      config: params.config,
    })
    newShippingFee = Math.min(oldFee, recomputed.shippingFee)
  }

  const newKalurahanFeeAmount = Math.min(kalurahanBase, newShippingFee)
  const newCourierCommissionAmount = Math.max(0, newShippingFee - newKalurahanFeeAmount)
  const newTotalAmount = newProductSubtotal + newShippingFee

  return {
    allCancelled: false,
    cancelledCount,
    nextItems,
    newProductSubtotal,
    newShippingFee,
    newTotalAmount,
    newCourierCommissionAmount,
    newKalurahanFeeAmount,
  }
}
