'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Download, Share, X } from 'lucide-react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISS_KEY = 'pawon_pwa_toast_dismissed_until'
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000

export default function PwaInstallToast() {
  const pathname = usePathname()
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [iosGuideMode, setIosGuideMode] = useState<'safari' | 'inapp' | null>(null)
  const [visible, setVisible] = useState(false)
  const [installing, setInstalling] = useState(false)

  const isHiddenRoute =
    pathname?.startsWith('/admin') ||
    pathname?.startsWith('/checkout') ||
    pathname?.startsWith('/mobile/checkout') ||
    pathname?.startsWith('/order/')

  useEffect(() => {
    if (typeof window === 'undefined') return

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {})
    }

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone)
    if (isStandalone) return

    const dismissedUntil = Number(localStorage.getItem(DISMISS_KEY) || '0')
    if (Date.now() < dismissedUntil) return

    const ua = window.navigator.userAgent || ''
    const isIpadOs =
      window.navigator.platform === 'MacIntel' && (window.navigator.maxTouchPoints || 0) > 1
    const isIos = /iPhone|iPad|iPod/i.test(ua) || isIpadOs
    const isIosNonSafari = /CriOS|FxiOS|EdgiOS|WhatsApp|FBAN|FBAV|Instagram|Line/i.test(ua)

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setIosGuideMode(null)
      setVisible(true)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstall)

    let iosTimer: ReturnType<typeof setTimeout> | undefined
    if (isIos) {
      iosTimer = setTimeout(() => {
        setIosGuideMode(isIosNonSafari ? 'inapp' : 'safari')
        setVisible(true)
      }, 1500)
    }

    const handleInstalled = () => {
      setVisible(false)
      setDeferredPrompt(null)
    }
    window.addEventListener('appinstalled', handleInstalled)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
      window.removeEventListener('appinstalled', handleInstalled)
      if (iosTimer) clearTimeout(iosTimer)
    }
  }, [])

  const handleDismiss = () => {
    localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_MS))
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

  return (
    <div
      role="region"
      aria-label="Pasang aplikasi PAWON"
      className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-5 left-3 right-3 md:left-auto md:right-5 md:w-[360px] z-[60] bg-[var(--vibe-surface)] border border-[var(--vibe-border)] rounded-2xl p-3.5 shadow-xl flex items-center gap-3 print:hidden"
    >
      <img
        src="/pwa-toast.png"
        alt="PAWON Pondokrejo"
        className="w-24 h-11 object-contain flex-shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-black text-[var(--vibe-text-main)] leading-tight">
          Pasang Aplikasi PAWON
        </p>
        {iosGuideMode === 'safari' ? (
          <p className="text-[11px] font-medium text-[var(--vibe-text-sub)] mt-0.5 leading-snug inline-flex flex-wrap items-center gap-1">
            <span>Tap ikon Bagikan</span>
            <Share className="w-3.5 h-3.5 inline text-[var(--vibe-accent-1)]" />
            <span>lalu pilih Tambah ke Layar Utama.</span>
          </p>
        ) : iosGuideMode === 'inapp' ? (
          <p className="text-[11px] font-medium text-[var(--vibe-text-sub)] mt-0.5 leading-snug">
            Buka di Safari, lalu tap Bagikan dan pilih Tambah ke Layar Utama.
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
        className="p-1.5 rounded-lg text-[var(--vibe-text-sub)] hover:bg-[var(--vibe-surface-sub)] flex-shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}
