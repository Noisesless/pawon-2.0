'use client'

import { useState, useEffect, use } from 'react'
import { updateOrderStatus, getOrderPickupDetails, PickupLocationGroup } from '@/app/actions/order'
import { CheckCircle, AlertTriangle, Loader2, ChevronLeft, Store, MapPin, Phone } from 'lucide-react'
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

export default function MobileOrderActionPage({ params }: Props) {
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
    pickups: PickupLocationGroup[]
  } | null>(null)

  useEffect(() => {
    if (role !== 'courier' || !orderNumber) return
    getOrderPickupDetails(orderNumber).then((res) => {
      if (res.success && res.data) {
        setPickupInfo({
          customerName: res.data.customerName,
          deliveryAddress: res.data.deliveryAddress,
          pickups: res.data.pickups,
        })
      }
    })
  }, [role, orderNumber])

  const renderPickupSummary = () => {
    if (role !== 'courier' || !pickupInfo || pickupInfo.pickups.length === 0) return null
    return (
      <div className="bg-blue-50 border border-blue-100 p-4 rounded-3xl text-left space-y-3 mb-6 w-full max-w-sm">
        <p className="text-[11px] font-black uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
          <Store className="w-3.5 h-3.5" /> Lokasi Pengambilan Barang (Penjual)
        </p>
        {pickupInfo.pickups.map((p, idx) => (
          <div key={idx} className="bg-white p-3 rounded-2xl border border-blue-100 space-y-1">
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-green-50 text-green-700 text-[11px] font-black"
                >
                  <Phone className="w-3 h-3" /> WA Penjual
                </a>
              )}
              {typeof p.lat === 'number' && typeof p.lng === 'number' && (
                <a
                  href={`https://maps.google.com/?q=${p.lat},${p.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-black"
                >
                  <MapPin className="w-3 h-3" /> Buka Maps Toko
                </a>
              )}
            </div>
          </div>
        ))}
        {pickupInfo.deliveryAddress && (
          <p className="text-xs font-bold text-slate-700 pt-1 border-t border-blue-100">
            Antar ke: {pickupInfo.customerName} ({pickupInfo.deliveryAddress})
          </p>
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
      <div className="flex flex-col items-center justify-center min-h-[100dvh] p-6 text-center bg-white">
        <div className="bg-green-100 p-6 rounded-[2.5rem] mb-4 shadow-lg shadow-green-100/50">
          <CheckCircle className="w-14 h-14 text-green-600" />
        </div>
        <h1 className="text-2xl font-black text-slate-900 mb-2">Berhasil</h1>
        <p className="text-slate-500 text-sm mb-6 px-4">{doneMessage}</p>
        {renderPickupSummary()}
        <button
          onClick={() => window.close()}
          className="w-full max-w-sm bg-slate-900 text-white text-center font-black py-4 rounded-3xl shadow-xl active:scale-95 transition-all"
        >
          Tutup Halaman
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col min-h-[100dvh] bg-white">
      <header className="sticky top-0 bg-white/80 backdrop-blur-md z-40 border-b border-slate-100 p-4 flex items-center gap-4">
        <button
          onClick={() => router.back()}
          className="p-2 rounded-xl bg-slate-50 text-slate-900 active:scale-90 transition-all"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
        <h1 className="text-lg font-black text-slate-900">Konfirmasi Tindakan</h1>
      </header>

      <main className="p-6 pb-32 flex flex-col items-center justify-center flex-grow">
        <div className="text-center mb-8 w-full">
          <div className="inline-block p-4 bg-blue-50 rounded-[2rem] mb-6 shadow-sm">
            <AlertTriangle className="w-10 h-10 text-blue-600" />
          </div>
          <h2 className="text-2xl font-black text-slate-900">Konfirmasi Status</h2>
          <p className="text-slate-500 font-medium mt-2">
            Pesanan: <span className="font-bold text-slate-800">{orderNumber}</span>
          </p>
        </div>

        <div className="bg-slate-50 p-6 rounded-[2rem] mb-6 w-full max-w-sm border border-slate-100 text-center">
          <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-2">
            Tindakan yang Dipilih:
          </p>
          <p className="text-lg font-black text-slate-800">{label || 'Perbarui Status'}</p>
          {isSellerCancel && (
            <div className="mt-4 text-left">
              <label
                htmlFor="mobile-seller-cancel-reason"
                className="block text-xs font-bold text-slate-600 mb-1.5"
              >
                Alasan pembatalan (khusus barang toko Anda bila pesanan gabungan)
              </label>
              <input
                id="mobile-seller-cancel-reason"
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
          <div className="bg-red-50 text-red-600 p-5 rounded-3xl mb-8 text-sm font-bold w-full max-w-sm border border-red-100 text-center">
            {error}
          </div>
        )}

        <div className="w-full max-w-sm space-y-4">
          <button
            disabled={loading}
            onClick={handleAction}
            className="w-full bg-green-600 text-white font-black py-5 rounded-3xl shadow-xl shadow-green-600/20 active:scale-95 transition-all flex items-center justify-center gap-3 disabled:opacity-70 disabled:active:scale-100"
          >
            {loading ? <Loader2 className="w-6 h-6 animate-spin" /> : 'Ya, Konfirmasi'}
          </button>

          <button
            disabled={loading}
            onClick={() => router.back()}
            className="w-full text-slate-500 bg-slate-50 font-bold py-5 rounded-3xl active:scale-95 transition-all disabled:opacity-50"
          >
            Batal
          </button>
        </div>
      </main>
    </div>
  )
}
