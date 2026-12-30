import {
  sendWhatsAppNotification,
  sendAdminLogNotification,
  resolveAdminAlertPhone,
  buildAdminProgressLogMessage,
  buildAdminQrisVerifyMessage,
  buildAdminRefundAlertMessage,
  buildCourierOfferMessage,
  buildBuyerStatusMessage,
} from '@/lib/whatsapp'
import { getAppSettings } from '@/db/queries'
import {
  fetchOfferedCourierOrders,
  fetchUnassignedCourierOrders,
  fetchPendingQrisOrders,
  fetchSopOpenOrders,
  fetchActiveOrderStockItems,
  fetchCourierFloatCash,
  finalizeCompletedOrderTx,
  claimCourierTimeoutSkip,
  cancelPendingQrisOrder,
  markQrisReminder10SentTx,
  updateSopLastRunAt,
  pickNextRoundRobinCourierSql,
  patchOrder,
  getOrderVendorReadiness,
  cancelVendorItemsTx,
  fetchLifecycleOrder,
} from '@/db/orderRepository'
import { notifyCourierOrderReadyAfterPartialCancel } from '@/lib/orderNotifications'
import { syncDailyCourierSettlements } from '@/lib/courierSettlementSync'
import { computeOrderFinanceSnapshot, resolveFinanceConfig } from '@/lib/courierFinanceEngine'
import {
  classifyOrderForSop,
  getHumanActionSummary,
  DEFAULT_SOP,
} from '@/lib/sopClassifier'
import type { SopConfig, SopCandidate, SopEvaluationResult } from '@/lib/sopClassifier'

// Fase 3 (ADR-008): tipe & classifier murni dipisah ke sopClassifier agar
// konsumen client (AdminOrdersTab) tidak menarik layer SQL (mysql2) ke bundle.
export type { SopConfig, SopCandidate, SopEvaluationResult } from '@/lib/sopClassifier'

/**
 * Mengevaluasi batas waktu respons kurir (Auto-Skip Round-Robin).
 * Jika kurir saat ini belum mengklik Terima Order melebihi `sopCourierTimeoutMinutes`,
 * penawaran otomatis dialihkan ke kurir aktif berikutnya.
 */
export async function runCourierTimeoutCheck(options: {
  dryRun?: boolean
  nowMs?: number
} = {}): Promise<{ skippedCount: number; alerts: string[] }> {
  const { dryRun = false, nowMs = Date.now() } = options
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pawon.pondokrejo.id'

  const rawSettings = await getAppSettings()

  if (rawSettings.isSopAutoEnabled === false) {
    return { skippedCount: 0, alerts: [] }
  }

  const timeoutMinutes = Math.max(
    1,
    Number(rawSettings.sopCourierTimeoutMinutes) || DEFAULT_SOP.sopCourierTimeoutMinutes
  )
  const adminPhone = rawSettings.adminPhone || '+62895325586281'
  const adminAlertPhone = resolveAdminAlertPhone(rawSettings)

  const offeredOrders = await fetchOfferedCourierOrders()

  let skippedCount = 0
  const alerts: string[] = []

  for (const ord of offeredOrders) {
    const offeredMs = new Date(ord.courierOfferedAt as string).getTime()
    if (Number.isNaN(offeredMs)) continue
    const elapsedMinutes = (nowMs - offeredMs) / 60000
    if (elapsedMinutes < timeoutMinutes) continue

    if (dryRun) {
      skippedCount++
      continue
    }

    const currentCourierId = ord.courier?._id
    const currentCourierName = ord.courier?.name || 'Kurir sebelumnya'
    const currentCourierPhone = ord.courier?.phone
    const prevRejected: string[] = Array.isArray(ord.rejectedCourierIds)
      ? ord.rejectedCourierIds
      : []
    const nextRejected = currentCourierId
      ? Array.from(new Set([...prevRejected, currentCourierId]))
      : prevRejected

    const vendorOrigins = (ord.items || [])
      .map((i) => i.product?.vendor)
      .filter(Boolean)
    const rrNext = await pickNextRoundRobinCourierSql(nextRejected, undefined, {
      vendorPoints: vendorOrigins,
      nowMs,
    })

    // Kunci atomik via CAS courier_offered_at agar beberapa worker tidak mengirim WA ganda
    const claim = await claimCourierTimeoutSkip(
      ord._id,
      rrNext.courier ? rrNext.courier._id : null,
      rrNext.courier ? new Date(nowMs) : null,
      nextRejected,
      new Date(ord.courierOfferedAt as string)
    )
    if (!claim.ok) {
      // Sudah diproses oleh worker/proses server lain
      continue
    }

    skippedCount++

    if (currentCourierPhone) {
      await sendWhatsAppNotification(
        currentCourierPhone,
        `*PAWON PONDOKREJO - PENGALIHAN GILIRAN*\n--------------------------------\nPenawaran pengantaran pesanan ${ord.orderNumber} dilewati otomatis karena melewati batas waktu respons (${timeoutMinutes} menit).`
      )
    }

    if (rrNext.courier) {
      const offerMsg = buildCourierOfferMessage({
        baseUrl,
        orderNumber: ord.orderNumber,
        courierId: rrNext.courier._id,
        courierName: rrNext.courier.name,
        customerName: ord.customerName,
        deliveryAddress: ord.deliveryAddress,
        paymentMethod: ord.paymentMethod === 'qris' ? 'qris' : 'cod',
        totalAmount: ord.totalAmount || 0,
        sellerSubtotal: Number(ord.productSubtotal) || undefined,
        items: (ord.items || []).map((i: any) => ({
          name: i.product?.name || 'Produk',
          quantity: i.quantity || 1,
          price: i.price,
          note: i.note,
          vendorName: i.product?.vendor?.name,
          vendorAddress: i.product?.vendor?.address,
          vendorPhone: i.product?.vendor?.phone,
          vendorLat: i.product?.vendor?.latitude ?? null,
          vendorLng: i.product?.vendor?.longitude ?? null,
        })),
        notice: `Dialihkan otomatis karena ${currentCourierName} tidak merespons dalam ${timeoutMinutes} menit.`,
        destination:
          ord.destinationLat !== null && ord.destinationLng !== null
            ? { lat: ord.destinationLat, lng: ord.destinationLng }
            : null,
      })
      await sendWhatsAppNotification(rrNext.courier.phone, offerMsg)

      import('@/lib/webPush')
        .then((m) =>
          m.sendWebPushToTarget({
            role: 'courier',
            subjectId: rrNext.courier!._id,
            payload: {
              title: 'Tugas Pengantaran Dialihkan',
              body: `${ord.orderNumber} untuk ${ord.customerName}. Segera konfirmasi.`,
              url: '/kurir',
              tag: `courier-offer-${ord.orderNumber}`,
            },
          })
        )
        .catch(() => {})

      const noteText = `${currentCourierName} tidak merespons (${timeoutMinutes} menit), tugas dialihkan ke ${rrNext.courier.name}.`
      alerts.push(`${ord.orderNumber}: ${noteText}`)
      await sendAdminLogNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber: ord.orderNumber,
          customerName: ord.customerName,
          stageLabel: 'Pengalihan Otomatis Antrean Kurir',
          detail: noteText,
        }),
        rawSettings.isAdminWaLogEnabled === true
      )
    } else {
      const isPaidQris =
        ord.paymentMethod === 'qris' && ord.paymentStatus === 'paid'
      const noteText = isPaidQris
        ? `${currentCourierName} tidak merespons dan seluruh kurir aktif sudah melewati antrean. Pesanan ini SUDAH LUNAS QRIS (Rp${Math.round(Number(ord.totalAmount) || 0).toLocaleString('id-ID')}) - tugaskan kurir manual atau batalkan untuk proses refund.`
        : `${currentCourierName} tidak merespons dan seluruh kurir aktif sudah melewati antrean. Mohon tugaskan lewat Pusat Kendali Admin.`
      alerts.push(`${ord.orderNumber}: ${noteText}`)
      await Promise.allSettled([
        import('@/lib/webPush').then((m) =>
          m.sendAdminWebPush({
            title: isPaidQris
              ? 'Butuh Kurir / Cek Refund QRIS'
              : 'Perlu Penugasan Kurir Admin',
            body: `${ord.orderNumber} (${ord.customerName}): semua kurir melewati batas waktu.`,
            url: '/admin',
            tag: `admin-timeout-all-${ord.orderNumber}`,
          })
        ),
        sendWhatsAppNotification(
          adminAlertPhone,
          buildAdminProgressLogMessage({
            orderNumber: ord.orderNumber,
            customerName: ord.customerName,
            stageLabel: isPaidQris
              ? 'Perlu Penugasan Kurir / Cek Refund QRIS'
              : 'Perlu Penugasan Kurir Admin',
            detail: noteText,
          })
        ),
      ])
    }
  }

  return { skippedCount, alerts }
}

/**
 * Sweep penugasan ulang: order `processing` tanpa kurir (mis. saat semua kurir
 * sibuk/tidak aktif saat checkout) dicoba ditugaskan kembali ke kurir giliran
 * yang tersedia. Mencegah order menunggu 48 jam lalu batal otomatis karena
 * kebetulan tidak ada kurir kosong di momen checkout.
 */
export async function runCourierReassignSweep(options: {
  dryRun?: boolean
  nowMs?: number
} = {}): Promise<{ assignedCount: number }> {
  const { dryRun = false, nowMs = Date.now() } = options
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pawon.pondokrejo.id'

  const rawSettings = await getAppSettings()
  if (rawSettings.isSopAutoEnabled === false) return { assignedCount: 0 }

  const adminPhone = rawSettings.adminPhone || '+62895325586281'
  const adminAlertPhone = resolveAdminAlertPhone(rawSettings)

  const unassignedOrders = await fetchUnassignedCourierOrders()
  let assignedCount = 0

  for (const ord of unassignedOrders) {
    const vendorOrigins = (ord.items || [])
      .map((i) => i.product?.vendor)
      .filter(Boolean)

    const rr = await pickNextRoundRobinCourierSql(ord.rejectedCourierIds, undefined, {
      vendorPoints: vendorOrigins as any,
    })
    if (!rr.courier) continue

    if (dryRun) {
      assignedCount++
      continue
    }

    const nowIso = new Date(nowMs).toISOString()
    const res = await patchOrder(
      ord._id,
      { courierId: rr.courier._id, courierOfferedAt: nowIso },
      'processing'
    )
    if (!res.ok) continue

    await Promise.allSettled([
      import('@/lib/webPush').then((m) =>
        m.sendWebPushToTarget({
          role: 'courier',
          subjectId: rr.courier!._id,
          payload: {
            title: 'Tugas Pengantaran Baru',
            body: `${ord.orderNumber} untuk ${ord.customerName}. Segera terima tugas.`,
            url: '/kurir',
            tag: `courier-offer-${ord.orderNumber}`,
          },
        })
      ),
      sendWhatsAppNotification(
        rr.courier.phone,
        buildCourierOfferMessage({
          baseUrl,
          orderNumber: ord.orderNumber,
          courierId: rr.courier._id,
          courierName: rr.courier.name,
          customerName: ord.customerName,
          deliveryAddress: ord.deliveryAddress,
          paymentMethod: ord.paymentMethod === 'qris' ? 'qris' : 'cod',
          totalAmount: ord.totalAmount,
          sellerSubtotal: ord.productSubtotal ?? undefined,
          items: (ord.items || []).map((i: any) => ({
            name: i.product?.name || 'Produk',
            quantity: i.quantity,
            price: i.price,
            note: i.note ?? undefined,
            vendorName: i.product?.vendor?.name,
            vendorAddress: i.product?.vendor?.address,
            vendorPhone: i.product?.vendor?.phone,
            vendorLat: i.product?.vendor?.latitude ?? null,
            vendorLng: i.product?.vendor?.longitude ?? null,
          })),
          notice: 'Penugasan otomatis: kurir tersedia setelah pesanan masuk.',
          destination:
            ord.destinationLat !== null && ord.destinationLng !== null
              ? { lat: ord.destinationLat, lng: ord.destinationLng }
              : null,
        })
      ),
    ])

    if (ord.customerPhone) {
      await sendWhatsAppNotification(
        ord.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber: ord.orderNumber,
          customerName: ord.customerName,
          headline: 'KURIR TELAH DITUGASKAN',
          body: `Pesanan Anda kini telah ditugaskan ke kurir (${rr.courier.name}) dan menunggu konfirmasi pengantaran. Terima kasih atas kesabarannya.`,
        })
      )
    }

    await sendAdminLogNotification(
      adminPhone,
      buildAdminProgressLogMessage({
        orderNumber: ord.orderNumber,
        customerName: ord.customerName,
        stageLabel: 'Penugasan Kurir Otomatis',
        detail: `Order tanpa kurir berhasil ditugaskan ke ${rr.courier.name} oleh sweep otomatis.`,
      }),
      rawSettings.isAdminWaLogEnabled === true
    )

    assignedCount++
  }

  return { assignedCount }
}

/**
 * Mengecek pesanan QRIS yang masih pending & belum dibayar melewati `sopQrisTimeoutMinutes`
 * (dijalankan setiap 1 menit di production worker agar pembatalan tepat waktu).
 */
export async function runQrisTimeoutCheck(options: {
  dryRun?: boolean
  nowMs?: number
} = {}): Promise<{ cancelledCount: number }> {
  const { dryRun = false, nowMs = Date.now() } = options
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pawon.pondokrejo.id'

  const rawSettings = await getAppSettings()

  if (rawSettings.isSopAutoEnabled === false) {
    return { cancelledCount: 0 }
  }

  const qrisTimeoutMinutes = Math.max(
    1,
    Number(rawSettings.sopQrisTimeoutMinutes) || DEFAULT_SOP.sopQrisTimeoutMinutes || 20
  )
  const qrisAdminPhone = resolveAdminAlertPhone(rawSettings)
  const reminderThresholdMs = Math.min(10, Math.max(1, qrisTimeoutMinutes - 1)) * 60000

  const pendingQrisOrders = await fetchPendingQrisOrders()

  let cancelledCount = 0
  const checkConfig: SopConfig = {
    ...DEFAULT_SOP,
    sopQrisTimeoutMinutes: qrisTimeoutMinutes,
  }

  for (const ord of pendingQrisOrders) {
    const candidate = classifyOrderForSop(ord, checkConfig, nowMs)
    if (!candidate) {
      // 1x pengingat otomatis di menit ke-10 (tanpa mengubah batas batal 20 menit)
      if (!dryRun && !ord.qrisReminder10SentAt && qrisTimeoutMinutes >= 12) {
        const createdMs = new Date(ord._createdAt).getTime()
        const ageMs = nowMs - createdMs
        if (Number.isFinite(createdMs) && ageMs >= reminderThresholdMs && ageMs < qrisTimeoutMinutes * 60000) {
          const claimed = await markQrisReminder10SentTx(ord._id)
          if (claimed) {
            const remainingMinutes = Math.max(
              1,
              Math.ceil((createdMs + qrisTimeoutMinutes * 60000 - nowMs) / 60000)
            )
            await Promise.allSettled([
              import('@/lib/webPush').then((m) =>
                m.sendAdminWebPush({
                  title: 'Pengingat QRIS Menit ke-10',
                  body: `${ord.orderNumber} - Rp${Number(ord.totalAmount || 0).toLocaleString('id-ID')} belum diverifikasi (${remainingMinutes} mnt lagi).`,
                  url: '/admin',
                  tag: `admin-qris-remind-${ord.orderNumber}`,
                })
              ),
              sendWhatsAppNotification(
                qrisAdminPhone,
                buildAdminQrisVerifyMessage({
                  baseUrl,
                  orderNumber: ord.orderNumber,
                  baseMessage: [
                    `*PENGINGAT QRIS MENIT KE-10*`,
                    `Pesanan *${ord.orderNumber}* (${ord.customerName || 'Warga'}) belum diverifikasi lunas.`,
                    `Nominal: *Rp${Number(ord.totalAmount || 0).toLocaleString('id-ID')}*`,
                    `Status klaim pembeli: ${ord.qrisClaimedAt ? `SUDAH KLAIM TRANSFER (${ord.qrisClaimCount || 1}x)` : 'Belum klik konfirmasi'}`,
                    `Sisa waktu sebelum batal otomatis: *${remainingMinutes} menit*`,
                  ].join('\n'),
                  totalAmount: Number(ord.totalAmount || 0),
                })
              ),
            ])
            if (ord.customerPhone) {
              await sendWhatsAppNotification(
                ord.customerPhone,
                buildBuyerStatusMessage({
                  baseUrl,
                  orderNumber: ord.orderNumber,
                  customerName: ord.customerName || 'Warga',
                  headline: 'PENGINGAT PEMBAYARAN QRIS',
                  body: `Pesanan QRIS Anda (${ord.orderNumber}) masih menunggu verifikasi Admin dan tersisa sekitar ${remainingMinutes} menit sebelum dibatalkan otomatis. Jika Anda sudah transfer, buka tautan lacak untuk menekan tombol "Saya Sudah Transfer QRIS" atau Chat WA Admin.`,
                })
              )
            }
          }
        }
      }
      continue
    }

    if (dryRun) {
      cancelledCount++
      continue
    }

    // CAS: hanya batal bila masih pending & belum dibayar
    const res = await cancelPendingQrisOrder(ord._id, candidate.reason)
    if (!res.ok) {
      // Sudah diproses worker lain / status berubah
      continue
    }

    cancelledCount++
    if (!candidate.isLegacySilent && ord.customerPhone) {
      await sendWhatsAppNotification(
        ord.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber: ord.orderNumber,
          customerName: ord.customerName || 'Warga',
          headline: 'PESANAN QRIS DIBATALKAN OTOMATIS',
          body: `Pesanan QRIS Anda dibatalkan otomatis karena belum dibayar atau terverifikasi dalam batas waktu ${qrisTimeoutMinutes} menit. Silakan buat pesanan kembali bila masih dibutuhkan.`,
        })
      )
    }
  }

  return { cancelledCount }
}

/**
 * Menjalankan evaluasi & eksekusi penutupan pesanan otomatis + skip antrean kurir.
 */
export async function runOrderSopEvaluation(options: {
  dryRun?: boolean
  force?: boolean
  sendWaForRecent?: boolean
  nowMs?: number
} = {}): Promise<SopEvaluationResult> {
  const {
    dryRun = false,
    force = false,
    sendWaForRecent = true,
    nowMs = Date.now(),
  } = options

  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://pawon.pondokrejo.id'
  const evaluatedAt = new Date(nowMs).toISOString()

  const rawSettings = await getAppSettings()

  const config: SopConfig = {
    isSopAutoEnabled: rawSettings.isSopAutoEnabled !== false,
    sopPendingCancelHours:
      Number(rawSettings.sopPendingCancelHours) || DEFAULT_SOP.sopPendingCancelHours,
    sopStuckWarningHours:
      Number(rawSettings.sopStuckWarningHours) || DEFAULT_SOP.sopStuckWarningHours,
    sopDeliveredCompleteHours:
      Number(rawSettings.sopDeliveredCompleteHours) ||
      DEFAULT_SOP.sopDeliveredCompleteHours,
    sopProcessingCancelHours:
      Number(rawSettings.sopProcessingCancelHours) ||
      DEFAULT_SOP.sopProcessingCancelHours,
    sopCourierTimeoutMinutes:
      Number(rawSettings.sopCourierTimeoutMinutes) ||
      DEFAULT_SOP.sopCourierTimeoutMinutes,
    sopQrisTimeoutMinutes:
      Number(rawSettings.sopQrisTimeoutMinutes) ||
      DEFAULT_SOP.sopQrisTimeoutMinutes ||
      20,
    sopLastRunAt: rawSettings.sopLastRunAt || null,
    adminPhone: rawSettings.adminPhone || '+62895325586281',
  }

  if (!config.isSopAutoEnabled && !force) {
    return {
      skipped: true,
      skipReason: 'Penutupan pesanan otomatis sedang dinonaktifkan di pengaturan.',
      dryRun,
      evaluatedAt,
      config,
      candidates: [],
      counts: {
        cancelPending: 0,
        completeDelivered: 0,
        cancelStuck: 0,
        totalAffected: 0,
        waSent: 0,
      },
    }
  }

  // Distributed lock cooldown 9 menit bila dijalankan periodik tanpa force
  if (!dryRun && !force && config.sopLastRunAt) {
    const lastRunMs = new Date(config.sopLastRunAt).getTime()
    if (!Number.isNaN(lastRunMs)) {
      const diffMinutes = (nowMs - lastRunMs) / 60000
      if (diffMinutes < 9) {
        return {
          skipped: true,
          skipReason: `Sudah dijalankan ${diffMinutes.toFixed(1)} menit lalu.`,
          dryRun,
          evaluatedAt,
          config,
          candidates: [],
          counts: {
            cancelPending: 0,
            completeDelivered: 0,
            cancelStuck: 0,
            totalAffected: 0,
            waSent: 0,
          },
        }
      }
    }
  }

  // 1. Cek antrean kurir yang melewati batas menit respons lebih dulu
  const courierSkipRes = await runCourierTimeoutCheck({ dryRun, nowMs })

  // 1b. Sweep penugasan ulang order processing tanpa kurir
  const reassignRes = await runCourierReassignSweep({ dryRun, nowMs })

  // 2. Cek pesanan yang melewati batas waktu jam penyelesaian/pembatalan
  const openOrders = await fetchSopOpenOrders()
  const openOrderById = new Map(openOrders.map((o) => [o._id, o]))
  const qrisAlertPhone = resolveAdminAlertPhone(rawSettings)
  const finConfig = resolveFinanceConfig(rawSettings)

  const candidates: SopCandidate[] = []
  for (const ord of openOrders) {
    const c = classifyOrderForSop(ord, config, nowMs)
    if (c) candidates.push(c)
  }

  let waSent = 0
  if (!dryRun) {
    await updateSopLastRunAt(new Date(evaluatedAt)).catch(() => {})

    for (const item of candidates) {
      const fullOrd = openOrderById.get(item._id)
      if (item.action === 'auto_complete_delivered') {
        const courierFloat = await fetchCourierFloatCash(fullOrd?.courierId)
        const finSnap = computeOrderFinanceSnapshot(
          {
            orderCategory: fullOrd?.orderCategory,
            totalAmount: fullOrd?.totalAmount ?? item.totalAmount,
            shippingFee: fullOrd?.shippingFee,
            productSubtotal: fullOrd?.productSubtotal,
            courierCommissionAmount: fullOrd?.courierCommissionAmount,
            kalurahanFeeAmount: fullOrd?.kalurahanFeeAmount,
          },
          finConfig,
          courierFloat
        )
        const updates: Record<string, unknown> = {
          status: 'completed',
          completedAt: evaluatedAt,
          autoResolutionReason: item.reason,
          courierOfferedAt: null,
          productSubtotal: finSnap.productSubtotal,
          courierCommissionAmount: finSnap.courierCommissionAmount,
          kalurahanFeeAmount: finSnap.kalurahanFeeAmount,
          exceededFloatCash: finSnap.exceededFloatCash,
        }
        if (item.paymentMethod !== 'qris') {
          updates.paymentStatus = 'paid'
        }
        const stockItems =
          fullOrd?.orderCategory === 'service'
            ? []
            : await fetchActiveOrderStockItems(item._id)
        const res = await finalizeCompletedOrderTx(
          item._id,
          updates,
          item.customerId ?? null,
          stockItems,
          item.status
        )
        if (!res.ok) continue

        if (sendWaForRecent && !item.isLegacySilent && item.customerPhone) {
          await sendWhatsAppNotification(
            item.customerPhone,
            buildBuyerStatusMessage({
              baseUrl,
              orderNumber: item.orderNumber,
              customerName: item.customerName,
              headline: 'PESANAN SELESAI OTOMATIS',
              body: `Pesanan Anda telah ditandai selesai karena barang sudah diserahkan lebih dari ${config.sopDeliveredCompleteHours} jam. Terima kasih telah berbelanja di PAWON Pondokrejo.`,
            })
          )
          waSent++
        }
      } else {
        // Perlindungan multi-toko: jika sebagian toko sudah menandai barang siap,
        // hanya batalkan item milik toko yang belum merespons melewati batas SOP.
        if (item.action === 'auto_cancel_stuck') {
          const readiness = await getOrderVendorReadiness(item.orderNumber)
          if (
            readiness &&
            readiness.isMultiVendor &&
            readiness.readyVendorIds.length > 0 &&
            readiness.unreadyVendorIds.length > 0
          ) {
            let totalCancelled = 0
            let anyPromotedToShipped = false
            let lastResult: Awaited<ReturnType<typeof cancelVendorItemsTx>> | null = null
            for (const unreadyVendorId of readiness.unreadyVendorIds) {
              const resPartial = await cancelVendorItemsTx(
                item.orderNumber,
                unreadyVendorId,
                'Toko tidak merespons melewati batas waktu',
                'sistem'
              )
              if (resPartial.ok) {
                totalCancelled += resPartial.cancelledCount ?? 0
                anyPromotedToShipped = anyPromotedToShipped || Boolean(resPartial.promotedToShipped)
                lastResult = resPartial
              }
            }
            if (lastResult && sendWaForRecent && !item.isLegacySilent) {
              if (item.customerPhone) {
                await sendWhatsAppNotification(
                  item.customerPhone,
                  buildBuyerStatusMessage({
                    baseUrl,
                    orderNumber: item.orderNumber,
                    customerName: item.customerName,
                    headline: 'SEBAGIAN PESANAN DIBATALKAN OTOMATIS',
                    body: `${totalCancelled} item dibatalkan karena toko tidak merespons melewati batas waktu. Barang dari toko yang sudah siap tetap diproses (total baru Rp${Math.round(lastResult.newTotalAmount ?? 0).toLocaleString('id-ID')})${anyPromotedToShipped ? ' dan siap diambil kurir' : ''}.`,
                  })
                )
                waSent++
              }
              if (lastResult.courierPhone) {
                if (anyPromotedToShipped) {
                  const freshOrder = await fetchLifecycleOrder(item.orderNumber)
                  if (freshOrder) {
                    const sentReady = await notifyCourierOrderReadyAfterPartialCancel({
                      baseUrl,
                      order: freshOrder,
                      cancelledCount: totalCancelled,
                      reason: 'Sebagian toko tidak merespons melewati batas waktu',
                    })
                    if (sentReady) waSent++
                  }
                } else {
                  await sendWhatsAppNotification(
                    lastResult.courierPhone,
                    `*PAWON PONDOKREJO - Penyesuaian Pesanan Multi-Toko*\nPesanan ${item.orderNumber} berkurang ${totalCancelled} item karena toko tidak merespons melewati batas waktu. Silakan ambil barang dari toko yang sudah siap.`
                  )
                  waSent++
                }
              }
              if (lastResult.wasPaidQris && qrisAlertPhone) {
                const refundNominal = lastResult.totalRefundAmount ?? lastResult.refundAmount ?? 0
                await Promise.allSettled([
                  import('@/lib/webPush').then((m) =>
                    m.sendAdminWebPush({
                      title: 'Perlu Refund QRIS (SOP)',
                      body: `${item.orderNumber} - Rp${Math.round(refundNominal).toLocaleString('id-ID')} (${item.customerName})`,
                      url: '/admin',
                      tag: `admin-refund-${item.orderNumber}`,
                    })
                  ),
                  sendWhatsAppNotification(
                    qrisAlertPhone,
                    buildAdminRefundAlertMessage({
                      baseUrl,
                      orderNumber: item.orderNumber,
                      customerName: item.customerName,
                      totalAmount: refundNominal,
                      reason: 'Sebagian toko tidak merespons melewati batas waktu SOP.',
                    })
                  ),
                ])
                waSent++
              }
            }
            continue
          }
        }

        const isPaidQrisRefund =
          item.paymentMethod === 'qris' && item.paymentStatus === 'paid'
        const prevRefund = Number(fullOrd?.refundAmount) || 0
        const cumulativeRefund =
          Math.round((prevRefund + (Number(item.totalAmount) || 0)) * 100) / 100
        const cancelUpdates: Record<string, any> = {
          status: 'cancelled',
          autoResolutionReason: item.reason,
          cancellationReason: item.reason,
          courierOfferedAt: null,
        }
        if (isPaidQrisRefund) {
          cancelUpdates.paymentStatus = 'refund_pending'
          cancelUpdates.refundRequestedAt = evaluatedAt
          cancelUpdates.refundAmount = cumulativeRefund
        }

        const res = await patchOrder(item._id, cancelUpdates, item.status)
        if (!res.ok) continue

        if (sendWaForRecent && !item.isLegacySilent && item.customerPhone) {
          await sendWhatsAppNotification(
            item.customerPhone,
            buildBuyerStatusMessage({
              baseUrl,
              orderNumber: item.orderNumber,
              customerName: item.customerName,
              headline: 'PESANAN DIBATALKAN OTOMATIS',
              body: isPaidQrisRefund
                ? `Pesanan QRIS Anda dibatalkan otomatis (${item.reason}). Dana pembayaran QRIS sebesar Rp${Math.round(cumulativeRefund).toLocaleString('id-ID')} masuk antrean refund Admin PAWON Pondokrejo.`
                : `Pesanan Anda dibatalkan otomatis (${item.reason}). Silakan pesan kembali bila Anda masih membutuhkannya.`,
            })
          )
          waSent++
        }

        if (isPaidQrisRefund && qrisAlertPhone) {
          await Promise.allSettled([
            import('@/lib/webPush').then((m) =>
              m.sendAdminWebPush({
                title: 'Perlu Refund QRIS (SOP)',
                body: `${item.orderNumber} - Rp${Math.round(cumulativeRefund).toLocaleString('id-ID')} (${item.customerName})`,
                url: '/admin',
                tag: `admin-refund-${item.orderNumber}`,
              })
            ),
            sendWhatsAppNotification(
              qrisAlertPhone,
              buildAdminRefundAlertMessage({
                baseUrl,
                orderNumber: item.orderNumber,
                customerName: item.customerName,
                totalAmount: cumulativeRefund,
                reason: item.reason,
              })
            ),
          ])
          waSent++
        }
      }
    }

    const recentClosed = candidates.filter((c) => !c.isLegacySilent)
    if (sendWaForRecent && recentClosed.length > 0 && config.adminPhone) {
      const summaryLines = recentClosed
        .slice(0, 10)
        .map((c) => `- ${c.orderNumber} (${c.customerName}): ${getHumanActionSummary(c)}`)
        .join('\n')
      await sendAdminLogNotification(
        config.adminPhone,
        `*PAWON PONDOKREJO - RINGKASAN PENUTUPAN OTOMATIS*\n--------------------------------\nTerdapat ${recentClosed.length} pesanan yang melewati batas waktu dan ditutup otomatis:\n${summaryLines}`,
        rawSettings.isAdminWaLogEnabled === true
      )
      waSent++
    }
  }

  // 3. Sinkronkan laporan setoran kas kurir harian (cutoff 16.00 WIB & batas 2x24 jam)
  await syncDailyCourierSettlements({ dryRun, nowMs }).catch((err) => {
    console.error('[PAWON Settlement Sync] Error:', err)
  })

  const cancelPending = candidates.filter(
    (c) => c.action === 'auto_cancel_pending'
  ).length
  const completeDelivered = candidates.filter(
    (c) => c.action === 'auto_complete_delivered'
  ).length
  const cancelStuck = candidates.filter(
    (c) => c.action === 'auto_cancel_stuck'
  ).length

  if (!dryRun) {
    const { pruneOldActivityLogs } = await import('@/lib/activityLogger')
    await pruneOldActivityLogs(90).catch(() => 0)
  }

  return {
    dryRun,
    evaluatedAt,
    config,
    candidates,
    courierSkippedCount: courierSkipRes.skippedCount,
    courierReassignedCount: reassignRes.assignedCount,
    counts: {
      cancelPending,
      completeDelivered,
      cancelStuck,
      totalAffected: candidates.length,
      waSent,
    },
  }
}
