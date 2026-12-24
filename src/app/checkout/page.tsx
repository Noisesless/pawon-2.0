'use client'

import { useState, useEffect } from 'react'
import { useCart } from '@/context/CartContext'
import { createOrder, estimateOrderShipping, getPublicPaymentSettings, getOrderPaymentStatus } from '@/app/actions/order'
import { getOrCreateCustomer, getCustomerById } from '@/app/actions/customer'
import { useRouter } from 'next/navigation'
import { Loader2, CheckCircle, MessageCircle, MapPin, AlertTriangle } from 'lucide-react'
import { OrderFormData } from '@/types'
import DynamicQrisCard from '@/components/DynamicQrisCard'
import { DEFAULT_PAWON_STATIC_QRIS } from '@/lib/qrisEngine'
import { GeoPoint, PONDOKREJO_DUSUNS } from '@/lib/shippingCalculator'
import ItemNoteInput from '@/components/Cart/ItemNoteInput'

export default function CheckoutPage() {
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
        setGpsNotice('Titik GPS berhasil terbaca untuk estimasi ongkir.')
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
        'Pilih Dusun tujuan atau aktifkan Lokasi Saya agar ongkos kirim dapat dihitung.'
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
      alert('Pembayaran QRIS masih menunggu verifikasi Admin. Pastikan transfer telah berhasil dan coba cek lagi sebentar lagi.')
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
        <div className="container mx-auto px-4 py-12 max-w-lg">
          <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 space-y-6 text-center">
            <div>
              <span className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-black uppercase tracking-wider mb-3">
                Menunggu Pembayaran QRIS
              </span>
              <h1 className="text-2xl font-black text-gray-900">Selesaikan Pembayaran Terlebih Dahulu</h1>
              <p className="text-sm text-gray-600 mt-2">
                No. Pesanan <span className="font-mono bg-gray-100 px-2 py-0.5 rounded font-bold">{orderInfo.orderNumber}</span>.
                Pesanan baru diteruskan ke penjual &amp; kurir setelah pembayaran QRIS diverifikasi lunas oleh Admin.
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

            <div className="space-y-3 pt-2">
              <button
                type="button"
                disabled={checkingPayment}
                onClick={() => refreshQrisPaymentStatus(true)}
                className="w-full bg-red-600 text-white font-bold py-4 rounded-2xl hover:bg-red-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {checkingPayment ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
                <span>{checkingPayment ? 'Memeriksa Status...' : 'Cek Status Pembayaran QRIS'}</span>
              </button>
              <p className="text-xs font-medium text-gray-500">
                Halaman ini otomatis lanjut ke tahap berikutnya setelah Admin mengonfirmasi pembayaran Anda masuk.
              </p>
            </div>
          </div>
        </div>
      )
    }

    return (
      <div className="container mx-auto px-4 py-20 text-center">
        <div className="bg-white rounded-3xl p-12 shadow-sm inline-block max-w-md">
          <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-800 mb-2">
            {orderInfo.paymentMethod === 'qris' ? 'Pembayaran Lunas & Pesanan Diproses!' : 'Pesanan Berhasil!'}
          </h1>
          <p className="text-gray-600 mb-6">
            Terima kasih, <strong>{formData.name}</strong>. Pesanan Anda <span className="font-mono bg-gray-100 px-2 py-1 rounded">{orderInfo.orderNumber}</span> telah kami terima.
          </p>
          
          <div className="bg-red-50 p-6 rounded-2xl mb-8 text-left text-sm text-red-800">
            <p className="font-bold mb-3 flex items-center gap-2">
              <MessageCircle className="w-5 h-5" />
              Notifikasi Terkirim
            </p>
            <p className="mb-0 text-xs leading-relaxed">
              {orderInfo.paymentMethod === 'qris'
                ? 'Pembayaran QRIS sudah terverifikasi lunas dan pesanan Anda telah diteruskan ke penjual serta kurir.'
                : 'Kami telah mengirimkan detail pesanan ke WhatsApp Anda. Pesanan COD diteruskan ke penjual dan kurir.'}
            </p>
          </div>

          <div className="space-y-3">
            <button
              onClick={() => router.push(`/track/${orderInfo.orderNumber}`)}
              className="w-full bg-red-600 text-white font-bold py-4 rounded-2xl hover:bg-red-700 transition-colors"
            >
              Lacak Pesanan Ini
            </button>
            <button
              onClick={() => router.push('/')}
              className="w-full bg-slate-100 text-slate-800 font-bold py-3.5 rounded-2xl hover:bg-slate-200 transition-colors text-sm"
            >
              Kembali ke Beranda
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-8">
      <h1 className="text-3xl font-bold mb-8">Checkout Pesanan</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
        {/* Form */}
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100">
          <h2 className="text-xl font-bold mb-6">Data Pembeli</h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1">Nama Lengkap</label>
              <input
                required
                type="text"
                className="w-full p-4 bg-gray-50 border rounded-2xl focus:ring-2 focus:ring-red-500 outline-none transition-all"
                placeholder="Contoh: Pak Slamet"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1">Nomor WhatsApp</label>
              <input
                required
                type="tel"
                className="w-full p-4 bg-gray-50 border rounded-2xl focus:ring-2 focus:ring-red-500 outline-none transition-all"
                placeholder="Contoh: 081234567890"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1">
                Alamat dan Ciri-Ciri / Patokan Rumah
              </label>
              <textarea
                required
                rows={3}
                className="w-full p-4 bg-gray-50 border rounded-2xl focus:ring-2 focus:ring-red-500 outline-none transition-all"
                placeholder="Contoh: Dusun Glagahmalang RT 01 RW 02, rumah cat hijau dekat Masjid / timur perempatan"
                value={formData.address}
                onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              />
            </div>

            {isDistanceShippingEnabled && (
              <div className="p-4 rounded-2xl bg-red-50/70 border border-red-100 space-y-2">
                <label className="block text-xs font-bold text-green-900">
                  Pilih Dusun Tujuan / Titik GPS (Wajib untuk hitung ongkir)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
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
                          'Alamat di luar Kalurahan Pondokrejo: tekan tombol Lokasi Saya (GPS) agar ongkir & peta kurir akurat.'
                        )
                        return
                      }
                      setGpsNotice(null)
                      const found = PONDOKREJO_DUSUNS.find((d) => d.name === val)
                      setDestinationPoint(found ? { lat: found.lat, lng: found.lng } : null)
                    }}
                    className="flex-1 p-3 bg-white border border-red-200 rounded-xl text-sm font-semibold text-gray-800"
                  >
                    <option value="">-- Pilih Dusun Tujuan --</option>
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
                    className="px-4 py-3 rounded-xl bg-white border border-red-300 text-red-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-red-100"
                  >
                    {gpsLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className="w-4 h-4" />}
                    <span>Lokasi Saya</span>
                  </button>
                </div>
                {gpsNotice && (
                  <p className="text-xs font-semibold text-slate-600">{gpsNotice}</p>
                )}
                {estimatedDistanceKm !== null && (
                  <p className="text-xs font-semibold text-red-800">
                    Estimasi jarak pengantaran: {estimatedDistanceKm} km (Ongkir: Rp{effectiveShippingFee.toLocaleString('id-ID')})
                  </p>
                )}
              </div>
            )}

            {!operatingStatus.isOpen && (
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{operatingStatus.reason}</span>
              </div>
            )}

            {checkoutError && (
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            <div className="pt-4 border-t">
              <label className="block text-sm font-bold text-gray-700 mb-3">Metode Pembayaran</label>
              <div className="grid grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, paymentMethod: 'cod' })}
                  className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center justify-center gap-2 ${formData.paymentMethod === 'cod' ? 'border-red-500 bg-red-50 text-red-700' : 'border-gray-200 hover:border-red-200'}`}
                >
                  <span className="font-bold">Bayar di Tempat</span>
                  <span className="text-xs opacity-70">Tunai ke Kurir (COD)</span>
                </button>
                <button
                  type="button"
                  disabled={!qrisConfig.isQrisEnabled}
                  onClick={() => setFormData({ ...formData, paymentMethod: 'qris' })}
                  className={`p-4 rounded-2xl border-2 transition-all flex flex-col items-center justify-center gap-2 ${formData.paymentMethod === 'qris' ? 'border-red-500 bg-red-50 text-red-700' : 'border-gray-200 hover:border-red-200'} ${!qrisConfig.isQrisEnabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <span className="font-bold">QRIS</span>
                  <span className="text-xs opacity-70">
                    {qrisConfig.isQrisEnabled ? 'm-Banking / E-Wallet' : 'Segera Hadir'}
                  </span>
                </button>
              </div>
            </div>

            <button
              disabled={loading || !operatingStatus.isOpen}
              type="submit"
              className="w-full bg-red-600 text-white font-bold py-4 rounded-2xl hover:bg-red-700 transition-colors shadow-lg shadow-red-100 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : formData.paymentMethod === 'qris' ? 'Buat Pesanan & Bayar QRIS' : 'Buat Pesanan Sekarang (COD)'}
            </button>
          </form>
        </div>

        {/* Order Review */}
        <div>
          <h2 className="text-xl font-bold mb-6">Tinjau Pesanan</h2>
          <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 space-y-4">
            {items.map((item) => (
              <div key={item._id} className="space-y-1.5">
                <div className="flex justify-between items-center text-sm">
                  <div>
                    <span className="font-bold text-gray-800">{item.name}</span>
                    <span className="text-gray-500 ml-2">x{item.quantity}</span>
                  </div>
                  <span className="font-bold text-gray-900">Rp {(item.price * item.quantity).toLocaleString('id-ID')}</span>
                </div>
                <ItemNoteInput
                  itemName={item.name}
                  value={item.note}
                  onChange={(val) => updateItemNote(item._id, val)}
                  compact
                />
              </div>
            ))}
            <div className="border-t pt-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 font-bold">Subtotal Produk</span>
                <span className="font-bold text-gray-900">Rp {totalPrice.toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 font-bold">
                  Ongkos Kirim{estimatedDistanceKm !== null ? ` (${estimatedDistanceKm} km)` : ''}
                </span>
                <span className="font-bold text-gray-900">
                  {selectedDusun === 'LUAR_PONDOKREJO' && !destinationPoint
                    ? 'Menunggu GPS'
                    : `Rp ${effectiveShippingFee.toLocaleString('id-ID')}`}
                </span>
              </div>
            </div>
            <div className="border-t pt-4 mt-4 flex justify-between items-center">
              <span className="text-lg font-bold">Total Pembayaran</span>
              <span className="text-2xl font-black text-red-700">Rp {effectiveGrandTotal.toLocaleString('id-ID')}</span>
            </div>
            {formData.paymentMethod === 'cod' && (
              <div className="bg-yellow-50 p-4 rounded-2xl text-xs text-yellow-800 flex items-start gap-2">
                <span className="font-bold text-lg leading-none">!</span>
                <p>
                  Anda akan membayar pesanan ini secara tunai (COD) saat barang diantar oleh kurir ke alamat Anda.
                </p>
              </div>
            )}
            {formData.paymentMethod === 'qris' && (
              <div className="bg-red-50 p-4 rounded-2xl text-xs text-green-900 border border-red-100">
                <p className="font-bold">
                  Kode QRIS Dinamis sesuai nominal di atas akan muncul setelah Anda menekan tombol Buat Pesanan &amp; Bayar QRIS. Pembayaran wajib diverifikasi Admin sebelum diteruskan ke penjual dan kurir.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

