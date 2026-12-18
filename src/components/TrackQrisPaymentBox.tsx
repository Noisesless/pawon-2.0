'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2, QrCode } from 'lucide-react'
import DynamicQrisCard from '@/components/DynamicQrisCard'
import { getOrderPaymentStatus } from '@/app/actions/order'

interface TrackQrisPaymentBoxProps {
  orderNumber: string
  amount: number
  createdAt?: string | null
  timeoutMinutes: number
  merchantName: string
  nmid: string
  staticPayload: string
  compact?: boolean
}

export default function TrackQrisPaymentBox({
  orderNumber,
  amount,
  createdAt,
  timeoutMinutes,
  merchantName,
  nmid,
  staticPayload,
  compact = false,
}: TrackQrisPaymentBoxProps) {
  const router = useRouter()
  const [checking, setChecking] = useState(false)

  const expiresAt = createdAt
    ? new Date(new Date(createdAt).getTime() + Math.max(1, timeoutMinutes) * 60000).toISOString()
    : null

  const checkStatus = useCallback(
    async (manual = false) => {
      if (manual) setChecking(true)
      const res = await getOrderPaymentStatus(orderNumber)
      if (manual) setChecking(false)

      if (
        res.success &&
        (res.data?.paymentStatus === 'paid' || res.data?.status === 'cancelled')
      ) {
        router.refresh()
        return
      }

      if (manual) {
        alert(
          'Pembayaran QRIS masih menunggu verifikasi Admin. Pastikan transfer telah berhasil lalu cek kembali beberapa saat lagi.'
        )
      }
    },
    [orderNumber, router]
  )

  useEffect(() => {
    const timer = setInterval(() => {
      checkStatus(false)
    }, 4000)
    return () => clearInterval(timer)
  }, [checkStatus])

  return (
    <div
      className={
        compact
          ? 'mb-8 p-5 rounded-[2rem] bg-amber-50/70 border border-amber-200 space-y-4'
          : 'mb-10 p-6 sm:p-8 rounded-[2.5rem] bg-amber-50/70 border border-amber-200 space-y-5'
      }
    >
      <div className="text-center space-y-1.5">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black uppercase tracking-wider">
          <QrCode className="w-3.5 h-3.5" />
          <span>Pembayaran QRIS Belum Lunas</span>
        </div>
        <h3 className={compact ? 'text-lg font-black text-slate-900' : 'text-xl font-black text-slate-900'}>
          Scan QRIS untuk Menyelesaikan Pesanan
        </h3>
        <p className="text-xs text-slate-600 font-medium leading-relaxed max-w-md mx-auto">
          Selesaikan pembayaran dalam batas waktu <strong>{timeoutMinutes} menit</strong> agar pesanan
          segera diteruskan ke penjual &amp; kurir.
        </p>
      </div>

      <div className="max-w-sm mx-auto">
        <DynamicQrisCard
          amount={amount}
          orderNumber={orderNumber}
          merchantName={merchantName}
          nmid={nmid}
          staticPayload={staticPayload}
          expiryMinutes={timeoutMinutes}
          expiresAt={expiresAt}
        />
      </div>

      <div className="max-w-sm mx-auto space-y-2 text-center">
        <button
          type="button"
          disabled={checking}
          onClick={() => checkStatus(true)}
          className="w-full bg-green-600 text-white font-black py-3.5 px-4 rounded-2xl hover:bg-green-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 text-sm shadow-sm"
        >
          {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          <span>{checking ? 'Memeriksa Status...' : 'Cek Status Pembayaran QRIS'}</span>
        </button>
        <p className="text-[11px] font-medium text-slate-500">
          Halaman otomatis diperbarui begitu Admin mengonfirmasi pembayaran Anda masuk.
        </p>
      </div>
    </div>
  )
}
