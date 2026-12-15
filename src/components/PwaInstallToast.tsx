'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Download, Share, X } from 'lucide-react'
import { detectPwaInstallPlatform, shouldHidePwaToast } from '@/lib/pwaInstall'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISS_KEY = 'pawon_pwa_toast_dismissed_until'
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000

function isToastDismissed(): boolean {
  try {
    const dismissedUntil = Number(localStorage.getItem(DISMISS_KEY) || '0')
    return Number.isFinite(dismissedUntil) && Date.now() < dismissedUntil
  } catch {
    return false
  }
}

/**
 * Ajakan pemasangan PWA.
 *
 * iOS/iPadOS tidak menembakkan `beforeinstallprompt`, sehingga tombol
 * "Instal" tidak pernah bisa dipakai di sana. Panduan manual (Bagikan →
 * Tambah ke Layar Utama) tampil langsung, tetap memiliki tombol tutup (X)
 * di semua platform, dan disembunyikan pada rute transaksi (/cart, /checkout,
 * detail produk/jasa, portal) agar tidak menutupi tombol aksi utama.
 */
export default function PwaInstallToast() {
  const pathname = usePathname()
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [iosMode, setIosMode] = useState<'safari' | 'inapp' | null>(null)
  const [manualGuide, setManualGuide] = useState(false)
  const [visible, setVisible] = useState(false)
  const [installing, setInstalling] = useState(false)

  const isHiddenRoute = shouldHidePwaToast(pathname)

  useEffect(() => {
    if (typeof window === 'undefined') return

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone)
    if (isStandalone) return

    if (isToastDismissed()) return

    const platform = detectPwaInstallPlatform({
      userAgent: window.navigator.userAgent || '',
      platform: window.navigator.platform,
      maxTouchPoints: window.navigator.maxTouchPoints || 0,
    })

    if (platform.isIos) {
      setIosMode(platform.isIosInApp ? 'inapp' : 'safari')
      setVisible(true)
      return
    }

    // Safari/Firefox desktop tidak menembakkan `beforeinstallprompt`:
    // langsung beri panduan manual, tanpa menunggu event yang takkan datang.
    if (platform.mode === 'manual-fallback') {
      setManualGuide(true)
      setVisible(true)
      return
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault()
      if (isToastDismissed()) return
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setVisible(true)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstall)

    const handleInstalled = () => {
      setVisible(false)
      setDeferredPrompt(null)
    }
    window.addEventListener('appinstalled', handleInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  const handleDismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_MS))
    } catch {
      // Abaikan kegagalan storage pada private browsing WebView tertentu
    }
    setVisible(false)
  }

  const handleInstall = async () => {
    if (!deferredPrompt) return
    setInstalling(true)
    await deferredPrompt.prompt()
    const choice = await deferredPrompt.userChoice
    setInstalling(false)
    if (choice.outcome === 'accepted') {
      setVisible(false)
      setDeferredPrompt(null)
    }
  }

  if (!visible || isHiddenRoute) return null

  const isIosGuide = iosMode !== null

  return (
    <div
      role="region"
      aria-label="Pasang aplikasi PAWON"
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-5 left-3 right-3 md:left-auto md:right-5 md:w-[360px] z-[60] bg-[var(--vibe-surface)] border border-[var(--vibe-border)] rounded-2xl p-3.5 shadow-xl flex items-start gap-2.5 print:hidden"
    >
      <img
        src="/pwa-toast.png"
        alt="PAWON Pondokrejo"
        className="w-16 sm:w-20 h-10 object-contain flex-shrink-0 mt-0.5"
      />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-black text-[var(--vibe-text-main)] leading-tight">
          Pasang Aplikasi PAWON
        </p>
        {isIosGuide ? (
          <p className="text-[11px] font-medium text-[var(--vibe-text-sub)] mt-0.5 leading-snug inline-flex flex-wrap items-center gap-1">
            {iosMode === 'safari' ? (
              <>
                <span>Tap ikon Bagikan</span>
                <Share className="w-3.5 h-3.5 inline text-[var(--vibe-accent-1)]" />
                <span>lalu pilih Tambah ke Layar Utama.</span>
              </>
            ) : (
              <span>Buka di Safari, lalu tap Bagikan dan pilih Tambah ke Layar Utama.</span>
            )}
          </p>
        ) : manualGuide ? (
          <p className="text-[11px] font-medium text-[var(--vibe-text-sub)] mt-0.5 leading-snug">
            Buka menu browser kamu, lalu pilih &quot;Tambah ke Layar Utama&quot; atau &quot;Install
            App&quot;.
          </p>
        ) : (
          <button
            type="button"
            disabled={installing}
            onClick={handleInstall}
            className="mt-1.5 px-3 py-1.5 rounded-xl bg-[var(--vibe-accent-1)] text-white text-[11px] font-black inline-flex items-center gap-1.5 active:scale-95 transition-transform disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{installing ? 'Memasang...' : 'Instal Sekarang'}</span>
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="Tutup ajakan instal aplikasi"
        onClick={handleDismiss}
        className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-main)] hover:opacity-80 active:scale-95 transition-all flex-shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}