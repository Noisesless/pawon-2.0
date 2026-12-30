// Sinkronisasi buku setoran kas kurir harian (cutoff 16.00 WIB) — sisi SQL.
// Dipisahkan dari courierFinanceEngine (murni) agar helper finance tetap aman
// dipakai komponen client (AdminFinanceTab) tanpa menarik driver mysql2.
import {
  sendWhatsAppNotification,
  sendAdminLogNotification,
  resolveAdminAlertPhone,
  buildSettlementNotificationMessage,
} from '@/lib/whatsapp'
import { getAppSettings } from '@/db/queries'
import {
  fetchSettlementCouriers,
  fetchUnsettledCompletedOrders,
  fetchActiveSettlements,
  insertCourierSettlement,
  attachSettlementToOrders,
  updateSettlementFields,
  setCourierSettlementBlocked,
} from '@/db/orderRepository'
import {
  isOrderEligibleForCashLedger,
  resolveFinanceConfig,
  assignOrderSettlementPeriodKey,
  isCutoffPassedForPeriod,
  wibDateHourToIso,
  computeCourierLedgerSummary,
} from '@/lib/courierFinanceEngine'

export interface SettlementSyncResult {
  createdCount: number
  warnedCount: number
  blockedCount: number
  unblockedCount: number
}

/**
 * Menjalankan sinkronisasi buku setoran harian jam 16.00 WIB & pengawasan batas 2x24 jam:
 * 1. Membentuk tagihan/refill periode yang sudah melewati jam cutoff (16:00 WIB) dari order `completed` belum masuk buku.
 * 2. Mengirim pengingat > 24 jam & membekukan antrean kurir bila tertunda > 48 jam (2x24 jam).
 */
export async function syncDailyCourierSettlements(options?: {
  nowMs?: number
  dryRun?: boolean
}): Promise<SettlementSyncResult> {
  const dryRun = options?.dryRun ?? false
  const g = globalThis as typeof globalThis & {
    __pawonSettlementSyncPromise?: Promise<SettlementSyncResult>
  }
  if (!dryRun && g.__pawonSettlementSyncPromise) {
    return g.__pawonSettlementSyncPromise
  }
  const run = async (): Promise<SettlementSyncResult> => {
    const nowMs = options?.nowMs ?? Date.now()

  const [rawSettings, couriers, unsettledCompletedOrders, existingSettlements] =
    await Promise.all([
      getAppSettings(),
      fetchSettlementCouriers(),
      fetchUnsettledCompletedOrders(),
      fetchActiveSettlements(),
    ])

  const config = resolveFinanceConfig(rawSettings)
  const adminPhone = config.adminPhone || '+62895325586281'
  const adminAlertPhone = resolveAdminAlertPhone(rawSettings)
  const courierMap = new Map<string, any>()
  for (const c of couriers) {
    if (c?._id) courierMap.set(String(c._id), c)
  }

  // 1. Kelompokkan order selesai yang belum dibukukan berdasarkan (courierId, periodKey)
  const grouped = new Map<string, { courierId: string; periodKey: string; orders: any[] }>()
  for (const ord of unsettledCompletedOrders) {
    const cleanCourierId = String(ord.courierId || '').replace(/^drafts\./, '')
    if (!cleanCourierId || !courierMap.has(cleanCourierId)) continue
    if (!isOrderEligibleForCashLedger(ord, config.financeLedgerStartedAt)) continue
    const completedIso = ord.completedAt || ord._updatedAt || ord._createdAt
    const periodKey = assignOrderSettlementPeriodKey(
      completedIso,
      config.dailySettlementCutoffHour
    )
    if (!isCutoffPassedForPeriod(periodKey, nowMs, config.dailySettlementCutoffHour)) {
      continue
    }
    const key = `${cleanCourierId}::${periodKey}`
    if (!grouped.has(key)) {
      grouped.set(key, { courierId: cleanCourierId, periodKey, orders: [] })
    }
    grouped.get(key)!.orders.push(ord)
  }

  let createdCount = 0
  let warnedCount = 0
  let blockedCount = 0
  let unblockedCount = 0

  const activeSettlements: any[] = existingSettlements.map((s) => ({ ...s }))

  for (const bucket of grouped.values()) {
    const courier = courierMap.get(bucket.courierId)
    if (!courier) continue
    const legacyId = `settlement-${bucket.courierId}-${bucket.periodKey}`
    const existing = activeSettlements.find(
      (s) =>
        s.legacyId === legacyId ||
        (String(s.courierId) === String(bucket.courierId) && s.periodKey === bucket.periodKey)
    )
    if (existing) {
      // Hanya kaitkan order bila buku sudah terbentuk sebelumnya
      if (!dryRun) {
        await attachSettlementToOrders(
          existing._id,
          bucket.orders.map((ord: any) => ord._id)
        ).catch(() => {})
      }
      continue
    }

    const openingFloat =
      typeof courier.customFloatCash === 'number'
        ? Math.max(0, courier.customFloatCash)
        : config.defaultCourierFloatCash

    const summary = computeCourierLedgerSummary(bucket.orders, openingFloat, config)
    const cutoffAt = wibDateHourToIso(bucket.periodKey, config.dailySettlementCutoffHour)
    const dueAt = new Date(
      new Date(cutoffAt).getTime() + config.maxSettlementDelayHours * 3600000
    ).toISOString()

    let settlementDbId = `dryrun-${legacyId}`
    if (!dryRun) {
      settlementDbId = await insertCourierSettlement({
        legacyId,
        periodKey: bucket.periodKey,
        courierId: Number(bucket.courierId),
        courierName: courier.name || 'Kurir PAWON',
        courierPhone: courier.phone || '',
        cutoffAt: new Date(cutoffAt),
        dueAt: new Date(dueAt),
        openingFloatCash: summary.openingFloatCash,
        orderCount: summary.orderCount,
        orderNumbers: summary.orderNumbers,
        codOrderTotal: summary.codOrderTotal,
        qrisOrderTotal: summary.qrisOrderTotal,
        sellerCashPaid: summary.sellerCashPaid,
        courierCommissionTotal: summary.courierCommissionTotal,
        kalurahanFeeTotal: summary.kalurahanFeeTotal,
        endingCashInHand: summary.endingCashInHand,
        kurirOutOfPocket: summary.kurirOutOfPocket,
        netContinueNextDay: summary.netContinueNextDay,
        netFullClose: summary.netFullClose,
        status: 'waiting_settlement',
      })
      await attachSettlementToOrders(
        settlementDbId,
        bucket.orders.map((ord: any) => ord._id)
      ).catch(() => {})

      if (courier.phone) {
        const msg = buildSettlementNotificationMessage({
          kind: 'daily_cutoff',
          courierName: courier.name || 'Kurir PAWON',
          periodKey: bucket.periodKey,
          orderCount: summary.orderCount,
          codOrderTotal: summary.codOrderTotal,
          qrisOrderTotal: summary.qrisOrderTotal,
          sellerCashPaid: summary.sellerCashPaid,
          courierCommissionTotal: summary.courierCommissionTotal,
          netContinueNextDay: summary.netContinueNextDay,
          netFullClose: summary.netFullClose,
          maxDelayHours: config.maxSettlementDelayHours,
        })
        await sendWhatsAppNotification(courier.phone, msg).catch(() => {})
      }

      await sendAdminLogNotification(
        adminPhone,
        buildSettlementNotificationMessage({
          kind: 'admin_daily_summary',
          courierName: courier.name || 'Kurir PAWON',
          periodKey: bucket.periodKey,
          orderCount: summary.orderCount,
          codOrderTotal: summary.codOrderTotal,
          qrisOrderTotal: summary.qrisOrderTotal,
          sellerCashPaid: summary.sellerCashPaid,
          courierCommissionTotal: summary.courierCommissionTotal,
          netContinueNextDay: summary.netContinueNextDay,
          netFullClose: summary.netFullClose,
          maxDelayHours: config.maxSettlementDelayHours,
        }),
        rawSettings.isAdminWaLogEnabled === true
      ).catch(() => {})
    }

    activeSettlements.push({
      _id: settlementDbId,
      legacyId,
      periodKey: bucket.periodKey,
      courierId: bucket.courierId,
      courierName: courier.name || 'Kurir PAWON',
      courierPhone: courier.phone || '',
      cutoffAt,
      dueAt,
      openingFloatCash: summary.openingFloatCash,
      orderCount: summary.orderCount,
      orderNumbers: summary.orderNumbers,
      codOrderTotal: summary.codOrderTotal,
      qrisOrderTotal: summary.qrisOrderTotal,
      sellerCashPaid: summary.sellerCashPaid,
      courierCommissionTotal: summary.courierCommissionTotal,
      kalurahanFeeTotal: summary.kalurahanFeeTotal,
      endingCashInHand: summary.endingCashInHand,
      kurirOutOfPocket: summary.kurirOutOfPocket,
      netContinueNextDay: summary.netContinueNextDay,
      netFullClose: summary.netFullClose,
      status: 'waiting_settlement',
      warning24SentAt: null,
      blocked48SentAt: null,
    })
    createdCount++
  }

  // 2. Periksa tenggat 24 jam & 48 jam (2x24 jam) pada seluruh laporan belum lunas
  const blockedCourierIds = new Set<string>()
  for (const st of activeSettlements) {
    if (st.status === 'settled') continue
    const cutoffMs = new Date(st.cutoffAt).getTime()
    if (Number.isNaN(cutoffMs)) continue
    const hoursPastCutoff = (nowMs - cutoffMs) / 3600000
    const cleanCourierId = String(st.courierId || '').replace(/^drafts\./, '')

    if (hoursPastCutoff >= config.maxSettlementDelayHours) {
      if (cleanCourierId) blockedCourierIds.add(cleanCourierId)
      if (st.status !== 'blocked_overdue') {
        if (!dryRun) {
          await updateSettlementFields(st._id, {
            status: 'blocked_overdue',
            blocked48SentAt: new Date(nowMs),
          }).catch(() => {})

          if (st.courierPhone) {
            await sendWhatsAppNotification(
              st.courierPhone,
              buildSettlementNotificationMessage({
                kind: 'blocked_48h',
                courierName: st.courierName,
                periodKey: st.periodKey,
                orderCount: st.orderCount || 0,
                codOrderTotal: st.codOrderTotal || 0,
                qrisOrderTotal: st.qrisOrderTotal || 0,
                sellerCashPaid: st.sellerCashPaid || 0,
                courierCommissionTotal: st.courierCommissionTotal || 0,
                netContinueNextDay: st.netContinueNextDay || 0,
                netFullClose: st.netFullClose || 0,
                maxDelayHours: config.maxSettlementDelayHours,
              })
            ).catch(() => {})
          }

          await Promise.allSettled([
            import('@/lib/webPush').then((m) =>
              m.sendAdminWebPush({
                title: `Kurir Dibekukan (${config.maxSettlementDelayHours} Jam)`,
                body: `${st.courierName} melewati batas setoran kas periode ${st.periodKey}.`,
                url: '/admin',
                tag: `admin-blocked-${st.courierId || st.courierName}-${st.periodKey}`,
              })
            ),
            sendWhatsAppNotification(
              adminAlertPhone,
              buildSettlementNotificationMessage({
                kind: 'admin_blocked_48h',
                courierName: st.courierName,
                periodKey: st.periodKey,
                orderCount: st.orderCount || 0,
                codOrderTotal: st.codOrderTotal || 0,
                qrisOrderTotal: st.qrisOrderTotal || 0,
                sellerCashPaid: st.sellerCashPaid || 0,
                courierCommissionTotal: st.courierCommissionTotal || 0,
                netContinueNextDay: st.netContinueNextDay || 0,
                netFullClose: st.netFullClose || 0,
                maxDelayHours: config.maxSettlementDelayHours,
              })
            ),
          ])
        }
        blockedCount++
      }
    } else if (hoursPastCutoff >= 24 && st.status === 'waiting_settlement') {
      if (!dryRun) {
        await updateSettlementFields(st._id, {
          status: 'overdue_warning',
          warning24SentAt: new Date(nowMs),
        }).catch(() => {})

        if (st.courierPhone) {
          await sendWhatsAppNotification(
            st.courierPhone,
            buildSettlementNotificationMessage({
              kind: 'warning_24h',
              courierName: st.courierName,
              periodKey: st.periodKey,
              orderCount: st.orderCount || 0,
              codOrderTotal: st.codOrderTotal || 0,
              qrisOrderTotal: st.qrisOrderTotal || 0,
              sellerCashPaid: st.sellerCashPaid || 0,
              courierCommissionTotal: st.courierCommissionTotal || 0,
              netContinueNextDay: st.netContinueNextDay || 0,
              netFullClose: st.netFullClose || 0,
              maxDelayHours: config.maxSettlementDelayHours,
            })
          ).catch(() => {})
        }
      }
      warnedCount++
    }
  }

  // 3. Sinkronkan flag isSettlementBlocked di dokumen kurir (blokir / buka blokir otomatis)
  if (!dryRun) {
    for (const [cid, courier] of courierMap.entries()) {
      const shouldBlock = blockedCourierIds.has(cid)
      const currentlyBlocked = Boolean(courier.isSettlementBlocked)
      if (shouldBlock && !currentlyBlocked) {
        await setCourierSettlementBlocked(
          cid,
          true,
          `Laporan kas harian tertunda melebihi ${config.maxSettlementDelayHours} jam.`
        ).catch(() => {})
      } else if (!shouldBlock && currentlyBlocked) {
        await setCourierSettlementBlocked(cid, false, '').catch(() => {})
        unblockedCount++
      }
    }
  }

  return { createdCount, warnedCount, blockedCount, unblockedCount }
  }

  if (dryRun) return run()
  g.__pawonSettlementSyncPromise = run().finally(() => {
    g.__pawonSettlementSyncPromise = undefined
  })
  return g.__pawonSettlementSyncPromise
}