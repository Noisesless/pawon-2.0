'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Wallet,
  RefreshCw,
  CheckCircle,
  AlertTriangle,
  ShieldAlert,
  Clock,
  Truck,
  Loader2,
  Printer,
  X,
} from 'lucide-react'
import {
  resolveFinanceConfig,
  computeCourierLedgerSummary,
  assignOrderSettlementPeriodKey,
  isOrderEligibleForCashLedger,
} from '@/lib/courierFinanceEngine'
import {
  buildFinanceCashReport,
  FinanceCashReport,
  FinanceReportPaperSize,
  FinanceReportPeriodType,
  getDefaultReportSelectors,
} from '@/lib/financeReport'
import AdminFinancePrintReport from '@/components/AdminFinancePrintReport'
import { formatWibDateTime } from '@/lib/formatDisplay'
import {
  syncCourierSettlementsAction,
  confirmCourierSettlementAction,
  resetCourierFinanceLedgerAction,
  fetchSettledHistoryPageAction,
  fetchFinanceOrdersAction,
} from '@/app/actions/admin'

const SETTLED_PAGE_SIZE = 25

interface AdminFinanceTabProps {
  couriers: any[]
  settlements: any[]
  appSettings: any
  onRefresh: () => Promise<void>
  onPrintFinanceReport?: (payload: {
    report: FinanceCashReport
    paperSize: FinanceReportPaperSize
  }) => void
}

function formatRp(n: number): string {
  return `Rp${Math.round(Math.abs(n)).toLocaleString('id-ID')}`
}

interface LedgerCalculationBoxProps {
  openingFloatCash: number
  sellerCashPaid: number
  codOrderTotal: number
  qrisOrderTotal: number
  endingCashInHand: number
  courierCommissionTotal: number
  kalurahanFeeTotal: number
  kurirOutOfPocket: number
  netContinueNextDay: number
  netFullClose: number
  courierName: string
  busyKey: string | null
  onConfirm: (mode: 'continue_float' | 'full_return', amount: number) => void
}

function LedgerCalculationBox({
  openingFloatCash,
  sellerCashPaid,
  codOrderTotal,
  qrisOrderTotal,
  endingCashInHand,
  courierCommissionTotal,
  kalurahanFeeTotal,
  kurirOutOfPocket,
  netContinueNextDay,
  netFullClose,
  busyKey,
  onConfirm,
}: LedgerCalculationBoxProps) {
  return (
    <div className="space-y-3">
      {/* Langkah 1: Alur Uang Fisik Kurir */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 bg-white p-3.5 rounded-xl border border-[var(--vibe-border)] text-xs">
        <div>
          <p className="text-[10px] font-bold text-[var(--vibe-text-sub)]">Modal Awal</p>
          <p className="font-black text-[var(--vibe-text-main)]">{formatRp(openingFloatCash)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold text-[var(--vibe-text-sub)]">Bayar ke Penjual</p>
          <p className="font-black text-rose-600">-{formatRp(sellerCashPaid)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold text-[var(--vibe-text-sub)]">Tunai COD Masuk</p>
          <p className="font-black text-green-700">+{formatRp(codOrderTotal)}</p>
          {qrisOrderTotal > 0 && (
            <p className="text-[10px] font-bold text-[var(--vibe-text-sub)]">
              QRIS via PAWON: {formatRp(qrisOrderTotal)}
            </p>
          )}
        </div>
        <div>
          <p className="text-[10px] font-bold text-[var(--vibe-text-sub)]">
            Tunai di Tangan Kurir
          </p>
          <p className="font-black text-[var(--vibe-text-main)]">
            {endingCashInHand < 0 ? `-${formatRp(endingCashInHand)}` : formatRp(endingCashInHand)}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-bold text-[var(--vibe-text-sub)]">
            Upah Kurir / Bagian Desa
          </p>
          <p className="font-black text-[var(--vibe-accent-1)]">
            -{formatRp(courierCommissionTotal)} /{' '}
            <span className="text-blue-700">{formatRp(kalurahanFeeTotal)}</span>
          </p>
        </div>
      </div>

      {kurirOutOfPocket > 0 || sellerCashPaid > openingFloatCash ? (
        <div className="px-3.5 py-2 rounded-xl bg-amber-100 text-amber-900 text-xs font-bold">
          {kurirOutOfPocket > 0
            ? `Dana Talangan Pribadi Kurir Tertanam: ${formatRp(kurirOutOfPocket)} (sudah dihitung dalam nominal ganti/refill di bawah).`
            : `Order memakai dana talangan saat ambil barang melebihi modal awal (${formatRp(openingFloatCash)}), dan sudah tertutup dari tunai COD.`}
        </div>
      ) : sellerCashPaid === openingFloatCash && sellerCashPaid > 0 ? (
        <div className="px-3.5 py-2 rounded-xl bg-blue-50 text-blue-800 text-xs font-bold">
          Modal awal {formatRp(openingFloatCash)} terpakai penuh ke penjual sebelum COD diterima.
        </div>
      ) : null}

      {/* Langkah 2: Aksi Utama Lanjut Kas + Tautan Tutup Penuh */}
      <div className="p-3.5 rounded-xl bg-white border border-[var(--vibe-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-wider text-[var(--vibe-text-sub)]">
            Modal {formatRp(openingFloatCash)} Tetap Dibawa Besok
          </p>
          <p
            className={`text-sm font-black mt-0.5 ${
              netContinueNextDay >= 0 ? 'text-green-700' : 'text-red-700'
            }`}
          >
            {netContinueNextDay >= 0
              ? `Kurir Setor Selisih: ${formatRp(netContinueNextDay)}`
              : `Admin Refill ke Kurir: ${formatRp(netContinueNextDay)}`}
          </p>
        </div>
        <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() => onConfirm('continue_float', netContinueNextDay)}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black inline-flex items-center justify-center gap-1.5 hover:opacity-95 disabled:opacity-50"
          >
            <CheckCircle className="w-4 h-4" />
            <span>
              {netContinueNextDay >= 0
                ? `Terima ${formatRp(netContinueNextDay)} & Lanjut Kas`
                : `Bayar Refill ${formatRp(netContinueNextDay)} & Lanjut Kas`}
            </span>
          </button>
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() => onConfirm('full_return', netFullClose)}
            className="text-[11px] font-bold text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)] underline underline-offset-2 sm:self-end self-start disabled:opacity-50"
          >
            {netFullClose >= 0
              ? `Kurir berhenti: Tarik modal penuh (${formatRp(netFullClose)})`
              : `Kurir berhenti: Ganti talangan penuh (${formatRp(netFullClose)})`}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function AdminFinanceTab({
  couriers,
  settlements,
  appSettings,
  onRefresh,
  onPrintFinanceReport,
}: AdminFinanceTabProps) {
  const [syncing, setSyncing] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [showSettledHistory, setShowSettledHistory] = useState(false)
  const [showIdleCouriers, setShowIdleCouriers] = useState(false)

  // Riwayat setoran lunas diambil per halaman dari server, bukan dipotong
  // diam-diam 100 baris teratas.
  const [historyPage, setHistoryPage] = useState(1)
  const [historyData, setHistoryData] = useState<{
    items: any[]
    total: number
    pageSize: number
  }>({ items: [], total: 0, pageSize: SETTLED_PAGE_SIZE })
  const [historyLoading, setHistoryLoading] = useState(false)

  const loadHistoryPage = useCallback(
    async (page: number) => {
      setHistoryLoading(true)
      const res = await fetchSettledHistoryPageAction(page, SETTLED_PAGE_SIZE)
      setHistoryLoading(false)
      if (res.success && res.data) {
        setHistoryData({
          items: res.data.items,
          total: res.data.total,
          pageSize: res.data.pageSize,
        })
        setHistoryPage(res.data.page)
      }
    },
    []
  )

  useEffect(() => {
    if (showSettledHistory) void loadHistoryPage(historyPage)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSettledHistory, historyPage])

  const defaultSelectors = useMemo(() => getDefaultReportSelectors(), [])
  const [showReportModal, setShowReportModal] = useState(false)
  const [reportPeriodType, setReportPeriodType] =
    useState<FinanceReportPeriodType>('daily')
  const [reportDate, setReportDate] = useState(defaultSelectors.dateValue)
  const [reportMonth, setReportMonth] = useState(defaultSelectors.monthValue)
  const [reportYear, setReportYear] = useState(defaultSelectors.yearValue)
  const [reportPaperSize, setReportPaperSize] =
    useState<FinanceReportPaperSize>('A4')

  // Data buku besar dan laporan kas dimuat terpisah dari data dashboard, dan
  // hanya sebatas periode laporan yang sedang dilihat.
  const [orders, setOrders] = useState<any[]>([])
  const [availableYears, setAvailableYears] = useState<string[]>([defaultSelectors.yearValue])
  const [financeLoading, setFinanceLoading] = useState(false)
  const [financeError, setFinanceError] = useState<string | null>(null)
  const [financeReload, setFinanceReload] = useState(0)

  const reloadFinance = useCallback(async () => {
    setFinanceReload((t) => t + 1)
    await onRefresh()
  }, [onRefresh])

  useEffect(() => {
    let cancelled = false
    setFinanceLoading(true)
    const report =
      reportPeriodType === 'daily'
        ? { type: 'daily' as const, code: reportDate }
        : reportPeriodType === 'monthly'
          ? { type: 'monthly' as const, code: reportMonth }
          : { type: 'yearly' as const, code: reportYear }

    fetchFinanceOrdersAction(report).then((res: any) => {
      if (cancelled) return
      if (res?.success) {
        setOrders(res.data.orders)
        setAvailableYears(res.data.years)
        setFinanceError(null)
      } else {
        setFinanceError(res?.error || 'Gagal memuat data keuangan.')
      }
      setFinanceLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [reportPeriodType, reportDate, reportMonth, reportYear, financeReload])

  const cashReport = useMemo(
    () =>
      buildFinanceCashReport({
        orders,
        periodType: reportPeriodType,
        dateValue: reportDate,
        monthValue: reportMonth,
        yearValue: reportYear,
        appSettings,
      }),
    [orders, reportPeriodType, reportDate, reportMonth, reportYear, appSettings]
  )

  const finConfig = useMemo(() => resolveFinanceConfig(appSettings), [appSettings])

  const openSettlements = useMemo(
    () =>
      (settlements || []).filter(
        (s: any) => s && s.status !== 'settled'
      ),
    [settlements]
  )

  const settledHistoryCount = historyData.total
  const settledHistoryLastPage = Math.max(
    1,
    Math.ceil(settledHistoryCount / historyData.pageSize)
  )

  // Hitung transaksi berjalan hari ini / sebelum cutoff 16:00 yang belum dibukukan
  const liveCourierLedgers = useMemo(() => {
    const activeOrdersByCourier = new Map<string, { completed: any[]; inFlightCount: number }>()
    for (const ord of orders || []) {
      if (!ord || ord.orderCategory === 'service' || !ord.courier?._id) continue
      const cid = String(ord.courier._id).replace(/^drafts\./, '')
      if (!activeOrdersByCourier.has(cid)) {
        activeOrdersByCourier.set(cid, { completed: [], inFlightCount: 0 })
      }
      const bucket = activeOrdersByCourier.get(cid)!
      if (
        ord.status === 'completed' &&
        !ord.settlementId &&
        isOrderEligibleForCashLedger(ord, finConfig.financeLedgerStartedAt)
      ) {
        bucket.completed.push(ord)
      } else if (
        ['processing', 'accepted', 'shipped', 'delivering', 'delivered'].includes(
          ord.status
        )
      ) {
        bucket.inFlightCount++
      }
    }

    return (couriers || []).map((c: any) => {
      const cid = String(c._id).replace(/^drafts\./, '')
      const openingFloat =
        typeof c.customFloatCash === 'number'
          ? Math.max(0, c.customFloatCash)
          : finConfig.defaultCourierFloatCash
      const bucket = activeOrdersByCourier.get(cid) || { completed: [], inFlightCount: 0 }
      const summary = computeCourierLedgerSummary(bucket.completed, openingFloat, finConfig)
      const latestCompleted = bucket.completed[0]
      const currentPeriodKey = latestCompleted
        ? assignOrderSettlementPeriodKey(
            latestCompleted.completedAt || latestCompleted._updatedAt || latestCompleted._createdAt,
            finConfig.dailySettlementCutoffHour
          )
        : assignOrderSettlementPeriodKey(
            new Date().toISOString(),
            finConfig.dailySettlementCutoffHour
          )

      return {
        courier: c,
        courierId: cid,
        periodKey: currentPeriodKey,
        inFlightCount: bucket.inFlightCount,
        summary,
      }
    })
  }, [couriers, orders, finConfig])

  const kpiTotals = useMemo(() => {
    let totalCommission = 0
    let totalKalurahan = 0
    let totalTalangan = 0
    let totalUnsettledCount = 0

    for (const row of liveCourierLedgers) {
      totalCommission += row.summary.courierCommissionTotal
      totalKalurahan += row.summary.kalurahanFeeTotal
      totalTalangan += row.summary.kurirOutOfPocket
      totalUnsettledCount += row.summary.orderCount
    }
    for (const st of openSettlements) {
      totalCommission += Number(st.courierCommissionTotal || 0)
      totalKalurahan += Number(st.kalurahanFeeTotal || 0)
      totalTalangan += Number(st.kurirOutOfPocket || 0)
      totalUnsettledCount += Number(st.orderCount || 0)
    }

    return {
      totalCommission,
      totalKalurahan,
      totalTalangan,
      totalUnsettledCount,
      blockedCount: openSettlements.filter((s: any) => s.status === 'blocked_overdue')
        .length,
    }
  }, [liveCourierLedgers, openSettlements])

  const handleManualSync = async () => {
    setSyncing(true)
    setFeedback(null)
    const res = await syncCourierSettlementsAction()
    setSyncing(false)
    if (res.success && res.data) {
      setFeedback(
        `Sinkronisasi selesai: ${res.data.createdCount} rekap baru dibuat, ${res.data.warnedCount} pengingat >24 jam, ${res.data.blockedCount} dibekukan >48 jam.`
      )
      await reloadFinance()
    } else {
      setFeedback(res.error || 'Gagal menyinkronkan laporan kas.')
    }
  }

  const handleResetLedger = async () => {
    if (
      !confirm(
        'Reset seluruh rekap kas kurir menjadi nol dan mulai pencatatan buku baru dari sekarang?'
      )
    ) {
      return
    }
    setSyncing(true)
    setFeedback(null)
    const res = await resetCourierFinanceLedgerAction()
    setSyncing(false)
    if (res.success) {
      setFeedback('Seluruh rekap kas kurir telah di-reset bersih dan buku baru dimulai.')
      await reloadFinance()
    } else {
      alert(res.error || 'Gagal mereset buku kas kurir.')
    }
  }

  const handleConfirmSettlement = async (params: {
    settlementId?: string
    courierId: string
    courierName: string
    periodKey?: string
    mode: 'continue_float' | 'full_return'
    amount: number
  }) => {
    const actionDesc =
      params.mode === 'continue_float'
        ? params.amount >= 0
          ? `Terima setoran ${formatRp(params.amount)} dari ${params.courierName} (Lanjut Kas Besok)`
          : `Bayarkan refill/talangan ${formatRp(params.amount)} ke ${params.courierName} (Lanjut Kas Besok)`
        : params.amount >= 0
          ? `Terima setoran penuh ${formatRp(params.amount)} dari ${params.courierName} (Tutup Kas & tarik modal penuh - gunakan hanya jika kurir berhenti)`
          : `Ganti talangan penuh ${formatRp(params.amount)} ke ${params.courierName} (Tutup Kas & tarik modal penuh - gunakan hanya jika kurir berhenti)`

    if (!confirm(`Konfirmasi: ${actionDesc}?`)) return

    const key = `${params.settlementId || params.courierId}-${params.mode}`
    setBusyKey(key)
    setFeedback(null)
    const res = await confirmCourierSettlementAction({
      settlementId: params.settlementId,
      courierId: params.courierId,
      periodKey: params.periodKey,
      mode: params.mode,
    })
    setBusyKey(null)

    if (res.success) {
      setFeedback(`Setoran kas ${params.courierName} berhasil dikonfirmasi lunas.`)
      await reloadFinance()
    } else {
      alert(res.error || 'Gagal mengonfirmasi setoran kas.')
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Control Bar */}
      <div className="bg-[var(--vibe-surface)] p-5 rounded-2xl border border-[var(--vibe-border)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-black text-[var(--vibe-text-main)]">
            Keuangan Kas Kurir &amp; Setoran Kalurahan
          </h2>
          <p className="text-xs font-bold text-[var(--vibe-text-sub)] mt-0.5">
            Tarif ongkir {formatRp(finConfig.defaultShippingFee)} (Kurir{' '}
            {formatRp(finConfig.courierCommissionAmount)} + Kalurahan{' '}
            {formatRp(finConfig.kalurahanFeeAmount)}) | Kas Awal{' '}
            {formatRp(finConfig.defaultCourierFloatCash)} | Tutup buku harian pukul{' '}
            {String(finConfig.dailySettlementCutoffHour).padStart(2, '0')}:00 WIB (maks. tunda{' '}
            {finConfig.maxSettlementDelayHours} jam)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowReportModal(true)}
            className="px-4 py-2.5 rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-main)] text-xs font-black inline-flex items-center gap-2 hover:opacity-85 transition-opacity"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak Laporan Kas</span>
          </button>

          <button
            type="button"
            disabled={syncing}
            onClick={handleResetLedger}
            className="px-4 py-2.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-black hover:bg-rose-100 transition-colors disabled:opacity-50"
          >
            Reset Rekap Kas
          </button>

          <button
            type="button"
            disabled={syncing}
            onClick={handleManualSync}
            className="px-4 py-2.5 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black inline-flex items-center gap-2 hover:opacity-95 transition-opacity disabled:opacity-50"
          >
            {syncing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>Cek Tutup Buku 16.00</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-4 rounded-2xl bg-[var(--vibe-accent-1-lt)] border border-green-200 text-green-800 text-xs font-bold">
          {feedback}
        </div>
      )}

      {financeLoading && !financeError && (
        <div className="p-4 rounded-2xl bg-[var(--vibe-surface)] border border-[var(--vibe-border)] text-[var(--vibe-text-sub)] text-xs font-bold">
          Memuat data keuangan…
        </div>
      )}

      {financeError && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs font-bold">
          {financeError}
        </div>
      )}

      {/* 4 Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--vibe-surface)] p-5 rounded-2xl border border-[var(--vibe-border)]">
          <p className="text-[11px] font-black text-[var(--vibe-text-sub)] uppercase tracking-wider">
            Order Belum Tutup Setoran
          </p>
          <p className="text-2xl font-black text-[var(--vibe-text-main)] mt-1">
            {kpiTotals.totalUnsettledCount} Pesanan
          </p>
        </div>

        <div className="bg-[var(--vibe-surface)] p-5 rounded-2xl border border-[var(--vibe-border)]">
          <p className="text-[11px] font-black text-[var(--vibe-text-sub)] uppercase tracking-wider">
            Hak Upah Kurir Berjalan
          </p>
          <p className="text-2xl font-black text-[var(--vibe-accent-1)] mt-1">
            {formatRp(kpiTotals.totalCommission)}
          </p>
        </div>

        <div className="bg-[var(--vibe-surface)] p-5 rounded-2xl border border-[var(--vibe-border)]">
          <p className="text-[11px] font-black text-[var(--vibe-text-sub)] uppercase tracking-wider">
            Porsi Kas Kalurahan Berjalan
          </p>
          <p className="text-2xl font-black text-blue-700 mt-1">
            {formatRp(kpiTotals.totalKalurahan)}
          </p>
        </div>

        <div
          className={`p-5 rounded-2xl border ${
            kpiTotals.blockedCount > 0 || kpiTotals.totalTalangan > 0
              ? 'bg-red-50 border-red-200'
              : 'bg-[var(--vibe-surface)] border-[var(--vibe-border)]'
          }`}
        >
          <p className="text-[11px] font-black text-[var(--vibe-text-sub)] uppercase tracking-wider">
            Talangan / Blokir &gt;48 Jam
          </p>
          <p className="text-2xl font-black text-slate-900 mt-1">
            {kpiTotals.blockedCount > 0
              ? `${kpiTotals.blockedCount} Kurir Dibekukan`
              : kpiTotals.totalTalangan > 0
                ? formatRp(kpiTotals.totalTalangan)
                : 'Semua Tertib'}
          </p>
        </div>
      </div>

      {/* SECTION 1: Laporan Jatuh Tempo (Sudah Melewati Cutoff 16.00 WIB & Belum Lunas) */}
      <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[var(--vibe-accent-2-lt)] text-amber-700">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                Tagihan / Refill Tutup Buku 16.00 WIB ({openSettlements.length})
              </h3>
              <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                Laporan yang sudah melewati jam batas harian dan menunggu penyelesaian dengan Admin
              </p>
            </div>
          </div>
        </div>

        {openSettlements.length === 0 ? (
          <div className="p-6 rounded-xl bg-[var(--vibe-surface-sub)] text-center text-xs font-bold text-[var(--vibe-text-sub)]">
            Tidak ada tunggakan setoran tutup buku dari periode sebelumnya.
          </div>
        ) : (
          <div className="space-y-3">
            {openSettlements.map((st: any) => {
              const isBlocked = st.status === 'blocked_overdue'
              const isWarned = st.status === 'overdue_warning'
              const netNext = Number(st.netContinueNextDay || 0)
              const netClose = Number(st.netFullClose || 0)
              return (
                <div
                  key={st._id}
                  className={`p-5 rounded-2xl border space-y-4 ${
                    isBlocked
                      ? 'bg-red-50/70 border-red-300'
                      : isWarned
                        ? 'bg-amber-50/70 border-amber-300'
                        : 'bg-[var(--vibe-surface-sub)] border-[var(--vibe-border)]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-black text-[var(--vibe-text-main)]">
                          {st.courierName}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-white border border-[var(--vibe-border)] text-[11px] font-black">
                          Periode {st.periodKey}
                        </span>
                        {isBlocked ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-black inline-flex items-center gap-1">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>Dibekukan (&gt;48 Jam)</span>
                          </span>
                        ) : isWarned ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-black inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Terlambat (&gt;24 Jam)</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-black">
                            Menunggu Penyelesaian
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-[var(--vibe-text-sub)] mt-1">
                        {st.orderCount} pesanan selesai | Batas akhir:{' '}
                        {st.dueAt
                          ? formatWibDateTime(st.dueAt, {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })
                          : '-'}
                      </p>
                    </div>
                  </div>

                  <LedgerCalculationBox
                    openingFloatCash={Number(st.openingFloatCash || 0)}
                    sellerCashPaid={Number(st.sellerCashPaid || 0)}
                    codOrderTotal={Number(st.codOrderTotal || 0)}
                    qrisOrderTotal={Number(st.qrisOrderTotal || 0)}
                    endingCashInHand={Number(st.endingCashInHand || 0)}
                    courierCommissionTotal={Number(st.courierCommissionTotal || 0)}
                    kalurahanFeeTotal={Number(st.kalurahanFeeTotal || 0)}
                    kurirOutOfPocket={Number(st.kurirOutOfPocket || 0)}
                    netContinueNextDay={netNext}
                    netFullClose={netClose}
                    courierName={st.courierName}
                    busyKey={busyKey}
                    onConfirm={(mode, amount) =>
                      handleConfirmSettlement({
                        settlementId: st._id,
                        courierId: st.courierId,
                        courierName: st.courierName,
                        periodKey: st.periodKey,
                        mode,
                        amount,
                      })
                    }
                  />
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* SECTION 2: Pantauan Kas Berjalan Hari Ini (Sebelum Jam 16.00) */}
      {(() => {
        const activeRows = liveCourierLedgers.filter(
          (r) =>
            r.summary.orderCount > 0 ||
            r.inFlightCount > 0 ||
            r.courier.isSettlementBlocked
        )
        const idleRowsCount = liveCourierLedgers.length - activeRows.length
        const displayedRows = showIdleCouriers ? liveCourierLedgers : activeRows

        return (
          <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[var(--vibe-accent-1-lt)] text-[var(--vibe-accent-1)]">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[var(--vibe-text-main)]">
                    Pantauan Kas Berjalan Hari Ini ({activeRows.length} Kurir Bertugas)
                  </h3>
                  <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                    Otomatis ditutup &amp; ditagihkan pukul{' '}
                    {String(finConfig.dailySettlementCutoffHour).padStart(2, '0')}:00 WIB
                  </p>
                </div>
              </div>

              {idleRowsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowIdleCouriers((v) => !v)}
                  className="px-3.5 py-2 rounded-xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] text-xs font-black text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)]"
                >
                  {showIdleCouriers
                    ? 'Sembunyikan Kurir 0 Transaksi'
                    : `Tampilkan Semua Kurir (+${idleRowsCount} tanpa transaksi)`}
                </button>
              )}
            </div>

            {displayedRows.length === 0 ? (
              <div className="p-6 rounded-xl bg-[var(--vibe-surface-sub)] text-center text-xs font-bold text-[var(--vibe-text-sub)]">
                Belum ada kurir yang memiliki transaksi selesai atau pengantaran aktif pada periode berjalan.
              </div>
            ) : (
              <div className="space-y-4">
                {displayedRows.map((row) => {
                  const { courier, summary, inFlightCount } = row
                  return (
                    <div
                      key={row.courierId}
                      className={`p-5 rounded-2xl border space-y-4 ${
                        courier.isSettlementBlocked
                          ? 'bg-red-50/50 border-red-200'
                          : 'bg-[var(--vibe-surface-sub)] border-[var(--vibe-border)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Truck className="w-4 h-4 text-[var(--vibe-text-sub)]" />
                          <h4 className="text-base font-black text-[var(--vibe-text-main)]">
                            {courier.name}
                          </h4>
                          <span className="px-2.5 py-0.5 rounded-full bg-white border border-[var(--vibe-border)] text-[11px] font-bold text-[var(--vibe-text-sub)]">
                            {summary.orderCount} Selesai | {inFlightCount} Sedang Antar
                          </span>
                          {courier.isSettlementBlocked && (
                            <span className="px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black">
                              Dibekukan
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-bold text-[var(--vibe-text-sub)]">
                          Modal Awal: {formatRp(summary.openingFloatCash)}
                        </span>
                      </div>

                      {summary.orderCount > 0 ? (
                        <LedgerCalculationBox
                          openingFloatCash={summary.openingFloatCash}
                          sellerCashPaid={summary.sellerCashPaid}
                          codOrderTotal={summary.codOrderTotal}
                          qrisOrderTotal={summary.qrisOrderTotal}
                          endingCashInHand={summary.endingCashInHand}
                          courierCommissionTotal={summary.courierCommissionTotal}
                          kalurahanFeeTotal={summary.kalurahanFeeTotal}
                          kurirOutOfPocket={summary.kurirOutOfPocket}
                          netContinueNextDay={summary.netContinueNextDay}
                          netFullClose={summary.netFullClose}
                          courierName={courier.name}
                          busyKey={busyKey}
                          onConfirm={(mode, amount) =>
                            handleConfirmSettlement({
                              courierId: row.courierId,
                              courierName: courier.name,
                              periodKey: row.periodKey,
                              mode,
                              amount,
                            })
                          }
                        />
                      ) : (
                        <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                          Belum ada pesanan selesai pada periode berjalan (Rp0 tagihan).
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })()}

      {/* SECTION 3: Riwayat Setoran Lunas */}
      <div className="bg-[var(--vibe-surface)] p-6 rounded-2xl border border-[var(--vibe-border)] space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-black text-[var(--vibe-text-main)]">
            Riwayat Setoran Lunas ({settledHistoryCount})
          </h3>
          <button
            type="button"
            onClick={() => setShowSettledHistory((v) => !v)}
            className="text-xs font-black text-[var(--vibe-accent-1)]"
          >
            {showSettledHistory ? 'Sembunyikan' : 'Tampilkan Riwayat'}
          </button>
        </div>

        {showSettledHistory && (
          <div className="overflow-x-auto">
            {historyLoading ? (
              <p className="text-xs font-bold text-[var(--vibe-text-sub)] py-4 text-center">
                Memuat riwayat setoran...
              </p>
            ) : historyData.items.length === 0 ? (
              <p className="text-xs font-bold text-[var(--vibe-text-sub)] py-4 text-center">
                Belum ada riwayat setoran kas kurir yang selesai.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--vibe-border)] text-[var(--vibe-text-sub)]">
                    <th className="py-2.5 pr-3 font-black">Periode</th>
                    <th className="py-2.5 pr-3 font-black">Kurir</th>
                    <th className="py-2.5 pr-3 font-black">Order</th>
                    <th className="py-2.5 pr-3 font-black">Upah Kurir</th>
                    <th className="py-2.5 pr-3 font-black">Kas Kalurahan</th>
                    <th className="py-2.5 pr-3 font-black">Disetor / Refill</th>
                    <th className="py-2.5 font-black">Selesai Pada</th>
                  </tr>
                </thead>
                <tbody>
                  {historyData.items.map((h: any) => {
                    const amt = Number(h.settledAmount || 0)
                    return (
                      <tr key={h._id} className="border-b border-[var(--vibe-border)]">
                        <td className="py-3 pr-3 font-bold">{h.periodKey}</td>
                        <td className="py-3 pr-3 font-black">{h.courierName}</td>
                        <td className="py-3 pr-3 font-bold">{h.orderCount}</td>
                        <td className="py-3 pr-3 font-bold text-[var(--vibe-accent-1)]">
                          {formatRp(h.courierCommissionTotal || 0)}
                        </td>
                        <td className="py-3 pr-3 font-bold text-blue-700">
                          {formatRp(h.kalurahanFeeTotal || 0)}
                        </td>
                        <td className="py-3 pr-3 font-black">
                          {amt >= 0 ? `Setor ${formatRp(amt)}` : `Refill ${formatRp(amt)}`}
                        </td>
                        <td className="py-3 text-[var(--vibe-text-sub)]">
                          {h.settledAt
                            ? formatWibDateTime(h.settledAt, {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })
                            : '-'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}

            {settledHistoryLastPage > 1 && !historyLoading && (
              <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-[var(--vibe-border)]">
                <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
                  Halaman {historyPage} dari {settledHistoryLastPage} · {settledHistoryCount} setoran
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={historyPage <= 1}
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-2 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={historyPage >= settledHistoryLastPage}
                    onClick={() =>
                      setHistoryPage((p) => Math.min(settledHistoryLastPage, p + 1))
                    }
                    className="px-3 py-2 rounded-xl bg-[var(--vibe-surface-sub)] text-xs font-black disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Pratinjau & Cetak Laporan Kas A4 / F4 */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-sm flex flex-col p-3 sm:p-5 print:hidden">
          <div className="bg-[var(--vibe-surface)] border border-[var(--vibe-border)] rounded-2xl p-3 sm:p-4 max-w-6xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 shadow-xl">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-[var(--vibe-surface-sub)] p-1">
                {(['daily', 'monthly', 'yearly'] as const).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setReportPeriodType(pt)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-black transition-colors ${
                      reportPeriodType === pt
                        ? 'bg-[var(--vibe-accent-1)] text-white'
                        : 'text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)]'
                    }`}
                  >
                    {pt === 'daily' ? 'Harian' : pt === 'monthly' ? 'Bulanan' : 'Tahunan'}
                  </button>
                ))}
              </div>

              {reportPeriodType === 'daily' && (
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--vibe-border)] bg-white text-xs font-bold text-[var(--vibe-text-main)]"
                />
              )}
              {reportPeriodType === 'monthly' && (
                <input
                  type="month"
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--vibe-border)] bg-white text-xs font-bold text-[var(--vibe-text-main)]"
                />
              )}
              {reportPeriodType === 'yearly' && (
                <select
                  value={reportYear}
                  onChange={(e) => setReportYear(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-[var(--vibe-border)] bg-white text-xs font-bold text-[var(--vibe-text-main)]"
                >
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      Tahun {yr}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={reportPaperSize}
                onChange={(e) =>
                  setReportPaperSize(e.target.value as FinanceReportPaperSize)
                }
                aria-label="Ukuran Kertas Laporan"
                className="px-3 py-1.5 rounded-xl border border-[var(--vibe-border)] bg-white text-xs font-bold text-[var(--vibe-text-main)]"
              >
                <option value="A4">Kertas A4 Tegak</option>
                <option value="A4-landscape">Kertas A4 Mendatar</option>
                <option value="F4">Kertas F4 / Folio</option>
              </select>
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => {
                  if (onPrintFinanceReport) {
                    onPrintFinanceReport({
                      report: cashReport,
                      paperSize: reportPaperSize,
                    })
                  } else {
                    window.print()
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black inline-flex items-center gap-2 hover:opacity-95"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak / Simpan PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="p-2 rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)]"
                title="Tutup Pratinjau"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto py-5">
            <AdminFinancePrintReport
              report={cashReport}
              paperSize={reportPaperSize}
            />
          </div>
        </div>
      )}
    </div>
  )
}
