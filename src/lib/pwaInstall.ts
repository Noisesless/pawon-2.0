/**
 * Deteksi cara pemasangan aplikasi (PWA) per platform.
 *
 * iOS/iPadOS tidak punya API instal programatik: `beforeinstallprompt`
 * tidak pernah ditembakkan, sehingga tombol "Instal" apa pun mati di sana.
 * Satu-satunya jalur adalah manual lewat menu Bagikan → Tambah ke Layar
 * Utama, jadi panduan harus ditampilkan apa adanya tanpa bergantung event browser.
 */

export type PwaInstallMode = 'prompt' | 'ios-safari' | 'ios-inapp' | 'manual-fallback'

export interface PwaPlatformInfo {
  mode: PwaInstallMode
  /** True bila berjalan di browser bawaan iOS (Safari). */
  isIos: boolean
  /** True bila berjalan di WebView in-app (WhatsApp, IG, Chrome iOS, dll.). */
  isIosInApp: boolean
}

const IOS_DEVICE_RE = /iPhone|iPad|iPod/i
const IOS_NON_SAFARI_RE = /CriOS|FxiOS|EdgiOS|WhatsApp|FBAN|FBAV|Instagram|Line/i
const CHROMIUM_RE = /Chrome|Chromium/i
const FIREFOX_RE = /Firefox|FxiOS/i

/**
 * `inputs` sengaja diinjeksi agar bisa diuji tanpa meniru global browser.
 * `maxTouchPoints` > 1 dipakai untuk iPadOS modern yang melapor sebagai
 * `MacIntel` dan tidak memuat kata "iPad" di user agent.
 */
export function detectPwaInstallPlatform(inputs: {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
}): PwaPlatformInfo {
  const ua = inputs.userAgent || ''
  const isIos = IOS_DEVICE_RE.test(ua)
  const isIpadOs = inputs.platform === 'MacIntel' && (inputs.maxTouchPoints || 0) > 1

  if (isIos || isIpadOs) {
    const isIosInApp = IOS_NON_SAFARI_RE.test(ua)
    return {
      mode: isIosInApp ? 'ios-inapp' : 'ios-safari',
      isIos: true,
      isIosInApp,
    }
  }

  // Safari desktop & Firefox tidak menembakkan `beforeinstallprompt`, jadi
  // tombol instal tidak akan pernah muncul — tampilkan panduan manual saja.
  const isChromium = CHROMIUM_RE.test(ua)
  const isNonChromium = !isChromium && (FIREFOX_RE.test(ua) || /Safari/i.test(ua))
  return {
    mode: isNonChromium ? 'manual-fallback' : 'prompt',
    isIos: false,
    isIosInApp: false,
  }
}

const PWA_TOAST_HIDDEN_PREFIXES = [
  '/admin',
  '/lapak',
  '/kurir',
  '/cart',
  '/checkout',
  '/track',
  '/order/',
  '/product/',
  '/service/',
  '/inkubator/',
  '/register-vendor',
  '/register-courier',
]

/**
 * Menyembunyikan toast ajakan instal PWA pada rute transaksi, detail item
 * (yang memiliki CTA bawah fixed), dan portal operasional agar tidak pernah
 * menutupi tombol Checkout, Tambah ke Keranjang, atau form input.
 */
export function shouldHidePwaToast(pathname?: string | null): boolean {
  if (!pathname) return false
  const clean = pathname.replace(/^\/mobile(?=\/|$)/, '') || '/'
  return PWA_TOAST_HIDDEN_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(prefix)
  )
}