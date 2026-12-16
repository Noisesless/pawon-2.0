export const PRODUCT_ORDER_SEQUENCE = [
  'pending',
  'processing',
  'accepted',
  'shipped',
  'delivering',
  'delivered',
  'completed',
] as const

export function getProductOrderRank(status?: string | null): number {
  if (!status) return -1
  return PRODUCT_ORDER_SEQUENCE.indexOf(
    status as (typeof PRODUCT_ORDER_SEQUENCE)[number]
  )
}

export function canBuyerCompleteOrder(params: {
  status?: string | null
  orderCategory?: string | null
}): boolean {
  const status = String(params.status || '')
  if (params.orderCategory === 'service') {
    return ['accepted', 'processing', 'shipped', 'delivering', 'delivered'].includes(status)
  }
  return ['delivering', 'delivered'].includes(status)
}

/**
 * Validates forward transitions for product orders so stale WA action links
 * (e.g., seller clicking ready after courier is already delivering) cannot regress status.
 */
export function evaluateProductOrderTransition(params: {
  currentStatus?: string | null
  nextStatus: string
  role?: 'admin' | 'seller' | 'courier' | 'buyer'
  courierOfferedAt?: string | null
  orderCategory?: string | null
}): { allowed: boolean; effectiveStatus: string; reason?: string } {
  const { currentStatus, nextStatus, role, courierOfferedAt, orderCategory } = params

  if (!currentStatus) {
    return { allowed: true, effectiveStatus: nextStatus }
  }
  if (currentStatus === 'completed') {
    return {
      allowed: false,
      effectiveStatus: currentStatus,
      reason: 'Pesanan sudah selesai dan tidak dapat diubah lagi.',
    }
  }
  if (currentStatus === 'cancelled') {
    return {
      allowed: false,
      effectiveStatus: currentStatus,
      reason: 'Pesanan sudah dibatalkan dan tidak dapat dilanjutkan lewat tautan ini.',
    }
  }

  // Courier accepting an offer after seller already marked the order ready ('shipped')
  // must confirm the courier without pulling the order backward to 'accepted'.
  if (
    role === 'courier' &&
    nextStatus === 'accepted' &&
    currentStatus === 'shipped' &&
    Boolean(courierOfferedAt)
  ) {
    return { allowed: true, effectiveStatus: 'shipped' }
  }

  if (nextStatus === 'cancelled' || nextStatus === 'problem') {
    if (
      nextStatus === 'cancelled' &&
      role === 'seller' &&
      ['delivering', 'delivered'].includes(currentStatus)
    ) {
      return {
        allowed: false,
        effectiveStatus: currentStatus,
        reason:
          'Pesanan sudah dibawa kurir dan tidak dapat dibatalkan dari tautan penjual.',
      }
    }
    return { allowed: true, effectiveStatus: nextStatus }
  }

  if (
    role === 'buyer' &&
    nextStatus === 'completed' &&
    orderCategory !== 'service' &&
    !['delivering', 'delivered'].includes(currentStatus)
  ) {
    return {
      allowed: false,
      effectiveStatus: currentStatus,
      reason:
        'Pesanan belum dalam pengantaran kurir, sehingga belum dapat dikonfirmasi selesai.',
    }
  }

  const currentRank = getProductOrderRank(currentStatus)
  const nextRank = getProductOrderRank(nextStatus)
  if (currentRank === -1 || nextRank === -1) {
    return { allowed: true, effectiveStatus: nextStatus }
  }

  if (nextRank < currentRank) {
    return {
      allowed: false,
      effectiveStatus: currentStatus,
      reason: `Pesanan sudah berada di tahap lebih lanjut (${currentStatus}). Tautan tahap sebelumnya tidak dapat mengubah status.`,
    }
  }

  return { allowed: true, effectiveStatus: nextStatus }
}
