'use server'

import { createClient } from 'next-sanity'

const writeClient = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
  apiVersion: '2026-02-01',
  useCdn: false,
  token: process.env.SANITY_API_WRITE_TOKEN,
})

function canonicalId(id: string): string {
  return String(id || '').replace(/^drafts\./, '')
}

async function recalculateTargetRating(targetType: 'vendor' | 'courier', targetId: string) {
  const cleanTargetId = canonicalId(targetId)
  if (!cleanTargetId) return

  const field = targetType === 'vendor' ? 'vendor._ref' : 'courier._ref'
  const ratings =
    (await writeClient.fetch<Array<{ rating?: number }>>(
      `*[_type == "review" && !(_id in path("drafts.**")) && targetType == $targetType && ${field} in [$clean, $draft]]{ rating }`,
      { targetType, clean: cleanTargetId, draft: `drafts.${cleanTargetId}` },
      { cache: 'no-store' }
    )) || []

  const valid = ratings
    .map((r) => Number(r.rating))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 5)

  const ratingCount = valid.length
  const ratingAvg =
    ratingCount > 0
      ? Math.round((valid.reduce((acc, n) => acc + n, 0) / ratingCount) * 10) / 10
      : 0

  await writeClient
    .patch(cleanTargetId)
    .set({ ratingAvg, ratingCount })
    .commit()
    .catch(() => {})
}

export async function submitOrderReviews(input: {
  orderNumber: string
  vendorReviews: Array<{ vendorId: string; rating: number; comment?: string }>
  courierRating?: number | null
  courierComment?: string
}) {
  try {
    const order = await writeClient.fetch<any>(
      `*[_type == "order" && !(_id in path("drafts.**")) && orderNumber == $orderNumber][0]{
        _id,
        orderNumber,
        status,
        orderCategory,
        customerName,
        customerPhone,
        hasSubmittedReview,
        "courierId": courier._ref
      }`,
      { orderNumber: input.orderNumber },
      { cache: 'no-store' }
    )

    if (!order) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }
    if (order.status !== 'completed') {
      return { success: false, error: 'Ulasan hanya dapat dikirim setelah pesanan selesai.' }
    }
    if (order.hasSubmittedReview) {
      return { success: false, error: 'Pesanan ini sudah pernah Anda beri ulasan.' }
    }

    const cleanOrderId = canonicalId(order._id)
    const reviewerName = order.customerName || 'Warga'
    const reviewerPhone = order.customerPhone || ''

    const touchedVendors = new Set<string>()
    for (const vr of input.vendorReviews || []) {
      const cleanVendorId = canonicalId(vr.vendorId)
      const rating = Math.min(5, Math.max(1, Math.round(Number(vr.rating) || 0)))
      if (!cleanVendorId || rating < 1) continue

      await writeClient.create({
        _type: 'review',
        order: { _type: 'reference', _ref: cleanOrderId },
        orderNumber: order.orderNumber,
        targetType: 'vendor',
        vendor: { _type: 'reference', _ref: cleanVendorId },
        reviewerName,
        reviewerPhone,
        rating,
        comment: (vr.comment || '').trim().slice(0, 400),
      })
      touchedVendors.add(cleanVendorId)
    }

    let touchedCourier: string | null = null
    if (
      order.orderCategory !== 'service' &&
      order.courierId &&
      input.courierRating &&
      Number(input.courierRating) >= 1
    ) {
      const cleanCourierId = canonicalId(order.courierId)
      const cRating = Math.min(5, Math.max(1, Math.round(Number(input.courierRating))))
      await writeClient.create({
        _type: 'review',
        order: { _type: 'reference', _ref: cleanOrderId },
        orderNumber: order.orderNumber,
        targetType: 'courier',
        courier: { _type: 'reference', _ref: cleanCourierId },
        reviewerName,
        reviewerPhone,
        rating: cRating,
        comment: (input.courierComment || '').trim().slice(0, 400),
      })
      touchedCourier = cleanCourierId
    }

    if (touchedVendors.size === 0 && !touchedCourier) {
      return { success: false, error: 'Silakan pilih minimal 1 penilaian bintang.' }
    }

    await writeClient.patch(cleanOrderId).set({ hasSubmittedReview: true }).commit()

    await Promise.all([
      ...Array.from(touchedVendors).map((vId) => recalculateTargetRating('vendor', vId)),
      ...(touchedCourier ? [recalculateTargetRating('courier', touchedCourier)] : []),
    ])

    return { success: true }
  } catch (error) {
    console.error('submitOrderReviews error:', error)
    return { success: false, error: 'Gagal menyimpan ulasan Anda.' }
  }
}

export async function getVendorPublicReviews(vendorId: string) {
  try {
    const cleanVendorId = canonicalId(vendorId)
    const reviews =
      (await writeClient.fetch<any[]>(
        `*[_type == "review" && !(_id in path("drafts.**")) && targetType == "vendor" && vendor._ref in [$clean, $draft]] | order(_createdAt desc)[0...30] {
          _id,
          reviewerName,
          rating,
          comment,
          _createdAt
        }`,
        { clean: cleanVendorId, draft: `drafts.${cleanVendorId}` },
        { cache: 'no-store' }
      )) || []

    return { success: true, data: reviews }
  } catch {
    return { success: false, data: [] }
  }
}

export { recalculateTargetRating }
