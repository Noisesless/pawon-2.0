'use server'

import { createClient } from 'next-sanity'
import {
  getPhoneLookupVariants,
  createPortalSessionToken,
  verifyPortalSessionToken,
} from '@/lib/actionToken'
import { updateOrderStatus } from './order'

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
        _id, name, phone, description, isOpen, closingMessage, businessType, latitude, longitude, ratingAvg, ratingCount, "slug": slug.current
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
    await writeClient.patch(cleanId).set(updates).commit()

    return { success: true }
  } catch (error) {
    console.error('Update vendor failed:', error)
    return { success: false, error: 'Gagal memperbarui profil toko.' }
  }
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
            "product": coalesce(
              product->{ _id, name, "vendorId": vendor._ref },
              select(defined(productNameSnapshot) => { "_id": null, "name": productNameSnapshot, "vendorName": vendorNameSnapshot })
            )
          }
        }`,
        {},
        { cache: 'no-store' }
      )) || []

    const matchingOrders = rawOrders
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

    return { success: true, data: matchingOrders }
  } catch (error) {
    console.error('Fetch vendor orders failed:', error)
    return { success: false, error: 'Gagal memuat pesanan masuk toko.' }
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
