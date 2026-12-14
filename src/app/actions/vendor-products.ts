'use server'

import type { PortalCatalogItem } from '@/db/portalRepository'
import { sanitizeSlug } from '@/lib/slug'

const ALLOWED_UPLOAD_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])
const ALLOWED_UPLOAD_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

/**
 * Unggah gambar ke public/uploads (self-host) — path dikembalikan sebagai assetId.
 */
export async function uploadVendorImage(formData: FormData) {
  try {
    const file = formData.get('file') as File
    if (!file) return { success: false, error: 'File tidak ditemukan.' }
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      return { success: false, error: 'Ukuran gambar maksimal 5 MB.' }
    }
    if (file.type && !ALLOWED_UPLOAD_MIME.has(file.type.toLowerCase())) {
      return { success: false, error: 'Tipe MIME gambar tidak diizinkan.' }
    }

    const rawExt = (file.name.split('.').pop() || '').toLowerCase()
    const ext = rawExt.replace(/[^a-z0-9]/g, '')
    if (!ALLOWED_UPLOAD_EXT.has(ext)) {
      return { success: false, error: 'Format gambar tidak didukung (jpg/png/webp/gif).' }
    }

    const baseName =
      file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'gambar'
    const fileName = `${baseName}-${Date.now()}.${ext}`

    const fs = await import('node:fs')
    const path = await import('node:path')
    const uploadDir = path.join(process.cwd(), 'public', 'uploads')
    fs.mkdirSync(uploadDir, { recursive: true })
    fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(await file.arrayBuffer()))

    const url = `/uploads/${fileName}`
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
  vendorId: string
): Promise<{ success: true; data: PortalCatalogItem[] } | { success: false; error: string }> {
  try {
    const repo = await import('@/db/portalRepository')
    const products = await repo.fetchVendorProducts(vendorId)
    return { success: true, data: products }
  } catch (error) {
    console.error('Fetch vendor products failed:', error)
    return { success: false, error: 'Gagal mengambil daftar produk.' }
  }
}

/**
 * Membuat produk baru atas nama vendor login
 */
export async function createVendorProduct(vendorId: string, data: {
  name: string,
  price: number,
  stock: number,
  description?: string,
  assetId: string,
  categoryIds?: string[]
}) {
  try {
    const slug = sanitizeSlug(data.name, true)

    const repo = await import('@/db/portalRepository')
    const productId = await repo.createVendorProduct(vendorId, {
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
export async function updateVendorProduct(productId: string, vendorId: string, data: {
  name?: string,
  price?: number,
  stock?: number,
  description?: string,
  assetId?: string | null,
  categoryIds?: string[]
}) {
  try {
    const repo = await import('@/db/portalRepository')
    // Validasi kepemilikan sebelum update (IDOR guard)
    const ownerId = await repo.getCatalogVendorId('product', productId)
    const cleanVendorId = vendorId.replace(/^drafts\./, '')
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
  options?: { force?: boolean }
): Promise<
  | { success: true; detachedOrders?: boolean }
  | { success: false; requiresForce?: boolean; refCount?: number; error: string }
> {
  try {
    const repo = await import('@/db/portalRepository')
    // Validasi kepemilikan sebelum hapus
    const ownerId = await repo.getCatalogVendorId('product', productId)
    const cleanVendorId = vendorId.replace(/^drafts\./, '')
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