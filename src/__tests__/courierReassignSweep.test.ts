import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockOutbox: Array<{ target: string; message: string }> = []
const mockUnassigned: any[] = []
let mockRoundRobinResult: { courier: any } = { courier: null }
let mockPatchOk = true
let mockAdminWaLogEnabled = false

vi.mock('@/lib/whatsapp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp')>()
  return {
    ...actual,
    sendWhatsAppNotification: vi.fn(async (target: string, message: string) => {
      mockOutbox.push({ target, message })
      return { success: true }
    }),
    sendAdminLogNotification: vi.fn(
      async (target: string, message: string, isEnabled: boolean) => {
        if (!isEnabled) return { success: true, skipped: true }
        mockOutbox.push({ target, message })
        return { success: true }
      }
    ),
  }
})

vi.mock('@/db/queries', () => ({
  getAppSettings: vi.fn(async () => ({
    isSopAutoEnabled: true,
    isAdminWaLogEnabled: mockAdminWaLogEnabled,
    adminPhone: '6281199988877',
  })),
}))

vi.mock('@/db/orderRepository', () => ({
  fetchUnassignedCourierOrders: vi.fn(async () => mockUnassigned),
  pickNextRoundRobinCourierSql: vi.fn(async () => mockRoundRobinResult),
  patchOrder: vi.fn(async () => (mockPatchOk ? { ok: true } : { ok: false, conflict: true })),
}))

vi.mock('@/lib/courierSettlementSync', () => ({
  syncDailyCourierSettlements: vi.fn(async () => ({})),
}))

import { runCourierReassignSweep } from '@/lib/orderSopEngine'

const sampleOrder = {
  _id: '101',
  orderNumber: 'ORD-TESTSWEEP',
  customerName: 'Budi',
  customerPhone: '081199988877',
  deliveryAddress: 'Jl. Test No. 1',
  paymentMethod: 'cod',
  totalAmount: 35000,
  productSubtotal: 30000,
  rejectedCourierIds: [],
  items: [
    {
      quantity: 2,
      price: 15000,
      note: null,
      product: {
        name: 'Produk Uji',
        vendor: {
          name: 'Toko Uji',
          address: 'Jl. Vendor No. 5',
          phone: '081234567890',
          latitude: -7.667,
          longitude: 110.297,
        },
      },
    },
  ],
}

describe('runCourierReassignSweep', () => {
  beforeEach(() => {
    mockOutbox.length = 0
    mockUnassigned.length = 0
    mockRoundRobinResult = { courier: null }
    mockPatchOk = true
    mockAdminWaLogEnabled = false
  })

  it('menugaskan kurir dan mengirim 2 WA (kurir, pembeli) saat log admin OFF (hemat kuota)', async () => {
    mockUnassigned.push(sampleOrder)
    mockRoundRobinResult = {
      courier: { _id: '9', name: 'Kurir Dev Test', phone: '081234567891' },
    }

    const res = await runCourierReassignSweep({ nowMs: Date.now() })

    expect(res.assignedCount).toBe(1)
    expect(mockOutbox).toHaveLength(2)
    expect(mockOutbox[0].target).toBe('081234567891') // penawaran ke kurir
    expect(mockOutbox[1].target).toBe('081199988877') // notifikasi pembeli
    expect(mockOutbox[0].message).toContain('Kurir Dev Test')
    expect(mockOutbox[1].message).toContain('KURIR TELAH DITUGASKAN')
    expect(mockOutbox.some((m) => m.message.includes('Penugasan Kurir Otomatis'))).toBe(false)
  })

  it('tetap mengirim log admin saat toggle log WA admin diaktifkan (mode audit)', async () => {
    mockAdminWaLogEnabled = true
    mockUnassigned.push(sampleOrder)
    mockRoundRobinResult = {
      courier: { _id: '9', name: 'Kurir Dev Test', phone: '081234567891' },
    }

    const res = await runCourierReassignSweep({ nowMs: Date.now() })

    expect(res.assignedCount).toBe(1)
    expect(mockOutbox).toHaveLength(3)
    expect(mockOutbox[2].message).toContain('Penugasan Kurir Otomatis')
  })

  it('tidak mengirim apa pun saat tidak ada kurir tersedia', async () => {
    mockUnassigned.push(sampleOrder)
    mockRoundRobinResult = { courier: null }

    const res = await runCourierReassignSweep({ nowMs: Date.now() })

    expect(res.assignedCount).toBe(0)
    expect(mockOutbox).toHaveLength(0)
  })

  it('mengembalikan 0 saat tidak ada order tanpa kurir', async () => {
    const res = await runCourierReassignSweep({ nowMs: Date.now() })
    expect(res.assignedCount).toBe(0)
    expect(mockOutbox).toHaveLength(0)
  })

  it('melewati order bila patchOrder konflik (CAS gagal)', async () => {
    mockUnassigned.push(sampleOrder)
    mockRoundRobinResult = {
      courier: { _id: '9', name: 'Kurir Dev Test', phone: '081234567891' },
    }
    mockPatchOk = false

    const res = await runCourierReassignSweep({ nowMs: Date.now() })

    expect(res.assignedCount).toBe(0)
    expect(mockOutbox).toHaveLength(0)
  })
})