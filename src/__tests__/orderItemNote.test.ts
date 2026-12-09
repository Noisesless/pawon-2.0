import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MAX_ITEM_NOTE_LENGTH, sanitizeItemNote } from '@/lib/orderItemNote'
import {
  formatOrderMessage,
  buildSellerOrderMessage,
  buildCourierOfferMessage,
  buildBuyerStatusMessage,
  __resetWhatsAppStateForTesting,
} from '@/sanity/lib/whatsapp'
import { notifyVendorsGrouped } from '@/lib/orderNotifications'

describe('Order Item Note Helpers & Multi-Vendor Isolation', () => {
  beforeEach(() => {
    __resetWhatsAppStateForTesting()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sanitizes whitespace/newlines and enforces max length on item notes', () => {
    expect(sanitizeItemNote(undefined)).toBeUndefined()
    expect(sanitizeItemNote('   \n\t  ')).toBeUndefined()
    expect(sanitizeItemNote('Paha atas,\n\t pedas   sedang ')).toBe('Paha atas, pedas sedang')

    const longInput = 'a'.repeat(MAX_ITEM_NOTE_LENGTH + 25)
    expect(sanitizeItemNote(longInput)?.length).toBe(MAX_ITEM_NOTE_LENGTH)
  })

  it('includes item notes in order, seller, courier, and buyer WA messages', () => {
    const orderMsg = formatOrderMessage(
      'ORD-NOTE1',
      'Sari',
      '081234567890',
      'Pondokrejo RT 02',
      [{ name: 'Ayam Bakar', quantity: 2, price: 18000, note: 'paha atas, pedas' }],
      36000,
      6000,
      42000,
      'cod'
    )
    expect(orderMsg).toContain('Catatan: paha atas, pedas')

    const sellerMsg = buildSellerOrderMessage({
      baseUrl: 'https://pawon.pondokrejo.id',
      orderNumber: 'ORD-NOTE1',
      customerName: 'Sari',
      items: [{ name: 'Ayam Bakar', quantity: 2, price: 18000, note: 'paha atas, pedas' }],
    })
    expect(sellerMsg).toContain('Catatan: paha atas, pedas')

    const courierMsg = buildCourierOfferMessage({
      baseUrl: 'https://pawon.pondokrejo.id',
      orderNumber: 'ORD-NOTE1',
      courierId: 'c1',
      courierName: 'Adi',
      customerName: 'Sari',
      deliveryAddress: 'Pondokrejo RT 02',
      paymentMethod: 'cod',
      totalAmount: 42000,
      items: [
        {
          name: 'Ayam Bakar',
          quantity: 2,
          price: 18000,
          vendorName: 'Warung Mbah',
          note: 'paha atas, pedas',
        },
      ],
    })
    expect(courierMsg).toContain('Catatan: paha atas, pedas')

    const buyerMsg = buildBuyerStatusMessage({
      baseUrl: 'https://pawon.pondokrejo.id',
      orderNumber: 'ORD-NOTE1',
      customerName: 'Sari',
      headline: 'PESANAN COD DITERIMA',
      body: 'Pesanan Anda diproses.',
      items: [{ name: 'Ayam Bakar', quantity: 2, note: 'paha atas, pedas' }],
    })
    expect(buyerMsg).toContain('Catatan: paha atas, pedas')
  })

  it('isolates per-item notes to their respective vendor WA messages in multi-vendor orders', async () => {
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
        return {
          ok: true,
          json: async () => ({ status: true, id: ['1'] }),
        } as any
      })
    )

    const sellers = await notifyVendorsGrouped(
      'https://pawon.pondokrejo.id',
      'ORD-MULTI1',
      'Budi',
      'Adi',
      [
        {
          name: 'Ayam Bakar',
          quantity: 1,
          price: 18000,
          vendorId: 'v-a',
          vendorName: 'Warung Ayam',
          vendorPhone: '081111111111',
          note: 'paha atas pedas',
        },
        {
          name: 'Es Teh',
          quantity: 2,
          price: 4000,
          vendorId: 'v-b',
          vendorName: 'Warung Minum',
          vendorPhone: '082222222222',
          note: 'sedikit es',
        },
      ],
      '089999999999',
      false
    )

    expect(sellers).toEqual(['Warung Ayam', 'Warung Minum'])
    expect(sent).toHaveLength(2)

    const msgWarungA = sent.find((s) => s.target === '6281111111111')!.message
    const msgWarungB = sent.find((s) => s.target === '6282222222222')!.message

    expect(msgWarungA).toContain('Ayam Bakar')
    expect(msgWarungA).toContain('Catatan: paha atas pedas')
    expect(msgWarungA).not.toContain('sedikit es')

    expect(msgWarungB).toContain('Es Teh')
    expect(msgWarungB).toContain('Catatan: sedikit es')
    expect(msgWarungB).not.toContain('paha atas pedas')
  })
})
