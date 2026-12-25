import { describe, expect, it, vi, afterEach } from 'vitest'
import {
  buildOrderActionUrl,
  createOrderActionToken,
  verifyOrderActionToken,
} from '@/lib/actionToken'
import { buildSellerOrderMessage } from '@/lib/whatsapp'
import {
  notifyCourierOrderReadyAfterPartialCancel,
  notifyVendorsGrouped,
} from '@/lib/orderNotifications'
import { collectNewOrderIds } from '@/lib/orderAlertSound'
import { hashPushEndpoint, isValidPushEndpoint } from '@/lib/webPush'

describe('Multi-vendor WA action tokens & message scoping (ISS-060)', () => {
  it('binds vendorId into HMAC action tokens while staying backward-compatible without vendorId', () => {
    const legacyToken = createOrderActionToken('ORD-TEST1', 'seller', 'cancelled')
    expect(verifyOrderActionToken(legacyToken, 'ORD-TEST1', 'seller', 'cancelled')).toBe(true)
    expect(
      verifyOrderActionToken(legacyToken, 'ORD-TEST1', 'seller', 'cancelled', undefined, '17')
    ).toBe(false)

    const vendor17Token = createOrderActionToken(
      'ORD-TEST1',
      'seller',
      'cancelled',
      undefined,
      '17'
    )
    expect(
      verifyOrderActionToken(vendor17Token, 'ORD-TEST1', 'seller', 'cancelled', undefined, '17')
    ).toBe(true)
    expect(
      verifyOrderActionToken(vendor17Token, 'ORD-TEST1', 'seller', 'cancelled', undefined, '14')
    ).toBe(false)

    const url = buildOrderActionUrl('https://pawon.pondokrejo.id', {
      orderNumber: 'ORD-TEST1',
      role: 'seller',
      status: 'shipped',
      label: 'Barang Toko Saya Siap Diambil',
      vendorId: '17',
    })
    const parsed = new URL(url)
    expect(parsed.searchParams.get('vendorId')).toBe('17')
    expect(parsed.searchParams.get('k')).toBe(
      createOrderActionToken('ORD-TEST1', 'seller', 'shipped', undefined, '17')
    )
  })

  it('includes vendorId and multi-vendor warning in seller WA messages', () => {
    const multiMsg = buildSellerOrderMessage({
      baseUrl: 'https://pawon.pondokrejo.id',
      orderNumber: 'ORD-MULTI',
      customerName: 'Bu Milla',
      vendorId: '17',
      vendorCount: 2,
      items: [{ name: 'Bakmi Godok', quantity: 2, price: 15000 }],
    })
    expect(multiMsg).toContain('vendorId=17')
    expect(multiMsg).toContain('gabungan dari 2 toko')
    expect(multiMsg).toContain('Batalkan Barang Toko Saya')

    const singleMsg = buildSellerOrderMessage({
      baseUrl: 'https://pawon.pondokrejo.id',
      orderNumber: 'ORD-SINGLE',
      customerName: 'Budi',
      vendorId: '14',
      vendorCount: 1,
      items: [{ name: 'Es Ubi Ungu', quantity: 1, price: 7000 }],
    })
    expect(singleMsg).toContain('vendorId=14')
    expect(singleMsg).not.toContain('gabungan dari')
    expect(singleMsg).toContain('Stok Kosong / Batalkan Pesanan')
  })
})

describe('In-app order alerts & Web Push guards (ISS-061)', () => {
  it('ignores initial load IDs as baseline and only flags newly arrived orders', () => {
    const seen = new Set<string>()
    expect(collectNewOrderIds(seen, ['ORD-1', 'ORD-2'], false)).toEqual([])
    expect(collectNewOrderIds(seen, ['ORD-1', 'ORD-2'], true)).toEqual([])
    expect(collectNewOrderIds(seen, ['ORD-1', 'ORD-2', 'ORD-3'], true)).toEqual(['ORD-3'])
    expect(collectNewOrderIds(seen, ['ORD-3'], true)).toEqual([])
  })

  it('validates HTTPS push endpoints and hashes deterministically', () => {
    expect(isValidPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123')).toBe(true)
    expect(isValidPushEndpoint('http://insecure.example.com/push')).toBe(false)
    expect(isValidPushEndpoint('javascript:alert(1)')).toBe(false)
    expect(isValidPushEndpoint('')).toBe(false)
    const h1 = hashPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123')
    const h2 = hashPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123')
    expect(h1).toBe(h2)
    expect(h1).toHaveLength(64)
  })
})

describe('Multi-vendor edge-case notification regressions', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('sends distinct vendorId WA links even when two vendor accounts share the same phone', async () => {
    process.env.FONNTE_TOKEN = 'dummy-token'
    const sent: Array<{ target: string; message: string }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const params = init.body as URLSearchParams
        sent.push({
          target: params.get('target') || '',
          message: params.get('message') || '',
        })
        return { ok: true, json: async () => ({ status: true, id: ['1'] }) } as any
      })
    )

    await notifyVendorsGrouped(
      'https://pawon.pondokrejo.id',
      'ORD-SHARED-PHONE',
      'Rina',
      'Adi',
      [
        {
          name: 'Nasi Goreng',
          quantity: 1,
          price: 15000,
          vendorId: '101',
          vendorName: 'Warung Satu',
          vendorPhone: '081234567890',
        },
        {
          name: 'Es Jeruk',
          quantity: 1,
          price: 5000,
          vendorId: '102',
          vendorName: 'Warung Dua',
          vendorPhone: '6281234567890',
        },
      ],
      '089999999999',
      false
    )

    expect(sent).toHaveLength(2)
    expect(sent[0].message).toContain('vendorId=101')
    expect(sent[1].message).toContain('vendorId=102')
  })

  it('sends courier pickup link when partial cancel promotes order to shipped (accepted vs offered)', async () => {
    process.env.FONNTE_TOKEN = 'dummy-token'
    const sent: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const params = init.body as URLSearchParams
        sent.push(params.get('message') || '')
        return { ok: true, json: async () => ({ status: true, id: ['2'] }) } as any
      })
    )

    await notifyCourierOrderReadyAfterPartialCancel({
      baseUrl: 'https://pawon.pondokrejo.id',
      order: {
        orderNumber: 'ORD-PROMO-1',
        customerName: 'Siti',
        deliveryAddress: 'Glagahombo',
        paymentMethod: 'cod',
        totalAmount: 21000,
        productSubtotal: 15000,
        courierOfferedAt: null,
        courier: { _id: '4', name: 'Adi', phone: '081111222233' },
        items: [{ quantity: 1, price: 15000, sellerPrice: 15000, product: { name: 'Bakmi', vendor: { name: 'Warung A' } } }],
      },
      cancelledCount: 1,
      reason: 'Stok habis',
    })

    await notifyCourierOrderReadyAfterPartialCancel({
      baseUrl: 'https://pawon.pondokrejo.id',
      order: {
        orderNumber: 'ORD-PROMO-2',
        customerName: 'Siti',
        deliveryAddress: 'Glagahombo',
        paymentMethod: 'qris',
        totalAmount: 21000,
        productSubtotal: 15000,
        courierOfferedAt: new Date().toISOString(),
        courier: { _id: '4', name: 'Adi', phone: '081111222233' },
        items: [{ quantity: 1, price: 15000, sellerPrice: 15000, product: { name: 'Bakmi', vendor: { name: 'Warung A' } } }],
      },
      cancelledCount: 1,
      reason: 'Stok habis',
    })

    expect(sent).toHaveLength(2)
    expect(sent[0]).toContain('status=delivering')
    expect(sent[0]).toContain('1 item dibatalkan (Stok habis)')
    expect(sent[1]).toContain('status=accepted')
    expect(sent[1]).toContain('status=reject')
  })
})
