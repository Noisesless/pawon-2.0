'use server'

import {
  getPhoneLookupVariants,
  createPortalSessionToken,
  verifyPortalSessionToken,
} from '@/lib/actionToken'
import { updateOrderStatus } from './order'
import { getWibParts, wibDateHourToIso } from '@/lib/courierFinanceEngine'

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
      return { success: false, error: 'PIN yang Anda masukkan salah.' }
    }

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
  }
) {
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

      const vendorItems = (safeOrd.items || []).filter(
        (i: any) => i?.product?.vendorId?.replace(/^drafts\./, '') === cleanVendorId
      )
      if (vendorItems.length === 0) return null
      return { ...safeOrd, items: vendorItems }
    })
    .filter(Boolean)
}

/**
 * Mengambil daftar pesanan aktif yang memiliki produk/jasa milik vendor ini.
 */
export async function getVendorOrders(vendorId: string) {
  try {
    const repo = await import('@/db/portalRepository')
    const rawOrders = await repo.fetchVendorPortalOrders(vendorId)

    return { success: true, data: filterOrdersForVendor(rawOrders, cleanId(vendorId)) }
  } catch (error) {
    console.error('Fetch vendor orders failed:', error)
    return { success: false, error: 'Gagal memuat pesanan masuk toko.' }
  }
}

/**
 * Mengambil ringkasan transaksi harian (selesai & batal hari ini WIB) milik lapak penjual.
 */
export async function getVendorDailyHistory(vendorId: string, nowMs = Date.now()) {
  try {
    const wibDateKey = getWibParts(nowMs).dateKey
    const startOfDayIso = wibDateHourToIso(wibDateKey, 0)

    const repo = await import('@/db/portalRepository')
    const rawOrders = await repo.fetchVendorTodayOrders(vendorId, startOfDayIso)

    const matched = filterOrdersForVendor(rawOrders, cleanId(vendorId)).map((ord: any) => {
      const vendorSubtotal =
        ord.orderCategory === 'service'
          ? Number(ord.serviceItem?.price ?? ord.totalPrice ?? ord.totalAmount ?? 0)
          : (ord.items || []).reduce(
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
  note: string
) {
  return await updateOrderStatus(orderNumber, nextStatus, note)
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