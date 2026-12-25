import { normalizePhoneTo62 } from '@/lib/actionToken'
import {
  buildSellerOrderMessage,
  sendWhatsAppNotification,
  WaItemSummary,
} from '@/lib/whatsapp'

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
    if (targetPhone && !notifiedPhones.has(targetPhone)) {
      notifiedPhones.add(targetPhone)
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
