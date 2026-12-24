'use server'

import {
  fetchOrderForReview,
  insertReview,
  recalcTargetRating,
  markOrderReviewed,
} from '@/db/orderRepository'

export async function submitOrderReviews(input: {
  orderNumber: string
  vendorReviews: Array<{ vendorId: string; rating: number; comment?: string }>
  courierRating?: number | null
  courierComment?: string
}) {
  try {
    const order = await fetchOrderForReview(input.orderNumber)

    if (!order) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }
    if (order.status !== 'completed') {
      return { success: false, error: 'Ulasan hanya dapat dikirim setelah pesanan selesai.' }
    }
    if (order.hasSubmittedReview) {
      return { success: false, error: 'Pesanan ini sudah pernah Anda beri ulasan.' }
    }

    const reviewerName = order.customerName || 'Warga'
    const reviewerPhone = order.customerPhone || ''

    const validVendorReviews = (input.vendorReviews || [])
      .map((vr) => ({
        vendorId: Number(vr.vendorId),
        rating: Math.min(5, Math.max(1, Math.round(Number(vr.rating) || 0))),
        comment: (vr.comment || '').trim().slice(0, 400),
      }))
      .filter((vr) => Number.isFinite(vr.vendorId) && vr.rating >= 1)

    const validCourierRating =
      order.orderCategory !== 'service' &&
      order.courierId &&
      input.courierRating &&
      Number(input.courierRating) >= 1
        ? Math.min(5, Math.max(1, Math.round(Number(input.courierRating))))
        : null

    if (validVendorReviews.length === 0 && !validCourierRating) {
      return { success: false, error: 'Silakan pilih minimal 1 penilaian bintang.' }
    }

    // Klaim atomik CAS sebelum insert agar klik ganda paralel tidak menggandakan ulasan
    const claimed = await markOrderReviewed(order.id)
    if (!claimed) {
      return { success: false, error: 'Pesanan ini sudah pernah Anda beri ulasan.' }
    }

    const touchedVendors = new Set<number>()
    for (const vr of validVendorReviews) {
      await insertReview({
        orderId: order.id,
        orderNumber: order.orderNumber,
        targetType: 'vendor',
        vendorId: vr.vendorId,
        reviewerName,
        reviewerPhone,
        rating: vr.rating,
        comment: vr.comment,
      })
      touchedVendors.add(vr.vendorId)
    }

    let touchedCourier: number | null = null
    if (validCourierRating && order.courierId) {
      await insertReview({
        orderId: order.id,
        orderNumber: order.orderNumber,
        targetType: 'courier',
        courierId: order.courierId,
        reviewerName,
        reviewerPhone,
        rating: validCourierRating,
        comment: (input.courierComment || '').trim().slice(0, 400),
      })
      touchedCourier = order.courierId
    }

    await Promise.all([
      ...Array.from(touchedVendors).map((vId) => recalcTargetRating('vendor', vId)),
      ...(touchedCourier ? [recalcTargetRating('courier', touchedCourier)] : []),
    ])

    return { success: true }
  } catch (error) {
    console.error('submitOrderReviews error:', error)
    return { success: false, error: 'Gagal menyimpan ulasan Anda.' }
  }
}

export async function getVendorPublicReviews(vendorId: string) {
  try {
    const { getVendorPublicReviews: fetchPublicReviews } = await import('@/db/queries')
    const reviews = await fetchPublicReviews(vendorId)
    return { success: true, data: reviews }
  } catch {
    return { success: false, data: [] }
  }
}

// Dijaga agar admin.ts (Fase 4) tetap dapat memanggil helper yang sama.
export { recalcTargetRating as recalculateTargetRating }