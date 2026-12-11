'use server'

import { createClient } from 'next-sanity'
import {
  getPhoneLookupVariants,
  createPortalSessionToken,
  verifyPortalSessionToken,
} from '@/lib/actionToken'
import { updateOrderStatus } from './order'
import {
  PortalHistoryPeriod,
  resolveWibPeriodStartIso,
} from '@/lib/courierFinanceEngine'

const writeClient = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
  apiVersion: '2026-02-01',
  useCdn: false,
  token: process.env.SANITY_API_WRITE_TOKEN,
})

/**
 * Mencari vendor berdasarkan nomor WhatsApp (08 / 628 / +628) dan PIN untuk login portal.
 */
export async function getVendorByPhone(phone: string, pin: string) {
  try {
    const variants = getPhoneLookupVariants(phone)
    const query = `*[_type == "vendor" && !(_id in path("drafts.**")) && phone in $variants][0]{
      _id,
      name,
      phone,
      pin,
      description,
      isOpen,
      closingMessage,
      businessType,
      latitude,
      longitude,
      ratingAvg,
      ratingCount,
      "logoUrl": logo.asset->url,
      "slug": slug.current
    }`
    const vendor = await writeClient.fetch(query, { variants }, { cache: 'no-store' })

    if (!vendor) {
      return { success: false, error: 'Nomor WhatsApp tidak terdaftar sebagai penjual.' }
    }

    if (vendor.pin !== pin.trim()) {
      return { success: false, error: 'PIN yang Anda masukkan salah.' }
    }

    delete vendor.pin
    return {
      success: true,
      data: vendor,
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
    const cleanId = vendorId.replace(/^drafts\./, '')
    if (!verifyPortalSessionToken(sessionToken, 'vendor', cleanId)) {
      return { success: false }
    }
    const vendor = await writeClient.fetch(
      `*[_type == "vendor" && _id == $id][0]{
        _id, name, phone, description, isOpen, closingMessage, businessType, latitude, longitude, ratingAvg, ratingCount, "logoUrl": logo.asset->url, "slug": slug.current
      }`,
      { id: cleanId },
      { cache: 'no-store' }
    )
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
    latitude?: number | null
    longitude?: number | null
    logoAssetId?: string | null
  }
) {
  try {
    const cleanId = vendorId.replace(/^drafts\./, '')
    const updates: Record<string, any> = {
      isOpen: data.isOpen,
      closingMessage: data.closingMessage || '',
      description: data.description || '',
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
    if (data.logoAssetId && data.logoAssetId.trim()) {
      updates.logo = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.logoAssetId.trim() },
      }
    }
    await writeClient.patch(cleanId).set(updates).commit()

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
        (i: any) => !i?.cancelledAt && i?.product?.vendorId?.replace(/^drafts\./, '') === cleanVendorId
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
    const cleanVendorId = vendorId.replace(/^drafts\./, '')
    const rawOrders: any[] =
      (await writeClient.fetch(
        `*[_type == "order" && !(_id in path("drafts.**")) && !(status in ["completed", "cancelled"])] | order(_createdAt desc) {
          _id,
          orderNumber,
          orderCategory,
          customerName,
          customerPhone,
          deliveryAddress,
          paymentMethod,
          paymentStatus,
          status,
          courierOfferedAt,
          serviceDate,
          _createdAt,
          serviceNameSnapshot,
          vendorNameSnapshot,
          totalPrice,
          "serviceItem": coalesce(
            serviceItem->{ name, price, "vendorId": vendor._ref },
            select(defined(serviceNameSnapshot) => { "name": serviceNameSnapshot, "price": totalPrice, "vendorName": vendorNameSnapshot })
          ),
          "courier": courier->{
            name,
            phone,
            "photoUrl": photo.asset->url,
            vehicleInfo,
            plateNumber
          },
          items[]{
            quantity,
            price,
            note,
            productNameSnapshot,
            vendorNameSnapshot,
            cancelledAt,
            "product": coalesce(
              product->{ _id, name, "vendorId": vendor._ref },
              select(defined(productNameSnapshot) => { "_id": null, "name": productNameSnapshot, "vendorName": vendorNameSnapshot })
            )
          }
        }`,
        {},
        { cache: 'no-store' }
      )) || []

    return { success: true, data: filterOrdersForVendor(rawOrders, cleanVendorId) }
  } catch (error) {
    console.error('Fetch vendor orders failed:', error)
    return { success: false, error: 'Gagal memuat pesanan masuk toko.' }
  }
}

/**
 * Mengambil ringkasan transaksi (harian, bulanan, atau tahunan WIB) milik lapak penjual.
 */
export async function getVendorDailyHistory(
  vendorId: string,
  period: PortalHistoryPeriod = 'daily',
  nowMs = Date.now()
) {
  try {
    const cleanVendorId = vendorId.replace(/^drafts\./, '')
    const { startIso, periodKey } = resolveWibPeriodStartIso(period, nowMs)

    const rawOrders: any[] =
      (await writeClient.fetch(
        `*[_type == "order" && !(_id in path("drafts.**")) && status in ["completed", "cancelled"] && coalesce(completedAt, _updatedAt, _createdAt) >= $startIso] | order(coalesce(completedAt, _updatedAt, _createdAt) desc) {
          _id,
          orderNumber,
          orderCategory,
          customerName,
          paymentMethod,
          paymentStatus,
          status,
          completedAt,
          _updatedAt,
          _createdAt,
          serviceNameSnapshot,
          vendorNameSnapshot,
          totalPrice,
          totalAmount,
          "serviceItem": coalesce(
            serviceItem->{ name, price, "vendorId": vendor._ref },
            select(defined(serviceNameSnapshot) => { "name": serviceNameSnapshot, "price": totalPrice, "vendorName": vendorNameSnapshot })
          ),
          items[]{
            quantity,
            price,
            note,
            productNameSnapshot,
            vendorNameSnapshot,
            cancelledAt,
            "product": coalesce(
              product->{ _id, name, "vendorId": vendor._ref },
              select(defined(productNameSnapshot) => { "_id": null, "name": productNameSnapshot, "vendorName": vendorNameSnapshot })
            )
          }
        }`,
        { startIso },
        { cache: 'no-store' }
      )) || []

    const matched = filterOrdersForVendor(rawOrders, cleanVendorId).map((ord: any) => {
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
      dateKey: periodKey,
      period,
      data: matched.slice(0, period === 'daily' ? 50 : 15),
      summary: {
        completedCount: completedOrders.length,
        cancelledCount: matched.length - completedOrders.length,
        totalRevenue,
      },
    }
  } catch (error) {
    console.error('Fetch vendor history failed:', error)
    return { success: false, error: 'Gagal memuat riwayat transaksi.' }
  }
}

/**
 * Aksi Penjual dari Portal Lapak (Siap Diambil Kurir / Mulai Kerjakan Jasa / Batalkan).
 */
export async function vendorOrderTransition(
  orderNumber: string,
  nextStatus: 'shipped' | 'delivering' | 'delivered' | 'cancelled',
  note: string,
  auth?: { vendorId: string; sessionToken: string }
) {
  if (nextStatus === 'cancelled') {
    const cleanId = auth?.vendorId ? auth.vendorId.replace(/^drafts\./, '') : ''
    if (!cleanId || !auth?.sessionToken || !verifyPortalSessionToken(auth.sessionToken, 'vendor', cleanId)) {
      return { success: false, error: 'Sesi lapak tidak valid. Silakan login ulang.' }
    }
    const ord = await writeClient.fetch<{ _id: string } | null>(
      `*[_type == "order" && orderNumber == $orderNumber][0]{ _id }`,
      { orderNumber },
      { cache: 'no-store' }
    )
    if (!ord) return { success: false, error: 'Pesanan tidak ditemukan.' }
    const { cancelVendorItemsInOrder } = await import('@/app/actions/order')
    return await cancelVendorItemsInOrder({
      orderId: ord._id,
      vendorId: cleanId,
      cancelledBy: 'vendor',
      reason: note,
    })
  }
  return await updateOrderStatus(orderNumber, nextStatus, note)
}
