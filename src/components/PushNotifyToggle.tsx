'use client'

import React, { useEffect, useState } from 'react'
import { Bell, BellOff, Loader2 } from 'lucide-react'
import { detectPwaInstallPlatform } from '@/lib/pwaInstall'

interface PushNotifyToggleProps {
  role: 'admin' | 'vendor' | 'courier' | 'buyer'
  subjectId: string
  sessionToken?: string
  compact?: boolean
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64)
  const buffer = new ArrayBuffer(raw.length)
  const output = new Uint8Array(buffer)
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i)
  }
  return output
}

export default function PushNotifyToggle({
  role,
  subjectId,
  sessionToken,
  compact = false,
}: PushNotifyToggleProps) {
  const [supported, setSupported] = useState(false)
  const [iosNeedsInstall, setIosNeedsInstall] = useState(false)
  const [iosTipOpen, setIosTipOpen] = useState(false)
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [subscribed, setSubscribed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const init = async () => {
      if (typeof window === 'undefined') return

      const isStandalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((navigator as { standalone?: boolean }).standalone)
      const platform = detectPwaInstallPlatform({
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      })
      if ((platform.isIos || platform.isIosInApp) && !isStandalone) {
        if (active) setIosNeedsInstall(true)
        return
      }

      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        return
      }

      try {
        const res = await fetch('/api/push/subscribe', { cache: 'no-store' })
        const data = (await res.json()) as { configured?: boolean; publicKey?: string | null }
        if (!active || !data.configured || !data.publicKey) return
        setPublicKey(data.publicKey)
        setSupported(true)

        const reg = await navigator.serviceWorker.getRegistration()
        const existing = await reg?.pushManager.getSubscription()
        if (active) setSubscribed(Boolean(existing))
      } catch {
        // Sembunyikan diam-diam bila server belum siap
      }
    }
    init()
    return () => {
      active = false
    }
  }, [])

  if (iosNeedsInstall) {
    return (
      <div className="relative inline-flex flex-col items-end shrink-0">
        <button
          type="button"
          onClick={() => setIosTipOpen((v) => !v)}
          aria-expanded={iosTipOpen}
          title="Di iPhone/iPad, pasang PAWON ke Layar Utama terlebih dahulu agar notifikasi push aktif."
          className="min-h-[36px] px-2.5 py-2 rounded-xl text-[11px] font-black inline-flex items-center justify-center gap-1 border border-[var(--vibe-border)] bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] shrink-0"
        >
          <BellOff className="w-3.5 h-3.5 shrink-0" />
          <span>iOS</span>
        </button>
        {iosTipOpen && (
          <div className="absolute right-0 top-11 z-50 w-56 rounded-xl border border-[var(--vibe-border)] bg-white p-2.5 text-[11px] font-bold text-slate-700 leading-snug shadow-lg">
            Untuk notifikasi push di iPhone/iPad, ketuk ikon Bagikan di Safari lalu pilih Tambah ke Layar Utama.
          </div>
        )}
      </div>
    )
  }

  if (!supported || !publicKey) return null

  const handleToggle = async () => {
    setBusy(true)
    setNotice(null)
    try {
      const reg = await navigator.serviceWorker.register('/sw.js')
      await navigator.serviceWorker.ready
      const existing = await reg.pushManager.getSubscription()

      if (existing) {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            subjectId,
            sessionToken,
            endpoint: existing.endpoint,
          }),
        }).catch(() => {})
        await existing.unsubscribe().catch(() => {})
        setSubscribed(false)
      } else {
        const perm = await Notification.requestPermission()
        if (perm !== 'granted') {
          setNotice('Izin notifikasi ditolak di pengaturan browser.')
          setBusy(false)
          return
        }
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        })
        const res = await fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            role,
            subjectId,
            sessionToken,
            subscription: sub.toJSON(),
          }),
        })
        if (res.ok) {
          setSubscribed(true)
        } else {
          await sub.unsubscribe().catch(() => {})
          setNotice('Gagal mengaktifkan notifikasi.')
        }
      }
    } catch {
      setNotice('Gagal mengubah status notifikasi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={handleToggle}
        title={
          subscribed
            ? 'Matikan notifikasi push HP'
            : 'Aktifkan notifikasi push walau layar mati / aplikasi ditutup'
        }
        aria-pressed={subscribed}
        className={`min-h-[36px] px-2.5 sm:px-3 py-2 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 border transition-colors shrink-0 disabled:opacity-60 ${
          subscribed
            ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
            : 'bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] border-[var(--vibe-border)] hover:text-[var(--vibe-text-main)]'
        }`}
      >
        {busy ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : subscribed ? (
          <Bell className="w-4 h-4 shrink-0" />
        ) : (
          <BellOff className="w-4 h-4 shrink-0" />
        )}
        <span className={compact ? 'hidden sm:inline' : ''}>
          {subscribed ? 'Notif Aktif' : 'Notif HP'}
        </span>
      </button>
      {notice && (
        <span className="text-[10px] font-bold text-red-600 whitespace-nowrap">{notice}</span>
      )}
    </div>
  )
}
