import sharp from 'sharp'

export const ALLOWED_UPLOAD_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])
export const ALLOWED_UPLOAD_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

/**
 * Memvalidasi dan mengompres gambar unggahan ke format WebP secara proporsional.
 * GIF animasi dipertahankan apa adanya.
 */
export async function optimizeUploadedImage(
  file: File,
  fallbackBaseName = 'gambar',
  maxDim = 1200
): Promise<{ ok: true; buffer: Buffer; fileName: string } | { ok: false; error: string }> {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'File gambar tidak ditemukan.' }
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'Ukuran gambar maksimal 5 MB.' }
  }
  if (file.type && !ALLOWED_UPLOAD_MIME.has(file.type.toLowerCase())) {
    return { ok: false, error: 'Tipe MIME gambar tidak diizinkan.' }
  }

  const rawExt = (file.name.split('.').pop() || '').toLowerCase()
  const ext = rawExt.replace(/[^a-z0-9]/g, '')
  if (!ALLOWED_UPLOAD_EXT.has(ext)) {
    return { ok: false, error: 'Format gambar tidak didukung (jpg/png/webp/gif).' }
  }

  const baseName =
    file.name
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallbackBaseName

  const rawBuffer = Buffer.from(await file.arrayBuffer())
  if (ext === 'gif') {
    return { ok: true, buffer: rawBuffer, fileName: `${baseName}-${Date.now()}.gif` }
  }

  const webpBuffer = await sharp(rawBuffer)
    .rotate()
    .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer()

  return { ok: true, buffer: webpBuffer, fileName: `${baseName}-${Date.now()}.webp` }
}
