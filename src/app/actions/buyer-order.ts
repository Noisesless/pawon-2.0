'use server'

import { fetchOrderNumberById } from '@/db/orderRepository'
import { updateOrderStatus } from './order'

export async function completeOrder(orderId: string) {
  try {
    const cleanId = orderId.replace(/^drafts\./, '')
    const orderNumber = await fetchOrderNumberById(cleanId)

    if (orderNumber) {
      return await updateOrderStatus(
        orderNumber,
        'completed',
        'Dikonfirmasi selesai oleh Pembeli melalui halaman Lacak Pesanan'
      )
    }

    return { success: false, error: 'Pesanan tidak ditemukan.' }
  } catch (error: any) {
    console.error('Failed to complete order:', error)
    return { success: false, error: 'Gagal menyelesaikan pesanan.' }
  }
}
