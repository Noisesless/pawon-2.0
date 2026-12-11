import { describe, it, expect, vi } from 'vitest'
import { createOrder } from './order'
import { DEFAULT_PAWON_STATIC_QRIS } from '@/lib/qrisEngine'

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
    const formData = {
      name: 'Budi',
      phone: '08123',
      address: 'Pondokrejo'
    }
    const items = [
      { _id: 'p1', name: 'Produk 1', price: 10000, quantity: 2, image: {} as any, vendorName: 'UMKM' }
    ]
    
    const result = await createOrder(formData, items, 25000, 5000)
    
    expect(result.success).toBe(true)
    expect(result.orderNumber).toMatch(/^ORD-/)
    expect(result.orderId).toBe('mock-order-id')
  })
})
