'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { AlertTriangle, X } from 'lucide-react'
import { getPublicPaymentSettings } from '@/app/actions/order'

export default function OutOfServiceBanner() {
  const pathname = usePathname()
  const [closedInfo, setClosedInfo] = useState<{ isOpen: boolean; reason: string | null } | null>(
    null
  )
  const [toastDismissed, setToastDismissed] = useState(false)

  const hiddenRoute =
    pathname?.startsWith('/admin') ||
    pathname?.startsWith('/lapak') ||
    pathname?.startsWith('/kurir') ||
    pathname?.startsWith('/manual')

  useEffect(() => {
    if (hiddenRoute) return
    let active = true

    const refreshStatus = () => {
      getPublicPaymentSettings()
        .then((res) => {
          if (!active || !res?.success || !res.data?.operatingStatus) return
          setClosedInfo({
            isOpen: res.data.operatingStatus.isOpen,
            reason: res.data.operatingStatus.reason,
          })
        })
        .catch(() => {})
    }

    refreshStatus()

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshStatus()
      }
    }

    window.addEventListener('focus', refreshStatus)
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      active = false
      window.removeEventListener('focus', refreshStatus)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [pathname, hiddenRoute])

  if (hiddenRoute || !closedInfo || closedInfo.isOpen) return null

  const msg =
    closedInfo.reason ||
    'PAWON sedang tutup sementara. Pesanan baru akan dibuka kembali nanti.'

  return (
    <>
      <div className="bg-red-600 text-white px-4 py-2.5 text-center text-xs sm:text-sm font-bold flex items-center justify-center gap-2 z-40 print:hidden">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>PAWON TUTUP SEMENTARA: {msg}</span>
      </div>

      {!toastDismissed && (
        <div className="fixed top-4 right-4 z-[60] max-w-sm bg-slate-900 text-white p-4 rounded-2xl shadow-xl border border-red-500/40 flex items-start gap-3 print:hidden">
          <div className="p-2 rounded-xl bg-red-600 text-white shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="text-xs leading-relaxed flex-1">
            <p className="font-black uppercase tracking-wider text-red-300">
              PAWON Tutup Sementara
            </p>
            <p className="font-medium text-slate-200 mt-0.5">{msg}</p>
          </div>
          <button
            type="button"
            aria-label="Tutup pemberitahuan"
            onClick={() => setToastDismissed(true)}
            className="p-1 text-slate-400 hover:text-white rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  )
}
