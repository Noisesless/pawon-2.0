import { normalizePhoneTo62 } from '@/lib/actionToken'
import {
  buildCourierNextStepMessage,
  buildCourierOfferMessage,
  buildSellerOrderMessage,
  sendWhatsAppNotification,
  WaItemSummary,
} from '@/lib/whatsapp'
import { sanitizeItemNote } from '@/lib/orderItemNote'

/**
 * Mengelompokkan pesanan berdasarkan toko penjual dan mengirim WA satu kali per lapak.
 */
export async function notifyVendorsGrouped(
  baseUrl: string,
  orderNumber: string,
  customerName: string,
  courierName: string | null,
  rawItems: Array<{
    name: string
    quantity: number
    price?: number
    vendorId?: string
    vendorName?: string
    vendorPhone?: string
    note?: string
  }>,
  adminFallbackPhone: string,
  courierConfirmed = false
): Promise<string[]> {
  const byVendor = new Map<
    string,
    { vendorId?: string; phone: string; vendorName: string; items: WaItemSummary[] }
  >()

  for (const it of rawItems) {
    const cleanPhone = normalizePhoneTo62(it.vendorPhone || '')
    const cleanVendorId = it.vendorId ? String(it.vendorId).replace(/^drafts\./, '') : undefined
    const key = cleanVendorId || cleanPhone || it.vendorName || 'umkm'
    if (!byVendor.has(key)) {
      byVendor.set(key, {
        vendorId: cleanVendorId,
        phone: cleanPhone,
        vendorName: it.vendorName || 'Penjual UMKM',
        items: [],
      })
    }
    byVendor.get(key)!.items.push({
      name: it.name,
      quantity: it.quantity,
      price: it.price,
      vendorName: it.vendorName,
      note: it.note,
    })
  }

  const notifiedPhones = new Set<string>()
  const sellerNames: string[] = []
  const vendorCount = byVendor.size

  for (const group of byVendor.values()) {
    sellerNames.push(group.vendorName)
    const msg = buildSellerOrderMessage({
      baseUrl,
      orderNumber,
      customerName,
      courierName,
      courierConfirmed,
      vendorId: group.vendorId,
      vendorCount,
      items: group.items,
    })
    const targetPhone = group.phone || normalizePhoneTo62(adminFallbackPhone)
    const dedupKey = `${targetPhone}|${group.vendorId || group.vendorName}`
    if (targetPhone && !notifiedPhones.has(dedupKey)) {
      notifiedPhones.add(dedupKey)
      await sendWhatsAppNotification(targetPhone, msg)
    }
  }

  // Kirim Web Push PWA non-blocking ke setiap vendor (0 kuota WA; fail-safe bila VAPID belum disetel)
  const vendorIds = Array.from(byVendor.values())
    .map((g) => g.vendorId)
    .filter((id): id is string => Boolean(id))
  if (vendorIds.length > 0) {
    import('@/lib/webPush')
      .then((m) =>
        m.sendWebPushToVendors({
          vendorIds,
          payload: {
            title: 'Pesanan Baru Masuk',
            body: `${orderNumber} dari ${customerName}. Segera siapkan barang.`,
            url: '/lapak',
            tag: `vendor-order-${orderNumber}`,
          },
        })
      )
      .catch(() => {})
  }

  return Array.from(new Set(sellerNames))
}

/**
 * Mengirim 1 pesan WA ke kurir ketika pembatalan sebagian toko terakhir
 * otomatis menaikkan status pesanan ke `shipped` (karena seluruh toko aktif tersisa sudah siap).
 * Menjaga tautan aksi `Ambil & Mulai Antar` (atau Terima/Tolak bila belum dikonfirmasi).
 */
export async function notifyCourierOrderReadyAfterPartialCancel(params: {
  baseUrl: string
  order: {
    orderNumber: string
    customerName: string
    deliveryAddress: string
    paymentMethod: string
    totalAmount?: number | null
    productSubtotal?: number | null
    destinationLat?: number | null
    destinationLng?: number | null
    courierOfferedAt?: string | null
    courier?: { _id: string; name: string; phone?: string | null } | null
    items?: Array<{
      quantity?: number | null
      price?: number | null
      sellerPrice?: number | null
      note?: string | null
      product?: {
        name?: string | null
        vendor?: {
          name?: string | null
          address?: string | null
          phone?: string | null
          latitude?: number | null
          longitude?: number | null
        } | null
      } | null
    }> | null
  }
  cancelledCount: number
  reason: string
}): Promise<boolean> {
  const { order, baseUrl, cancelledCount, reason } = params
  if (!order.courier?.phone) return false

  const activeItems: WaItemSummary[] = (order.items || []).map((i) => ({
    name: i.product?.name || 'Produk',
    quantity: i.quantity || 1,
    price: Number(i.sellerPrice ?? i.price ?? 0),
    note: sanitizeItemNote(i.note),
    vendorName: i.product?.vendor?.name || undefined,
    vendorAddress: i.product?.vendor?.address || undefined,
    vendorPhone: i.product?.vendor?.phone || undefined,
    vendorLat: i.product?.vendor?.latitude ?? null,
    vendorLng: i.product?.vendor?.longitude ?? null,
  }))
  const sellerSubtotal =
    Number(order.productSubtotal) ||
    activeItems.reduce((sum, it) => sum + (Number(it.price) || 0) * (Number(it.quantity) || 0), 0)
  const destination =
    typeof order.destinationLat === 'number' && typeof order.destinationLng === 'number'
      ? { lat: order.destinationLat, lng: order.destinationLng }
      : null
  const notice = `${cancelledCount} item dibatalkan (${reason}). Seluruh barang aktif tersisa sudah siap diambil sekarang.`

  if (order.courierOfferedAt) {
    const offerMsg = buildCourierOfferMessage({
      baseUrl,
      orderNumber: order.orderNumber,
      courierId: order.courier._id,
      courierName: order.courier.name,
      customerName: order.customerName,
      deliveryAddress: order.deliveryAddress,
      paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
      totalAmount: order.totalAmount || 0,
      sellerSubtotal,
      items: activeItems,
      notice,
      destination,
    })
    await sendWhatsAppNotification(order.courier.phone, offerMsg)
    return true
  }

  const nextMsg = buildCourierNextStepMessage({
    baseUrl,
    orderNumber: order.orderNumber,
    courierId: order.courier._id,
    courierName: order.courier.name,
    stage: 'shipped',
    customerName: order.customerName,
    deliveryAddress: order.deliveryAddress,
    paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
    totalAmount: order.totalAmount || 0,
    sellerSubtotal,
    items: activeItems,
    destination,
  })
  await sendWhatsAppNotification(order.courier.phone, `Catatan: ${notice}\n\n${nextMsg}`)
  return true
}
