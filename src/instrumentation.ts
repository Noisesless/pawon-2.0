export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return

  // Seed token gateway dari env. Jalankan sebelum gerbang worker supaya
  // tersedia juga di dev, dan tetap fail-closed: tanpa SEED_FONNTE_TOKEN=true
  // tidak ada yang ditulis ke DB.
  try {
    const { seedFonnteTokenFromEnv } = await import('@/db/orderRepository')
    if (await seedFonnteTokenFromEnv()) {
      console.log('[PAWON Seed] Token gateway WhatsApp disalin dari env ke DB.')
    }
  } catch (err) {
    console.error('[PAWON Seed] Gagal menyalin token gateway:', err)
  }

  const isProd = process.env.NODE_ENV === 'production'
  const isExplicitDevWorker = process.env.ENABLE_ORDER_SOP_WORKER === 'true'

  // Pengaman Dev vs Production: di Local Dev (npm run dev), worker background NONAKTIF secara default
  // agar tidak menabrak database produksi atau mengirim WA ganda bersama server VPS.
  if (!isProd && !isExplicitDevWorker) {
    return
  }

  const globalState = globalThis as unknown as {
    __pawonSopInterval?: ReturnType<typeof setInterval>
    __pawonCourierInterval?: ReturnType<typeof setInterval>
    __pawonSettlementInterval?: ReturnType<typeof setInterval>
  }

  if (globalState.__pawonSopInterval) return

  const { runOrderSopEvaluation, runCourierTimeoutCheck, runQrisTimeoutCheck } = await import(
    '@/lib/orderSopEngine'
  )
  const { syncDailyCourierSettlements } = await import('@/lib/courierSettlementSync')

  const executeSopTick = async () => {
    try {
      const res = await runOrderSopEvaluation({ dryRun: false, force: false })
      if (!res.skipped && res.counts.totalAffected > 0) {
        console.log(
          `[PAWON SOP Worker] Resolved ${res.counts.totalAffected} orders (cancelPending=${res.counts.cancelPending}, completeDelivered=${res.counts.completeDelivered}, cancelStuck=${res.counts.cancelStuck})`
        )
      }
    } catch (err) {
      console.error('[PAWON SOP Worker] Tick error:', err)
    }
  }

  const executeCourierQueueTick = async () => {
    try {
      const [courierRes, qrisRes] = await Promise.all([
        runCourierTimeoutCheck({ dryRun: false }),
        runQrisTimeoutCheck({ dryRun: false }),
      ])
      if (courierRes.skippedCount > 0) {
        console.log(`[PAWON Courier Queue] Auto-skipped ${courierRes.skippedCount} unanswered offer(s).`)
      }
      if (qrisRes.cancelledCount > 0) {
        console.log(`[PAWON QRIS Timeout] Auto-cancelled ${qrisRes.cancelledCount} unpaid QRIS order(s).`)
      }
    } catch (err) {
      console.error('[PAWON 1m Queue] Tick error:', err)
    }
  }

  // Cek SOP utama 30 detik setelah startup, lalu tiap 10 menit
  setTimeout(executeSopTick, 30 * 1000)
  globalState.__pawonSopInterval = setInterval(executeSopTick, 10 * 60 * 1000)

  // Cek cepat antrean kurir tidak merespons setiap 1 menit
  if (!globalState.__pawonCourierInterval) {
    globalState.__pawonCourierInterval = setInterval(executeCourierQueueTick, 60 * 1000)
  }

  // Cek tutup buku harian jam 16.00 WIB & tunggakan 2x24 jam setiap 5 menit
  const executeSettlementTick = async () => {
    try {
      const res = await syncDailyCourierSettlements({ dryRun: false })
      if (res.createdCount > 0 || res.blockedCount > 0 || res.warnedCount > 0) {
        console.log(
          `[PAWON Courier Settlement] created=${res.createdCount}, warned=${res.warnedCount}, blocked=${res.blockedCount}`
        )
      }
    } catch (err) {
      console.error('[PAWON Courier Settlement] Tick error:', err)
    }
  }
  if (!globalState.__pawonSettlementInterval) {
    setTimeout(executeSettlementTick, 45 * 1000)
    globalState.__pawonSettlementInterval = setInterval(executeSettlementTick, 5 * 60 * 1000)
  }
}
