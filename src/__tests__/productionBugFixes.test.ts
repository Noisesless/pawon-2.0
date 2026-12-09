import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { evaluateProductOrderTransition } from '@/lib/orderStatus'
import {
  hasAssignedCourier,
  isCourierConfirmedForOrder,
  isOrderLockingCourier,
  findCourierBlockingOrder,
  getCourierBusyOrderMap,
  pickNextRoundRobinCourier,
} from '@/lib/courierAssigner'
import { sanitizeSlug, normalizeSlugSegments } from '@/lib/slug'
import {
  sendWhatsAppNotification,
  __resetWhatsAppStateForTesting,
} from '@/sanity/lib/whatsapp'

describe('Production Bug-Fix Regression Helpers', () => {
  beforeEach(() => {
    __resetWhatsAppStateForTesting()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('prevents monotonic status regression while allowing courier accept after seller ready', () => {
    // Late seller 'shipped' link after courier already moved to 'delivering' (ORD-12NXWB22V bug)
    const regressDelivering = evaluateProductOrderTransition({
      currentStatus: 'delivering',
      nextStatus: 'shipped',
      role: 'seller',
      courierOfferedAt: null,
    })
    expect(regressDelivering.allowed).toBe(false)

    // Seller cancellation after items are already on delivery
    const cancelDelivering = evaluateProductOrderTransition({
      currentStatus: 'delivering',
      nextStatus: 'cancelled',
      role: 'seller',
    })
    expect(cancelDelivering.allowed).toBe(false)

    // Courier accepts after seller already clicked 'Pesanan Siap' ('shipped')
    const acceptAfterReady = evaluateProductOrderTransition({
      currentStatus: 'shipped',
      nextStatus: 'accepted',
      role: 'courier',
      courierOfferedAt: '2026-12-08T10:00:00.000Z',
    })
    expect(acceptAfterReady.allowed).toBe(true)
    expect(acceptAfterReady.effectiveStatus).toBe('shipped')

    // Forward step accepted -> delivering
    const forward = evaluateProductOrderTransition({
      currentStatus: 'accepted',
      nextStatus: 'delivering',
      role: 'courier',
    })
    expect(forward.allowed).toBe(true)
    expect(forward.effectiveStatus).toBe('delivering')
  })

  it('distinguishes assigned/queued courier visibility from confirmed courier status', () => {
    const queuedOrder = {
      status: 'processing',
      courier: { name: 'Mas Bagus' },
      courierOfferedAt: '2026-12-08T10:00:00.000Z',
    }
    expect(hasAssignedCourier(queuedOrder)).toBe(true)
    expect(isCourierConfirmedForOrder(queuedOrder)).toBe(false)

    const confirmedOrder = {
      status: 'accepted',
      courier: { name: 'Mas Bagus' },
      courierOfferedAt: null,
    }
    expect(hasAssignedCourier(confirmedOrder)).toBe(true)
    expect(isCourierConfirmedForOrder(confirmedOrder)).toBe(true)

    const cancelledOrder = {
      status: 'cancelled',
      courier: { name: 'Mas Bagus' },
    }
    expect(hasAssignedCourier(cancelledOrder)).toBe(false)
  })

  it('sanitizes slashes in new slugs and decodes legacy multi-segment slugs', () => {
    const clean1 = sanitizeSlug('Tempura Geprek/Ori', true)
    expect(clean1).not.toContain('/')
    expect(clean1).toMatch(/^tempura-geprek-ori-[a-z0-9]+$/)

    const clean2 = sanitizeSlug('Nasi Chiken Katsu / Katsu Geprek', false)
    expect(clean2).toBe('nasi-chiken-katsu-katsu-geprek')

    expect(normalizeSlugSegments(['tempura-geprek', 'ori-5ue3b'])).toBe(
      'tempura-geprek/ori-5ue3b'
    )
    expect(normalizeSlugSegments(['nasi-chiken-katsu-', '-katsu-geprek-zil47'])).toBe(
      'nasi-chiken-katsu-/-katsu-geprek-zil47'
    )
  })

  it('sends Fonnte human-like typing params, enforces 60s dedup, and spaces queued sends', async () => {
    process.env.FONNTE_TOKEN = 'dummy-token'
    const calls: Array<{ body: URLSearchParams; at: number }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        calls.push({
          body: init.body as URLSearchParams,
          at: Date.now(),
        })
        return {
          ok: true,
          json: async () => ({ status: true, id: ['123'] }),
        } as any
      })
    )

    const res1 = await sendWhatsAppNotification('08123456789', 'Tes Pesan Aman')
    expect(res1.success).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0].body.get('typing')).toBe('true')
    expect(calls[0].body.get('duration')).toBe('2')
    expect(calls[0].body.get('delay')).toBe('2-5')
    expect(calls[0].body.get('countryCode')).toBe('62')

    // Identical payload within 60s window deduplicates without calling fetch again
    const resDup = await sendWhatsAppNotification('08123456789', 'Tes Pesan Aman')
    expect(resDup.success).toBe(true)
    expect((resDup as any).deduplicated).toBe(true)
    expect(calls).toHaveLength(1)

    // Different message enforces >= 600ms queue gap
    const res2 = await sendWhatsAppNotification('08123456789', 'Tes Pesan Kedua')
    expect(res2.success).toBe(true)
    expect(calls).toHaveLength(2)
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(550)
  })

  it('locks busy couriers from Round-Robin & second orders until delivered', async () => {
    expect(
      isOrderLockingCourier({
        _id: 'ord-1',
        status: 'accepted',
        courier: { _ref: 'c-1' },
      })
    ).toBe(true)
    expect(
      isOrderLockingCourier({
        _id: 'ord-1b',
        status: 'processing',
        courierOfferedAt: null,
        courier: { _ref: 'c-1' },
      })
    ).toBe(true)
    // Offered (unaccepted) orders or already delivered orders do NOT lock the courier
    expect(
      isOrderLockingCourier({
        _id: 'ord-2',
        status: 'processing',
        courierOfferedAt: '2026-12-09T03:00:00.000Z',
        courier: { _ref: 'c-1' },
      })
    ).toBe(false)
    expect(
      isOrderLockingCourier({
        _id: 'ord-3',
        status: 'delivered',
        courier: { _ref: 'c-1' },
      })
    ).toBe(false)

    const mockOrders = [
      {
        _id: 'ord-active',
        orderNumber: 'ORD-ACT1',
        status: 'delivering',
        orderCategory: 'product',
        courierId: 'c-busy',
      },
      {
        _id: 'ord-delivered',
        orderNumber: 'ORD-DEL1',
        status: 'delivered',
        orderCategory: 'product',
        courierId: 'c-free',
      },
    ]

    expect(findCourierBlockingOrder(mockOrders, 'c-busy')?.orderNumber).toBe('ORD-ACT1')
    expect(findCourierBlockingOrder(mockOrders, 'c-free')).toBeNull()
    expect(getCourierBusyOrderMap(mockOrders).has('c-busy')).toBe(true)
    expect(getCourierBusyOrderMap(mockOrders).has('c-free')).toBe(false)

    const mockClient: any = {
      fetch: vi.fn(async (query: string) => {
        if (query.includes('_type == "courier"')) {
          return [
            {
              _id: 'c-busy',
              name: 'Kurir Sibuk',
              phone: '62811111111',
              isActive: true,
              status: 'active',
              lastAssignedAt: '2026-12-01T00:00:00.000Z',
            },
            {
              _id: 'c-free',
              name: 'Kurir Kosong',
              phone: '62822222222',
              isActive: true,
              status: 'active',
              lastAssignedAt: '2026-12-08T00:00:00.000Z',
            },
          ]
        }
        return mockOrders
      }),
      patch: vi.fn(() => ({
        set: () => ({ commit: async () => ({}) }),
      })),
    }

    // Even with oldest lastAssignedAt, busy courier is skipped by Round-Robin
    const rr1 = await pickNextRoundRobinCourier(mockClient, [])
    expect(rr1.courier?._id).toBe('c-free')
    expect(rr1.busyCount).toBe(1)

    // When only busy courier remains (idle courier excluded), Round-Robin returns null
    const rr2 = await pickNextRoundRobinCourier(mockClient, ['c-free'])
    expect(rr2.courier).toBeNull()

    // Explicit Admin override still allows selecting busy courier when conscious
    const rrAdmin = await pickNextRoundRobinCourier(mockClient, [], 'c-busy')
    expect(rrAdmin.courier?._id).toBe('c-busy')
  })
})
