'use server'

import { resolveDusunName, resolveLocationPoint } from '@/lib/shippingCalculator'
import { insertCourierRegistration } from '@/db/orderRepository'
import { getAppSettings } from '@/db/queries'
import { checkPublicRegistrationGuard } from '@/lib/registrationGuard'

export async function registerCourier(formData: {
  name: string
  phone: string
  dusun?: string
  address?: string
}) {
  try {
    const cleanName = formData.name?.trim() || ''
    const cleanPhone = formData.phone?.trim() || ''
    if (!cleanName || !cleanPhone) {
      return { success: false, error: 'Nama dan nomor WhatsApp wajib diisi.' }
    }
    // SECURITY FIX [AUD-SP-REG]: validasi format WA & tahan double-submit/spam kuota Fonnte
    const guard = checkPublicRegistrationGuard('courier', cleanPhone)
    if (!guard.ok) {
      return { success: false, error: guard.error }
    }

    const cleanDusun = formData.dusun?.trim() || ''
    const cleanAddress = formData.address?.trim() || ''
    const normalizedDusun =
      resolveDusunName({ dusun: cleanDusun, address: cleanAddress }) || cleanDusun
    const defaultPoint = resolveLocationPoint({
      dusun: normalizedDusun,
      address: cleanAddress,
    })

    const courierId = await insertCourierRegistration({
      name: cleanName,
      phone: cleanPhone,
      dusun: normalizedDusun || null,
      address: cleanAddress || null,
      latitude: defaultPoint ? defaultPoint.lat : null,
      longitude: defaultPoint ? defaultPoint.lng : null,
    })

    try {
      const { sendWhatsAppNotification, resolveAdminAlertPhone } = await import('@/lib/whatsapp')
      const settings = await getAppSettings()
      const adminAlertPhone = resolveAdminAlertPhone(settings)
      const areaLine = cleanDusun || cleanAddress ? `\nDomisili : ${[cleanDusun, cleanAddress].filter(Boolean).join(' - ')}` : ''
      await Promise.allSettled([
        import('@/lib/webPush').then((m) =>
          m.sendAdminWebPush({
            title: 'Pendaftaran Kurir Baru',
            body: `${formData.name.trim()} menunggu verifikasi dan aktivasi.`,
            url: '/admin',
            tag: `admin-courier-reg-${courierId}`,
          })
        ),
        sendWhatsAppNotification(
          adminAlertPhone,
          `*PAWON PONDOKREJO - PENDAFTARAN KURIR BARU*\n--------------------------------\nNama     : ${formData.name}\nWhatsApp : ${formData.phone}${areaLine}\n\nSilakan buka menu Mitra & Warga pada Pusat Kendali Admin untuk memverifikasi lokasi dan mengaktifkan kurir ini.`
        ),
      ])
    } catch (waErr) {
      console.warn('WA notification for new courier skipped:', waErr)
    }

    return { success: true, courierId }
  } catch (error) {
    console.error('Courier registration failed:', error)
    return { success: false, error: 'Gagal mengirim pendaftaran kurir.' }
  }
}