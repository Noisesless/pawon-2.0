'use client'

import { useEffect } from 'react'
import { RefreshCw, Home, AlertTriangle } from 'lucide-react'
import { isChunkLoadError, tryAutoRecoverChunkError } from '@/lib/chunkRecovery'

interface AppErrorFallbackProps {
  error: Error & { digest?: string }
  reset?: () => void
}

/**
 * Tampilan pemulihan saat chunk PWA/tab lama kedaluwarsa atau gagal muat,
 * sehingga pengguna tidak pernah terjebak di layar putih polos.
 */
export default function AppErrorFallback({ error, reset }: AppErrorFallbackProps) {
  const isStaleVersion = isChunkLoadError(error)

  useEffect(() => {
    tryAutoRecoverChunkError(error)
  }, [error])

  const handleHardReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload()
      return
    }
    reset?.()
  }

  return (
    <div className="min-h-[70dvh] flex items-center justify-center px-6 py-16 bg-[var(--vibe-background,#f8fafc)]">
      <div className="w-full max-w-md rounded-3xl bg-white border border-slate-200 p-7 text-center shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-4">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-black text-slate-900">
          {isStaleVersion ? 'Pembaruan Aplikasi Tersedia' : 'Halaman Gagal Dimuat'}
        </h1>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">
          {isStaleVersion
            ? 'Versi aplikasi di perangkat Anda perlu disegarkan agar sesuai dengan pembaruan terbaru.'
            : 'Koneksi sempat terputus atau halaman gagal dibuka. Silakan muat ulang sebentar.'}
        </p>

        <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={handleHardReload}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-red-600 px-5 py-3 text-sm font-black text-white hover:bg-red-700 active:scale-95 transition-all"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Muat Ulang</span>
          </button>
          <a
            href="/"
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-100 px-5 py-3 text-sm font-black text-slate-800 hover:bg-slate-200 active:scale-95 transition-all"
          >
            <Home className="w-4 h-4" />
            <span>Beranda</span>
          </a>
        </div>
      </div>
    </div>
  )
}
