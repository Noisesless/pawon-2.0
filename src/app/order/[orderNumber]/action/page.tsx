'use client'

import { useState, useEffect, use } from 'react'
import { updateOrderStatus, getOrderPickupDetails, PickupLocationGroup } from '@/app/actions/order'
import { CheckCircle, AlertTriangle, Loader2, Store, MapPin, Phone } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'

interface Props {
  params: Promise<{ orderNumber: string }>
}

const ROLE_LABEL: Record<string, string> = {
  admin: 'Admin',
  seller: 'Penjual',
  courier: 'Kurir',
  buyer: 'Pembeli',
}

export default function OrderActionPage({ params }: Props) {
  const resolvedParams = use(params)
  const searchParams = useSearchParams()
  const router = useRouter()

  const orderNumber = resolvedParams.orderNumber
  const role = searchParams.get('role') || 'system'
  const status = searchParams.get('status')
  const label = searchParams.get('label')
  const courierId = searchParams.get('courierId')
  const courierPhone = searchParams.get('courierPhone')
  const vendorId = searchParams.get('vendorId')
  const token = searchParams.get('k')

  const isSellerCancel = role === 'seller' && status === 'cancelled'
  const [cancelReason, setCancelReason] = useState('Stok habis')
  const [loading, setLoading] = useState(false)
  const [done, setDone] = useState(false)
  const [doneMessage, setDoneMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pickupInfo, setPickupInfo] = useState<{
    customerName?: string
    deliveryAddress?: string
    paymentMethod?: string
    totalAmount?: number
    sellerSubtotal?: number
    shippingDistanceKm?: number | null
    pickups: PickupLocationGroup[]
  } | null>(null)

  useEffect(() => {
    if (role !== 'courier' || !orderNumber) return
    getOrderPickupDetails(orderNumber).then((res) => {
      if (res.success && res.data) {
        setPickupInfo({
          customerName: res.data.customerName,
          deliveryAddress: res.data.deliveryAddress,
          paymentMethod: res.data.paymentMethod,
          totalAmount: res.data.totalAmount,
          sellerSubtotal: res.data.sellerSubtotal,
          shippingDistanceKm: res.data.shippingDistanceKm,
          pickups: res.data.pickups,
        })
      }
    })
  }, [role, orderNumber])

  const renderPickupSummary = () => {
    if (role !== 'courier' || !pickupInfo || pickupInfo.pickups.length === 0) return null
    return (
      <div className="bg-blue-50/70 border border-blue-100 p-4 rounded-2xl text-left space-y-3 mb-6">
        <p className="text-[11px] font-black uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
          <Store className="w-3.5 h-3.5" /> Lokasi Pengambilan Barang (Penjual)
        </p>
        {pickupInfo.pickups.map((p, idx) => (
          <div key={idx} className="bg-white p-3 rounded-xl border border-blue-100 space-y-1">
            <p className="font-black text-sm text-slate-900">{p.vendorName}</p>
            <p className="text-xs font-medium text-slate-600">{p.vendorAddress}</p>
            <p className="text-[11px] font-bold text-slate-500">
              Barang: {p.items.map((it) => `${it.name} (x${it.quantity})${it.note ? ` [Catatan: ${it.note}]` : ''}`).join(', ')}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {p.vendorPhone && (
                <a
                  href={`https://wa.me/${p.vendorPhone.replace(/\D/g, '').replace(/^0/, '62')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-green-50 text-green-700 text-[11px] font-black"
                >
                  <Phone className="w-3 h-3" /> WA Penjual
                </a>
              )}
              {typeof p.lat === 'number' && typeof p.lng === 'number' && (
                <a
                  href={`https://maps.google.com/?q=${p.lat},${p.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-black"
                >
                  <MapPin className="w-3 h-3" /> Buka Maps Toko
                </a>
              )}
            </div>
          </div>
        ))}
        {pickupInfo.deliveryAddress && (
          <div className="pt-2 border-t border-blue-100 space-y-1">
            <p className="text-xs font-bold text-slate-700">
              Antar ke: {pickupInfo.customerName} ({pickupInfo.deliveryAddress})
            </p>
            {typeof pickupInfo.sellerSubtotal === 'number' && pickupInfo.sellerSubtotal > 0 && (
              <p className="text-xs font-bold text-slate-700">
                Bayar Tunai ke Penjual:{' '}
                <span className="font-black text-slate-900">
                  Rp{Math.round(pickupInfo.sellerSubtotal).toLocaleString('id-ID')}
                </span>
              </p>
            )}
            {pickupInfo.paymentMethod && (
              <p className="text-xs font-bold">
                {pickupInfo.paymentMethod === 'qris' ? (
                  <span className="text-green-700 font-black">
                    Tagih Pembeli: LUNAS VIA QRIS (Rp 0 - Jangan Tagih Tunai)
                  </span>
                ) : (
                  <span className="text-slate-900 font-black">
                    Tagih Pembeli (COD): Rp
                    {Number(pickupInfo.totalAmount || 0).toLocaleString('id-ID')} (Tagih Tunai)
                  </span>
                )}
              </p>
            )}
            {typeof pickupInfo.shippingDistanceKm === 'number' && (
              <p className="text-[11px] font-bold text-slate-500">
                Jarak pengiriman terukur: {pickupInfo.shippingDistanceKm} km
              </p>
            )}
          </div>
        )}
      </div>
    )
  }

  const handleAction = async () => {
    if (!orderNumber || !status) return

    setLoading(true)
    const roleName = ROLE_LABEL[role] || 'Petugas'
    const finalNote = isSellerCancel
      ? cancelReason.trim() || 'Stok habis / berhalangan'
      : `Diperbarui oleh ${roleName} melalui tautan konfirmasi`
    const res = await updateOrderStatus(
      orderNumber,
      status,
      finalNote,
      courierId || undefined,
      courierPhone || undefined,
      { role, token, vendorId: vendorId || undefined }
    )

    if (res.success) {
      setDoneMessage((res as any).message || `Status pesanan ${orderNumber} telah diperbarui.`)
      setDone(true)
    } else {
      setError(res.error || 'Gagal memperbarui status.')
    }
    setLoading(false)
  }

  if (done) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-slate-50">
        <div className="bg-white p-8 sm:p-10 rounded-[2.5rem] shadow-xl text-center max-w-md w-full">
          <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
          <h1 className="text-2xl font-black mb-2">Berhasil</h1>
          <p className="text-slate-500 font-bold mb-6 text-sm">{doneMessage}</p>
          {renderPickupSummary()}
          <button
            onClick={() => window.close()}
            className="w-full bg-slate-900 text-white font-black py-4 rounded-2xl"
          >
            Tutup Halaman
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-slate-50">
      <div className="bg-white p-10 rounded-[3rem] shadow-xl w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-block p-4 bg-blue-50 rounded-3xl mb-4">
            <AlertTriangle className="w-8 h-8 text-blue-600" />
          </div>
          <h1 className="text-2xl font-black text-slate-900">Konfirmasi Tindakan</h1>
          <p className="text-slate-400 font-bold mt-2">Pesanan: {orderNumber}</p>
        </div>

        <div className="bg-slate-50 p-6 rounded-[2rem] mb-6">
          <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-1">
            Tindakan yang dipilih:
          </p>
          <p className="text-lg font-black text-slate-800">{label || 'Perbarui Status'}</p>
          {isSellerCancel && (
            <div className="mt-4">
              <label
                htmlFor="seller-cancel-reason"
                className="block text-xs font-bold text-slate-600 mb-1.5"
              >
                Alasan pembatalan (hanya untuk barang toko Anda pada pesanan gabungan)
              </label>
              <input
                id="seller-cancel-reason"
                type="text"
                maxLength={200}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Mis. Stok habis / toko tutup mendadak"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-800 outline-none focus:border-red-500"
              />
            </div>
          )}
        </div>

        {renderPickupSummary()}

        {error && (
          <div className="bg-red-50 text-red-600 p-4 rounded-2xl mb-6 text-sm font-bold text-center">
            {error}
          </div>
        )}

        <button
          disabled={loading}
          onClick={handleAction}
          className="w-full bg-green-600 text-white font-black py-5 rounded-3xl shadow-xl shadow-green-600/20 active:scale-95 transition-all flex items-center justify-center gap-3 disabled:opacity-70"
        >
          {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : 'Ya, Konfirmasi'}
        </button>

        <button
          disabled={loading}
          onClick={() => router.back()}
          className="w-full text-slate-400 font-bold py-4 mt-2"
        >
          Batal
        </button>
      </div>
    </div>
  )
}
