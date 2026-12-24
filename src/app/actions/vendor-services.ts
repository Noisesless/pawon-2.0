'use server'

import type { PortalCatalogItem } from '@/db/portalRepository'
import { sanitizeSlug } from '@/lib/slug'
import { verifyPortalSessionToken } from '@/lib/actionToken'

function requireVendorToken(vendorId: string, sessionToken?: string): string | null {
  const cleanVendorId = String(vendorId || '').replace(/^drafts\./, '')
  if (!cleanVendorId || !sessionToken) return null
  if (!verifyPortalSessionToken(sessionToken, 'vendor', cleanVendorId)) return null
  return cleanVendorId
}

export async function getVendorServices(
  vendorId: string,
  sessionToken?: string
): Promise<{ success: true; data: PortalCatalogItem[] } | { success: false; error: string }> {
  const cleanVendorId = requireVendorToken(vendorId, sessionToken)
  if (!cleanVendorId) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const repo = await import('@/db/portalRepository')
    const services = await repo.fetchVendorServices(cleanVendorId)
    return { success: true, data: services }
  } catch (error) {
    console.error('Fetch vendor services failed:', error)
    return { success: false, error: 'Gagal mengambil daftar jasa.' }
  }
}

export async function createVendorService(
  vendorId: string,
  data: {
    name: string
    price: number
    priceType: string
    description?: string
    assetId: string
    categoryIds?: string[]
  },
  sessionToken?: string
) {
  const cleanVendorId = requireVendorToken(vendorId, sessionToken)
  if (!cleanVendorId) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const slug = sanitizeSlug(data.name, true)

    const repo = await import('@/db/portalRepository')
    const serviceId = await repo.createVendorService(cleanVendorId, {
      name: data.name,
      slug,
      price: data.price,
      priceType: data.priceType,
      description: data.description,
      image: data.assetId || null,
      categoryIds: data.categoryIds || [],
    })
    return { success: true, serviceId }
  } catch (error) {
    console.error('Create service failed:', error)
    return { success: false, error: 'Gagal menambah jasa.' }
  }
}

export async function updateVendorService(
  serviceId: string,
  vendorId: string,
  data: {
    name?: string
    price?: number
    priceType?: string
    description?: string
    assetId?: string | null
    categoryIds?: string[]
  },
  sessionToken?: string
) {
  const cleanVendorId = requireVendorToken(vendorId, sessionToken)
  if (!cleanVendorId) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const repo = await import('@/db/portalRepository')
    // Validasi kepemilikan sebelum update (IDOR guard)
    const ownerId = await repo.getCatalogVendorId('service', serviceId)
    if (!ownerId || ownerId !== cleanVendorId) {
      return { success: false, error: 'Akses ditolak.' }
    }

    const updates: {
      name?: string
      price?: number
      priceType?: string
      description?: string
      image?: string | null
    } = {}
    if (data.name !== undefined) updates.name = data.name
    if (data.price !== undefined) updates.price = data.price
    if (data.priceType !== undefined) updates.priceType = data.priceType
    if (data.description !== undefined) updates.description = data.description
    if (data.assetId) updates.image = data.assetId

    await repo.patchVendorService(serviceId, updates, data.categoryIds)
    return { success: true }
  } catch (error) {
    console.error('Update service failed:', error)
    return { success: false, error: 'Gagal memperbarui jasa.' }
  }
}

export async function deleteVendorService(
  serviceId: string,
  vendorId: string,
  options?: { force?: boolean },
  sessionToken?: string
): Promise<
  | { success: true; detachedOrders?: boolean }
  | { success: false; requiresForce?: boolean; refCount?: number; error: string }
> {
  const cleanVendorId = requireVendorToken(vendorId, sessionToken)
  if (!cleanVendorId) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const repo = await import('@/db/portalRepository')
    // Validasi kepemilikan sebelum hapus
    const ownerId = await repo.getCatalogVendorId('service', serviceId)
    if (!ownerId || ownerId !== cleanVendorId) {
      return { success: false, error: 'Akses ditolak.' }
    }

    const result = await repo.deleteVendorCatalogEntry(
      'service',
      serviceId,
      Boolean(options?.force)
    )
    if (!result.success) {
      return {
        success: false,
        requiresForce: result.requiresForce,
        refCount: result.refCount,
        error: result.requiresForce
          ? `Tidak bisa dihapus langsung karena masih terhubung ke ${result.refCount} data lain (produk, jasa, atau riwayat transaksi).`
          : 'Gagal menghapus jasa.',
      }
    }
    return { success: true, detachedOrders: true }
  } catch (error) {
    console.error('Delete service failed:', error)
    return { success: false, error: 'Gagal menghapus jasa.' }
  }
}