'use server'

import {
  getPhoneLookupVariants,
  createPortalSessionToken,
  verifyPortalSessionToken,
  createOrderActionToken,
} from '@/lib/actionToken'
import { evaluateProductOrderTransition } from '@/lib/orderStatus'
import { updateOrderStatus, resolveRuntimeBaseUrl } from './order'
import { getWibParts, wibDateHourToIso } from '@/lib/courierFinanceEngine'
import {
  cancelVendorItemsTx,
  markVendorItemsReadyTx,
  fetchLifecycleOrder,
  verifyVendorOwnsOrder,
  getOrderVendorReadiness,
} from '@/db/orderRepository'
import { getAppSettings } from '@/db/queries'
import {
  sendWhatsAppNotification,
  sendAdminLogNotification,
  buildBuyerStatusMessage,
  buildAdminRefundAlertMessage,
} from '@/lib/whatsapp'
import { notifyCourierOrderReadyAfterPartialCancel } from '@/lib/orderNotifications'

function cleanId(id: string): string {
  return id.replace(/^drafts\./, '')
}

/**
 * Mencari vendor berdasarkan nomor WhatsApp (08 / 628 / +628) dan PIN untuk login portal.
 */
export async function getVendorByPhone(phone: string, pin: string) {
  try {
    const repo = await import('@/db/portalRepository')
    const variants = getPhoneLookupVariants(phone)
    const vendor = await repo.fetchVendorByPhone(variants)

    if (!vendor) {
      return { success: false, error: 'Nomor WhatsApp tidak terdaftar sebagai penjual.' }
    }

    if (vendor.pin !== pin.trim()) {
      const { logActivity } = await import('@/lib/activityLogger')
      await logActivity({
        actorRole: 'vendor',
        actorId: vendor._id,
        actorName: vendor.name,
        action: 'vendor.login_failed',
        entityType: 'vendor',
        entityId: vendor._id,
        summary: `Login penjual gagal (PIN salah): ${vendor.name}`,
        status: 'failed',
      })
      return { success: false, error: 'PIN yang Anda masukkan salah.' }
    }

    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'vendor',
      actorId: vendor._id,
      actorName: vendor.name,
      action: 'vendor.login',
      entityType: 'vendor',
      entityId: vendor._id,
      summary: `Login portal penjual: ${vendor.name}`,
      status: 'success',
    })

    const { pin: _pin, ...safeVendor } = vendor
    return {
      success: true,
      data: safeVendor,
      sessionToken: createPortalSessionToken('vendor', vendor._id),
    }
  } catch (error) {
    console.error('Fetch vendor failed:', error)
    return { success: false, error: 'Terjadi kesalahan sistem.' }
  }
}

/**
 * Memulihkan sesi portal penjual dari token HMAC tanpa login ulang
 */
export async function resumeVendorSession(vendorId: string, sessionToken: string) {
  try {
    const cleanVendorId = cleanId(vendorId)
    if (!verifyPortalSessionToken(sessionToken, 'vendor', cleanVendorId)) {
      return { success: false }
    }
    const repo = await import('@/db/portalRepository')
    const vendor = await repo.fetchVendorPortal(cleanVendorId)
    if (!vendor) return { success: false }
    return { success: true, data: vendor }
  } catch {
    return { success: false }
  }
}

/**
 * Update profil operasional vendor (Buka/Tutup & Deskripsi)
 */
export async function updateVendorProfile(
  vendorId: string,
  data: {
    isOpen: boolean
    closingMessage?: string
    description?: string
    dusun?: string | null
    latitude?: number | null
    longitude?: number | null
  },
  sessionToken?: string
) {
  const vendorIdClean = cleanId(vendorId)
  if (!sessionToken || !verifyPortalSessionToken(sessionToken, 'vendor', vendorIdClean)) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const updates: {
      isOpen: boolean
      closingMessage?: string
      description?: string
      dusun?: string | null
      latitude?: number | null
      longitude?: number | null
    } = {
      isOpen: data.isOpen,
      closingMessage: data.closingMessage || '',
      description: data.description || '',
      dusun: data.dusun ?? null,
    }
    if (
      typeof data.latitude === 'number' &&
      Number.isFinite(data.latitude) &&
      typeof data.longitude === 'number' &&
      Number.isFinite(data.longitude)
    ) {
      updates.latitude = Number(data.latitude.toFixed(6))
      updates.longitude = Number(data.longitude.toFixed(6))
    }
    const repo = await import('@/db/portalRepository')
    await repo.updateVendorPortalProfile(cleanId(vendorId), updates)

    return { success: true }
  } catch (error) {
    console.error('Update vendor failed:', error)
    return { success: false, error: 'Gagal memperbarui profil toko.' }
  }
}

function filterOrdersForVendor(rawOrders: any[], cleanVendorId: string) {
  return (rawOrders || [])
    .filter((ord) => !(ord.paymentMethod === 'qris' && ord.paymentStatus !== 'paid'))
    .map((ord) => {
      const safeOrd = ord.status === 'cancelled' ? { ...ord, courier: null } : ord
      if (safeOrd.orderCategory === 'service') {
        if (safeOrd.serviceItem?.vendorId?.replace(/^drafts\./, '') === cleanVendorId) {
          return safeOrd
        }
        return null
      }

      const vendorItems = (safeOrd.items || []).filter((i: any) => {
        const ownerVendorId = String(i?.vendorId || i?.product?.vendorId || '').replace(
          /^drafts\./,
          ''
        )
        return ownerVendorId === cleanVendorId
      })
      if (vendorItems.length === 0) return null
      return { ...safeOrd, items: vendorItems }
    })
    .filter(Boolean)
}

/**
 * Mengambil daftar pesanan aktif yang memiliki produk/jasa milik vendor ini.
 */
export async function getVendorOrders(vendorId: string, sessionToken?: string) {
  const vendorIdClean = cleanId(vendorId)
  if (!sessionToken || !verifyPortalSessionToken(sessionToken, 'vendor', vendorIdClean)) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const repo = await import('@/db/portalRepository')
    const rawOrders = await repo.fetchVendorPortalOrders(vendorIdClean)

    return { success: true, data: filterOrdersForVendor(rawOrders, vendorIdClean) }
  } catch (error) {
    console.error('Fetch vendor orders failed:', error)
    return { success: false, error: 'Gagal memuat pesanan masuk toko.' }
  }
}

/**
 * Mengambil ringkasan transaksi harian (selesai & batal hari ini WIB) milik lapak penjual.
 */
export async function getVendorDailyHistory(
  vendorId: string,
  nowMs = Date.now(),
  sessionToken?: string
) {
  const vendorIdClean = cleanId(vendorId)
  if (!sessionToken || !verifyPortalSessionToken(sessionToken, 'vendor', vendorIdClean)) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const wibDateKey = getWibParts(nowMs).dateKey
    const startOfDayIso = wibDateHourToIso(wibDateKey, 0)

    const repo = await import('@/db/portalRepository')
    const rawOrders = await repo.fetchVendorTodayOrders(vendorIdClean, startOfDayIso)

    const matched = filterOrdersForVendor(rawOrders, vendorIdClean).map((ord: any) => {
      const vendorSubtotal =
        ord.orderCategory === 'service'
          ? Number(ord.serviceItem?.price ?? ord.totalPrice ?? ord.totalAmount ?? 0)
          : (ord.items || [])
              .filter((it: any) => !it.cancelledAt)
              .reduce(
                (sum: number, it: any) =>
                  sum + (Number(it.price) || 0) * (Number(it.quantity) || 1),
                0
              )
      return {
        ...ord,
        vendorSubtotal,
        timestamp: ord.completedAt || ord._updatedAt || ord._createdAt,
      }
    })

    const completedOrders = matched.filter((o: any) => o.status === 'completed')
    const totalRevenue = completedOrders.reduce(
      (sum: number, o: any) => sum + (Number(o.vendorSubtotal) || 0),
      0
    )

    return {
      success: true,
      dateKey: wibDateKey,
      data: matched,
      summary: {
        completedCount: completedOrders.length,
        cancelledCount: matched.length - completedOrders.length,
        totalRevenue,
      },
    }
  } catch (error) {
    console.error('Fetch vendor daily history failed:', error)
    return { success: false, error: 'Gagal memuat riwayat transaksi hari ini.' }
  }
}

/**
 * Aksi Penjual dari Portal Lapak (Siap Diambil Kurir / Mulai Kerjakan Jasa / Batalkan).
 */
export async function vendorOrderTransition(
  orderNumber: string,
  nextStatus: 'shipped' | 'delivering' | 'cancelled',
  note: string,
  vendorId?: string,
  sessionToken?: string
) {
  const vendorIdClean = cleanId(vendorId || '')
  if (
    !vendorIdClean ||
    !sessionToken ||
    !verifyPortalSessionToken(sessionToken, 'vendor', vendorIdClean)
  ) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  const owns = await verifyVendorOwnsOrder(orderNumber, vendorIdClean)
  if (!owns) {
    return { success: false, error: 'Anda tidak memiliki akses pada pesanan ini.' }
  }
  const currentOrd = await fetchLifecycleOrder(orderNumber)
  if (!currentOrd) {
    return { success: false, error: 'Pesanan tidak ditemukan.' }
  }
  const transition = evaluateProductOrderTransition({
    currentStatus: currentOrd.status,
    nextStatus,
    role: 'seller',
    courierOfferedAt: currentOrd.courierOfferedAt,
    orderCategory: currentOrd.orderCategory,
  })
  if (!transition.allowed) {
    return {
      success: false,
      error: transition.reason || 'Transisi status tidak diizinkan untuk penjual.',
    }
  }
  const sellerToken = createOrderActionToken(
    orderNumber,
    'seller',
    nextStatus,
    undefined,
    vendorIdClean
  )
  return await updateOrderStatus(orderNumber, nextStatus, note, undefined, undefined, {
    role: 'seller',
    token: sellerToken,
    vendorId: vendorIdClean,
  })
}

/**
 * Pembatalan sebagian oleh penjual: membatalkan item milik tokonya saja pada order
 * multi-toko, menghitung ulang ongkir multi-padukuhan, dan mencatat refund proporsional.
 *
 * Hemat kuota WA: hanya pembeli & kurir yang sedang ditugasi yang menerima pesan kritis.
 * Log ke admin memakai gate `is_admin_wa_log_enabled` (default OFF) karena informasinya
 * sudah tersedia di panel admin.
 */
export async function cancelVendorItems(
  orderNumber: string,
  vendorId: string,
  reason: string,
  sessionToken?: string
) {
  const vendorIdClean = cleanId(vendorId)
  if (!sessionToken || !verifyPortalSessionToken(sessionToken, 'vendor', vendorIdClean)) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const result = await cancelVendorItemsTx(
      orderNumber,
      vendorIdClean,
      reason,
      'penjual'
    )
    if (!result.ok) {
      return { success: false, error: result.error || 'Gagal membatalkan item.' }
    }

    const rupiah = (v: number) => `Rp${Math.round(v || 0).toLocaleString('id-ID')}`
    try {
      const settings = await getAppSettings()
      const baseUrl = await resolveRuntimeBaseUrl()

      // Pembeli: kritis — pesanan & nilai refund berubah
      // Pakai refund kumulatif: kalau toko lain sudah membatalkan lebih dulu,
      // pembeli harus tahu total yang sudah ia berhak, bukan hanya putaran ini.
      const totalRefund = result.totalRefundAmount ?? result.refundAmount!
      const buyerBody = result.allCancelled
        ? `Mohon maaf, penjual membatalkan pesanan Anda.\nAlasan: ${result.reason}${
            result.wasPaidQris
              ? `\n\nDana QRIS sebesar ${rupiah(totalRefund)} masuk antrean refund Admin PAWON Pondokrejo.`
              : '\n\nAnda dapat memilih produk serupa di etalase PAWON.'
          }`
        : `Penjual membatalkan ${result.cancelledCount} item pada pesanan Anda (toko lain tetap diproses).\nAlasan: ${result.reason}\n\nRefund putaran ini ${rupiah(result.refundAmount!)}, total refund Anda ${rupiah(totalRefund)}${
            result.shippingRefund! > 0
              ? ` (termasuk selisih ongkir ${rupiah(result.shippingRefund!)})`
              : ''
          }.\nTotal pesanan baru: ${rupiah(result.newTotalAmount!)}${
            result.promotedToShipped
              ? '\n\nBarang tersisa dari toko lain sudah siap diambil kurir.'
              : ''
          }`

      await sendWhatsAppNotification(
        result.customerPhone!,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber: result.orderNumber!,
          customerName: result.customerName || 'Pelanggan',
          headline: result.allCancelled
            ? 'Pesanan Dibatalkan Penjual'
            : 'Sebagian Pesanan Dibatalkan Penjual',
          body: buyerBody,
        })
      )

      // Kurir yang sudah ditugasi: kritis — tugasnya berkurang / batal / siap jemput
      if (result.courierPhone) {
        if (result.allCancelled) {
          await sendWhatsAppNotification(
            result.courierPhone,
            `*PAWON PONDOKREJO - PESANAN DIBATALKAN*\n--------------------------------\nNo. Pesanan : ${result.orderNumber}\n\nPesanan atas nama ${result.customerName || 'Pelanggan'} dibatalkan penjual dan pengantaran tidak perlu dilanjutkan.`
          )
        } else if (result.promotedToShipped) {
          const freshOrder = await fetchLifecycleOrder(result.orderNumber!)
          if (freshOrder) {
            await notifyCourierOrderReadyAfterPartialCancel({
              baseUrl,
              order: freshOrder,
              cancelledCount: result.cancelledCount ?? 0,
              reason: result.reason || 'Dibatalkan oleh penjual.',
            })
          }
        } else {
          await sendWhatsAppNotification(
            result.courierPhone,
            `*PAWON PONDOKREJO - Penjual Membatalkan Sebagian Pesanan*\n` +
              `Pesanan ${result.orderNumber} berkurang ${result.cancelledCount} item atas permintaan penjual.\n` +
              `Silakan sesuaikan jumlah barang saat jemput.`
          )
        }
      }

      // Alert kritis refund QRIS paid -> kirim ke Admin 2 (atau Admin Pusat), tanpa dobel log info
      if (result.wasPaidQris) {
        const qrisRefundPhone = (settings.adminPhone2 || settings.adminPhone || '').trim()
        await Promise.allSettled([
          import('@/lib/webPush').then((m) =>
            m.sendAdminWebPush({
              title: 'Perlu Refund QRIS',
              body: `${result.orderNumber} - Rp${Math.round(totalRefund).toLocaleString('id-ID')} (${result.customerName || 'Pelanggan'})`,
              url: '/admin',
              tag: `admin-refund-${result.orderNumber}`,
            })
          ),
          qrisRefundPhone
            ? sendWhatsAppNotification(
                qrisRefundPhone,
                buildAdminRefundAlertMessage({
                  baseUrl,
                  orderNumber: result.orderNumber!,
                  customerName: result.customerName || 'Pelanggan',
                  totalAmount: totalRefund,
                  reason: result.reason || 'Dibatalkan oleh penjual.',
                })
              )
            : Promise.resolve(),
        ])
      } else if (settings.adminPhone) {
        // Log admin: lewat gate agar hemat kuota (default OFF)
        await sendAdminLogNotification(
          settings.adminPhone,
          `Info pembatalan sebagian:\n` +
            `Pesanan: ${result.orderNumber}\n` +
            `Item dibatalkan: ${result.cancelledCount}\n` +
            `Refund: ${rupiah(totalRefund)}\n` +
            `Total baru: ${rupiah(result.newTotalAmount!)}`,
          settings.isAdminWaLogEnabled === true
        )
      }

      const { logActivity } = await import('@/lib/activityLogger')
      await logActivity({
        actorRole: 'vendor',
        actorId: vendorIdClean,
        actorName: `Vendor #${vendorIdClean}`,
        action: result.allCancelled ? 'order.cancel' : 'order.vendor_cancel',
        entityType: 'order',
        entityId: result.orderNumber!,
        summary: result.allCancelled
          ? `Penjual #${vendorIdClean} membatalkan seluruh pesanan ${result.orderNumber}`
          : `Penjual #${vendorIdClean} membatalkan ${result.cancelledCount} item pada ${result.orderNumber}`,
        metadata: {
          vendorId: vendorIdClean,
          reason: result.reason,
          allCancelled: result.allCancelled,
          refundAmount: result.refundAmount,
          totalRefundAmount: totalRefund,
        },
      })
    } catch (notifyError) {
      // Notifikasi gagal tidak membatalkan pembatalan yang sudah tersimpan
      console.error('Notify partial cancel failed:', notifyError)
    }

    return {
      success: true,
      data: {
        allCancelled: result.allCancelled,
        cancelledCount: result.cancelledCount,
        refundAmount: result.refundAmount,
        shippingRefund: result.shippingRefund,
        newTotalAmount: result.newTotalAmount,
        status: result.status,
      },
    }
  } catch (error) {
    console.error('Cancel vendor items failed:', error)
    return { success: false, error: 'Gagal membatalkan item pesanan.' }
  }
}

/**
 * Menandai barang milik satu toko siap diambil kurir.
 *
 * Hanya menyentuh item toko ini: toko lain pada order multi-vendor tidak ikut
 * terkunci, dan pembatalan tetap terbuka sampai kurir benar-benar mengambil barang.
 */
export async function markMyItemsReady(
  orderNumber: string,
  vendorId: string,
  sessionToken?: string
) {
  const vendorIdClean = cleanId(vendorId)
  if (!sessionToken || !verifyPortalSessionToken(sessionToken, 'vendor', vendorIdClean)) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const result = await markVendorItemsReadyTx(orderNumber, vendorIdClean)
    if (!result.ok) {
      return { success: false, error: result.error || 'Gagal menandai kesiapan barang.' }
    }
    if ((result.markedCount ?? 0) === 0 && !result.alreadyReady) {
      return { success: false, error: 'Tidak ada item milik toko ini yang bisa ditandai.' }
    }
    if ((result.markedCount ?? 0) > 0) {
      const { logActivity } = await import('@/lib/activityLogger')
      await logActivity({
        actorRole: 'vendor',
        actorId: vendorIdClean,
        actorName: `Vendor #${vendorIdClean}`,
        action: 'order.vendor_ready',
        entityType: 'order',
        entityId: orderNumber,
        summary: `Penjual #${vendorIdClean} menandai barang siap pada ${orderNumber}`,
        metadata: { vendorId: vendorIdClean, markedCount: result.markedCount },
      })
    }
    const readiness = await getOrderVendorReadiness(orderNumber)
    if (
      readiness &&
      readiness.allReady &&
      ['processing', 'accepted'].includes(readiness.status)
    ) {
      const sellerToken = createOrderActionToken(
        orderNumber,
        'seller',
        'shipped',
        undefined,
        vendorIdClean
      )
      await updateOrderStatus(
        orderNumber,
        'shipped',
        'Seluruh toko sudah selesai menyiapkan pesanan',
        undefined,
        undefined,
        { role: 'seller', token: sellerToken, vendorId: vendorIdClean }
      ).catch(() => {})
    }
    return { success: true, data: { markedCount: result.markedCount } }
  } catch (error) {
    console.error('Mark vendor items ready failed:', error)
    return { success: false, error: 'Gagal menandai kesiapan barang.' }
  }
}

/**
 * Daftar kategori untuk form kelola katalog lapak (produk & jasa).
 */
export async function getLapakCategories() {
  try {
    const { getCategories } = await import('@/db/queries')
    const categories = await getCategories()
    return { success: true, data: categories }
  } catch (error) {
    console.error('Fetch categories failed:', error)
    return { success: false, error: 'Gagal memuat kategori.' }
  }
}