'use server'

import {
  findCustomerByPhones,
  findCustomerByExactPhone,
  createCustomerFromOrder,
  findOrderCustomerByPhones,
  updateCustomerPin,
  getCustomerById,
} from '@/db/orderRepository'
import {
  createPortalSessionToken,
  verifyPortalSessionToken,
  getPhoneLookupVariants,
  normalizePhoneTo62,
} from '@/lib/actionToken'

export async function loginBuyer(phone: string, pin: string) {
  try {
    const variants = getPhoneLookupVariants(phone)
    if (variants.length === 0) {
      return { success: false, error: 'Nomor WhatsApp tidak valid.' }
    }

    // Cari customer berdasarkan variasi nomor HP (08 / 628 / +628)
    let customer = await findCustomerByPhones(variants)

    // Jika customer belum ada di tabel customer, cek apakah ada order dengan nomor hp ini
    if (!customer) {
      const order = await findOrderCustomerByPhones(variants)

      if (!order) {
        return { success: false, error: 'Nomor WhatsApp tidak ditemukan dalam riwayat pesanan manapun.' }
      }

      // Buat data customer baru dari riwayat order (pin default '123456')
      const newCustomerId = await createCustomerFromOrder(order.customerName, order.customerPhone)
      customer = await getCustomerById(newCustomerId)
      if (!customer) {
        return { success: false, error: 'Gagal memuat data pelanggan baru.' }
      }
    }

    const currentPin = customer?.pin || '123456'

    if (currentPin !== pin) {
      return { success: false, error: 'PIN yang Anda masukkan salah.' }
    }

    const tokenSubject = normalizePhoneTo62(customer.phone) || customer.phone
    return {
      success: true,
      data: {
        id: customer._id,
        name: customer.name,
        phone: customer.phone,
      },
      sessionToken: createPortalSessionToken('buyer', tokenSubject),
    }
  } catch (error) {
    console.error('Login buyer failed:', error)
    return { success: false, error: 'Gagal melakukan login. Terjadi kesalahan server.' }
  }
}

export async function verifyBuyerSession(phone: string, sessionToken: string) {
  const variants = getPhoneLookupVariants(phone)
  const valid = variants.some((v) => verifyPortalSessionToken(sessionToken, 'buyer', v))
  return { valid }
}

export async function getBuyerOrders(phone: string, sessionToken?: string) {
  try {
    const variants = getPhoneLookupVariants(phone)
    const authorized =
      Boolean(sessionToken) &&
      variants.some((v) => verifyPortalSessionToken(sessionToken, 'buyer', v))
    if (!authorized) {
      return { success: false, error: 'Sesi pembeli tidak valid. Silakan login kembali.' }
    }
    const { getBuyerOrdersByPhone } = await import('@/db/queries')
    const orders = await getBuyerOrdersByPhone(variants)
    return { success: true, data: orders }
  } catch (error) {
    console.error('Fetch buyer orders failed:', error)
    return { success: false, error: 'Gagal mengambil riwayat pesanan.' }
  }
}

export async function changeBuyerPin(
  phone: string,
  oldPin: string,
  newPin: string,
  sessionToken?: string
) {
  try {
    const variants = getPhoneLookupVariants(phone)
    const authorized =
      Boolean(sessionToken) &&
      variants.some((v) => verifyPortalSessionToken(sessionToken, 'buyer', v))
    if (!authorized) {
      return { success: false, error: 'Sesi pembeli tidak valid. Silakan login kembali.' }
    }
    const customer = await findCustomerByExactPhone(phone)

    if (!customer) {
      return { success: false, error: 'Data pelanggan tidak ditemukan.' }
    }

    const currentPin = customer.pin || '123456'
    if (currentPin !== oldPin) {
      return { success: false, error: 'PIN lama salah.' }
    }

    await updateCustomerPin(customer._id, newPin)

    return { success: true }
  } catch (error) {
    console.error('Change PIN failed:', error)
    return { success: false, error: 'Gagal mengubah PIN.' }
  }
}