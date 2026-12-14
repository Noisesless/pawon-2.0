'use server'

import fs from 'node:fs'
import path from 'node:path'
import { insertVendorRegistration } from '@/db/orderRepository'
import { getAppSettings } from '@/db/queries'
import { resolveDusunName } from '@/lib/shippingCalculator'

const ALLOWED_LOGO_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])

export async function registerVendor(formData: FormData) {
  try {
    const name = formData.get('name') as string
    const phone = formData.get('phone') as string
    const address = formData.get('address') as string
    const dusun = formData.get('dusun') as string
    const description = formData.get('description') as string
    const businessType = formData.get('businessType') as string
    const logoFile = formData.get('logo') as File | null

    if (!name || !phone || !businessType) {
      return { success: false, error: 'Data wajib tidak lengkap.' }
    }

    const slug = name.toLowerCase().replace(/ /g, '-').replace(/[^\w-]+/g, '')

    let logoPath: string | null = null

    // Upload logo ke public/uploads (self-host, path disimpan di kolom logo)
    if (logoFile && logoFile.size > 0) {
      if (logoFile.size > 5 * 1024 * 1024) {
        return { success: false, error: 'Ukuran logo maksimal 5 MB.' }
      }
      const allowedMime = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
      if (logoFile.type && !allowedMime.has(logoFile.type.toLowerCase())) {
        return { success: false, error: 'Tipe MIME logo tidak diizinkan.' }
      }
      const rawExt = (logoFile.name.split('.').pop() || '').toLowerCase()
      const ext = rawExt.replace(/[^a-z0-9]/g, '')
      if (!ALLOWED_LOGO_EXT.has(ext)) {
        return { success: false, error: 'Format logo tidak didukung (jpg/png/webp/gif).' }
      }
      const baseName =
        slug.replace(/^-+|-+$/g, '') ||
        name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
        'logo'
      const fileName = `${baseName}-${Date.now()}.${ext}`
      const uploadDir = path.join(process.cwd(), 'public', 'uploads')
      fs.mkdirSync(uploadDir, { recursive: true })
      fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(await logoFile.arrayBuffer()))
      logoPath = `/uploads/${fileName}`
    }

    const vendorId = await insertVendorRegistration({
      name,
      slug,
      phone,
      address: address || null,
      // Normalisasi: pakai dusun terpilih, atau turunkan dari teks alamat
      dusun: dusun || resolveDusunName({ address }) || null,
      description: description || null,
      businessType,
      logo: logoPath,
    })

    // Kirim notifikasi WA ke Admin Pusat bahwa ada pendaftaran UMKM baru
    try {
      const { sendWhatsAppNotification } = await import('@/lib/whatsapp')
      const settings = await getAppSettings()
      const adminPhone = settings?.adminPhone || '+62895325586281'
      await sendWhatsAppNotification(
        adminPhone,
        `*PAWON PONDOKREJO - PENDAFTARAN UMKM BARU*\n--------------------------------\nNama Usaha : ${name}\nWhatsApp   : ${phone}\nJenis      : ${businessType === 'service' ? 'Jasa & Layanan' : 'Produk Barang'}\nAlamat     : ${address || '-'}\n\nSilakan buka menu Mitra & Warga pada Pusat Kendali Admin untuk verifikasi toko ini.`
      )
    } catch (waErr) {
      console.warn('WA notification for new vendor skipped:', waErr)
    }

    return { success: true, vendorId }
  } catch (error: any) {
    console.error('Vendor registration failed (FULL ERROR):', error)
    return { success: false, error: `Gagal mengirim pendaftaran. Detail: ${error.message}` }
  }
}