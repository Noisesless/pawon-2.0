'use server'

import type { PortalCatalogItem } from '@/db/portalRepository'
import { sanitizeSlug } from '@/lib/slug'
import { optimizeUploadedImage } from '@/lib/imageOptimizer'
import { verifyPortalSessionToken } from '@/lib/actionToken'

function requireVendorToken(vendorId: string, sessionToken?: string): string | null {
  const cleanVendorId = String(vendorId || '').replace(/^drafts\./, '')
  if (!cleanVendorId || !sessionToken) return null
  if (!verifyPortalSessionToken(sessionToken, 'vendor', cleanVendorId)) return null
  return cleanVendorId
}

/**
 * Unggah gambar ke public/uploads (dikonversi otomatis ke WebP terkompres).
 */
export async function uploadVendorImage(
  formData: FormData,
  vendorId?: string,
  sessionToken?: string
) {
  if (!requireVendorToken(vendorId || '', sessionToken)) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const file = formData.get('file') as File
    const optimized = await optimizeUploadedImage(file, 'gambar', 1200)
    if (!optimized.ok) return { success: false, error: optimized.error }

    const fs = await import('node:fs')
    const path = await import('node:path')
    const uploadDir = path.join(process.cwd(), 'public', 'uploads')
    fs.mkdirSync(uploadDir, { recursive: true })
    fs.writeFileSync(path.join(uploadDir, optimized.fileName), optimized.buffer)

    const url = `/uploads/${optimized.fileName}`
    return { success: true, assetId: url, url }
  } catch (error) {
    console.error('Image upload failed:', error)
    return { success: false, error: 'Gagal mengunggah gambar.' }
  }
}

/**
 * Mengambil semua produk milik vendor tertentu
 */
export async function getVendorProducts(
  vendorId: string,
  sessionToken?: string
): Promise<{ success: true; data: PortalCatalogItem[] } | { success: false; error: string }> {
  const cleanVendorId = requireVendorToken(vendorId, sessionToken)
  if (!cleanVendorId) {
    return { success: false, error: 'Sesi penjual tidak valid. Silakan login kembali.' }
  }
  try {
    const repo = await import('@/db/portalRepository')
    const products = await repo.fetchVendorProducts(cleanVendorId)
    return { success: true, data: products }
  } catch (error) {
    console.error('Fetch vendor products failed:', error)
    return { success: false, error: 'Gagal mengambil daftar produk.' }
  }
}

/**
 * Membuat produk baru atas nama vendor login
 */
export async function createVendorProduct(
  vendorId: string,
  data: {
    name: string
    price: number
    stock: number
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
    const productId = await repo.createVendorProduct(cleanVendorId, {
      name: data.name,
      slug,
      price: data.price,
      stock: data.stock,
      description: data.description,
      image: data.assetId || null,
      categoryIds: data.categoryIds || [],
    })

    return { success: true, productId }
  } catch (error) {
    console.error('Create product failed:', error)
    return { success: false, error: 'Gagal menambah produk.' }
  }
}

/**
 * Memperbarui produk milik sendiri
 */
export async function updateVendorProduct(
  productId: string,
  vendorId: string,
  data: {
    name?: string
    price?: number
    stock?: number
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
    const ownerId = await repo.getCatalogVendorId('product', productId)
    if (!ownerId || ownerId !== cleanVendorId) {
      return { success: false, error: 'Akses ditolak.' }
    }

    const updates: {
      name?: string
      price?: number
      stock?: number
      description?: string
      image?: string | null
    } = {}
    if (data.name !== undefined) updates.name = data.name
    if (data.price !== undefined) updates.price = data.price
    if (data.stock !== undefined) updates.stock = data.stock
    if (data.description !== undefined) updates.description = data.description
    if (data.assetId) updates.image = data.assetId

    await repo.patchVendorProduct(productId, updates, data.categoryIds)

    return { success: true }
  } catch (error) {
    console.error('Update product failed:', error)
    return { success: false, error: 'Gagal memperbarui produk.' }
  }
}

/**
 * Menghapus produk milik sendiri
 */
export async function deleteVendorProduct(
  productId: string,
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
    const ownerId = await repo.getCatalogVendorId('product', productId)
    if (!ownerId || ownerId !== cleanVendorId) {
      return { success: false, error: 'Akses ditolak.' }
    }

    const result = await repo.deleteVendorCatalogEntry(
      'product',
      productId,
      Boolean(options?.force)
    )
    if (!result.success) {
      return {
        success: false,
        requiresForce: result.requiresForce,
        refCount: result.refCount,
        error: result.requiresForce
          ? `Tidak bisa dihapus langsung karena masih terhubung ke ${result.refCount} data lain (produk, jasa, atau riwayat transaksi).`
          : 'Gagal menghapus produk.',
      }
    }
    return { success: true, detachedOrders: true }
  } catch (error) {
    console.error('Delete product failed:', error)
    return { success: false, error: 'Gagal menghapus produk.' }
  }
}