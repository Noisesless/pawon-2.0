'use server'

import {
  upsertCustomer,
  getCustomerById as fetchCustomerById,
} from '@/db/orderRepository'

export async function getOrCreateCustomer(formData: { name: string; phone: string; address: string }) {
  try {
    // Satu operasi upsert: cari berdasarkan phone, update bila berubah,
    // atau buat baru (pin default '123456' ditangani repository).
    const customerId = await upsertCustomer(formData.name, formData.phone, formData.address)
    return { success: true, customerId }
  } catch (error: any) {
    console.error('Customer lookup/creation failed:', error)
    return {
      success: false,
      error: 'Gagal memproses profil pembeli: ' + (error?.message || 'Terjadi kendala koneksi ke database.'),
    }
  }
}

export async function getCustomerById(id: string) {
  try {
    const customer = await fetchCustomerById(id)
    return { success: true, data: customer }
  } catch (error) {
    console.error('Fetch customer failed:', error)
    return { success: false, error: 'Gagal mengambil data profil.' }
  }
}