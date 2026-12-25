'use server'

import { fetchOrderOwnerById } from '@/db/orderRepository'
import { updateOrderStatus } from './order'
import {
  createOrderActionToken,
  getPhoneLookupVariants,
  verifyPortalSessionToken,
} from '@/lib/actionToken'
import { evaluateProductOrderTransition } from '@/lib/orderStatus'

export async function completeOrder(orderId: string, sessionToken?: string) {
  try {
    const cleanId = orderId.replace(/^drafts\./, '')
    const owner = await fetchOrderOwnerById(cleanId)

    if (!owner) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }

    // SECURITY FIX [AUD-002]: kepemilikan divalidasi server-side — token sesi pembeli
    // harus cocok dengan nomor HP pemilik pesanan (IDOR guard, SP-021).
    if (!sessionToken) {
      return { success: false, error: 'Sesi pembeli tidak valid. Silakan login ulang.' }
    }
    const authorized = getPhoneLookupVariants(owner.customerPhone).some((variant) =>
      verifyPortalSessionToken(sessionToken, 'buyer', variant)
    )
    if (!authorized) {
      return { success: false, error: 'Sesi pembeli tidak valid. Silakan login ulang.' }
    }

    if (owner.status) {
      const transition = evaluateProductOrderTransition({
        currentStatus: owner.status,
        nextStatus: 'completed',
        role: 'buyer',
        orderCategory: owner.orderCategory,
      })
      if (!transition.allowed) {
        return {
          success: false,
          error:
            transition.reason ||
            'Pesanan belum dapat dikonfirmasi selesai pada tahap saat ini.',
        }
      }
    }

    const buyerToken = createOrderActionToken(owner.orderNumber, 'buyer', 'completed')
    return await updateOrderStatus(
      owner.orderNumber,
      'completed',
      'Dikonfirmasi selesai oleh Pembeli melalui halaman Lacak Pesanan',
      undefined,
      undefined,
      { role: 'buyer', token: buyerToken }
    )
  } catch (error: any) {
    console.error('Failed to complete order:', error)
    return { success: false, error: 'Gagal menyelesaikan pesanan.' }
  }
}