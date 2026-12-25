'use server'

import type { PortalCourierOrder } from '@/db/portalRepository'
import {
  getPhoneLookupVariants,
  createPortalSessionToken,
  verifyPortalSessionToken,
  createOrderActionToken,
} from '@/lib/actionToken'
import { getAppSettings } from '@/db/queries'
import {
  resolveFinanceConfig,
  computeCourierLedgerSummary,
  computeOrderFinanceSnapshot,
  assignOrderSettlementPeriodKey,
  isOrderEligibleForCashLedger,
  getWibParts,
  wibDateHourToIso,
} from '@/lib/courierFinanceEngine'

function cleanId(id: string): string {
  return id.replace(/^drafts\./, '')
}

function requireCourierToken(courierId: string, sessionToken?: string): string | null {
  const cleanCourierId = cleanId(courierId)
  if (!cleanCourierId || !sessionToken) return null
  if (!verifyPortalSessionToken(sessionToken, 'courier', cleanCourierId)) return null
  return cleanCourierId
}

/**
 * Mencari kurir berdasarkan nomor WhatsApp (08 / 628 / +628) dan PIN untuk login portal.
 */
export async function getCourierByPhone(phone: string, pin: string) {
  try {
    const repo = await import('@/db/portalRepository')
    const variants = getPhoneLookupVariants(phone)
    const courier = await repo.fetchCourierByPhone(variants)

    if (!courier) {
      return { success: false, error: 'Nomor WhatsApp tidak terdaftar sebagai kurir.' }
    }

    if (courier.pin !== pin.trim()) {
      const { logActivity } = await import('@/lib/activityLogger')
      await logActivity({
        actorRole: 'courier',
        actorId: courier._id,
        actorName: courier.name,
        action: 'courier.login_failed',
        entityType: 'courier',
        entityId: courier._id,
        summary: `Login kurir gagal (PIN salah): ${courier.name}`,
        status: 'failed',
      })
      return { success: false, error: 'PIN yang Anda masukkan salah.' }
    }

    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'courier',
      actorId: courier._id,
      actorName: courier.name,
      action: 'courier.login',
      entityType: 'courier',
      entityId: courier._id,
      summary: `Login portal kurir: ${courier.name}`,
      status: 'success',
    })

    const { pin: _pin, ...safeCourier } = courier
    return {
      success: true,
      data: safeCourier,
      sessionToken: createPortalSessionToken('courier', courier._id),
    }
  } catch (error) {
    console.error('Fetch courier failed:', error)
    return { success: false, error: 'Terjadi kesalahan sistem.' }
  }
}

/**
 * Memulihkan sesi portal kurir dari token HMAC tanpa login ulang
 */
export async function resumeCourierSession(courierId: string, sessionToken: string) {
  try {
    const cleanCourierId = cleanId(courierId)
    if (!verifyPortalSessionToken(sessionToken, 'courier', cleanCourierId)) {
      return { success: false }
    }
    const repo = await import('@/db/portalRepository')
    const courier = await repo.fetchCourierPortal(cleanCourierId)
    if (!courier) return { success: false }
    return { success: true, data: courier }
  } catch {
    return { success: false }
  }
}

/**
 * Update status operasional kurir
 */
export async function updateCourierStatus(
  courierId: string,
  data: { isActive: boolean; statusMessage?: string },
  sessionToken?: string
) {
  const cleanCourierId = requireCourierToken(courierId, sessionToken)
  if (!cleanCourierId) {
    return { success: false, error: 'Sesi kurir tidak valid. Silakan login kembali.' }
  }
  try {
    const repo = await import('@/db/portalRepository')
    await repo.updateCourierPortalStatus(cleanCourierId, {
      isActive: data.isActive,
      statusMessage: data.statusMessage,
    })
    return { success: true }
  } catch (error) {
    console.error('Update courier failed:', error)
    return { success: false, error: 'Gagal memperbarui status kurir.' }
  }
}

/**
 * Mengambil daftar pesanan aktif yang ditugaskan ke kurir ini
 */
export async function getCourierOrders(
  courierId: string,
  sessionToken?: string
): Promise<{ success: true; data: PortalCourierOrder[] } | { success: false; error: string }> {
  const cleanCourierId = requireCourierToken(courierId, sessionToken)
  if (!cleanCourierId) {
    return { success: false, error: 'Sesi kurir tidak valid. Silakan login kembali.' }
  }
  try {
    const repo = await import('@/db/portalRepository')
    const orders = await repo.fetchCourierPortalOrders(cleanCourierId)
    return { success: true, data: orders }
  } catch (error) {
    console.error('Fetch courier orders failed:', error)
    return { success: false, error: 'Gagal memuat tugas pengantaran.' }
  }
}

/**
 * Mengambil ringkasan kas awal, upah, dan kewajiban setoran/refill jam 16.00 untuk kurir login
 */
export async function getCourierFinanceSummary(courierId: string, sessionToken?: string) {
  const cleanCourierId = requireCourierToken(courierId, sessionToken)
  if (!cleanCourierId) {
    return { success: false, error: 'Sesi kurir tidak valid. Silakan login kembali.' }
  }
  try {
    const repo = await import('@/db/portalRepository')
    const [rawSettings, finance] = await Promise.all([
      getAppSettings(),
      repo.fetchCourierFinanceData(cleanCourierId),
    ])

    const finConfig = resolveFinanceConfig(rawSettings)
    const openingFloatCash =
      typeof finance.customFloatCash === 'number'
        ? Math.max(0, finance.customFloatCash)
        : finConfig.defaultCourierFloatCash
    const eligibleOrders = finance.openOrders.filter((ord) =>
      isOrderEligibleForCashLedger(ord, finConfig.financeLedgerStartedAt)
    )
    const liveSummary = computeCourierLedgerSummary(
      eligibleOrders,
      openingFloatCash,
      finConfig
    )
    const currentPeriodKey = assignOrderSettlementPeriodKey(
      new Date().toISOString(),
      finConfig.dailySettlementCutoffHour
    )

    return {
      success: true,
      data: {
        openingFloatCash,
        cutoffHour: finConfig.dailySettlementCutoffHour,
        maxDelayHours: finConfig.maxSettlementDelayHours,
        commissionPerOrder: finConfig.courierCommissionAmount,
        isSettlementBlocked: finance.isSettlementBlocked,
        settlementBlockedReason: finance.settlementBlockedReason || '',
        currentPeriodKey,
        liveSummary,
        openSettlements: finance.openSettlements,
      },
    }
  } catch (error) {
    console.error('Fetch courier finance summary failed:', error)
    return { success: false, error: 'Gagal memuat ringkasan kas kurir.' }
  }
}

/**
 * Mengambil histori transaksi harian (selesai & batal hari ini WIB) khusus untuk kurir login.
 */
export async function getCourierDailyHistory(
  courierId: string,
  nowMs = Date.now(),
  sessionToken?: string
) {
  const cleanCourierId = requireCourierToken(courierId, sessionToken)
  if (!cleanCourierId) {
    return { success: false, error: 'Sesi kurir tidak valid. Silakan login kembali.' }
  }
  try {
    const wibDateKey = getWibParts(nowMs).dateKey
    const startOfDayIso = wibDateHourToIso(wibDateKey, 0)

    const repo = await import('@/db/portalRepository')
    const [rawSettings, rawOrders] = await Promise.all([
      getAppSettings(),
      repo.fetchCourierTodayOrders(cleanCourierId, startOfDayIso),
    ])

    const finConfig = resolveFinanceConfig(rawSettings)
    const rows = rawOrders.map((ord) => {
      const snap = computeOrderFinanceSnapshot(ord, finConfig)
      return {
        ...ord,
        sellerCashPaid: snap.productSubtotal,
        courierCommission: ord.status === 'completed' ? snap.courierCommissionAmount : 0,
        timestamp: ord.completedAt || ord._updatedAt || ord._createdAt,
      }
    })

    return {
      success: true,
      dateKey: wibDateKey,
      data: rows,
    }
  } catch (error) {
    console.error('Fetch courier daily history failed:', error)
    return { success: false, error: 'Gagal memuat riwayat pengantaran hari ini.' }
  }
}

const ALLOWED_COURIER_STATUSES = new Set([
  'accepted',
  'reject',
  'shipped',
  'delivering',
  'delivered',
])

/**
 * Transisi status pesanan oleh kurir melalui Portal Kurir (tervalidasi token sesi HMAC + kepemilikan).
 */
export async function courierOrderTransition(
  orderNumber: string,
  nextStatus: string,
  note: string,
  courierId: string,
  sessionToken?: string
) {
  const cleanCourierId = requireCourierToken(courierId, sessionToken)
  if (!cleanCourierId) {
    return { success: false, error: 'Sesi kurir tidak valid. Silakan login kembali.' }
  }
  if (!ALLOWED_COURIER_STATUSES.has(nextStatus)) {
    return { success: false, error: 'Aksi status tidak diizinkan untuk kurir.' }
  }
  const { fetchLifecycleOrder } = await import('@/db/orderRepository')
  const currentOrd = await fetchLifecycleOrder(orderNumber)
  if (!currentOrd) {
    return { success: false, error: 'Pesanan tidak ditemukan.' }
  }
  if (!currentOrd.courier?._id || currentOrd.courier._id !== cleanCourierId) {
    return { success: false, error: 'Pesanan ini bukan tugas pengantaran Anda.' }
  }
  const { updateOrderStatus } = await import('./order')
  const token = createOrderActionToken(orderNumber, 'courier', nextStatus, cleanCourierId)
  return await updateOrderStatus(orderNumber, nextStatus, note, cleanCourierId, undefined, {
    role: 'courier',
    token,
  })
}