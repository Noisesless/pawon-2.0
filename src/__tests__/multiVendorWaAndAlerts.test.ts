import { describe, expect, it } from 'vitest'
import {
  buildOrderActionUrl,
  createOrderActionToken,
  verifyOrderActionToken,
} from '@/lib/actionToken'
import { buildSellerOrderMessage } from '@/lib/whatsapp'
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
