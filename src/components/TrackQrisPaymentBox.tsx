'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { BellRing, CheckCircle2, Loader2, MessageCircle, QrCode } from 'lucide-react'
import DynamicQrisCard from '@/components/DynamicQrisCard'
import { claimQrisPayment, getOrderPaymentStatus } from '@/app/actions/order'
import { formatWhatsAppNumber } from '@/lib/formatDisplay'

const MAX_QRIS_CLAIMS = 3
const CLAIM_COOLDOWN_MS = 5 * 60 * 1000

interface TrackQrisPaymentBoxProps {
  orderNumber: string
  amount: number
  createdAt?: string | null
  timeoutMinutes: number
  merchantName: string
  nmid: string
  staticPayload: string
  adminPhone?: string | null
  initialClaimedAt?: string | null
  initialClaimCount?: number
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
  adminPhone,
  initialClaimedAt = null,
  initialClaimCount = 0,
  compact = false,
}: TrackQrisPaymentBoxProps) {
  const router = useRouter()
  const [checking, setChecking] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const [claimedAt, setClaimedAt] = useState<string | null>(initialClaimedAt)
  const [claimCount, setClaimCount] = useState<number>(initialClaimCount)
  const [claimFeedback, setClaimFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const expiresAt = createdAt
    ? new Date(new Date(createdAt).getTime() + Math.max(1, timeoutMinutes) * 60000).toISOString()
    : null

  const cooldownRemainingSec = claimedAt
    ? Math.max(0, Math.ceil((new Date(claimedAt).getTime() + CLAIM_COOLDOWN_MS - nowMs) / 1000))
    : 0
  const maxClaimsReached = claimCount >= MAX_QRIS_CLAIMS

  useEffect(() => {
    if (!claimedAt || cooldownRemainingSec <= 0) return
    const tick = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [claimedAt, cooldownRemainingSec])

  const checkStatus = useCallback(
    async (manual = false) => {
      if (manual) setChecking(true)
      const res = await getOrderPaymentStatus(orderNumber)
      if (manual) setChecking(false)

      if (res.success && res.data) {
        if (typeof res.data.qrisClaimCount === 'number') {
          setClaimCount(res.data.qrisClaimCount)
        }
        if (res.data.qrisClaimedAt) {
          setClaimedAt(res.data.qrisClaimedAt)
        }
        if (res.data.paymentStatus === 'paid' || res.data.status === 'cancelled') {
          router.refresh()
          return
        }
      }

      if (manual) {
        alert(
          'Pembayaran QRIS masih menunggu verifikasi Admin. Pastikan transfer telah berhasil lalu cek kembali beberapa saat lagi.'
        )
      }
    },
    [orderNumber, router]
  )

  const handleClaimPaid = async () => {
    if (claiming || maxClaimsReached || cooldownRemainingSec > 0) return
    setClaiming(true)
    setClaimFeedback(null)
    const res = await claimQrisPayment(orderNumber)
    setClaiming(false)

    if (res.success && res.data) {
      setClaimedAt(res.data.qrisClaimedAt)
      setClaimCount(res.data.qrisClaimCount)
      setNowMs(Date.now())
      setClaimFeedback({
        type: 'ok',
        text: `Pengingat darurat terkirim ke Admin (${res.data.qrisClaimCount}/${MAX_QRIS_CLAIMS}). Batas batal otomatis tetap ${timeoutMinutes} menit.`,
      })
      return
    }

    setClaimFeedback({
      type: 'err',
      text: res.error || 'Gagal mengirim pengingat ke Admin.',
    })
  }

  const waDigits = formatWhatsAppNumber(adminPhone || '+62895325586281')
  const waText = encodeURIComponent(
    `Halo Admin PAWON, saya sudah transfer QRIS untuk pesanan ${orderNumber} sebesar Rp${Number(amount).toLocaleString('id-ID')}. Mohon dibantu verifikasi. Terima kasih.`
  )
  const adminWaHref = waDigits ? `https://wa.me/${waDigits}?text=${waText}` : null

  const formatCooldown = (sec: number) => {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${m}:${String(s).padStart(2, '0')}`
  }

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

      <div className="max-w-sm mx-auto space-y-2.5 text-center">
        <button
          type="button"
          disabled={checking}
          onClick={() => checkStatus(true)}
          className="w-full bg-green-600 text-white font-black py-3.5 px-4 rounded-2xl hover:bg-green-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 text-sm shadow-sm"
        >
          {checking ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          <span>{checking ? 'Memeriksa Status...' : 'Cek Status Pembayaran QRIS'}</span>
        </button>

        <button
          type="button"
          disabled={claiming || maxClaimsReached || cooldownRemainingSec > 0}
          onClick={handleClaimPaid}
          className="w-full bg-amber-600 text-white font-black py-3 px-4 rounded-2xl hover:bg-amber-700 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 text-sm"
        >
          {claiming ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : claimCount > 0 ? (
            <CheckCircle2 className="w-4 h-4" />
          ) : (
            <BellRing className="w-4 h-4" />
          )}
          <span>
            {claiming
              ? 'Mengirim Pengingat...'
              : maxClaimsReached
                ? `Batas Pengingat Tercapai (${claimCount}/${MAX_QRIS_CLAIMS})`
                : cooldownRemainingSec > 0
                  ? `Ingatkan Lagi dalam ${formatCooldown(cooldownRemainingSec)}`
                  : claimCount > 0
                    ? `Ingatkan Admin Lagi (${claimCount}/${MAX_QRIS_CLAIMS})`
                    : 'Saya Sudah Transfer QRIS'}
          </span>
        </button>

        {adminWaHref && (
          <a
            href={adminWaHref}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full bg-white text-slate-900 border border-slate-300 font-black py-3 px-4 rounded-2xl hover:bg-slate-50 transition-colors flex items-center justify-center gap-2 text-sm"
          >
            <MessageCircle className="w-4 h-4 text-green-600" />
            <span>Chat WA Admin (Konfirmasi Cepat)</span>
          </a>
        )}

        {claimFeedback && (
          <p
            className={
              claimFeedback.type === 'ok'
                ? 'text-[11px] font-bold text-green-800 bg-green-100 border border-green-200 rounded-xl px-3 py-2'
                : 'text-[11px] font-bold text-red-800 bg-red-100 border border-red-200 rounded-xl px-3 py-2'
            }
          >
            {claimFeedback.text}
          </p>
        )}

        <p className="text-[11px] font-medium text-slate-500">
          Sudah transfer? Tekan tombol konfirmasi di atas agar Admin langsung memeriksa mutasi. Batas batal otomatis tetap {timeoutMinutes} menit.
        </p>
      </div>
    </div>
  )
}
