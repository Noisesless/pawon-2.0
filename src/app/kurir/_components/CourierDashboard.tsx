'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import RatingBadge from '@/components/RatingBadge'
import ConfirmDialog from '@/components/ConfirmDialog'
import SoundAlertToggle from '@/components/SoundAlertToggle'
import PushNotifyToggle from '@/components/PushNotifyToggle'
import {
  collectNewOrderIds,
  isSoundAlertEnabled,
  playOrderAlertChime,
  vibrateAlert,
} from '@/lib/orderAlertSound'
import {
  updateCourierStatus,
  getCourierOrders,
  getCourierFinanceSummary,
  getCourierDailyHistory,
  courierOrderTransition,
} from '@/app/actions/courier-portal'
import { isOrderLockingCourier } from '@/lib/courierAssigner'
import { formatWhatsAppNumber } from '@/lib/formatDisplay'
import {
  LogOut,
  Power,
  CheckCircle2,
  Loader2,
  MapPin,
  Phone,
  Package,
  Clock,
  Truck,
  AlertTriangle,
  XCircle,
  Wallet,
  ShieldAlert,
  Home,
} from 'lucide-react'

interface Props {
  initialData: any
  onLogout: () => void
}

export default function CourierDashboard({ initialData, onLogout }: Props) {
  const [isActive, setIsActive] = useState(initialData.isActive)
  const [statusMessage, setStatusMessage] = useState(initialData.statusMessage || '')
  const [orders, setOrders] = useState<any[]>([])
  const [todayHistory, setTodayHistory] = useState<any[]>([])
  const [finance, setFinance] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [updating, setUpdating] = useState(false)
  const [success, setSuccess] = useState(false)
  const [pendingAction, setPendingAction] = useState<{
    orderNumber: string
    status: string
    label: string
  } | null>(null)
  const [actionError, setActionError] = useState('')
  const [newTaskToast, setNewTaskToast] = useState<string | null>(null)
  const [courierToken, setCourierToken] = useState<string | undefined>(undefined)
  const seenTaskIdsRef = useRef<Set<string>>(new Set())
  const seenTasksInitRef = useRef(false)

  const readSessionToken = useCallback(() => {
    try {
      const raw = localStorage.getItem('pawon_courier_session')
      return raw ? JSON.parse(raw)?.token || undefined : undefined
    } catch {
      return undefined
    }
  }, [])

  useEffect(() => {
    setCourierToken(readSessionToken())
  }, [readSessionToken])

  const fetchOrders = useCallback(
    async (isBackground = false) => {
      if (!isBackground) setLoading(true)
      const token = readSessionToken()
      const [ordRes, finRes, histRes] = await Promise.all([
        getCourierOrders(initialData._id, token),
        getCourierFinanceSummary(initialData._id, token),
        getCourierDailyHistory(initialData._id, Date.now(), token),
      ])
      if (ordRes.success) {
        const currentIds = ordRes.data.map((o: any) => String(o.orderNumber || o._id || ''))
        const fresh = collectNewOrderIds(
          seenTaskIdsRef.current,
          currentIds,
          seenTasksInitRef.current
        )
        seenTasksInitRef.current = true
        if (fresh.length > 0) {
          setNewTaskToast(`${fresh.length} tugas pengantaran baru masuk`)
          if (isSoundAlertEnabled('courier')) {
            playOrderAlertChime('new')
            vibrateAlert([250, 100, 250])
          }
        }
        setOrders(ordRes.data)
      }
      if (finRes.success) setFinance(finRes.data)
      if (histRes.success && histRes.data) setTodayHistory(histRes.data)
      if (!isBackground) setLoading(false)
    },
    [initialData._id, readSessionToken]
  )

  useEffect(() => {
    fetchOrders(false)
  }, [fetchOrders])

  // Auto-polling ringan 20 detik + segarkan saat kembali ke halaman (0 kuota WA Fonnte)
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') fetchOrders(true)
    }, 20000)
    const refresh = () => {
      if (document.visibilityState === 'visible') fetchOrders(true)
    }
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [fetchOrders])

  const handleStatusUpdate = async () => {
    setUpdating(true)
    const res = await updateCourierStatus(
      initialData._id,
      { isActive, statusMessage },
      readSessionToken()
    )
    if (res.success) {
      setSuccess(true)
      setTimeout(() => setSuccess(false), 3000)
    } else {
      alert(res.error || 'Gagal memperbarui status kurir.')
    }
    setUpdating(false)
  }

  const quickUpdateOrder = (orderNumber: string, status: string, label: string) => {
    setPendingAction({ orderNumber, status, label })
  }

  const runPendingAction = async () => {
    const action = pendingAction
    setPendingAction(null)
    if (!action) return
    setUpdating(true)
    const res = await courierOrderTransition(
      action.orderNumber,
      action.status,
      `Diperbarui oleh Kurir (${initialData.name}) melalui portal`,
      initialData._id,
      readSessionToken()
    )
    if (res.success) {
      setActionError('')
      fetchOrders()
    } else {
      setActionError(res.error || 'Gagal memperbarui pesanan.')
    }
    setUpdating(false)
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6 pb-32">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-8">
          <div className="min-w-0">
            <h1 className="text-2xl font-black text-slate-900 truncate">{initialData.name}</h1>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <p className="text-slate-400 font-bold text-sm uppercase tracking-widest">Kurir Logistik</p>
              <RatingBadge compact avg={initialData.ratingAvg} count={initialData.ratingCount} />
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SoundAlertToggle scope="courier" compact />
            <PushNotifyToggle
              role="courier"
              subjectId={initialData._id}
              sessionToken={courierToken}
              compact
            />
            <Link
              href="/"
              title="Kembali ke Beranda"
              className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-white text-slate-600 hover:text-green-600 rounded-2xl transition-colors border border-slate-100 text-xs font-black min-h-[36px]"
            >
              <Home className="w-4 h-4" />
              <span className="hidden sm:inline">Beranda</span>
            </Link>
            <button onClick={onLogout} title="Keluar Portal" className="p-2.5 bg-white text-slate-400 hover:text-red-600 rounded-2xl transition-colors border border-slate-100 min-h-[36px] min-w-[36px]">
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>

        {newTaskToast && (
          <div className="mb-4 p-3.5 rounded-2xl bg-green-50 border border-green-200 text-green-800 text-xs font-black flex items-center justify-between gap-2">
            <span>{newTaskToast}</span>
            <button
              type="button"
              onClick={() => setNewTaskToast(null)}
              className="px-2.5 py-1 rounded-lg bg-white border border-green-200 text-green-700 text-[11px]"
            >
              Tutup
            </button>
          </div>
        )}

        {actionError && (
          <div className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
        )}

        {/* Ringkasan Kas & Upah Harian */}
        {finance && (
          <div className="bg-white p-6 rounded-[2.5rem] border border-slate-100 mb-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-100 rounded-xl">
                  <Wallet className="w-5 h-5 text-emerald-700" />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 text-sm">Kas Awal &amp; Upah Anda</h3>
                  <p className="text-[11px] font-bold text-slate-400">
                    Periode {finance.currentPeriodKey} | Reset {String(finance.cutoffHour).padStart(2, '0')}:00 WIB
                  </p>
                </div>
              </div>
              <span className="text-xs font-black text-slate-700 bg-slate-100 px-3 py-1 rounded-full">
                Modal Rp{Number(finance.openingFloatCash || 0).toLocaleString('id-ID')}
              </span>
            </div>

            {finance.isSettlementBlocked && (
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-black">Giliran Pengantaran Dibekukan Sementara</p>
                  <p className="mt-0.5">
                    {finance.settlementBlockedReason ||
                      'Laporan setoran kas Anda melewati batas 2x24 jam. Segera selesaikan dengan Admin Kalurahan.'}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-100 text-xs">
              <div>
                <p className="text-[10px] font-bold text-slate-400">Bayar Penjual ({finance.liveSummary.orderCount} Order)</p>
                <p className="text-sm font-black text-rose-600">
                  -Rp{Number(finance.liveSummary.sellerCashPaid || 0).toLocaleString('id-ID')}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-400">Tunai COD Masuk</p>
                <p className="text-sm font-black text-slate-900">
                  +Rp{Number(finance.liveSummary.codOrderTotal || 0).toLocaleString('id-ID')}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-400">QRIS via PAWON</p>
                <p className="text-sm font-black text-slate-700">
                  Rp{Number(finance.liveSummary.qrisOrderTotal || 0).toLocaleString('id-ID')}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-400">Tunai di Tangan</p>
                <p className="text-sm font-black text-slate-900">
                  {Number(finance.liveSummary.endingCashInHand || 0) < 0 ? '-' : ''}
                  Rp{Math.abs(Math.round(Number(finance.liveSummary.endingCashInHand || 0))).toLocaleString('id-ID')}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-400">Hak Upah Anda</p>
                <p className="text-sm font-black text-emerald-700">
                  Rp{Number(finance.liveSummary.courierCommissionTotal || 0).toLocaleString('id-ID')}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-slate-400">Bagian Kas Desa</p>
                <p className="text-sm font-black text-blue-700">
                  Rp{Number(finance.liveSummary.kalurahanFeeTotal || 0).toLocaleString('id-ID')}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-emerald-700">
                Lanjut Kas (Modal Tetap)
              </span>
              <span className="font-black text-emerald-900">
                {finance.liveSummary.netContinueNextDay >= 0
                  ? `Setor Selisih Rp${Math.round(finance.liveSummary.netContinueNextDay).toLocaleString('id-ID')}`
                  : `Terima Refill Rp${Math.abs(Math.round(finance.liveSummary.netContinueNextDay)).toLocaleString('id-ID')}`}
              </span>
            </div>

            {Array.isArray(finance.openSettlements) && finance.openSettlements.length > 0 && (
              <div className="space-y-2">
                {finance.openSettlements.map((st: any) => (
                  <div
                    key={st._id}
                    className={`p-3 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 ${
                      st.status === 'blocked_overdue'
                        ? 'bg-red-50 text-red-700 border border-red-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    <span>
                      Tagihan {st.periodKey} ({st.orderCount} order)
                    </span>
                    <span className="font-black">
                      {Number(st.netContinueNextDay || 0) >= 0
                        ? `Setor Rp${Math.round(st.netContinueNextDay).toLocaleString('id-ID')}`
                        : `Refill Rp${Math.abs(Math.round(st.netContinueNextDay)).toLocaleString('id-ID')}`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Kurir Status Section */}
        <div className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-slate-100 mb-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className={`p-2 rounded-xl ${isActive ? 'bg-green-100' : 'bg-red-100'}`}>
                <Power className={`w-5 h-5 ${isActive ? 'text-green-600' : 'text-red-600'}`} />
              </div>
              <h3 className="font-black text-slate-800">Status Saya</h3>
            </div>
            <button
              onClick={() => setIsActive(!isActive)}
              className={`relative inline-flex h-8 w-14 items-center rounded-full transition-colors focus:outline-none ${isActive ? 'bg-green-600' : 'bg-slate-200'}`}
            >
              <span className={`inline-block h-6 w-6 transform rounded-full bg-white transition-transform ${isActive ? 'translate-x-7' : 'translate-x-1'}`} />
            </button>
          </div>

          {!isActive && (
            <input
              type="text"
              placeholder="Contoh: Sedang istirahat makan"
              className="w-full p-4 bg-slate-50 border-none rounded-2xl focus:ring-2 focus:ring-red-500 outline-none transition-all font-bold text-slate-900 mb-4 text-sm"
              value={statusMessage}
              onChange={(e) => setStatusMessage(e.target.value)}
            />
          )}

          <button
            disabled={updating}
            onClick={handleStatusUpdate}
            className={`w-full py-3 rounded-2xl font-black text-xs uppercase tracking-widest transition-all ${success ? 'bg-green-100 text-green-700' : 'bg-slate-900 text-white shadow-lg shadow-slate-900/10'}`}
          >
            {updating ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : success ? 'Tersimpan!' : 'Simpan Status'}
          </button>
        </div>

        {/* Task List Section */}
        <div className="space-y-6">
          <div className="flex items-center gap-3 ml-2">
            <div className="p-2 bg-blue-100 rounded-xl">
              <Package className="w-5 h-5 text-blue-600" />
            </div>
            <h3 className="font-black text-slate-800">Tugas Aktif</h3>
            <span className="bg-slate-200 text-slate-600 text-[10px] font-black px-2 py-0.5 rounded-full">{orders.length}</span>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-10 text-slate-300">
              <Loader2 className="w-8 h-8 animate-spin" />
            </div>
          ) : orders.length === 0 ? (
            <div className="bg-white border-2 border-dashed border-slate-200 rounded-[2.5rem] py-16 text-center px-6">
              <p className="text-slate-400 font-bold text-sm">Belum ada tugas pengantaran.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => (
                <div key={order._id} className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-slate-100 space-y-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">{order.orderNumber}</p>
                      <h4 className="font-black text-slate-800 text-lg leading-tight">{order.customerName}</h4>
                    </div>
                    <div className="bg-blue-50 text-blue-700 text-[10px] font-black px-3 py-1 rounded-full border border-blue-100">
                      {order.status.toUpperCase()}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {Array.isArray(order.items) && order.items.length > 0 && (
                      <div className="bg-blue-50/70 border border-blue-100 p-3.5 rounded-2xl space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-wider text-blue-800">
                          Ambil Barang di Penjual:
                        </p>
                        {Object.values(
                          (order.items as any[]).reduce((acc: Record<string, any>, it: any) => {
                            const vName = it.product?.vendorName || 'Penjual UMKM'
                            if (!acc[vName]) {
                              acc[vName] = {
                                name: vName,
                                address: it.product?.vendorAddress,
                                phone: it.product?.vendorPhone,
                                lat: it.product?.vendorLat,
                                lng: it.product?.vendorLng,
                                items: [],
                              }
                            }
                            acc[vName].items.push(
                              `${it.product?.name || 'Produk'} (x${it.quantity || 1})${it.note ? ` [Catatan: ${it.note}]` : ''}`
                            )
                            return acc
                          }, {})
                        ).map((v: any, idx: number) => (
                          <div key={idx} className="text-xs text-slate-700 space-y-1">
                            <p className="font-black text-slate-900">{v.name}</p>
                            {v.address && <p className="text-[11px] font-medium text-slate-600">{v.address}</p>}
                            <p className="text-[11px] font-bold text-slate-500">{v.items.join(', ')}</p>
                            <div className="flex flex-wrap gap-2 pt-0.5">
                              {v.phone && (
                                <a
                                  href={`https://wa.me/${String(v.phone).replace(/\D/g, '').replace(/^0/, '62')}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-blue-200 text-green-700 text-[10px] font-black"
                                >
                                  <Phone className="w-3 h-3" /> WA Toko
                                </a>
                              )}
                              {typeof v.lat === 'number' && typeof v.lng === 'number' && (
                                <a
                                  href={`https://maps.google.com/?q=${v.lat},${v.lng}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-black"
                                >
                                  <MapPin className="w-3 h-3" /> Maps Toko
                                </a>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex items-start gap-3 text-sm text-slate-500 font-medium leading-relaxed">
                      <MapPin className="w-4 h-4 text-slate-300 flex-shrink-0 mt-0.5" />
                      <p>Antar ke: {order.deliveryAddress}</p>
                    </div>
                    <div className="flex items-center gap-3 text-sm text-slate-500 font-bold">
                      <Phone className="w-4 h-4 text-slate-300 flex-shrink-0" />
                      {formatWhatsAppNumber(order.customerPhone) ? (
                        <a
                          href={`https://wa.me/${formatWhatsAppNumber(order.customerPhone)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 hover:underline"
                        >
                          {order.customerPhone}
                        </a>
                      ) : (
                        <span>{order.customerPhone || '-'}</span>
                      )}
                    </div>
                    <div className="flex items-start gap-3 text-sm text-slate-600 font-bold">
                      <Clock className="w-4 h-4 text-slate-400 flex-shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        {(() => {
                          const sellerCash =
                            Number(order.productSubtotal) ||
                            (order.items || []).reduce(
                              (sum: number, it: any) =>
                                sum + Number(it.sellerPrice ?? it.price ?? 0) * (Number(it.quantity) || 1),
                              0
                            )
                          return (
                            <>
                              {sellerCash > 0 && (
                                <p className="text-xs font-bold text-slate-700">
                                  Bayar Tunai ke Penjual:{' '}
                                  <span className="font-black text-slate-900">
                                    Rp{Math.round(sellerCash).toLocaleString('id-ID')}
                                  </span>{' '}
                                  (saat ambil barang)
                                </p>
                              )}
                              {order.paymentMethod === 'qris' ? (
                                <p>
                                  Tagih ke Pembeli:{' '}
                                  <span className="text-green-700 font-black">
                                    LUNAS VIA QRIS (Rp 0 - Jangan Tagih Tunai)
                                  </span>
                                </p>
                              ) : (
                                <p>
                                  Tagih ke Pembeli (COD):{' '}
                                  <span className="text-slate-900 font-black">
                                    Rp{Number(order.totalAmount || 0).toLocaleString('id-ID')}
                                  </span>{' '}
                                  (Tagih Tunai)
                                </p>
                              )}
                              {typeof order.shippingDistanceKm === 'number' && (
                                <p className="text-[11px] font-bold text-slate-500">
                                  Jarak estimasi ongkir: {order.shippingDistanceKm} km
                                </p>
                              )}
                            </>
                          )
                        })()}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-4 border-t border-slate-50">
                    {order.status === 'processing' && (() => {
                      const blockingOrder = orders.find(
                        (o) =>
                          o._id !== order._id &&
                          isOrderLockingCourier({ ...o, courierId: initialData._id })
                      )
                      return (
                        <>
                          {blockingOrder && (
                            <div className="col-span-2 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-start gap-2">
                              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                              <span>
                                Anda sedang bertugas pada {blockingOrder.orderNumber}. Klik{' '}
                                <span className="font-black">Barang Diserahkan</span> dulu sebelum menerima order baru.
                              </span>
                            </div>
                          )}
                          <button
                            disabled={Boolean(blockingOrder)}
                            onClick={() =>
                              quickUpdateOrder(
                                order.orderNumber,
                                'accepted',
                                'Kurir menerima tugas dan menuju penjual'
                              )
                            }
                            className="py-4 bg-green-600 text-white font-black rounded-2xl text-xs uppercase tracking-widest active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Terima Order</span>
                          </button>
                          <button
                            onClick={() =>
                              quickUpdateOrder(
                                order.orderNumber,
                                'reject',
                                'Kurir menolak tugas pengantaran'
                              )
                            }
                            className="py-4 bg-red-50 text-red-600 font-black rounded-2xl text-xs uppercase tracking-widest active:scale-95 transition-all flex items-center justify-center gap-2"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Tolak Order</span>
                          </button>
                        </>
                      )
                    })()}
                    {(order.status === 'accepted' || order.status === 'shipped') && (
                      <button
                        onClick={() =>
                          quickUpdateOrder(
                            order.orderNumber,
                            'delivering',
                            'Barang diambil dari penjual dan mulai jalan antar ke pembeli'
                          )
                        }
                        className="col-span-2 py-4 bg-purple-600 text-white font-black rounded-2xl text-xs uppercase tracking-widest active:scale-95 transition-all flex items-center justify-center gap-2"
                      >
                        <Truck className="w-4 h-4" />
                        <span>Ambil &amp; Mulai Antar ke Pembeli</span>
                      </button>
                    )}
                    {order.status === 'delivering' && (
                      <>
                        <button
                          onClick={() =>
                            quickUpdateOrder(
                              order.orderNumber,
                              'delivered',
                              order.paymentMethod === 'qris'
                                ? 'Barang diserahkan ke warga (Sudah lunas QRIS)'
                                : 'Barang diserahkan ke warga & pembayaran COD diterima'
                            )
                          }
                          className="py-4 bg-green-600 text-white font-black rounded-2xl text-[10px] uppercase tracking-widest active:scale-95 transition-all flex items-center justify-center gap-2"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Barang Diserahkan</span>
                        </button>
                        <button
                          onClick={() =>
                            quickUpdateOrder(
                              order.orderNumber,
                              'problem',
                              'Kendala pengantaran di lapangan'
                            )
                          }
                          className="py-4 bg-rose-50 text-rose-600 font-black rounded-2xl text-[10px] uppercase tracking-widest active:scale-95 transition-all flex items-center justify-center gap-2"
                        >
                          <AlertTriangle className="w-4 h-4" />
                          <span>Kendala</span>
                        </button>
                      </>
                    )}
                    {order.status === 'delivered' && (
                      <div className="col-span-2 py-3 px-4 bg-emerald-50 text-emerald-700 font-bold text-xs rounded-2xl text-center">
                        Barang sudah diserahkan. Menunggu konfirmasi diterima dari pembeli.
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Riwayat Pengantaran Hari Ini */}
          <div className="pt-4 space-y-3">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-500" />
                <h3 className="font-black text-slate-800 text-sm">Riwayat Hari Ini</h3>
                <span className="bg-slate-200 text-slate-600 text-[10px] font-black px-2 py-0.5 rounded-full">
                  {todayHistory.length}
                </span>
              </div>
            </div>

            {todayHistory.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-100 p-5 text-center text-xs font-bold text-slate-400">
                Belum ada pengantaran selesai hari ini.
              </div>
            ) : (
              <div className="bg-white rounded-3xl border border-slate-100 divide-y divide-slate-100 overflow-hidden">
                {todayHistory.map((h) => {
                  const isCompleted = h.status === 'completed'
                  return (
                    <div key={h._id} className="p-4 flex items-start justify-between gap-3 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-black text-slate-500">{h.orderNumber}</span>
                          <span className="text-[10px] font-bold text-slate-400">
                            {new Date(h.timestamp).toLocaleTimeString('id-ID', {
                              hour: '2-digit',
                              minute: '2-digit',
                              timeZone: 'Asia/Jakarta',
                            })}{' '}
                            WIB
                          </span>
                        </div>
                        <p className="font-black text-slate-900 text-sm truncate">
                          {h.customerName}
                        </p>
                        <p className="font-bold text-slate-500">
                          {h.paymentMethod === 'qris' ? 'QRIS' : 'COD'} Rp
                          {Number(h.totalAmount || 0).toLocaleString('id-ID')} | Toko -Rp
                          {Number(h.sellerCashPaid || 0).toLocaleString('id-ID')}
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                            isCompleted
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {isCompleted ? 'Selesai' : 'Batal'}
                        </span>
                        <p
                          className={`font-black ${
                            isCompleted ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          Upah +Rp{Number(h.courierCommission || 0).toLocaleString('id-ID')}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title="Konfirmasi Tindakan"
        message={pendingAction?.label ? `${pendingAction.label}?` : ''}
        confirmLabel="Ya, lanjutkan"
        cancelLabel="Batal"
        onConfirm={runPendingAction}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  )
}
