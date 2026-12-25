import { describe, it, expect, vi } from 'vitest'
import { createOrder } from './order'
import { DEFAULT_PAWON_STATIC_QRIS } from '@/lib/qrisEngine'
import { fetchProductOrderMeta, createProductOrderTx } from '@/db/orderRepository'
import { getAppSettings } from '@/db/queries'

// Mock layer settings: createOrder membaca app_settings via getAppSettings (Drizzle)
vi.mock('@/db/queries', () => ({
  getAppSettings: vi.fn(async () => ({
    adminPhone: '+62895325586281',
    adminPin: '12341',
    siteName: 'PAWON PONDOKREJO',
    defaultShippingFee: 6000,
    courierCommissionAmount: 4000,
    kalurahanFeeAmount: 2000,
    defaultCourierFloatCash: 100000,
    dailySettlementCutoffHour: 16,
    maxSettlementDelayHours: 48,
    financeLedgerStartedAt: null,
    isMaintenance: false,
    isOperatingHoursEnabled: false,
    operatingOpenHour: 7,
    operatingCloseHour: 16,
    operatingClosedMessage: null,
    isDistanceShippingEnabled: false,
    shippingBaseKm: 2,
    shippingExtraFeePerKm: 2000,
    shippingMaxFee: 15000,
    isQrisEnabled: true,
    qrisMerchantName: 'PAWON PONDOKREJO',
    qrisNmid: 'ID1026654710957',
    qrisStaticPayload: DEFAULT_PAWON_STATIC_QRIS,
    isSopAutoEnabled: true,
    sopPendingCancelHours: 24,
    sopStuckWarningHours: 4,
    sopDeliveredCompleteHours: 24,
    sopProcessingCancelHours: 48,
    sopCourierTimeoutMinutes: 5,
    sopQrisTimeoutMinutes: 20,
    estimatedPrepMinutes: 15,
    estimatedDeliveryMinutes: 20,
    sopLastRunAt: null,
  })),
}))

// Mock SQL repository: createOrder now persists via createProductOrderTx
vi.mock('@/db/orderRepository', () => ({
  fetchProductOrderMeta: vi.fn(async () => []),
  pickNextRoundRobinCourierSql: vi.fn(async () => ({
    courier: null,
    totalActiveCount: 0,
    remainingCount: 0,
    busyCount: 0,
  })),
  createProductOrderTx: vi.fn(async () => ({ orderId: 'mock-order-id' })),
}))

describe('Order Server Action', () => {
  it('should generate an order number correctly', async () => {
    vi.mocked(fetchProductOrderMeta).mockResolvedValueOnce([
      {
        id: 1,
        name: 'Produk 1',
        stock: 10,
        price: 10000,
        vendor: { id: 1, name: 'UMKM', phone: '08123456789', isOpen: true } as any,
      },
    ])
    const formData = {
      name: 'Budi',
      phone: '08123',
      address: 'Pondokrejo'
    }
    const items = [
      { _id: '1', name: 'Produk 1', price: 10000, quantity: 2, image: {} as any, vendorName: 'UMKM' }
    ]
    
    const result = await createOrder(formData, items, 25000, 5000)
    
    expect(result.success).toBe(true)
    expect(result.orderNumber).toMatch(/^ORD-/)
    expect(result.orderId).toBe('mock-order-id')
  })

  it('rejects empty cart, invalid quantities, and unknown product IDs', async () => {
    const formData = { name: 'Budi', phone: '08123', address: 'Pondokrejo' }

    const emptyRes = await createOrder(formData, [], 0, 0)
    expect(emptyRes.success).toBe(false)

    const negQtyRes = await createOrder(
      formData,
      [{ _id: '1', name: 'Produk 1', price: 10000, quantity: -2, image: {} as any, vendorName: 'UMKM' }],
      0,
      6000
    )
    expect(negQtyRes.success).toBe(false)

    const floatQtyRes = await createOrder(
      formData,
      [{ _id: '1', name: 'Produk 1', price: 10000, quantity: 1.5, image: {} as any, vendorName: 'UMKM' }],
      21000,
      6000
    )
    expect(floatQtyRes.success).toBe(false)

    vi.mocked(fetchProductOrderMeta).mockResolvedValueOnce([])
    const fakeProdRes = await createOrder(
      formData,
      [{ _id: '9999', name: 'Palsu', price: 1, quantity: 1, image: {} as any, vendorName: 'X' }],
      6001,
      6000
    )
    expect(fakeProdRes.success).toBe(false)
  })

  it('rejects checkout when product stock is 0 or insufficient', async () => {
    vi.mocked(fetchProductOrderMeta).mockResolvedValueOnce([
      {
        id: 101,
        name: 'Pepes Nila',
        stock: 0,
        vendor: { id: 1, name: 'Ratu Pepes', isOpen: true } as any,
      },
    ])

    const resZero = await createOrder(
      { name: 'Budi', phone: '08123', address: 'Pondokrejo' },
      [{ _id: '101', name: 'Pepes Nila', price: 15000, quantity: 1, image: '' as any, vendorName: 'Ratu Pepes' }],
      21000,
      6000
    )
    expect(resZero.success).toBe(false)
    expect(resZero.error).toMatch(/habis/i)

    vi.mocked(fetchProductOrderMeta).mockResolvedValueOnce([
      {
        id: 102,
        name: 'Snack Box',
        stock: 3,
        vendor: { id: 2, name: 'TT Snack', isOpen: true } as any,
      },
    ])

    const resShort = await createOrder(
      { name: 'Budi', phone: '08123', address: 'Pondokrejo' },
      [{ _id: '102', name: 'Snack Box', price: 10000, quantity: 5, image: '' as any, vendorName: 'TT Snack' }],
      56000,
      6000
    )
    expect(resShort.success).toBe(false)
    expect(resShort.error).toMatch(/tersisa 3/i)
  })

  it('persists storefront buyer price (+kalurahanItemFee) and seller net price separately', async () => {
    vi.mocked(getAppSettings).mockResolvedValueOnce({
      ...(await getAppSettings()),
      defaultShippingFee: 4000,
      courierCommissionAmount: 4000,
      kalurahanFeeAmount: 0,
      kalurahanItemFee: 1500,
    } as any)

    vi.mocked(fetchProductOrderMeta).mockResolvedValueOnce([
      {
        id: 201,
        name: 'Nasi Pecel',
        stock: 10,
        price: 10000,
        vendor: {
          id: 5,
          name: 'Warung Bu Ani',
          phone: '08123456789',
          dusun: 'Jlapan',
          isOpen: true,
          latitude: null,
          longitude: null,
        },
      },
    ])

    const res = await createOrder(
      { name: 'Warga', phone: '08123', address: 'Jlapan', paymentMethod: 'cod' },
      [{ _id: '201', name: 'Nasi Pecel', price: 11500, quantity: 2, image: '' as any, vendorName: 'Warung Bu Ani' }],
      27000,
      4000
    )

    expect(res.success).toBe(true)
    expect(vi.mocked(createProductOrderTx)).toHaveBeenLastCalledWith(
      expect.objectContaining({
        totalAmount: 27000,
        shippingFee: 4000,
        productSubtotal: 20000,
        courierCommissionAmount: 4000,
        kalurahanFeeAmount: 3000,
        items: [
          expect.objectContaining({
            productId: 201,
            price: 11500,
            sellerPrice: 10000,
            quantity: 2,
          }),
        ],
      })
    )
  })

  it('uses Opsi A defaults: pure seller price, shipping 6000 (4000 courier + 2000 kalurahan)', async () => {
    vi.mocked(fetchProductOrderMeta).mockResolvedValueOnce([
      {
        id: 202,
        name: 'Bakmi Godok',
        stock: 10,
        price: 10000,
        vendor: {
          id: 5,
          name: 'Warung Bu Ani',
          phone: '08123456789',
          dusun: 'Jlapan',
          isOpen: true,
          latitude: null,
          longitude: null,
        },
      },
    ])

    const res = await createOrder(
      { name: 'Warga', phone: '08123', address: 'Jlapan', paymentMethod: 'cod' },
      [{ _id: '202', name: 'Bakmi Godok', price: 10000, quantity: 2, image: '' as any, vendorName: 'Warung Bu Ani' }],
      26000,
      6000
    )

    expect(res.success).toBe(true)
    expect(vi.mocked(createProductOrderTx)).toHaveBeenLastCalledWith(
      expect.objectContaining({
        totalAmount: 26000,
        shippingFee: 6000,
        productSubtotal: 20000,
        courierCommissionAmount: 4000,
        kalurahanFeeAmount: 2000,
        items: [
          expect.objectContaining({
            productId: 202,
            price: 10000,
            sellerPrice: 10000,
            quantity: 2,
          }),
        ],
      })
    )
  })
})
