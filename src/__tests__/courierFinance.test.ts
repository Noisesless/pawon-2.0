import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  DEFAULT_FINANCE_CONFIG,
  toStorefrontProductPrice,
  assignOrderSettlementPeriodKey,
  isCutoffPassedForPeriod,
  isOrderEligibleForCashLedger,
  computeOrderFinanceSnapshot,
  computeCourierLedgerSummary,
} from '@/lib/courierFinanceEngine'
import { syncDailyCourierSettlements } from '@/lib/courierSettlementSync'
import { buildCourierNextStepMessage } from '@/lib/whatsapp'

const mockOutbox: Array<{ target: string; message: string }> = []

vi.mock('@/lib/whatsapp', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/whatsapp')>()
  return {
    ...actual,
    sendWhatsAppNotification: vi.fn(async (target: string, message: string) => {
      mockOutbox.push({ target, message })
      return { success: true }
    }),
  }
})

// ---------------------------------------------------------------------------
// Fase 3 (ADR-008): syncDailyCourierSettlements kini membaca/menulis lewat
// layer repository SQL (Drizzle). Mock di atas Map in-memory dengan struktur
// dokumen yang sama agar alur cutoff 16.00 WIB, warning 24j, blokir 48j tetap
// teruji tanpa koneksi MySQL.
// ---------------------------------------------------------------------------
const financeStore = vi.hoisted(() => ({
  map: new Map<string, any>(),
  seq: { value: 0 },
}))

vi.mock('@/db/queries', async () => {
  const actual = await vi.importActual<typeof import('@/db/queries')>('@/db/queries')
  return {
    ...actual,
    getAppSettings: vi.fn(async () => {
      const s: any = Array.from(financeStore.map.values()).find(
        (d) => d._type === 'appSettings'
      )
      return {
        adminPhone: s?.adminPhone ?? null,
        defaultShippingFee: Number(s?.defaultShippingFee ?? 6000),
        courierCommissionAmount: Number(s?.courierCommissionAmount ?? 4000),
        kalurahanFeeAmount: Number(s?.kalurahanFeeAmount ?? 2000),
        defaultCourierFloatCash: Number(s?.defaultCourierFloatCash ?? 100000),
        dailySettlementCutoffHour: Number(s?.dailySettlementCutoffHour ?? 16),
        maxSettlementDelayHours: Number(s?.maxSettlementDelayHours ?? 48),
        financeLedgerStartedAt: s?.financeLedgerStartedAt ?? null,
        isSopAutoEnabled: s?.isSopAutoEnabled !== false,
      }
    }),
  }
})

vi.mock('@/db/orderRepository', () => ({
  fetchSettlementCouriers: async () =>
    Array.from(financeStore.map.values())
      .filter((d: any) => d._type === 'courier')
      .map((d: any) => ({
        _id: d._id,
        name: d.name,
        phone: d.phone,
        isActive: d.isActive !== false,
        status: d.status || 'active',
        customFloatCash: typeof d.customFloatCash === 'number' ? d.customFloatCash : null,
        isSettlementBlocked: !!d.isSettlementBlocked,
      })),
  fetchUnsettledCompletedOrders: async () =>
    Array.from(financeStore.map.values())
      .filter(
        (d: any) =>
          d._type === 'order' &&
          d.status === 'completed' &&
          !d.settlementId &&
          d.courier?._ref
      )
      .map((d: any) => ({
        _id: d._id,
        orderNumber: d.orderNumber,
        orderCategory: d.orderCategory || 'product',
        paymentMethod: d.paymentMethod,
        totalAmount: Number(d.totalAmount || 0),
        shippingFee: d.shippingFee ?? null,
        productSubtotal: d.productSubtotal ?? null,
        courierCommissionAmount: d.courierCommissionAmount ?? null,
        kalurahanFeeAmount: d.kalurahanFeeAmount ?? null,
        exceededFloatCash: !!d.exceededFloatCash,
        completedAt: d.completedAt ?? null,
        _updatedAt: d._updatedAt ?? null,
        _createdAt: d._createdAt ?? null,
        courierId: d.courier._ref,
        items: (d.items || []).map((it: any) => ({
          price: Number(it.price || 0),
          quantity: Number(it.quantity || 1),
        })),
      })),
  fetchActiveSettlements: async () =>
    Array.from(financeStore.map.values())
      .filter((d: any) => d._type === 'courierSettlement' && d.status !== 'settled')
      .map((d: any) => ({
        _id: d._id,
        legacyId: d.legacyId ?? null,
        periodKey: d.periodKey,
        courierId: d.courierId ?? null,
        courierName: d.courierName ?? null,
        courierPhone: d.courierPhone ?? null,
        cutoffAt: d.cutoffAt ?? null,
        dueAt: d.dueAt ?? null,
        openingFloatCash: d.openingFloatCash ?? null,
        orderCount: d.orderCount ?? 0,
        orderNumbers: d.orderNumbers ?? [],
        codOrderTotal: d.codOrderTotal ?? null,
        qrisOrderTotal: d.qrisOrderTotal ?? null,
        sellerCashPaid: d.sellerCashPaid ?? null,
        courierCommissionTotal: d.courierCommissionTotal ?? null,
        kalurahanFeeTotal: d.kalurahanFeeTotal ?? null,
        endingCashInHand: d.endingCashInHand ?? null,
        kurirOutOfPocket: d.kurirOutOfPocket ?? null,
        netContinueNextDay: d.netContinueNextDay ?? null,
        netFullClose: d.netFullClose ?? null,
        status: d.status,
        warning24SentAt: d.warning24SentAt ?? null,
        blocked48SentAt: d.blocked48SentAt ?? null,
      })),
  insertCourierSettlement: async (input: any) => {
    const id = `settle-${++financeStore.seq.value}`
    financeStore.map.set(input.legacyId, {
      _id: id,
      _type: 'courierSettlement',
      legacyId: input.legacyId,
      periodKey: input.periodKey,
      courierId: String(input.courierId),
      courierName: input.courierName,
      courierPhone: input.courierPhone,
      cutoffAt: input.cutoffAt.toISOString(),
      dueAt: input.dueAt.toISOString(),
      openingFloatCash: input.openingFloatCash,
      orderCount: input.orderCount,
      orderNumbers: input.orderNumbers,
      codOrderTotal: input.codOrderTotal,
      qrisOrderTotal: input.qrisOrderTotal,
      sellerCashPaid: input.sellerCashPaid,
      courierCommissionTotal: input.courierCommissionTotal,
      kalurahanFeeTotal: input.kalurahanFeeTotal,
      endingCashInHand: input.endingCashInHand,
      kurirOutOfPocket: input.kurirOutOfPocket,
      netContinueNextDay: input.netContinueNextDay,
      netFullClose: input.netFullClose,
      status: input.status,
      warning24SentAt: null,
      blocked48SentAt: null,
    })
    return id
  },
  attachSettlementToOrders: async (settlementId: string, orderIds: Array<string | number>) => {
    for (const oid of orderIds) {
      const doc = financeStore.map.get(String(oid))
      if (doc) {
        doc.settlementId = String(settlementId)
        financeStore.map.set(String(oid), doc)
      }
    }
  },
  updateSettlementFields: async (settlementDbId: string | number, fields: any) => {
    const doc = Array.from(financeStore.map.values()).find(
      (d: any) => d._id === String(settlementDbId)
    )
    if (!doc) return
    if (fields.status !== undefined) doc.status = fields.status
    if ('warning24SentAt' in fields) doc.warning24SentAt = fields.warning24SentAt ?? null
    if ('blocked48SentAt' in fields) doc.blocked48SentAt = fields.blocked48SentAt ?? null
  },
  setCourierSettlementBlocked: async (courierId: string | number, blocked: boolean, reason: string) => {
    const doc = financeStore.map.get(String(courierId))
    if (!doc) return
    doc.isSettlementBlocked = blocked
    doc.settlementBlockedReason = blocked ? reason : ''
  },
}))

describe('Courier 1-Link & Finance Kas Engine (6000 = 4000 Kurir + 2000 Kalurahan)', () => {
  beforeEach(() => {
    mockOutbox.length = 0
    financeStore.map.clear()
    financeStore.seq.value = 0
  })

  it('1. Mengirim tepat 1 tautan Ambil & Mulai Antar setelah kurir Terima Order', () => {
    const msg = buildCourierNextStepMessage({
      baseUrl: 'https://pawon.pondokrejo.id',
      orderNumber: 'ORD-TEST01',
      courierId: 'cour-1',
      courierName: 'Rangga',
      stage: 'accepted',
      customerName: 'Ibu Ani',
      deliveryAddress: 'Dusun Glagah',
    })
    const actionMatches = msg.match(/\/order\/ORD-TEST01\/action\?/g) || []
    expect(actionMatches.length).toBe(1)
    expect(msg).toContain('status=delivering')
    expect(msg).not.toContain('status=shipped')
    expect(msg).toContain('Barang Diambil & Mulai Jalan Antar ke Pembeli')
  })

  it('2. Menghitung COD normal & COD besar dengan dana talangan kurir secara akurat', () => {
    const normalOrder = {
      orderNumber: 'ORD-COD1',
      orderCategory: 'product',
      paymentMethod: 'cod',
      totalAmount: 46000,
      shippingFee: 6000,
      items: [{ price: 40000, quantity: 1 }],
    }
    const ledgerNormal = computeCourierLedgerSummary([normalOrder], 100000, DEFAULT_FINANCE_CONFIG)
    expect(ledgerNormal.sellerCashPaid).toBe(40000)
    expect(ledgerNormal.codOrderTotal).toBe(46000)
    expect(ledgerNormal.courierCommissionTotal).toBe(4000)
    expect(ledgerNormal.kalurahanFeeTotal).toBe(2000)
    expect(ledgerNormal.endingCashInHand).toBe(106000)
    expect(ledgerNormal.netContinueNextDay).toBe(2000)
    expect(ledgerNormal.netFullClose).toBe(102000)
    expect(ledgerNormal.hasTalanganOrder).toBe(false)

    // COD melebihi kas 100rb (barang 150rb + ongkir 6rb = 156rb)
    const bigCodOrder = {
      orderNumber: 'ORD-COD-BIG',
      orderCategory: 'product',
      paymentMethod: 'cod',
      totalAmount: 156000,
      shippingFee: 6000,
      items: [{ price: 150000, quantity: 1 }],
    }
    const snapBig = computeOrderFinanceSnapshot(bigCodOrder, DEFAULT_FINANCE_CONFIG, 100000)
    expect(snapBig.exceededFloatCash).toBe(true)

    const ledgerBig = computeCourierLedgerSummary([bigCodOrder], 100000, DEFAULT_FINANCE_CONFIG)
    expect(ledgerBig.hasTalanganOrder).toBe(true)
    expect(ledgerBig.netContinueNextDay).toBe(2000)
    expect(ledgerBig.netFullClose).toBe(102000)
  })

  it('3. Menghitung QRIS + kurir bayar vendor pakai kas & dana talangan pribadi', () => {
    const qrisOrders = [
      {
        orderNumber: 'ORD-Q1',
        orderCategory: 'product',
        paymentMethod: 'qris',
        totalAmount: 86000,
        shippingFee: 6000,
        items: [{ price: 80000, quantity: 1 }],
      },
      {
        orderNumber: 'ORD-Q2',
        orderCategory: 'product',
        paymentMethod: 'qris',
        totalAmount: 76000,
        shippingFee: 6000,
        items: [{ price: 70000, quantity: 1 }],
      },
    ]

    const ledger = computeCourierLedgerSummary(qrisOrders, 100000, DEFAULT_FINANCE_CONFIG)
    expect(ledger.sellerCashPaid).toBe(150000)
    expect(ledger.qrisOrderTotal).toBe(162000)
    expect(ledger.codOrderTotal).toBe(0)
    expect(ledger.courierCommissionTotal).toBe(8000)
    expect(ledger.kalurahanFeeTotal).toBe(4000)
    // Kas 100rb habis + talangan pribadi 50rb -> endingCashInHand = -50000
    expect(ledger.endingCashInHand).toBe(-50000)
    expect(ledger.kurirOutOfPocket).toBe(50000)
    // Refill lanjut kas besok: Admin bayar 158rb (100rb kas + 50rb ganti talangan + 8rb upah)
    expect(ledger.netContinueNextDay).toBe(-158000)
    // Tutup kas penuh: Admin ganti talangan + upah = 58rb
    expect(ledger.netFullClose).toBe(-58000)
  })

  it('4. Cutoff harian 16.00 WIB memisahkan order sebelum vs sesudah 16.00 WIB', () => {
    // 25 Nov 2026 15:59 WIB = 08:59 UTC -> periode 2026-11-25
    expect(assignOrderSettlementPeriodKey('2026-11-25T08:59:00.000Z', 16)).toBe('2026-11-25')
    // 25 Nov 2026 16:00 WIB = 09:00 UTC -> periode 2026-11-26
    expect(assignOrderSettlementPeriodKey('2026-11-25T09:00:00.000Z', 16)).toBe('2026-11-26')

    expect(
      isCutoffPassedForPeriod('2026-11-25', new Date('2026-11-25T08:59:59.000Z').getTime(), 16)
    ).toBe(false)
    expect(
      isCutoffPassedForPeriod('2026-11-25', new Date('2026-11-25T09:00:00.000Z').getTime(), 16)
    ).toBe(true)
  })

  it('5. Otomatis buat rekap 16.00, kirim peringatan 24j, dan blokir antrean kurir > 48j (2x24 jam)', async () => {
    const db = financeStore.map
    db.set(
      'appSettings',
      {
        _id: 'appSettings',
        _type: 'appSettings',
        adminPhone: '+62895325586281',
        defaultShippingFee: 6000,
        courierCommissionAmount: 4000,
        kalurahanFeeAmount: 2000,
        defaultCourierFloatCash: 100000,
        dailySettlementCutoffHour: 16,
        maxSettlementDelayHours: 48,
      }
    )
    // NOTE: id numerik — layer SQL memakai PK int; id string lama ('courier-telat')
    // akan menjadi NaN saat Number() dan merusak settlement.
    db.set(
      '1',
      {
        _id: '1',
        _type: 'courier',
        name: 'Kurir Telat',
        phone: '628111111111',
        isActive: true,
        status: 'active',
        isSettlementBlocked: false,
        lastAssignedAt: '2026-11-20T00:00:00.000Z',
      }
    )
    db.set(
      '2',
      {
        _id: '2',
        _type: 'courier',
        name: 'Kurir Tertib',
        phone: '628222222222',
        isActive: true,
        status: 'active',
        isSettlementBlocked: false,
        lastAssignedAt: '2026-11-24T00:00:00.000Z',
      }
    )
    db.set('ord-1', {
      _id: 'ord-1',
      _type: 'order',
      orderNumber: 'ORD-HARI1',
      orderCategory: 'product',
      status: 'completed',
      paymentMethod: 'cod',
      totalAmount: 46000,
      shippingFee: 6000,
      productSubtotal: 40000,
      courierCommissionAmount: 4000,
      kalurahanFeeAmount: 2000,
      completedAt: '2026-11-25T06:00:00.000Z', // 13:00 WIB -> periode 2026-11-25
      courier: { _type: 'reference', _ref: '1' },
      items: [{ price: 40000, quantity: 1 }],
    })

    // T0 = 25 Nov 2026 16:05 WIB -> buat rekap
    const res1 = await syncDailyCourierSettlements({
      nowMs: new Date('2026-11-25T09:05:00.000Z').getTime(),
      dryRun: false,
    })
    expect(res1.createdCount).toBe(1)
    expect(db.get('settlement-1-2026-11-25').netContinueNextDay).toBe(2000)

    // T + 25 jam (26 Nov 17:00 WIB) -> overdue_warning (>24 jam)
    const res2 = await syncDailyCourierSettlements({
      nowMs: new Date('2026-11-26T10:00:00.000Z').getTime(),
      dryRun: false,
    })
    expect(res2.warnedCount).toBe(1)
    expect(db.get('settlement-1-2026-11-25').status).toBe('overdue_warning')

    // T + 49 jam (27 Nov 17:00 WIB) -> blocked_overdue (>48 jam / 2x24 jam)
    const res3 = await syncDailyCourierSettlements({
      nowMs: new Date('2026-11-27T10:00:00.000Z').getTime(),
      dryRun: false,
    })
    expect(res3.blockedCount).toBe(1)
    expect(db.get('1').isSettlementBlocked).toBe(true)

    // Order lama sebelum financeLedgerStartedAt otomatis diabaikan
    expect(
      isOrderEligibleForCashLedger(
        { completedAt: '2026-06-09T09:00:00.000Z' },
        '2026-11-25T06:35:00.000Z'
      )
    ).toBe(false)
    expect(
      isOrderEligibleForCashLedger(
        { completedAt: '2026-11-25T06:40:00.000Z' },
        '2026-11-25T06:35:00.000Z'
      )
    ).toBe(true)
  })

  it('5. Default skema Opsi A (harga etalase = harga penjual, ongkir 6.000 = 4.000 kurir + 2.000 kas) & kompatibilitas fee item', () => {
    expect(DEFAULT_FINANCE_CONFIG.defaultShippingFee).toBe(6000)
    expect(DEFAULT_FINANCE_CONFIG.courierCommissionAmount).toBe(4000)
    expect(DEFAULT_FINANCE_CONFIG.kalurahanFeeAmount).toBe(2000)
    expect(DEFAULT_FINANCE_CONFIG.kalurahanItemFee).toBe(0)
    expect(toStorefrontProductPrice(10000, DEFAULT_FINANCE_CONFIG.kalurahanItemFee)).toBe(10000)

    const opsiAOrder = {
      orderNumber: 'ORD-OPSI-A',
      orderCategory: 'product',
      paymentMethod: 'cod',
      totalAmount: 26000, // 2 x 10.000 + 6.000 ongkir
      shippingFee: 6000,
      items: [{ price: 10000, sellerPrice: 10000, quantity: 2 }],
    }
    const opsiALedger = computeCourierLedgerSummary([opsiAOrder], 100000, DEFAULT_FINANCE_CONFIG)
    expect(opsiALedger.sellerCashPaid).toBe(20000)
    expect(opsiALedger.codOrderTotal).toBe(26000)
    expect(opsiALedger.courierCommissionTotal).toBe(4000)
    expect(opsiALedger.kalurahanFeeTotal).toBe(2000)
    expect(opsiALedger.endingCashInHand).toBe(106000)

    const customItemFeeCfg = {
      ...DEFAULT_FINANCE_CONFIG,
      defaultShippingFee: 4000,
      kalurahanFeeAmount: 0,
      kalurahanItemFee: 1500,
    }
    expect(toStorefrontProductPrice(10000, 1500)).toBe(11500)

    const codOrder = {
      orderNumber: 'ORD-NEW-COD',
      orderCategory: 'product',
      paymentMethod: 'cod',
      totalAmount: 27000, // 2 x 11.500 + 4.000 ongkir
      shippingFee: 4000,
      items: [{ price: 11500, sellerPrice: 10000, quantity: 2 }],
    }
    const codLedger = computeCourierLedgerSummary([codOrder], 100000, customItemFeeCfg)
    expect(codLedger.sellerCashPaid).toBe(20000)
    expect(codLedger.codOrderTotal).toBe(27000)
    expect(codLedger.courierCommissionTotal).toBe(4000)
    expect(codLedger.kalurahanFeeTotal).toBe(3000)
    expect(codLedger.endingCashInHand).toBe(107000)
    expect(codLedger.netContinueNextDay).toBe(3000)
    expect(codLedger.netFullClose).toBe(103000)

    const qrisOrder = {
      orderNumber: 'ORD-NEW-QRIS',
      orderCategory: 'product',
      paymentMethod: 'qris',
      totalAmount: 27000,
      shippingFee: 4000,
      items: [{ price: 11500, sellerPrice: 10000, quantity: 2 }],
    }
    const qrisLedger = computeCourierLedgerSummary([qrisOrder], 100000, customItemFeeCfg)
    expect(qrisLedger.sellerCashPaid).toBe(20000)
    expect(qrisLedger.qrisOrderTotal).toBe(27000)
    expect(qrisLedger.courierCommissionTotal).toBe(4000)
    expect(qrisLedger.kalurahanFeeTotal).toBe(3000)
    expect(qrisLedger.endingCashInHand).toBe(80000)
    expect(qrisLedger.netContinueNextDay).toBe(-24000) // refill belanja 20rb + upah kurir 4rb
  })
})
