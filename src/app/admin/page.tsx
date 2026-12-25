'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import {
  Loader2,
  RefreshCw,
  LogOut,
  Package,
  Printer,
  Users,
  ShoppingBag,
  Image as ImageIcon,
  Rocket,
  Settings,
  Wallet,
  ExternalLink,
  MapPin,
  Power,
  BookOpen,
} from 'lucide-react'
import {
  fetchAdminDashboardData,
  verifyAdminPin,
  verifyAdminSession,
  adminToggleOutOfService,
  fetchOrdersPageAction,
} from '@/app/actions/admin'
import { formatWibDateTime } from '@/lib/formatDisplay'
import { findIncompletePartners, type IncompletePartnerItem } from '@/lib/incompletePartners'
import SoundAlertToggle from '@/components/SoundAlertToggle'
import PushNotifyToggle from '@/components/PushNotifyToggle'
import {
  isSoundAlertEnabled,
  playOrderAlertChime,
  vibrateAlert,
} from '@/lib/orderAlertSound'
import AdminOrdersTab from './_components/AdminOrdersTab'
import AdminFinanceTab from './_components/AdminFinanceTab'
import AdminPartnersTab from './_components/AdminPartnersTab'
import AdminIncompletePartnersModal from './_components/AdminIncompletePartnersModal'
import AdminMapTab from './_components/AdminMapTab'
import AdminCatalogTab from './_components/AdminCatalogTab'
import AdminContentTab from './_components/AdminContentTab'
import AdminSettingsQrisTab from './_components/AdminSettingsQrisTab'
import AdminFinancePrintReport from '@/components/AdminFinancePrintReport'
import type {
  FinanceCashReport,
  FinanceReportPaperSize,
} from '@/lib/financeReport'

type ActiveTab =
  | 'orders'
  | 'finance'
  | 'partners'
  | 'map'
  | 'catalog'
  | 'content'
  | 'incubator'
  | 'settings'

export default function AdminDashboardPage() {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [pinInput, setPinInput] = useState('')
  const [verifyingPin, setVerifyingPin] = useState(false)
  const [errorPin, setErrorPin] = useState('')

  const [activeTab, setActiveTab] = useState<ActiveTab>('orders')
  const [loading, setLoading] = useState(true)
  const [dashboardLoaded, setDashboardLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [adminToken, setAdminToken] = useState<string | undefined>(undefined)
  const prevNeedsActionRef = useRef<number | null>(null)
  const [togglingService, setTogglingService] = useState(false)
  const [incompleteModalOpen, setIncompleteModalOpen] = useState(false)
  const [incompleteChecked, setIncompleteChecked] = useState(false)
  const [focusPartner, setFocusPartner] = useState<{
    subTab: 'vendors' | 'couriers'
    name: string
    seq: number
  } | null>(null)
  const [financePrintPayload, setFinancePrintPayload] = useState<{
    report: FinanceCashReport
    paperSize: FinanceReportPaperSize
  } | null>(null)

  // Rekap cetak hanya dibutuhkan saat benar-benar mencetak, jadi tidak ikut
  // dimuat bersama data dashboard.
  const [printOrders, setPrintOrders] = useState<any[]>([])
  const printListLoaded = useRef(false)

  useEffect(() => {
    const onBeforePrint = () => {
      if (financePrintPayload || printListLoaded.current) return
      printListLoaded.current = true
      fetchOrdersPageAction({ page: 1, pageSize: 5000 }).then((res: any) => {
        if (!res?.success) return
        setPrintOrders(res.data.items)
        // Cetakan pertama keburu jalan sebelum datanya sampai; ulangi sekali.
        setTimeout(() => window.print(), 60)
      })
    }
    window.addEventListener('beforeprint', onBeforePrint)
    return () => window.removeEventListener('beforeprint', onBeforePrint)
  }, [financePrintPayload])

  useEffect(() => {
    const resetPrintMode = () => setFinancePrintPayload(null)
    window.addEventListener('afterprint', resetPrintMode)
    return () => window.removeEventListener('afterprint', resetPrintMode)
  }, [])

  const handlePrintFinanceReport = (payload: {
    report: FinanceCashReport
    paperSize: FinanceReportPaperSize
  }) => {
    setFinancePrintPayload(payload)
    setTimeout(() => window.print(), 80)
  }

  const [dashboardData, setDashboardData] = useState<any>({
    needsActionCount: 0,
    vendors: [],
    couriers: [],
    customers: [],
    products: [],
    services: [],
    categories: [],
    banners: [],
    articles: [],
    incubatorServices: [],
    incubatorSettings: null,
    courierSettlements: [],
    appSettings: {
      siteName: 'PAWON PONDOKREJO',
      adminPhone: '+62895325586281',
      adminPhone2: '',
      adminPin: '12341',
      defaultShippingFee: 6000,
      courierCommissionAmount: 4000,
      kalurahanFeeAmount: 2000,
      kalurahanItemFee: 0,
      defaultCourierFloatCash: 100000,
      dailySettlementCutoffHour: 16,
      maxSettlementDelayHours: 48,
      isMaintenance: false,
      isOperatingHoursEnabled: false,
      operatingOpenHour: 7,
      operatingCloseHour: 16,
      operatingClosedMessage: '',
      isDistanceShippingEnabled: false,
      shippingBaseKm: 1.5,
      shippingExtraFeePerKm: 2000,
      shippingMaxFee: 15000,
      shippingRoadFactor: 1.3,
      isQrisEnabled: true,
      qrisMerchantName: 'PAWON PONDOKREJO',
      qrisNmid: 'ID1026654710957',
      qrisStaticPayload: '',
      isSopAutoEnabled: true,
      sopPendingCancelHours: 24,
      sopStuckWarningHours: 4,
      sopDeliveredCompleteHours: 2,
      sopProcessingCancelHours: 48,
      sopLastRunAt: null,
    },
  })

  const loadAllData = useCallback(async (isBackground = false) => {
    if (!isBackground) setLoading(true)
    else setRefreshing(true)

    const res = await fetchAdminDashboardData()
    if (res.success && res.data) {
      const nextNeeds = Number(res.data.needsActionCount || 0)
      if (prevNeedsActionRef.current !== null && nextNeeds > prevNeedsActionRef.current) {
        if (isSoundAlertEnabled('admin')) {
          playOrderAlertChime('new')
          vibrateAlert([200, 100, 200])
        }
      }
      prevNeedsActionRef.current = nextNeeds
      setDashboardData(res.data)
      setDashboardLoaded(true)
    }

    setLoading(false)
    setRefreshing(false)
  }, [])

  useEffect(() => {
    const savedToken = localStorage.getItem('pawon_admin_session')
    if (!savedToken) {
      sessionStorage.removeItem('pawon_admin_auth')
      setLoading(false)
      return
    }
    verifyAdminSession(savedToken).then((res) => {
      if (res.valid) {
        setAdminToken(savedToken)
        setIsAuthenticated(true)
      } else {
        localStorage.removeItem('pawon_admin_session')
        setLoading(false)
      }
    })
  }, [])

  useEffect(() => {
    if (isAuthenticated) {
      loadAllData(false)
      const interval = setInterval(() => {
        loadAllData(true)
      }, 30000)
      return () => clearInterval(interval)
    }
  }, [isAuthenticated, loadAllData])

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setVerifyingPin(true)
    setErrorPin('')
    const res = await verifyAdminPin(pinInput)
    setVerifyingPin(false)

    if (res.success) {
      if (res.sessionToken) {
        localStorage.setItem('pawon_admin_session', res.sessionToken)
        setAdminToken(res.sessionToken)
      }
      setIsAuthenticated(true)
    } else {
      setErrorPin(res.error || 'PIN tidak sesuai.')
    }
  }

  const incompletePartners = React.useMemo(
    () => findIncompletePartners(dashboardData.vendors, dashboardData.couriers),
    [dashboardData.vendors, dashboardData.couriers]
  )

  useEffect(() => {
    if (!isAuthenticated || !dashboardLoaded || incompleteChecked) return
    setIncompleteChecked(true)
    if (incompletePartners.total === 0) return
    try {
      if (sessionStorage.getItem('pawon_incomplete_partners_dismissed') === '1') return
    } catch {
      // Abaikan bila sessionStorage diblokir mode privat.
    }
    setIncompleteModalOpen(true)
  }, [isAuthenticated, dashboardLoaded, incompleteChecked, incompletePartners.total])

  const dismissIncompleteModal = () => {
    setIncompleteModalOpen(false)
    try {
      sessionStorage.setItem('pawon_incomplete_partners_dismissed', '1')
    } catch {
      // Abaikan bila sessionStorage diblokir mode privat.
    }
  }

  const handleSelectIncompletePartner = (item: IncompletePartnerItem) => {
    dismissIncompleteModal()
    setFocusPartner({
      subTab: item.role === 'courier' ? 'couriers' : 'vendors',
      name: item.name,
      seq: Date.now(),
    })
    setActiveTab('partners')
  }

  const handleOpenPartnersTabFromModal = (subTab: 'couriers' | 'vendors') => {
    dismissIncompleteModal()
    setFocusPartner({ subTab, name: '', seq: Date.now() })
    setActiveTab('partners')
  }

  const handleLogout = () => {
    localStorage.removeItem('pawon_admin_session')
    sessionStorage.removeItem('pawon_admin_auth')
    sessionStorage.removeItem('pawon_incomplete_partners_dismissed')
    setDashboardLoaded(false)
    setIncompleteChecked(false)
    setIncompleteModalOpen(false)
    setAdminToken(undefined)
    prevNeedsActionRef.current = null
    setIsAuthenticated(false)
    setPinInput('')
  }

  const handleToggleOutOfService = async () => {
    const currentlyClosed = Boolean(dashboardData.appSettings?.isMaintenance)
    const nextClosed = !currentlyClosed
    let reason: string | undefined
    if (nextClosed) {
      const input = window.prompt(
        'Aktifkan Tutup Serentak PAWON?\n\nMasukkan pesan pengumuman untuk warga (atau biarkan standar):',
        dashboardData.appSettings?.operatingClosedMessage ||
          'PAWON sedang tutup sementara. Pesanan baru akan dibuka kembali nanti.'
      )
      if (input === null) return
      reason = input
    } else if (!confirm('Buka kembali layanan belanja PAWON untuk warga?')) {
      return
    }

    setTogglingService(true)
    const res = await adminToggleOutOfService(nextClosed, reason)
    setTogglingService(false)
    if (res.success) {
      setDashboardData((prev: any) => ({
        ...prev,
        appSettings: {
          ...prev.appSettings,
          isMaintenance: nextClosed,
          operatingClosedMessage:
            res.operatingClosedMessage ?? prev.appSettings?.operatingClosedMessage,
        },
      }))
    } else {
      alert(res.error)
    }
  }

  if (!isAuthenticated && !loading) {
    return (
      <div className="min-h-[100dvh] bg-[var(--vibe-background)] flex items-center justify-center p-6">
        <form
          onSubmit={handleLogin}
          className="bg-[var(--vibe-surface)] p-10 rounded-3xl border border-[var(--vibe-border)] max-w-sm w-full text-center"
        >
          <img
            src="/logo-pawon.webp"
            alt="Logo PAWON — Pasar Warga Pondokrejo"
            className="h-12 w-auto object-contain mx-auto mb-5"
          />
          <h1 className="text-2xl font-black text-[var(--vibe-text-main)] mb-2">
            Admin PAWON
          </h1>
          <p className="text-[var(--vibe-text-sub)] font-bold text-sm mb-6">
            Masukkan PIN Admin Kalurahan
          </p>

          <input
            type="password"
            inputMode="numeric"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="*****"
            className="w-full text-center text-3xl tracking-[0.4em] font-black p-4 bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] rounded-2xl outline-none focus:border-[var(--vibe-accent-1)] mb-4"
          />

          {errorPin && (
            <p className="text-red-600 text-xs font-bold mb-4">{errorPin}</p>
          )}

          <button
            type="submit"
            disabled={verifyingPin}
            className="w-full bg-[var(--vibe-accent-1)] text-white font-black py-4 rounded-2xl transition-opacity hover:opacity-95 flex items-center justify-center gap-2"
          >
            {verifyingPin ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              'Masuk Dasbor'
            )}
          </button>
        </form>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--vibe-background)]">
        <Loader2 className="w-10 h-10 animate-spin text-[var(--vibe-text-muted)]" />
      </div>
    )
  }

  const navItems: Array<{
    id: ActiveTab
    label: string
    icon: React.ReactNode
    badge?: number
  }> = [
    {
      id: 'orders',
      label: 'Pesanan',
      icon: <Package className="w-4 h-4" />,
      badge: dashboardData.needsActionCount || 0,
    },
    {
      id: 'finance',
      label: 'Keuangan Kurir',
      icon: <Wallet className="w-4 h-4" />,
      badge: (dashboardData.courierSettlements || []).filter(
        (s: any) => s.status !== 'settled'
      ).length,
    },
    {
      id: 'partners',
      label: 'Mitra & Warga',
      icon: <Users className="w-4 h-4" />,
      badge: dashboardData.vendors.filter((v: any) => !v.isVerified).length,
    },
    {
      id: 'map',
      label: 'Peta UMKM',
      icon: <MapPin className="w-4 h-4" />,
    },
    {
      id: 'catalog',
      label: 'Katalog & Kategori',
      icon: <ShoppingBag className="w-4 h-4" />,
    },
    {
      id: 'content',
      label: 'Konten & Banner',
      icon: <ImageIcon className="w-4 h-4" />,
    },
    {
      id: 'incubator',
      label: 'Inkubator UMKM',
      icon: <Rocket className="w-4 h-4" />,
    },
    {
      id: 'settings',
      label: 'Pengaturan & QRIS',
      icon: <Settings className="w-4 h-4" />,
    },
  ]

  return (
    <div className="min-h-screen bg-[var(--vibe-background)] pb-20 print:bg-white print:pb-0">
      {/* Header */}
      <header className="bg-[var(--vibe-surface)] border-b border-[var(--vibe-border)] sticky top-0 z-40 print:hidden">
        <div className="container mx-auto px-3 sm:px-4 py-3 sm:py-4 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <img
              src="/logo-pawon.webp"
              alt="Logo PAWON"
              className="h-8 sm:h-9 w-auto object-contain shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-black text-[var(--vibe-text-main)] leading-tight truncate">
                Panel Admin
              </h1>
              <p className="text-[11px] text-[var(--vibe-text-sub)] font-bold truncate">
                Kalurahan Pondokrejo
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              disabled={togglingService}
              onClick={handleToggleOutOfService}
              className={`hidden sm:inline-flex px-3 py-2 rounded-xl text-xs font-black items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap ${
                dashboardData.appSettings?.isMaintenance
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
              }`}
              title="Buka atau tutup layanan belanja PAWON"
            >
              {togglingService ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Power className="w-4 h-4 shrink-0" />
              )}
              <span>
                {dashboardData.appSettings?.isMaintenance
                  ? 'PAWON Tutup (Klik Buka)'
                  : 'Tutup Serentak PAWON'}
              </span>
            </button>
            <SoundAlertToggle scope="admin" compact />
            <PushNotifyToggle
              role="admin"
              subjectId="admin"
              sessionToken={adminToken}
              compact
            />
            <Link
              href="/manual/admin"
              className="p-2 sm:px-3 sm:py-2 min-w-[36px] min-h-[36px] rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)] text-xs font-black inline-flex items-center justify-center gap-1.5 transition-colors"
              title="Panduan Admin"
            >
              <BookOpen className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Panduan</span>
            </Link>
            <Link
              href="/"
              className="p-2 sm:px-3 sm:py-2 min-w-[36px] min-h-[36px] rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)] text-xs font-black inline-flex items-center justify-center gap-1.5 transition-colors"
              title="Buka Etalase Warga"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Lihat Toko</span>
            </Link>
            <button
              type="button"
              onClick={() => {
                setFinancePrintPayload(null)
                setTimeout(() => window.print(), 40)
              }}
              className="p-2 sm:p-2.5 min-w-[36px] min-h-[36px] rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors inline-flex items-center justify-center"
              title="Cetak Laporan Pesanan"
            >
              <Printer className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
            <button
              type="button"
              onClick={() => loadAllData(true)}
              className="p-2 sm:p-2.5 min-w-[36px] min-h-[36px] rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)] transition-colors inline-flex items-center justify-center"
              title="Sinkronkan Data"
            >
              <RefreshCw
                className={`w-4 h-4 sm:w-5 sm:h-5 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="p-2 sm:p-2.5 min-w-[36px] min-h-[36px] rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition-colors inline-flex items-center justify-center"
              title="Keluar"
            >
              <LogOut className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Mobile Out of Service Action Strip */}
        <div className="sm:hidden px-3 pb-2.5">
          <button
            type="button"
            disabled={togglingService}
            onClick={handleToggleOutOfService}
            className={`w-full px-3.5 py-2.5 rounded-xl text-xs font-black flex items-center justify-between gap-2 transition-colors disabled:opacity-50 ${
              dashboardData.appSettings?.isMaintenance
                ? 'bg-red-600 text-white'
                : 'bg-amber-50 text-amber-900 border border-amber-200'
            }`}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              {togglingService ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Power className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate">
                {dashboardData.appSettings?.isMaintenance
                  ? 'PAWON Sedang Tutup Sementara'
                  : 'Tutup Serentak PAWON'}
              </span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-lg text-[11px] font-black shrink-0 ${
                dashboardData.appSettings?.isMaintenance
                  ? 'bg-white/20 text-white'
                  : 'bg-amber-200/70 text-amber-950'
              }`}
            >
              {dashboardData.appSettings?.isMaintenance ? 'Buka' : 'Aktifkan'}
            </span>
          </button>
        </div>

        {/* 8-Tab Navigation Bar */}
        <div className="container mx-auto px-3 sm:px-4 pb-3 overflow-x-auto no-scrollbar">
          <nav className="flex items-center gap-1.5 sm:gap-2 min-w-max">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs font-black transition-colors inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 min-h-[36px] ${
                  activeTab === item.id
                    ? 'bg-[var(--vibe-text-main)] text-white'
                    : 'bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-black leading-none">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="container mx-auto px-3 sm:px-4 mt-4 sm:mt-6 print:hidden">
        {activeTab === 'orders' && (
          <AdminOrdersTab
            couriers={dashboardData.couriers}
            sopConfig={dashboardData.appSettings}
            onRefresh={() => loadAllData(true)}
          />
        )}

        {activeTab === 'finance' && (
          <AdminFinanceTab
            couriers={dashboardData.couriers}
            settlements={dashboardData.courierSettlements || []}
            appSettings={dashboardData.appSettings}
            onRefresh={() => loadAllData(true)}
            onPrintFinanceReport={handlePrintFinanceReport}
          />
        )}

        {activeTab === 'partners' && (
          <AdminPartnersTab
            vendors={dashboardData.vendors}
            couriers={dashboardData.couriers}
            customers={dashboardData.customers}
            onRefresh={() => loadAllData(true)}
            incompleteTotal={incompletePartners.total}
            onOpenIncompleteModal={() => setIncompleteModalOpen(true)}
            focusPartner={focusPartner}
          />
        )}

        {activeTab === 'map' && (
          <AdminMapTab
            vendors={dashboardData.vendors}
            onRefresh={() => loadAllData(true)}
          />
        )}

        {activeTab === 'catalog' && (
          <AdminCatalogTab
            products={dashboardData.products}
            services={dashboardData.services}
            categories={dashboardData.categories}
            vendors={dashboardData.vendors}
            onRefresh={() => loadAllData(true)}
          />
        )}

        {activeTab === 'content' && (
          <AdminContentTab
            mode="content"
            banners={dashboardData.banners}
            articles={dashboardData.articles}
            incubatorServices={dashboardData.incubatorServices}
            incubatorSettings={dashboardData.incubatorSettings}
            onRefresh={() => loadAllData(true)}
          />
        )}

        {activeTab === 'incubator' && (
          <AdminContentTab
            mode="incubator"
            banners={dashboardData.banners}
            articles={dashboardData.articles}
            incubatorServices={dashboardData.incubatorServices}
            incubatorSettings={dashboardData.incubatorSettings}
            onRefresh={() => loadAllData(true)}
          />
        )}

        {activeTab === 'settings' && (
          <AdminSettingsQrisTab
            initialSettings={dashboardData.appSettings}
            onRefresh={() => loadAllData(true)}
          />
        )}
      </main>

      <AdminIncompletePartnersModal
        open={incompleteModalOpen && incompletePartners.total > 0}
        data={incompletePartners}
        onClose={dismissIncompleteModal}
        onSelectPartner={handleSelectIncompletePartner}
        onOpenPartnersTab={handleOpenPartnersTabFromModal}
      />

      {/* Print Table */}
      {financePrintPayload ? (
        <div className="hidden print:block bg-white">
          <AdminFinancePrintReport
            report={financePrintPayload.report}
            paperSize={financePrintPayload.paperSize}
            isPrintDom
          />
        </div>
      ) : (
        <div className="hidden print:block p-8 bg-white font-sans text-slate-900">
        <div className="text-center mb-8 border-b-2 border-slate-900 pb-6">
          <h1 className="text-3xl font-black uppercase tracking-widest">
            Rekapitulasi Pesanan
          </h1>
          <p className="text-slate-500 font-bold mt-2">
            PAWON Pondokrejo - Dicetak pada{' '}
            {formatWibDateTime(new Date(), { dateStyle: 'long', timeStyle: 'short' })}
          </p>
        </div>

        <table className="w-full text-left border-collapse mb-8">
          <thead>
            <tr className="border-b-2 border-slate-800 text-sm">
              <th className="py-4 px-3 font-black uppercase bg-slate-50">No.</th>
              <th className="py-4 px-3 font-black uppercase bg-slate-50">Waktu</th>
              <th className="py-4 px-3 font-black uppercase bg-slate-50">
                Pelanggan
              </th>
              <th className="py-4 px-3 font-black uppercase bg-slate-50">Metode</th>
              <th className="py-4 px-3 font-black uppercase bg-slate-50">Status</th>
              <th className="py-4 px-3 font-black uppercase bg-slate-50 text-right">
                Total
              </th>
            </tr>
          </thead>
          <tbody className="text-sm align-top">
            {printOrders.map((order: any) => (
              <tr key={order._id} className="border-b border-slate-200">
                <td className="py-4 px-3 font-black">{order.orderNumber}</td>
                <td className="py-4 px-3">
                  {formatWibDateTime(order._createdAt, { dateStyle: 'short', timeStyle: 'short' })}
                </td>
                <td className="py-4 px-3">
                  <div className="font-bold">{order.customerName}</div>
                  <div className="text-xs mt-1">{order.customerPhone}</div>
                </td>
                <td className="py-4 px-3 font-bold uppercase">
                  {order.paymentMethod || 'cod'}
                </td>
                <td className="py-4 px-3 font-bold">
                  {order.status === 'completed'
                    ? 'Selesai'
                    : order.status === 'cancelled'
                      ? 'Dibatalkan'
                      : order.status === 'delivered'
                        ? 'Diserahkan'
                        : order.status === 'delivering'
                          ? 'Diantar'
                          : order.status === 'shipped'
                            ? 'Diambil Kurir'
                            : order.status === 'processing'
                              ? 'Diproses'
                              : order.status === 'accepted'
                                ? 'Dijemput Kurir'
                                : order.status === 'problem'
                                  ? 'Kendala'
                                  : 'Menunggu'}
                </td>
                <td className="py-4 px-3 text-right font-black">
                  Rp {(order.totalAmount || 0).toLocaleString('id-ID')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </div>
  )
}
