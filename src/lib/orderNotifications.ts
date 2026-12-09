import { normalizePhoneTo62 } from '@/lib/actionToken'
import {
  buildSellerOrderMessage,
  sendWhatsAppNotification,
  WaItemSummary,
} from '@/sanity/lib/whatsapp'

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
    { phone: string; vendorName: string; items: WaItemSummary[] }
  >()

  for (const it of rawItems) {
    const cleanPhone = normalizePhoneTo62(it.vendorPhone || '')
    const key = it.vendorId || cleanPhone || it.vendorName || 'umkm'
    if (!byVendor.has(key)) {
      byVendor.set(key, {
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

  for (const group of byVendor.values()) {
    sellerNames.push(group.vendorName)
    const msg = buildSellerOrderMessage({
      baseUrl,
      orderNumber,
      customerName,
      courierName,
      courierConfirmed,
      items: group.items,
    })
    const targetPhone = group.phone || normalizePhoneTo62(adminFallbackPhone)
    if (targetPhone && !notifiedPhones.has(targetPhone)) {
      notifiedPhones.add(targetPhone)
      await sendWhatsAppNotification(targetPhone, msg)
    }
  }

  return Array.from(new Set(sellerNames))
}
