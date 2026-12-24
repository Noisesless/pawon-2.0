'use server'

import { resolveDusunName, resolveLocationPoint } from '@/lib/shippingCalculator'
import { insertCourierRegistration } from '@/db/orderRepository'
import { getAppSettings } from '@/db/queries'

export async function registerCourier(formData: {
  name: string
  phone: string
  dusun?: string
  address?: string
}) {
  try {
    const cleanDusun = formData.dusun?.trim() || ''
    const cleanAddress = formData.address?.trim() || ''
    const normalizedDusun =
      resolveDusunName({ dusun: cleanDusun, address: cleanAddress }) || cleanDusun
    const defaultPoint = resolveLocationPoint({
      dusun: normalizedDusun,
      address: cleanAddress,
    })

    const courierId = await insertCourierRegistration({
      name: formData.name.trim(),
      phone: formData.phone.trim(),
      dusun: normalizedDusun || null,
      address: cleanAddress || null,
      latitude: defaultPoint ? defaultPoint.lat : null,
      longitude: defaultPoint ? defaultPoint.lng : null,
    })

    try {
      const { sendWhatsAppNotification } = await import('@/lib/whatsapp')
      const settings = await getAppSettings()
      const adminPhone = settings?.adminPhone || '+62895325586281'
      const areaLine = cleanDusun || cleanAddress ? `\nDomisili : ${[cleanDusun, cleanAddress].filter(Boolean).join(' - ')}` : ''
      await sendWhatsAppNotification(
        adminPhone,
        `*PAWON PONDOKREJO - PENDAFTARAN KURIR BARU*\n--------------------------------\nNama     : ${formData.name}\nWhatsApp : ${formData.phone}${areaLine}\n\nSilakan buka menu Mitra & Warga pada Pusat Kendali Admin untuk memverifikasi lokasi dan mengaktifkan kurir ini.`
      )
    } catch (waErr) {
      console.warn('WA notification for new courier skipped:', waErr)
    }

    return { success: true, courierId }
  } catch (error) {
    console.error('Courier registration failed:', error)
    return { success: false, error: 'Gagal mengirim pendaftaran kurir.' }
  }
}