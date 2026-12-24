'use client'

import { useState, useEffect } from 'react'
import { useCart } from '@/context/CartContext'
import { createOrder, estimateOrderShipping, getPublicPaymentSettings, getOrderPaymentStatus } from '@/app/actions/order'
import { getOrCreateCustomer, getCustomerById } from '@/app/actions/customer'
import { useRouter } from 'next/navigation'
import { Loader2, CheckCircle, ChevronLeft, User, Info, ShoppingBag, MessageCircle, MapPin, AlertTriangle } from 'lucide-react'
import { OrderFormData } from '@/types'
import Link from 'next/link'
import DynamicQrisCard from '@/components/DynamicQrisCard'
import { DEFAULT_PAWON_STATIC_QRIS } from '@/lib/qrisEngine'
import { GeoPoint, PONDOKREJO_DUSUNS } from '@/lib/shippingCalculator'
import ItemNoteInput from '@/components/Cart/ItemNoteInput'

export default function MobileCheckoutPage() {
  const { items, totalPrice, shippingFee, grandTotal, updateItemNote, clearCart } = useCart()
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)
  const [orderInfo, setOrderInfo] = useState<{
    orderNumber: string
    amount: number
    paymentMethod: 'cod' | 'qris'
    paymentStatus: string
    createdAt?: string
  } | null>(null)
  const [checkingPayment, setCheckingPayment] = useState(false)

  const [formData, setFormData] = useState<OrderFormData>({
    name: '',
    phone: '',
    address: '',
    paymentMethod: 'cod',
  })

  const [qrisConfig, setQrisConfig] = useState({
    isQrisEnabled: true,
    qrisMerchantName: 'PAWON PONDOKREJO',
    qrisNmid: 'ID1026654710957',
    qrisStaticPayload: DEFAULT_PAWON_STATIC_QRIS,
    isUsingDemoPayload: false,
    qrisTimeoutMinutes: 20,
  })
  const [operatingStatus, setOperatingStatus] = useState<{
    isOpen: boolean
    reason: string | null
  }>({ isOpen: true, reason: null })
  const [isDistanceShippingEnabled, setIsDistanceShippingEnabled] = useState(false)
  const [selectedDusun, setSelectedDusun] = useState('')
  const [destinationPoint, setDestinationPoint] = useState<GeoPoint | null>(null)
  const [isExactGps, setIsExactGps] = useState(false)
  const [estimatedShippingFee, setEstimatedShippingFee] = useState<number | null>(null)
  const [estimatedDistanceKm, setEstimatedDistanceKm] = useState<number | null>(null)
  const [gpsLoading, setGpsLoading] = useState(false)
  const [gpsNotice, setGpsNotice] = useState<string | null>(null)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)

  const effectiveShippingFee = estimatedShippingFee ?? shippingFee
  const effectiveGrandTotal = totalPrice + (items.length > 0 ? effectiveShippingFee : 0)

  // Load existing profile & dynamic QRIS / operating status
  useEffect(() => {
    const savedId = localStorage.getItem('pawon-customerId')
    let buyerToken: string | undefined
    try {
      const rawSession = localStorage.getItem('pawon_buyer_session')
      if (rawSession) buyerToken = JSON.parse(rawSession)?.token || undefined
    } catch {
      buyerToken = undefined
    }
    if (savedId && buyerToken) {
      getCustomerById(savedId, buyerToken).then((res) => {
        if (res.success && res.data) {
          const customer = res.data
          setFormData((prev) => ({
            ...prev,
            name: customer.name,
            phone: customer.phone,
            address: customer.address ?? '',
          }))
        }
      })
    }

    const loadPublicSettings = () => {
      getPublicPaymentSettings().then((res) => {
        if (res.success && res.data) {
          setQrisConfig({
            isQrisEnabled: res.data.isQrisEnabled,
            qrisMerchantName: res.data.qrisMerchantName,
            qrisNmid: res.data.qrisNmid,
            qrisStaticPayload: res.data.qrisStaticPayload,
            isUsingDemoPayload: res.data.isUsingDemoPayload,
            qrisTimeoutMinutes: res.data.qrisTimeoutMinutes ?? 20,
          })
          if (res.data.operatingStatus) {
            setOperatingStatus(res.data.operatingStatus)
          }
          setIsDistanceShippingEnabled(Boolean(res.data.isDistanceShippingEnabled))
        }
      })
    }

    loadPublicSettings()
    window.addEventListener('focus', loadPublicSettings)
    return () => window.removeEventListener('focus', loadPublicSettings)
  }, [])

  useEffect(() => {
    if (!isDistanceShippingEnabled || items.length === 0) {
      setEstimatedShippingFee(null)
      setEstimatedDistanceKm(null)
      return
    }
    if (selectedDusun === 'LUAR_PONDOKREJO' && !destinationPoint) {
      setEstimatedShippingFee(null)
      setEstimatedDistanceKm(null)
      return
    }
    estimateOrderShipping(
      items.map((i) => i._id),
      destinationPoint
    ).then((res) => {
      if (res.success && res.data) {
        setEstimatedShippingFee(res.data.shippingFee)
        setEstimatedDistanceKm(res.data.distanceKm)
      }
    })
  }, [isDistanceShippingEnabled, selectedDusun, destinationPoint, items])

  const handleUseGps = () => {
    setGpsNotice(null)
    setCheckoutError(null)
    if (!navigator?.geolocation) {
      setGpsNotice('Perangkat tidak mendukung GPS. Silakan pilih Dusun tujuan di daftar.')
      return
    }
    setGpsLoading(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSelectedDusun('')
        setIsExactGps(true)
        setDestinationPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setGpsNotice('Titik GPS aktif untuk estimasi ongkir.')
        setGpsLoading(false)
      },
      () => {
        setGpsNotice('Izin GPS belum aktif atau gagal terbaca. Silakan pilih Dusun tujuan.')
        setGpsLoading(false)
      },
      { enableHighAccuracy: true, timeout: 8000 }
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setCheckoutError(null)

    if (isDistanceShippingEnabled && !destinationPoint) {
      setCheckoutError(
        'Pilih Dusun tujuan atau aktifkan tombol GPS agar ongkir jarak dapat dihitung.'
      )
      return
    }

    setLoading(true)

    // 1. Get or Create Customer Document
    const customerRes = await getOrCreateCustomer(formData)
    if (!customerRes.success || !customerRes.customerId) {
      alert(customerRes.error)
      setLoading(false)
      return
    }

    // 2. Save ID to LocalStorage
    localStorage.setItem('pawon-customerId', customerRes.customerId)

    // 3. Create Order linked to Customer
    const result = await createOrder(
      formData,
      items,
      effectiveGrandTotal,
      effectiveShippingFee,
      customerRes.customerId,
      destinationPoint,
      selectedDusun || null,
      isExactGps
    )

    if (result.success && result.orderNumber) {
      if (result.buyerSessionToken) {
        localStorage.setItem(
          'pawon_buyer_session',
          JSON.stringify({
            phone: formData.phone,
            name: formData.name,
            token: result.buyerSessionToken,
          })
        )
      }
      setOrderInfo({
        orderNumber: result.orderNumber,
        amount: typeof result.totalAmount === 'number' ? result.totalAmount : effectiveGrandTotal,
        paymentMethod: formData.paymentMethod === 'qris' ? 'qris' : 'cod',
        paymentStatus: formData.paymentMethod === 'qris' ? 'unpaid' : 'cod',
        createdAt: new Date().toISOString(),
      })
      setSuccess(true)
      clearCart()
    } else {
      alert(result.error || 'Terjadi kesalahan.')
    }
    setLoading(false)
  }

  const refreshQrisPaymentStatus = async (manual = false) => {
    if (!orderInfo || orderInfo.paymentMethod !== 'qris') return
    if (manual) setCheckingPayment(true)
    const res = await getOrderPaymentStatus(orderInfo.orderNumber)
    if (manual) setCheckingPayment(false)
    if (res.success && res.data?.paymentStatus === 'paid') {
      setOrderInfo((prev) => (prev ? { ...prev, paymentStatus: 'paid' } : prev))
    } else if (res.success && res.data?.status === 'cancelled') {
      router.push(`/track/${orderInfo.orderNumber}`)
    } else if (manual) {
      alert('Pembayaran QRIS masih menunggu verifikasi Admin. Selesaikan scan/transfer QRIS lalu cek kembali sebentar lagi.')
    }
  }

  useEffect(() => {
    if (!success || !orderInfo || orderInfo.paymentMethod !== 'qris' || orderInfo.paymentStatus === 'paid') {
      return
    }
    const timer = setInterval(() => {
      refreshQrisPaymentStatus(false)
    }, 4000)
    return () => clearInterval(timer)
  }, [success, orderInfo])

  useEffect(() => {
    if (items.length === 0 && !success) {
      router.push('/cart')
    }
  }, [items.length, success, router])

  if (items.length === 0 && !success) {
    return null
  }

  if (success && orderInfo) {
    const isWaitingQris = orderInfo.paymentMethod === 'qris' && orderInfo.paymentStatus !== 'paid'

    if (isWaitingQris) {
      return (
        <div className="min-h-[100dvh] p-6 pb-[max(2rem,env(safe-area-inset-bottom))] bg-white flex flex-col justify-center">
          <div className="max-w-sm w-full mx-auto space-y-5 text-center">
            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black uppercase tracking-wider mb-2">
                Menunggu Pembayaran QRIS
              </span>
              <h1 className="text-2xl font-black text-slate-900 leading-tight">
                Selesaikan Pembayaran Dulu
              </h1>
              <p className="text-xs font-medium text-slate-500 mt-1.5 leading-relaxed">
                Order <span className="font-black text-slate-900">{orderInfo.orderNumber}</span>.
                Pesanan baru diteruskan ke penjual &amp; kurir setelah QRIS diverifikasi lunas.
              </p>
            </div>

            <DynamicQrisCard
              amount={orderInfo.amount}
              orderNumber={orderInfo.orderNumber}
              merchantName={qrisConfig.qrisMerchantName}
              nmid={qrisConfig.qrisNmid}
              staticPayload={qrisConfig.qrisStaticPayload}
              expiryMinutes={qrisConfig.qrisTimeoutMinutes}
              expiresAt={
                orderInfo.createdAt
                  ? new Date(
                      new Date(orderInfo.createdAt).getTime() + qrisConfig.qrisTimeoutMinutes * 60000
                    ).toISOString()
                  : null
              }
            />

            <div className="space-y-3 pt-1">
              <button
                type="button"
                disabled={checkingPayment}
                onClick={() => refreshQrisPaymentStatus(true)}
                className="w-full bg-red-600 text-white font-black py-4 rounded-3xl shadow-lg shadow-red-600/20 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {checkingPayment ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
                <span>{checkingPayment ? 'Memeriksa...' : 'Cek Status Pembayaran QRIS'}</span>
              </button>
              <p className="text-xs font-medium text-slate-500">
                Layar otomatis berlanjut setelah Admin mengonfirmasi pembayaran Anda masuk.
              </p>
            </div>
          </div>
        </div>
      )
    }

    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] p-6 text-center bg-white">
        <div className="bg-red-100 p-8 rounded-[3rem] mb-6">
          <CheckCircle className="w-16 h-16 text-green-600" />
        </div>
        <h1 className="text-3xl font-black text-slate-900 mb-2">
          {orderInfo.paymentMethod === 'qris' ? 'Pembayaran Lunas!' : 'Berhasil!'}
        </h1>
        <p className="text-slate-500 mb-8 px-4">
          Pesanan <span className="font-black text-slate-900">{orderInfo.orderNumber}</span>{' '}
          {orderInfo.paymentMethod === 'qris' ? 'sudah lunas & diproses.' : 'telah diterima.'}
        </p>
        
        <div className="bg-red-50 p-6 rounded-[2.5rem] mb-8 text-left w-full max-w-sm border border-red-100">
          <h4 className="text-sm font-black uppercase tracking-widest text-red-700 mb-3 flex items-center gap-2">
            <MessageCircle className="w-4 h-4" />
            NOTIFIKASI TERKIRIM
          </h4>
          <p className="text-xs font-bold text-green-800 leading-relaxed">
            {orderInfo.paymentMethod === 'qris'
              ? 'Pembayaran QRIS terverifikasi lunas dan pesanan telah diteruskan ke penjual serta kurir.'
              : 'Detail pesanan COD sudah dikirim ke penjual dan kurir via WhatsApp.'}
          </p>
        </div>

        <div className="w-full max-w-sm space-y-3">
          <button
            onClick={() => router.push(`/track/${orderInfo.orderNumber}`)}
            className="w-full bg-red-600 text-white font-black py-4 rounded-3xl shadow-xl active:scale-95 transition-all"
          >
            Lacak Pesanan Ini
          </button>
          <button
            onClick={() => router.push('/')}
            className="w-full bg-slate-100 text-slate-800 font-black py-4 rounded-3xl active:scale-95 transition-all text-sm"
          >
            Kembali ke Beranda
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col min-h-[100dvh] bg-white">
      <header className="sticky top-0 bg-white/80 backdrop-blur-md z-40 border-b border-slate-100 p-4 flex items-center gap-4">
        <Link href="/cart" className="p-2 rounded-xl bg-slate-50 text-slate-900 active:scale-90 transition-all">
          <ChevronLeft className="w-6 h-6" />
        </Link>
        <h1 className="text-lg font-black text-slate-900">Checkout</h1>
      </header>

      <main className="p-6 pb-40">
        <form id="checkout-form" onSubmit={handleSubmit} className="space-y-8">
          <div>
            <h2 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-6 flex items-center gap-2">
              <User className="w-4 h-4 text-red-600" />
              Data Pembeli
            </h2>
            <div className="space-y-5">
              <div className="relative">
                <input
                  required
                  type="text"
                  placeholder="Nama Lengkap"
                  className="w-full p-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-red-600 outline-none transition-all font-bold text-slate-900"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                />
              </div>
              <div className="relative">
                <input
                  required
                  type="tel"
                  placeholder="Nomor WhatsApp (Aktif)"
                  className="w-full p-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-green-600 outline-none transition-all font-bold text-slate-900"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
              <div className="relative">
                <label className="block text-xs font-bold text-slate-600 mb-2 ml-1">
                  Alamat dan Ciri-Ciri / Patokan Rumah
                </label>
                <textarea
                  required
                  rows={3}
                  placeholder="Contoh: Dusun Glagahmalang RT 01, rumah cat hijau dekat Masjid / timur perempatan"
                  className="w-full p-5 bg-slate-50 border-none rounded-3xl focus:ring-2 focus:ring-red-600 outline-none transition-all font-bold text-slate-900"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                />
              </div>
              {isDistanceShippingEnabled && (
                <div className="p-4 rounded-3xl bg-red-50 border border-red-100 space-y-2.5">
                  <label className="block text-[11px] font-black text-green-900">
                    Dusun Tujuan / GPS (Wajib untuk hitung ongkir)
                  </label>
                  <div className="flex gap-2">
                    <select
                      required={isDistanceShippingEnabled && !destinationPoint}
                      value={selectedDusun}
                      onChange={(e) => {
                        const val = e.target.value
                        setSelectedDusun(val)
                        setIsExactGps(false)
                        setCheckoutError(null)
                        if (val === 'LUAR_PONDOKREJO') {
                          setDestinationPoint(null)
                          setGpsNotice(
                            'Alamat di luar Kalurahan Pondokrejo: tekan tombol GPS agar ongkir & peta kurir akurat.'
                          )
                          return
                        }
                        setGpsNotice(null)
                        const found = PONDOKREJO_DUSUNS.find((d) => d.name === val)
                        setDestinationPoint(found ? { lat: found.lat, lng: found.lng } : null)
                      }}
                      className="flex-1 p-3 bg-white border border-red-200 rounded-2xl text-xs font-bold text-slate-900"
                    >
                      <option value="">Pilih Dusun Tujuan</option>
                      {PONDOKREJO_DUSUNS.map((d) => (
                        <option key={d.name} value={d.name}>
                          Dusun {d.name}
                        </option>
                      ))}
                      <option value="LUAR_PONDOKREJO">
                        Luar Kalurahan Pondokrejo (wajib GPS)
                      </option>
                    </select>
                    <button
                      type="button"
                      onClick={handleUseGps}
                      disabled={gpsLoading}
                      className="px-3.5 py-3 rounded-2xl bg-white border border-red-300 text-red-800 text-xs font-black inline-flex items-center gap-1"
                    >
                      {gpsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className="w-4 h-4" />}
                      <span>GPS</span>
                    </button>
                  </div>
                  {gpsNotice && (
                    <p className="text-[11px] font-bold text-slate-600">{gpsNotice}</p>
                  )}
                  {estimatedDistanceKm !== null && (
                    <p className="text-[11px] font-bold text-red-800">
                      Jarak: {estimatedDistanceKm} km • Ongkir Rp{effectiveShippingFee.toLocaleString('id-ID')}
                    </p>
                  )}
                </div>
              )}
              {!operatingStatus.isOpen && (
                <div className="p-4 rounded-3xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{operatingStatus.reason}</span>
                </div>
              )}
              {checkoutError && (
                <div className="p-4 rounded-3xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{checkoutError}</span>
                </div>
              )}
            </div>
          </div>

          <div>
            <h2 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-6 flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-red-600" />
              Ringkasan Pesanan
            </h2>
            <div className="bg-slate-50 rounded-[2.5rem] p-6 space-y-4">
              {items.map((item) => (
                <div key={item._id} className="space-y-1">
                  <div className="flex justify-between items-center text-sm font-bold">
                    <span className="text-slate-600">{item.name} <span className="text-slate-400 ml-1">x{item.quantity}</span></span>
                    <span className="text-slate-900">Rp{(item.price * item.quantity).toLocaleString('id-ID')}</span>
                  </div>
                  <ItemNoteInput
                    itemName={item.name}
                    value={item.note}
                    onChange={(val) => updateItemNote(item._id, val)}
                    compact
                  />
                </div>
              ))}
              <div className="border-t border-slate-200 pt-4 space-y-2">
                <div className="flex justify-between items-center text-xs font-bold text-slate-400">
                  <span>Subtotal Produk</span>
                  <span>Rp{totalPrice.toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between items-center text-xs font-bold text-slate-400">
                  <span>Ongkos Kirim{estimatedDistanceKm !== null ? ` (${estimatedDistanceKm} km)` : ''}</span>
                  <span>
                    {selectedDusun === 'LUAR_PONDOKREJO' && !destinationPoint
                      ? 'Menunggu GPS'
                      : `Rp${effectiveShippingFee.toLocaleString('id-ID')}`}
                  </span>
                </div>
              </div>
              <div className="border-t border-slate-200 pt-4 flex justify-between items-center">
                <span className="font-black text-slate-900">Total Bayar</span>
                <span className="text-xl font-black text-red-700">Rp{effectiveGrandTotal.toLocaleString('id-ID')}</span>
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-xs font-black uppercase tracking-[0.2em] text-slate-400 mb-6 flex items-center gap-2">
              <span className="w-4 h-4 flex items-center justify-center bg-red-600 text-white rounded-full text-[10px]">Rp</span>
              Metode Pembayaran
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setFormData({ ...formData, paymentMethod: 'cod' })}
                className={`p-4 rounded-[2rem] border-2 transition-all flex flex-col items-center justify-center gap-2 ${formData.paymentMethod === 'cod' ? 'border-red-600 bg-red-50 text-red-700' : 'border-transparent bg-slate-50 text-slate-600 hover:bg-slate-100'}`}
              >
                <span className="font-black text-sm">Tunai (COD)</span>
                <span className="text-[10px] font-bold opacity-70">Bayar di Tempat</span>
              </button>
              <button
                type="button"
                disabled={!qrisConfig.isQrisEnabled}
                onClick={() => setFormData({ ...formData, paymentMethod: 'qris' })}
                className={`p-4 rounded-[2rem] border-2 transition-all flex flex-col items-center justify-center gap-2 ${formData.paymentMethod === 'qris' ? 'border-red-600 bg-red-50 text-red-700' : 'border-transparent bg-slate-50 text-slate-600 hover:bg-slate-100'} ${!qrisConfig.isQrisEnabled ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <span className="font-black text-sm">QRIS</span>
                <span className="text-[10px] font-bold opacity-70">
                  {qrisConfig.isQrisEnabled ? 'Transfer / E-Wallet' : 'Segera Hadir'}
                </span>
              </button>
            </div>
            {formData.paymentMethod === 'qris' && (
              <div className="mt-6 p-4 bg-red-50 rounded-2xl text-left border border-red-100 flex items-start gap-3">
                <span className="text-red-600 mt-0.5"><Info className="w-5 h-5" /></span>
                <p className="text-xs font-bold text-green-900 leading-relaxed">
                  Kode QRIS Dinamis tampil pada langkah berikutnya setelah pesanan dicatat. Pembayaran wajib dikonfirmasi Admin sebelum diproses ke penjual &amp; kurir.
                </p>
              </div>
            )}
            {formData.paymentMethod === 'cod' && (
              <div className="mt-6 p-4 bg-yellow-50 rounded-2xl text-left border border-yellow-100 flex items-start gap-3">
                <span className="text-yellow-600 mt-0.5"><Info className="w-5 h-5" /></span>
                <p className="text-xs font-bold text-yellow-800 leading-relaxed">
                  Siapkan uang tunai sejumlah Total Bayar saat kurir mengantarkan pesanan ke alamat Anda.
                </p>
              </div>
            )}
          </div>
        </form>
      </main>

      <div className="fixed bottom-0 left-0 right-0 bg-white/85 backdrop-blur-xl border-t border-slate-100 px-6 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] z-50 shadow-[0_-20px_40px_rgba(0,0,0,0.05)]">
        <button
          form="checkout-form"
          disabled={loading || !operatingStatus.isOpen}
          type="submit"
          className="w-full bg-red-600 text-white font-black py-5 rounded-[2rem] shadow-xl shadow-red-600/30 active:scale-95 transition-all flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? (
            <Loader2 className="w-6 h-6 animate-spin" />
          ) : (
            <>
              <CheckCircle className="w-6 h-6" />
              <span>{formData.paymentMethod === 'qris' ? 'Buat Pesanan & Bayar QRIS' : 'Konfirmasi Pesanan (COD)'}</span>
            </>
          )}
        </button>
      </div>
    </div>
  )
}

