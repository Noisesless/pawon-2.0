'use server'

import { headers } from 'next/headers'
import { buildOrderActionUrl } from '@/lib/actionToken'
import { formatWibDateTime } from '@/lib/formatDisplay'
import { fetchServiceForOrder, createProductOrderTx } from '@/db/orderRepository'
import { getAppSettings } from '@/db/queries'
import { getStoreOperatingStatus } from '@/lib/operatingHours'

async function resolveBaseUrl(): Promise<string> {
  const configured = (process.env.NEXT_PUBLIC_BASE_URL || '').trim()
  if (process.env.NODE_ENV !== 'production') {
    try {
      const h = await headers()
      const host = h.get('x-forwarded-host') || h.get('host') || ''
      const proto = h.get('x-forwarded-proto') || 'http'
      if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
        return `${proto}://${host}`
      }
    } catch {
      // Ignore outside request context
    }
  }
  return configured || 'https://pawon.pondokrejo.id'
}

export async function createServiceOrder(data: {
  customerName: string
  customerPhone: string
  deliveryAddress: string
  serviceId: string
  serviceDate: string
  customerId: string
}) {
  try {
    const settings = await getAppSettings()
    const opStatus = getStoreOperatingStatus(settings)
    if (!opStatus.isOpen) {
      return {
        success: false,
        error: opStatus.reason || 'PAWON sedang tutup sementara.',
      }
    }

    const service = await fetchServiceForOrder(data.serviceId)

    if (!service) {
      return { success: false, error: 'Layanan jasa tidak ditemukan.' }
    }

    const orderNumber = `SVC-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 1000)}`

    const created = await createProductOrderTx({
      orderNumber,
      orderCategory: 'service',
      customerName: data.customerName,
      customerPhone: data.customerPhone,
      deliveryAddress: data.deliveryAddress,
      totalAmount: service.price,
      shippingFee: 0,
      productSubtotal: service.price,
      courierCommissionAmount: 0,
      kalurahanFeeAmount: 0,
      exceededFloatCash: false,
      paymentMethod: 'cod',
      status: 'pending',
      customerId: data.customerId || undefined,
      serviceId: service._id,
      serviceDate: data.serviceDate ? new Date(data.serviceDate) : null,
      items: [],
    })
    const orderId = created.orderId

    try {
      const {
        formatServiceOrderMessage,
        sendWhatsAppNotification,
        sendAdminLogNotification,
        resolveAdminAlertPhone,
      } = await import('@/lib/whatsapp')

      const settings = await getAppSettings()
      const adminPhone = settings?.adminPhone || '+62895325586281'
      const baseUrl = await resolveBaseUrl()

      const waMessage = formatServiceOrderMessage(
        orderNumber,
        data.customerName,
        data.customerPhone,
        data.deliveryAddress,
        service.name,
        data.serviceDate,
        service.price
      )

      // Log bersih untuk Admin (tanpa emoji) — digunting bila toggle log WA admin OFF
      await sendAdminLogNotification(
        adminPhone,
        `${waMessage}\n*LOG PEMESANAN JASA*\nPemesanan jasa ini sudah diteruskan langsung ke penyedia jasa (${service.vendor?.name || 'Mitra Jasa'}).`,
        settings?.isAdminWaLogEnabled === true
      )

      // Kirim tombol Sanggup / Tolak ke Penyedia Jasa (atau alert kritis admin jika nomor jasa kosong)
      if (service.vendor?.phone) {
        const acceptUrl = buildOrderActionUrl(baseUrl, {
          orderNumber,
          role: 'seller',
          status: 'delivering',
          label: 'Sanggup Mengerjakan Jasa',
        })
        const rejectUrl = buildOrderActionUrl(baseUrl, {
          orderNumber,
          role: 'seller',
          status: 'cancelled',
          label: 'Jadwal Bentrok / Tolak Jasa',
        })
        const sellerMsg = `*PAWON PONDOKREJO - PESANAN JASA BARU*
--------------------------------
Halo ${service.vendor.name},
Ada pemesanan layanan jasa untuk Anda:

No. Pesanan : ${orderNumber}
Pemesan     : ${data.customerName}
WhatsApp    : ${data.customerPhone}
Alamat      : ${data.deliveryAddress}
Jadwal      : ${formatWibDateTime(data.serviceDate, { dateStyle: 'full', timeStyle: 'short' })}
Layanan     : ${service.name}
--------------------------------
Pilihan tindakan penyedia jasa:
[1] Sanggup Mengerjakan:
${acceptUrl}

[2] Belum Bisa Menerima (Batalkan):
${rejectUrl}`
        await sendWhatsAppNotification(service.vendor.phone, sellerMsg)
      } else {
        const adminAlertPhone = resolveAdminAlertPhone(settings)
        await Promise.allSettled([
          import('@/lib/webPush').then((m) =>
            m.sendAdminWebPush({
              title: 'Pesanan Jasa Tanpa WA Mitra',
              body: `${orderNumber} (${service.name}) belum memiliki nomor WA penyedia jasa.`,
              url: '/admin',
              tag: `admin-service-nophone-${orderNumber}`,
            })
          ),
          sendWhatsAppNotification(
            adminAlertPhone,
            `${waMessage}\n*PERLU TINDAK LANJUT ADMIN*\nPenyedia jasa (${service.vendor?.name || 'Mitra Jasa'}) belum memiliki nomor WhatsApp. Mohon hubungi penyedia jasa secara manual.`
          ),
        ])
      }

      // Kirim konfirmasi bersih ke Pembeli
      await sendWhatsAppNotification(
        data.customerPhone,
        `*PAWON PONDOKREJO - PEMESANAN JASA DITERIMA*
--------------------------------
Halo ${data.customerName},

Pemesanan jasa *${service.name}* Anda telah tercatat dengan nomor ${orderNumber}.
Penyedia jasa akan segera menghubungi Anda untuk konfirmasi jadwal kedatangan.

Lacak status pesanan di:
${baseUrl}/track/${orderNumber}`
      )
    } catch (err) {
      console.error('Failed to send WA notification for service:', err)
    }

    return { success: true, orderId, orderNumber }
  } catch (error: any) {
    console.error('Create service order failed:', error)
    return { success: false, error: error.message || 'Gagal memproses pesanan jasa.' }
  }
}