'use client'

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import {
  Download,
  Share,
  Copy,
  Check,
  Clock,
  RefreshCw,
} from 'lucide-react'
import {
  generateDynamicQRIS,
  DEFAULT_PAWON_STATIC_QRIS,
} from '@/lib/qrisEngine'
import { detectPwaInstallPlatform } from '@/lib/pwaInstall'

const IN_APP_WEBVIEW_RE = /;\s*wv\)|WhatsApp|FBAN|FBAV|Instagram|Line/i

export type QrSaveStrategy = 'ios-share' | 'inapp-share' | 'inapp-longpress' | 'blob-download'

export function resolveQrSaveStrategy(inputs: {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  canShareFiles: boolean
}): QrSaveStrategy {
  const ua = inputs.userAgent || ''
  const pwaInfo = detectPwaInstallPlatform({
    userAgent: ua,
    platform: inputs.platform,
    maxTouchPoints: inputs.maxTouchPoints,
  })
  const isInApp = pwaInfo.isIosInApp || IN_APP_WEBVIEW_RE.test(ua)

  if (pwaInfo.isIos) {
    return inputs.canShareFiles ? 'ios-share' : 'inapp-longpress'
  }
  if (isInApp) {
    return inputs.canShareFiles ? 'inapp-share' : 'inapp-longpress'
  }
  return 'blob-download'
}

export function dataUrlToPngFile(dataUrl: string, fileName: string): File | null {
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx === -1 || !dataUrl.startsWith('data:image/png;base64,')) return null
  try {
    const b64 = dataUrl.slice(commaIdx + 1)
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i)
    }
    return new File([bytes], fileName, { type: 'image/png' })
  } catch {
    return null
  }
}

interface DynamicQrisCardProps {
  amount: number
  orderNumber?: string | null
  merchantName?: string
  nmid?: string
  staticPayload?: string
  expiryMinutes?: number
  expiresAt?: string | null
}

export default function DynamicQrisCard({
  amount,
  orderNumber = null,
  merchantName = 'PAWON PONDOKREJO',
  nmid = 'ID1026654710957',
  staticPayload = DEFAULT_PAWON_STATIC_QRIS,
  expiryMinutes = 20,
  expiresAt = null,
}: DynamicQrisCardProps) {
  const computeRemainingSeconds = useCallback(() => {
    if (expiresAt) {
      const endMs = new Date(expiresAt).getTime()
      if (!Number.isNaN(endMs)) {
        return Math.max(0, Math.floor((endMs - Date.now()) / 1000))
      }
    }
    return Math.max(60, Math.round(expiryMinutes) * 60)
  }, [expiryMinutes, expiresAt])

  const [secondsLeft, setSecondsLeft] = useState(computeRemainingSeconds)
  const [copiedAmount, setCopiedAmount] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [cardImageUrl, setCardImageUrl] = useState<string | null>(null)
  const [isIosDevice, setIsIosDevice] = useState(false)
  const [showLongPressHint, setShowLongPressHint] = useState(false)
  const qrWrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (typeof navigator === 'undefined') return
    const raf = requestAnimationFrame(() => {
      const info = detectPwaInstallPlatform({
        userAgent: navigator.userAgent || '',
        platform: navigator.platform,
        maxTouchPoints: navigator.maxTouchPoints,
      })
      setIsIosDevice(info.isIos)
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setSecondsLeft(computeRemainingSeconds())
    })
    return () => cancelAnimationFrame(raf)
  }, [amount, computeRemainingSeconds])

  useEffect(() => {
    const interval = setInterval(() => {
      if (expiresAt) {
        const endMs = new Date(expiresAt).getTime()
        if (!Number.isNaN(endMs)) {
          setSecondsLeft(Math.max(0, Math.floor((endMs - Date.now()) / 1000)))
          return
        }
      }
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => clearInterval(interval)
  }, [expiresAt])

  const formatTimer = (totalSeconds: number) => {
    const mins = Math.floor(totalSeconds / 60)
    const secs = totalSeconds % 60
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  const dynamicPayload = useMemo(() => {
    const basePayload = staticPayload?.trim() || DEFAULT_PAWON_STATIC_QRIS
    if (!amount || amount < 500) return basePayload
    try {
      return generateDynamicQRIS(basePayload, amount, {
        merchantNameOverride: merchantName,
      })
    } catch {
      return basePayload
    }
  }, [staticPayload, amount, merchantName])

  const formattedExpiryWib = useMemo(() => {
    if (!expiresAt) return null
    const d = new Date(expiresAt)
    if (Number.isNaN(d.getTime())) return null
    try {
      return new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }).format(d)
    } catch {
      return null
    }
  }, [expiresAt])

  const buildExportCardDataUrl = useCallback((): string | null => {
    const sourceCanvas = qrWrapperRef.current?.querySelector('canvas')
    if (!sourceCanvas) return null

    const hasFooterMeta = Boolean(orderNumber || formattedExpiryWib)
    const exportCanvas = document.createElement('canvas')
    exportCanvas.width = 480
    exportCanvas.height = hasFooterMeta ? 568 : 536
    const ctx = exportCanvas.getContext('2d')
    if (!ctx) return null

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height)

    ctx.fillStyle = '#0a2240'
    ctx.font = 'bold 22px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(merchantName.toUpperCase(), exportCanvas.width / 2, 52)

    ctx.fillStyle = '#475569'
    ctx.font = '14px monospace'
    ctx.fillText(`NMID: ${nmid}`, exportCanvas.width / 2, 78)

    const qrSize = 310
    const qrX = (exportCanvas.width - qrSize) / 2
    const qrY = 100
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(sourceCanvas, qrX, qrY, qrSize, qrSize)

    ctx.fillStyle = '#dc2626'
    ctx.font = 'bold 26px monospace'
    ctx.fillText(
      `Rp ${Math.round(amount).toLocaleString('id-ID')}`,
      exportCanvas.width / 2,
      462
    )

    if (hasFooterMeta) {
      const metaParts: string[] = []
      if (orderNumber) metaParts.push(orderNumber)
      if (formattedExpiryWib) metaParts.push(`Batas bayar ${formattedExpiryWib} WIB`)
      ctx.fillStyle = '#64748b'
      ctx.font = 'bold 13px sans-serif'
      ctx.fillText(metaParts.join(' • '), exportCanvas.width / 2, 502)
    }

    try {
      return exportCanvas.toDataURL('image/png')
    } catch {
      return null
    }
  }, [amount, formattedExpiryWib, merchantName, nmid, orderNumber])

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const nextUrl = buildExportCardDataUrl()
      if (nextUrl) setCardImageUrl(nextUrl)
    })
    return () => cancelAnimationFrame(raf)
  }, [buildExportCardDataUrl, dynamicPayload])

  const handleCopyNominal = async () => {
    try {
      await navigator.clipboard.writeText(String(Math.round(amount)))
      setCopiedAmount(true)
      setTimeout(() => setCopiedAmount(false), 2000)
    } catch {
      // Fallback silent
    }
  }

  const triggerBlobDownload = (file: File) => {
    const blobUrl = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = blobUrl
    link.download = file.name
    link.rel = 'noopener'
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000)
  }

  const markSavedFeedback = () => {
    setDownloaded(true)
    setTimeout(() => setDownloaded(false), 2500)
  }

  const handleDownloadQrImage = async () => {
    setShowLongPressHint(false)
    const dataUrl = cardImageUrl || buildExportCardDataUrl()
    if (!dataUrl) {
      setShowLongPressHint(true)
      return
    }
    if (!cardImageUrl) setCardImageUrl(dataUrl)

    const cleanOrderSuffix = orderNumber ? `-${orderNumber}` : ''
    const fileName = `QRIS-PAWON${cleanOrderSuffix}-Rp${Math.round(amount)}.png`
    const pngFile = dataUrlToPngFile(dataUrl, fileName)
    if (!pngFile) {
      setShowLongPressHint(true)
      return
    }

    const canShareFiles =
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      (() => {
        try {
          return navigator.canShare({ files: [pngFile] })
        } catch {
          return false
        }
      })()

    const strategy = resolveQrSaveStrategy({
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      platform: typeof navigator !== 'undefined' ? navigator.platform : undefined,
      maxTouchPoints: typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
      canShareFiles,
    })

    if (strategy === 'ios-share' || strategy === 'inapp-share') {
      try {
        // WebKit iOS: kirim hanya { files: [pngFile] } tanpa title/text agar opsi "Save Image" muncul.
        await navigator.share({ files: [pngFile] })
        markSavedFeedback()
        return
      } catch (err: unknown) {
        const errName = err instanceof Error ? err.name : ''
        if (errName === 'AbortError') {
          return
        }
        setShowLongPressHint(true)
        return
      }
    }

    if (strategy === 'inapp-longpress') {
      try {
        triggerBlobDownload(pngFile)
      } catch {
        // WebView tertentu memblokir download; tampilkan petunjuk tekan-tahan <img>
      }
      setShowLongPressHint(true)
      return
    }

    triggerBlobDownload(pngFile)
    markSavedFeedback()
  }

  return (
    <div
      style={{
        background: 'var(--vibe-surface-sub)',
        borderRadius: 'var(--radius-lg)',
        border: '1px solid var(--vibe-border)',
      }}
      className="p-6 text-center space-y-4"
    >
      {/* Merchant Identity (tampil saat fallback canvas sebelum PNG siap) */}
      {!cardImageUrl && (
        <div>
          <h3 className="text-base font-black text-[var(--vibe-text-main)] tracking-tight">
            {merchantName.toUpperCase()}
          </h3>
          <p
            style={{ fontFamily: 'var(--vibe-font-mono)' }}
            className="text-xs font-bold text-[var(--vibe-text-sub)] mt-0.5"
          >
            NMID: {nmid}
          </p>
        </div>
      )}

      {/* Canvas generator (tersembunyi setelah gambar PNG kartu siap) */}
      <div
        ref={qrWrapperRef}
        aria-hidden={Boolean(cardImageUrl)}
        className={
          cardImageUrl
            ? 'fixed -left-[9999px] top-0 pointer-events-none opacity-0'
            : 'p-4 inline-flex items-center justify-center mx-auto bg-[var(--vibe-surface)] rounded-[var(--radius-md)] border border-[var(--vibe-border)]'
        }
      >
        <QRCodeCanvas
          value={dynamicPayload}
          size={300}
          level="M"
          includeMargin={true}
        />
      </div>

      {/* Gambar <img> kartu QRIS lengkap: siap long-press Simpan Gambar di semua HP */}
      {cardImageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={cardImageUrl}
          alt={`Kode QRIS ${merchantName} Rp ${Math.round(amount).toLocaleString('id-ID')}`}
          className="w-full max-w-[256px] h-auto mx-auto block rounded-[var(--radius-md)] border border-[var(--vibe-border)] bg-white select-auto"
        />
      )}

      {/* Total Amount Display */}
      <div
        style={{
          background: 'var(--vibe-surface)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--vibe-border)',
        }}
        className="p-4 flex items-center justify-between gap-2 text-left"
      >
        <div>
          <p className="text-xs font-bold text-[var(--vibe-text-sub)]">
            Total Bayar
          </p>
          <p
            style={{ fontFamily: 'var(--vibe-font-mono)' }}
            className="text-xl font-black text-[var(--vibe-accent-1)]"
          >
            Rp {Math.round(amount).toLocaleString('id-ID')}
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopyNominal}
          style={{
            background: 'var(--vibe-surface-sub)',
            borderRadius: 'var(--radius-sm)',
          }}
          className="px-3 py-2 text-xs font-black text-[var(--vibe-text-main)] hover:opacity-80 transition-opacity inline-flex items-center gap-1.5"
        >
          {copiedAmount ? (
            <>
              <Check className="w-4 h-4 text-[var(--vibe-success)]" />
              <span>Tersalin</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4 text-[var(--vibe-text-sub)]" />
              <span>Salin</span>
            </>
          )}
        </button>
      </div>

      {/* Action Buttons: Download / Save QR & Timer */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleDownloadQrImage}
          style={{
            background: 'var(--vibe-surface)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--vibe-border)',
          }}
          className="w-full sm:w-auto flex-1 py-3 px-4 text-xs font-black text-[var(--vibe-text-main)] hover:bg-[var(--vibe-accent-1-lt)] transition-colors inline-flex items-center justify-center gap-2"
        >
          {downloaded ? (
            <>
              <Check className="w-4 h-4 text-[var(--vibe-success)]" />
              <span>Tersimpan</span>
            </>
          ) : isIosDevice ? (
            <>
              <Share className="w-4 h-4 text-[var(--vibe-accent-1)]" />
              <span>Simpan QR ke Foto</span>
            </>
          ) : (
            <>
              <Download className="w-4 h-4 text-[var(--vibe-accent-1)]" />
              <span>Unduh QR</span>
            </>
          )}
        </button>

        <div
          style={{
            background: 'var(--vibe-surface)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--vibe-border)',
          }}
          className="w-full sm:w-auto py-3 px-4 inline-flex items-center justify-center gap-2 text-xs font-bold text-[var(--vibe-text-sub)]"
        >
          <Clock className="w-4 h-4 text-[var(--vibe-accent-2)]" />
          <strong
            style={{ fontFamily: 'var(--vibe-font-mono)' }}
            className="text-[var(--vibe-text-main)]"
          >
            {formatTimer(secondsLeft)}
          </strong>
          {secondsLeft === 0 && !expiresAt && (
            <button
              type="button"
              onClick={() => setSecondsLeft(expiryMinutes * 60)}
              className="ml-1 text-[var(--vibe-accent-1)] hover:underline inline-flex items-center gap-1"
              title="Perbarui QR"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {showLongPressHint ? (
        <p className="text-[11px] font-bold text-[var(--vibe-accent-1)] leading-relaxed">
          Jika belum tersimpan otomatis di browser ini, tekan &amp; tahan gambar QRIS di atas lalu
          pilih Simpan Gambar, atau buka halaman ini di Safari/Chrome.
        </p>
      ) : isIosDevice ? (
        <p className="text-[11px] font-medium text-[var(--vibe-text-sub)] leading-relaxed">
          Ketuk <strong>Simpan QR ke Foto</strong> lalu pilih <strong>Save Image / Simpan Gambar</strong> agar
          masuk ke Galeri Foto.
        </p>
      ) : null}
    </div>
  )
}
