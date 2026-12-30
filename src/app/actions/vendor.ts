'use server'

import fs from 'node:fs'
import path from 'node:path'
import { insertVendorRegistration } from '@/db/orderRepository'
import { getAppSettings } from '@/db/queries'
import { resolveDusunName } from '@/lib/shippingCalculator'
import { optimizeUploadedImage } from '@/lib/imageOptimizer'
import { sanitizeSlug } from '@/lib/slug'
import { checkPublicRegistrationGuard } from '@/lib/registrationGuard'

export async function registerVendor(formData: FormData) {
  try {
    const name = formData.get('name') as string
    const phone = formData.get('phone') as string
    const address = formData.get('address') as string
    const dusun = formData.get('dusun') as string
    const description = formData.get('description') as string
    const businessType = formData.get('businessType') as string
    const logoFile = formData.get('logo') as File | null

    if (!name?.trim() || !phone?.trim() || !businessType) {
      return { success: false, error: 'Data wajib tidak lengkap.' }
    }

    // SECURITY FIX [AUD-SP-REG]: validasi format WA & tahan double-submit/spam kuota Fonnte
    const guard = checkPublicRegistrationGuard('vendor', phone)
    if (!guard.ok) {
      return { success: false, error: guard.error }
    }

    const slug = sanitizeSlug(name, true)

    let logoPath: string | null = null

    // Upload logo ke public/uploads (dikonversi otomatis ke WebP terkompres)
    if (logoFile && logoFile.size > 0) {
      const optimized = await optimizeUploadedImage(logoFile, slug || 'logo', 600)
      if (!optimized.ok) {
        return { success: false, error: optimized.error }
      }
      const uploadDir = path.join(process.cwd(), 'public', 'uploads')
      fs.mkdirSync(uploadDir, { recursive: true })
      fs.writeFileSync(path.join(uploadDir, optimized.fileName), optimized.buffer)
      logoPath = `/uploads/${optimized.fileName}`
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

    // Kirim notifikasi WA & Web Push ke Admin bahwa ada pendaftaran UMKM baru
    try {
      const { sendWhatsAppNotification, resolveAdminAlertPhone } = await import('@/lib/whatsapp')
      const settings = await getAppSettings()
      const adminAlertPhone = resolveAdminAlertPhone(settings)
      await Promise.allSettled([
        import('@/lib/webPush').then((m) =>
          m.sendAdminWebPush({
            title: 'Pendaftaran UMKM Baru',
            body: `${name} (${businessType === 'service' ? 'Jasa' : 'Produk'}) menunggu verifikasi.`,
            url: '/admin',
            tag: `admin-vendor-reg-${vendorId}`,
          })
        ),
        sendWhatsAppNotification(
          adminAlertPhone,
          `*PAWON PONDOKREJO - PENDAFTARAN UMKM BARU*\n--------------------------------\nNama Usaha : ${name}\nWhatsApp   : ${phone}\nJenis      : ${businessType === 'service' ? 'Jasa & Layanan' : 'Produk Barang'}\nAlamat     : ${address || '-'}\n\nSilakan buka menu Mitra & Warga pada Pusat Kendali Admin untuk verifikasi toko ini.`
        ),
      ])
    } catch (waErr) {
      console.warn('WA notification for new vendor skipped:', waErr)
    }

    return { success: true, vendorId }
  } catch (error: any) {
    console.error('Vendor registration failed (FULL ERROR):', error)
    return { success: false, error: `Gagal mengirim pendaftaran. Detail: ${error.message}` }
  }
}