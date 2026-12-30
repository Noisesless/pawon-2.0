import { normalizePhoneTo62, buildOrderActionUrl } from '@/lib/actionToken'
import { formatWibDateTime } from '@/lib/formatDisplay'
import { formatWaItemNoteSuffix } from '@/lib/orderItemNote'

const LINE = '--------------------------------'

export interface WaItemSummary {
  name: string
  quantity: number
  price?: number
  note?: string
  vendorName?: string
  vendorAddress?: string
  vendorPhone?: string
  vendorLat?: number | null
  vendorLng?: number | null
}

function formatPickupLocationsBlock(items?: WaItemSummary[]): string {
  if (!items || items.length === 0) return ''
  const seen = new Map<
    string,
    { name: string; address?: string; phone?: string; lat?: number | null; lng?: number | null }
  >()
  for (const it of items) {
    const name = it.vendorName?.trim()
    if (!name) continue
    if (!seen.has(name)) {
      seen.set(name, {
        name,
        address: it.vendorAddress?.trim(),
        phone: it.vendorPhone?.trim(),
        lat: it.vendorLat,
        lng: it.vendorLng,
      })
    }
  }
  if (seen.size === 0) return ''
  const lines: string[] = ['Lokasi Pengambilan Barang (Penjual):']
  for (const v of seen.values()) {
    const addr = v.address || 'Alamat lengkap hubungi penjual'
    lines.push(`- *${v.name}* (${addr})`)
    const meta: string[] = []
    if (v.phone) meta.push(`WA: ${normalizePhoneTo62(v.phone)}`)
    if (typeof v.lat === 'number' && typeof v.lng === 'number') {
      meta.push(`Maps: https://maps.google.com/?q=${v.lat},${v.lng}`)
    }
    if (meta.length > 0) lines.push(`  ${meta.join(' | ')}`)
  }
  return `\n${lines.join('\n')}`
}

export function getStatusLabelId(status: string): string {
  const map: Record<string, string> = {
    pending: 'Menunggu Konfirmasi Pembayaran',
    processing: 'Sedang Disiapkan Penjual',
    accepted: 'Kurir Menjemput ke Penjual',
    shipped: 'Barang Sudah Diambil Kurir',
    delivering: 'Sedang Diantar ke Pembeli',
    delivered: 'Pesanan Sudah Diserahkan ke Pembeli',
    completed: 'Pesanan Selesai',
    cancelled: 'Pesanan Dibatalkan',
    problem: 'Ada Kendala Pengiriman',
  }
  return map[status] || status
}

export function formatOrderMessage(
  orderNumber: string,
  customerName: string,
  customerPhone: string,
  customerAddress: string,
  items: { name: string; quantity: number; price: number; note?: string }[],
  totalPrice: number,
  shippingFee: number,
  grandTotal: number,
  paymentMethod: 'cod' | 'qris' = 'cod',
  destination?: { lat: number; lng: number } | null
): string {
  const itemLines = items
    .map(
      (item, index) =>
        `${index + 1}. *${item.name}* (x${item.quantity}) - Rp${(item.price * item.quantity).toLocaleString('id-ID')}${formatWaItemNoteSuffix(item.note, '   ')}`
    )
    .join('\n')

  const paymentLabel =
    paymentMethod === 'qris' ? 'QRIS (Menunggu Verifikasi)' : 'COD (Bayar di Tempat)'

  const gpsLine =
    destination && Number.isFinite(destination.lat) && Number.isFinite(destination.lng)
      ? `\nTitik GPS   : https://maps.google.com/?q=${destination.lat},${destination.lng}`
      : '\nTitik GPS   : Belum pakai GPS (cek alamat teks; sesuaikan ongkir bila luar Pondokrejo)'

  return `*PAWON PONDOKREJO - PESANAN BARU*
${LINE}
No. Pesanan : ${orderNumber}
Pemesan     : ${customerName}
WhatsApp    : ${customerPhone}
Alamat      : ${customerAddress}${gpsLine}
Metode      : ${paymentLabel}
${LINE}
Daftar Belanja:
${itemLines}

Subtotal    : Rp${totalPrice.toLocaleString('id-ID')}
Ongkir      : Rp${shippingFee.toLocaleString('id-ID')}
*Total      : Rp${grandTotal.toLocaleString('id-ID')}*
${LINE}`
}

export function formatServiceOrderMessage(
  orderNumber: string,
  customerName: string,
  customerPhone: string,
  serviceAddress: string,
  serviceName: string,
  serviceDate: string,
  price: number
): string {
  const dateStr = formatWibDateTime(serviceDate, { dateStyle: 'full', timeStyle: 'short' })
  return `*PAWON PONDOKREJO - PEMESANAN JASA BARU*
${LINE}
No. Pesanan : ${orderNumber}
Pemesan     : ${customerName}
WhatsApp    : ${customerPhone}
Alamat      : ${serviceAddress}
Jadwal      : ${dateStr}
Layanan     : ${serviceName}
Estimasi    : Rp${price.toLocaleString('id-ID')}
${LINE}`
}

/**
 * Pesan WA Log ke Admin untuk COD (Otomatis, TANPA tombol/link aksi).
 */
export function buildAdminCodLogMessage(params: {
  baseMessage: string
  courierName?: string | null
  sellerNames: string[]
}): string {
  const sellerText =
    params.sellerNames.length > 0 ? params.sellerNames.join(', ') : 'UMKM Pondokrejo'
  const courierText = params.courierName
    ? `${params.courierName} (Giliran Otomatis - Menunggu Konfirmasi)`
    : 'Belum ada kurir kosong tersedia'
  const footerNote = params.courierName
    ? 'Pesanan COD ini sudah otomatis diteruskan ke penjual dan kurir. Admin hanya memantau log transaksi.'
    : 'Pesanan COD sudah diteruskan ke penjual, namun belum ada kurir kosong yang bisa menerima giliran otomatis. Mohon pantau atau tugaskan kurir via Dasbor Admin.'

  return `${params.baseMessage}
*LOG PROGRES OTOMATIS*
Penjual     : ${sellerText}
Kurir       : ${courierText}

${footerNote}`
}

export function buildAdminRefundAlertMessage(params: {
  baseUrl: string
  orderNumber: string
  customerName: string
  totalAmount: number
  reason: string
}): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, '')
  return `*PAWON PONDOKREJO - PERLU REFUND QRIS*
${LINE}
No. Pesanan : ${params.orderNumber}
Pemesan     : ${params.customerName}
Nominal     : Rp${Math.round(params.totalAmount).toLocaleString('id-ID')} (Sudah Lunas QRIS)
Alasan Batal: ${params.reason}
${LINE}
Mohon segera kembalikan dana QRIS pembeli, lalu tandai *Sudah Direfund* di tab Pesanan Admin:
${cleanBase}/admin`
}

/**
 * Pesan WA Verifikasi QRIS ke Admin (1 tautan konfirmasi dana masuk, tanpa pilih kurir manual).
 */
export function buildAdminQrisVerifyMessage(params: {
  baseUrl: string
  orderNumber: string
  baseMessage: string
  totalAmount: number
}): string {
  const confirmUrl = buildOrderActionUrl(params.baseUrl, {
    orderNumber: params.orderNumber,
    role: 'admin',
    status: 'paid',
    label: 'Konfirmasi Pembayaran QRIS Masuk',
  })

  return `${params.baseMessage}
*VERIFIKASI PEMBAYARAN QRIS*
Pembeli memilih pembayaran QRIS sebesar *Rp${params.totalAmount.toLocaleString('id-ID')}*.
Mohon periksa mutasi masuk terlebih dahulu. Jika dana sudah diterima, klik tautan berikut agar pesanan otomatis diteruskan ke penjual dan kurir bergiliran:

[1] Konfirmasi Pembayaran QRIS Masuk:
${confirmUrl}`
}

/**
 * Pesan WA Log progres umum ke Admin (Tanpa simbol/istilah teknis).
 */
export function buildAdminProgressLogMessage(params: {
  orderNumber: string
  customerName: string
  stageLabel: string
  detail: string
  itemsSummary?: string
}): string {
  const itemsBlock = params.itemsSummary ? `\nRincian Barang:\n${params.itemsSummary}` : ''
  return `*PAWON PONDOKREJO - LOG TRANSAKSI*
${LINE}
No. Pesanan : ${params.orderNumber}
Pemesan     : ${params.customerName}
Status      : ${params.stageLabel}
Keterangan  : ${params.detail}${itemsBlock}
${LINE}`
}

function formatCourierBillingText(
  paymentMethod?: 'cod' | 'qris',
  totalAmount?: number
): string {
  if (!paymentMethod) return ''
  if (paymentMethod === 'qris') {
    return 'Lunas via QRIS (Rp 0 - Jangan tagih tunai ke pembeli)'
  }
  const amountText =
    typeof totalAmount === 'number'
      ? `Rp${Math.round(totalAmount).toLocaleString('id-ID')}`
      : 'sesuai nota'
  return `${amountText} (Tagih tunai COD ke pembeli)`
}

/**
 * Pesan WA untuk Penjual (berisi item khusus lapaknya saja + tombol aksi).
 */
export function buildSellerOrderMessage(params: {
  baseUrl: string
  orderNumber: string
  customerName: string
  courierName?: string | null
  courierConfirmed?: boolean
  sellerSubtotal?: number
  vendorId?: string
  vendorCount?: number
  items: WaItemSummary[]
}): string {
  const courierText = params.courierName
    ? params.courierConfirmed
      ? `${params.courierName} (Kurir Bertugas)`
      : `${params.courierName} (Giliran Otomatis - Menunggu Konfirmasi)`
    : 'Menunggu penugasan kurir'
  const computedSubtotal =
    typeof params.sellerSubtotal === 'number'
      ? params.sellerSubtotal
      : params.items.reduce(
          (sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 0),
          0
        )
  const itemLines = params.items
    .map((i) => {
      const subtotal = (Number(i.price) || 0) * (Number(i.quantity) || 0)
      const base =
        subtotal > 0
          ? `- ${i.name} (x${i.quantity}) - Rp${Math.round(subtotal).toLocaleString('id-ID')}`
          : `- ${i.name} (x${i.quantity})`
      return `${base}${formatWaItemNoteSuffix(i.note)}`
    })
    .join('\n')
  const paymentSummaryLine =
    computedSubtotal > 0
      ? `\nTotal Barang: Rp${Math.round(computedSubtotal).toLocaleString('id-ID')} (Dibayar tunai kurir saat ambil)`
      : '\nPembayaran  : Dibayar tunai kurir saat ambil barang'

  const isMultiVendor = Number(params.vendorCount || 1) > 1
  const multiVendorNote = isMultiVendor
    ? `\nCatatan     : Pesanan gabungan dari ${params.vendorCount} toko. Tombol di bawah hanya berlaku untuk barang toko Anda.`
    : ''

  const shippedUrl = buildOrderActionUrl(params.baseUrl, {
    orderNumber: params.orderNumber,
    role: 'seller',
    status: 'shipped',
    label: isMultiVendor ? 'Barang Toko Saya Siap Diambil' : 'Pesanan Siap Diambil Kurir',
    vendorId: params.vendorId,
  })
  const cancelUrl = buildOrderActionUrl(params.baseUrl, {
    orderNumber: params.orderNumber,
    role: 'seller',
    status: 'cancelled',
    label: isMultiVendor ? 'Batalkan Barang Toko Saya' : 'Stok Kosong / Batalkan Pesanan',
    vendorId: params.vendorId,
  })

  return `*PAWON PONDOKREJO - PESANAN MASUK PENJUAL*
${LINE}
No. Pesanan : ${params.orderNumber}
Pemesan     : ${params.customerName}
Kurir       : ${courierText}${paymentSummaryLine}${multiVendorNote}
${LINE}
Barang yang perlu disiapkan:
${itemLines}

Pilihan tindakan penjual:
[1] ${isMultiVendor ? 'Barang Toko Saya Siap Diambil' : 'Pesanan Siap / Diserahkan ke Kurir'}:
${shippedUrl}

[2] ${isMultiVendor ? 'Stok Kosong / Batalkan Barang Toko Saya' : 'Stok Kosong / Batalkan Pesanan'}:
${cancelUrl}`
}

/**
 * Pesan WA Penawaran Awal untuk Kurir Giliran (Terima Order atau Tolak Order).
 */
export function buildCourierOfferMessage(params: {
  baseUrl: string
  orderNumber: string
  courierId: string
  courierName: string
  customerName: string
  deliveryAddress: string
  paymentMethod: 'cod' | 'qris'
  totalAmount: number
  sellerSubtotal?: number
  items: WaItemSummary[]
  notice?: string
  destination?: { lat: number; lng: number } | null
}): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, '')
  const billingText = formatCourierBillingText(params.paymentMethod, params.totalAmount)
  const sellerSubtotalValue =
    typeof params.sellerSubtotal === 'number'
      ? params.sellerSubtotal
      : params.items.reduce(
          (sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 0),
          0
        )
  const sellerPayLine =
    sellerSubtotalValue > 0
      ? `\nBayar Penjual: Rp${Math.round(sellerSubtotalValue).toLocaleString('id-ID')} (Tunai saat ambil)`
      : ''

  const itemLines = params.items
    .map(
      (i) =>
        `- ${i.name} (x${i.quantity}) dari ${i.vendorName || 'Penjual'}${formatWaItemNoteSuffix(i.note)}`
    )
    .join('\n')
  const pickupBlock = formatPickupLocationsBlock(params.items)

  const acceptUrl = buildOrderActionUrl(params.baseUrl, {
    orderNumber: params.orderNumber,
    role: 'courier',
    status: 'accepted',
    label: 'Terima Tugas Pengantaran',
    courierId: params.courierId,
  })
  const rejectUrl = buildOrderActionUrl(params.baseUrl, {
    orderNumber: params.orderNumber,
    role: 'courier',
    status: 'reject',
    label: 'Tolak Tugas Pengantaran',
    courierId: params.courierId,
  })

  const extraNotice = params.notice ? `\nCatatan: ${params.notice}\n` : ''
  const gpsLine =
    params.destination &&
    Number.isFinite(params.destination.lat) &&
    Number.isFinite(params.destination.lng)
      ? `\nTitik GPS    : https://maps.google.com/?q=${params.destination.lat},${params.destination.lng}`
      : '\nTitik GPS    : Belum pakai GPS (cek alamat teks; sesuaikan ongkir bila luar Pondokrejo)'

  return `*PAWON PONDOKREJO - TUGAS PENGANTARAN BARU*
${LINE}
Halo ${params.courierName}, ada giliran pengantaran pesanan baru untuk Anda.${extraNotice}
No. Pesanan : ${params.orderNumber}
Penerima    : ${params.customerName}
Alamat      : ${params.deliveryAddress}${gpsLine}
Tagihan     : ${billingText}${sellerPayLine}
${LINE}
Barang yang diambil:
${itemLines}${pickupBlock ? `\n${pickupBlock}` : ''}

Mohon segera pilih tindakan berikut:
[1] Terima Order (Menuju Penjual):
${acceptUrl}

[2] Tolak Order (Alihkan ke Kurir Lain):
${rejectUrl}

Portal Kurir: ${cleanBase}/kurir`
}

/**
 * Pesan WA Tindak Lanjut Bertahap untuk Kurir setelah Terima Order / Ambil / Antar.
 */
export function buildCourierNextStepMessage(params: {
  baseUrl: string
  orderNumber: string
  courierId: string
  courierName: string
  stage: 'accepted' | 'shipped' | 'delivering'
  customerName: string
  deliveryAddress: string
  paymentMethod?: 'cod' | 'qris'
  totalAmount?: number
  sellerSubtotal?: number
  items?: WaItemSummary[]
  destination?: { lat: number; lng: number } | null
}): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, '')
  const billingText = formatCourierBillingText(params.paymentMethod, params.totalAmount)
  const billingLine = billingText ? `\nTagihan      : ${billingText}` : ''
  const sellerSubtotalValue =
    typeof params.sellerSubtotal === 'number'
      ? params.sellerSubtotal
      : (params.items || []).reduce(
          (sum, i) => sum + (Number(i.price) || 0) * (Number(i.quantity) || 0),
          0
        )
  const sellerPayLine =
    sellerSubtotalValue > 0
      ? `\nBayar Penjual: Rp${Math.round(sellerSubtotalValue).toLocaleString('id-ID')} (Tunai saat ambil)`
      : ''

  if (params.stage === 'accepted' || params.stage === 'shipped') {
    const deliverUrl = buildOrderActionUrl(params.baseUrl, {
      orderNumber: params.orderNumber,
      role: 'courier',
      status: 'delivering',
      label: 'Barang Diambil dan Mulai Jalan Antar ke Pembeli',
      courierId: params.courierId,
    })
    const pickupBlock = formatPickupLocationsBlock(params.items)
    const gpsLine =
      params.destination &&
      Number.isFinite(params.destination.lat) &&
      Number.isFinite(params.destination.lng)
        ? `\nTitik GPS    : https://maps.google.com/?q=${params.destination.lat},${params.destination.lng}`
        : '\nTitik GPS    : Belum pakai GPS (cek alamat teks; sesuaikan ongkir bila luar Pondokrejo)'

    return `*PAWON PONDOKREJO - LANGKAH PENGANTARAN*
${LINE}
Tugas pesanan ${params.orderNumber} tercatat atas nama ${params.courierName}.${billingLine}${sellerPayLine}${pickupBlock ? `\n${pickupBlock}\n` : '\n'}
Tujuan antar : ${params.customerName} (${params.deliveryAddress})${gpsLine}

Saat barang sudah diambil dari penjual dan mulai berangkat mengantar, klik tautan berikut:
[1] Barang Diambil & Mulai Jalan Antar ke Pembeli:
${deliverUrl}

Portal Kurir: ${cleanBase}/kurir`
  }

  // stage === 'delivering'
  const deliveredUrl = buildOrderActionUrl(params.baseUrl, {
    orderNumber: params.orderNumber,
    role: 'courier',
    status: 'delivered',
    label: 'Pesanan Sudah Diserahkan ke Pembeli',
    courierId: params.courierId,
  })
  const problemUrl = buildOrderActionUrl(params.baseUrl, {
    orderNumber: params.orderNumber,
    role: 'courier',
    status: 'problem',
    label: 'Laporkan Kendala Pengiriman',
    courierId: params.courierId,
  })
  const gpsLine =
    params.destination &&
    Number.isFinite(params.destination.lat) &&
    Number.isFinite(params.destination.lng)
      ? `\nTitik GPS    : https://maps.google.com/?q=${params.destination.lat},${params.destination.lng}`
      : '\nTitik GPS    : Belum pakai GPS (cek alamat teks; sesuaikan ongkir bila luar Pondokrejo)'

  return `*PAWON PONDOKREJO - KONFIRMASI PENGANTARAN*
${LINE}
Anda sedang dalam perjalanan mengantar pesanan ${params.orderNumber} ke ${params.customerName}.${billingLine}${gpsLine}

Saat pesanan sudah diterima pembeli, klik tautan berikut:
[1] Pesanan Sudah Diserahkan ke Pembeli:
${deliveredUrl}

[2] Laporkan Kendala di Lapangan:
${problemUrl}`
}

/**
 * Pesan WA Pembaruan Status ke Pembeli (termasuk tombol konfirmasi terima saat delivered).
 */
export function buildBuyerStatusMessage(params: {
  baseUrl: string
  orderNumber: string
  customerName: string
  headline: string
  body: string
  items?: WaItemSummary[]
  includeCompletionLinks?: boolean
}): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, '')
  const trackUrl = `${cleanBase}/track/${params.orderNumber}`
  const itemsBlock =
    params.items && params.items.length > 0
      ? `\nDaftar Barang:\n${params.items.map((i) => `- ${i.name} (x${i.quantity})${formatWaItemNoteSuffix(i.note)}`).join('\n')}\n`
      : ''

  let actionBlock = ''
  if (params.includeCompletionLinks) {
    const completeUrl = buildOrderActionUrl(params.baseUrl, {
      orderNumber: params.orderNumber,
      role: 'buyer',
      status: 'completed',
      label: 'Konfirmasi Pesanan Sudah Diterima',
    })
    const problemUrl = buildOrderActionUrl(params.baseUrl, {
      orderNumber: params.orderNumber,
      role: 'buyer',
      status: 'problem',
      label: 'Laporkan Kendala Pesanan',
    })
    actionBlock = `

Mohon konfirmasi penerimaan pesanan Anda:
[1] Pesanan Sudah Diterima dengan Baik:
${completeUrl}

[2] Laporkan Masalah Pesanan:
${problemUrl}`
  }

  return `*PAWON PONDOKREJO - ${params.headline}*
${LINE}
Halo ${params.customerName},

${params.body}
No. Pesanan : ${params.orderNumber}
${itemsBlock}${actionBlock}

Lacak pesanan Anda di:
${trackUrl}`
}

export function buildSettlementNotificationMessage(params: {
  kind:
    | 'daily_cutoff'
    | 'admin_daily_summary'
    | 'warning_24h'
    | 'blocked_48h'
    | 'admin_blocked_48h'
  courierName: string
  periodKey: string
  orderCount: number
  codOrderTotal: number
  qrisOrderTotal: number
  sellerCashPaid: number
  courierCommissionTotal: number
  netContinueNextDay: number
  netFullClose: number
  maxDelayHours: number
}): string {
  const fmt = (n: number) => `Rp${Math.abs(Math.round(n)).toLocaleString('id-ID')}`
  const actionLine =
    params.netContinueNextDay >= 0
      ? `Setor ke Admin (Lanjut Kas Besok) : ${fmt(params.netContinueNextDay)}`
      : `Refill dari Admin (Lanjut Kas)     : ${fmt(params.netContinueNextDay)}`
  const fullCloseLine =
    params.netFullClose >= 0
      ? `Setor Penuh (Tutup Kas)            : ${fmt(params.netFullClose)}`
      : `Ganti Talangan + Upah dari Admin   : ${fmt(params.netFullClose)}`

  if (params.kind === 'daily_cutoff') {
    return `*PAWON PONDOKREJO - REKAP KAS HARIAN (16.00 WIB)*
${LINE}
Kurir       : ${params.courierName}
Periode     : ${params.periodKey}
Order Selesai: ${params.orderCount} pesanan
${LINE}
Bayar ke Penjual : ${fmt(params.sellerCashPaid)}
Tagihan COD      : ${fmt(params.codOrderTotal)}
Pesanan QRIS     : ${fmt(params.qrisOrderTotal)}
Hak Upah Kurir   : ${fmt(params.courierCommissionTotal)}
${LINE}
${actionLine}
${fullCloseLine}

Mohon lakukan penyelesaian kas dengan Admin Kalurahan sebelum batas ${params.maxDelayHours} jam agar giliran pengantaran tetap aktif.`
  }

  if (params.kind === 'warning_24h') {
    return `*PAWON PONDOKREJO - PENGINGAT SETORAN KAS*
${LINE}
Halo ${params.courierName}, laporan kas harian periode ${params.periodKey} belum diselesaikan dengan Admin Kalurahan (> 24 jam).

${actionLine}

Mohon segera selesaikan sebelum batas maksimal ${params.maxDelayHours} jam agar akun tidak dibekukan sementara dari antrean.`
  }

  if (params.kind === 'blocked_48h') {
    return `*PAWON PONDOKREJO - GILIRAN KURIR DIBEKUKAN SEMENTARA*
${LINE}
Halo ${params.courierName}, laporan kas harian periode ${params.periodKey} telah melewati batas ${params.maxDelayHours} jam.

Penugasan order baru untuk Anda dihentikan sementara. Silakan selesaikan rekap kas dengan Admin Kalurahan untuk mengaktifkan kembali giliran Anda.`
  }

  if (params.kind === 'admin_blocked_48h') {
    return `*PAWON PONDOKREJO - KURIR MELEWATI BATAS ${params.maxDelayHours} JAM*
${LINE}
Kurir   : ${params.courierName}
Periode : ${params.periodKey}
${actionLine}

Kurir ini otomatis dibekukan dari antrean pengantaran sampai Admin mengonfirmasi setoran/refill di menu Keuangan Kurir.`
  }

  return `*PAWON PONDOKREJO - REKAP KAS KURIR PERIODE ${params.periodKey}*
${LINE}
Kurir        : ${params.courierName}
Order Selesai: ${params.orderCount}
Hak Upah     : ${fmt(params.courierCommissionTotal)}
${actionLine}`
}

/**
 * Mengirim pesan WhatsApp menggunakan API Fonnte.
 */
const WA_MIN_SPACING_MS = 600
const WA_DEDUP_WINDOW_MS = 60_000
const WA_FETCH_TIMEOUT_MS = 12_000
let waSendQueueTail: Promise<void> = Promise.resolve()
let waLastDispatchAt = 0
const waRecentMessageCache = new Map<string, number>()

/**
 * Memilih nomor penerima alert kritis admin.
 * Mengutamakan `adminPhone2` agar tidak mengirim ke nomor device Fonnte sendiri (self-chat WA tidak bunyi),
 * lalu jatuh ke `adminPhone` bila `adminPhone2` belum diisi.
 */
export function resolveAdminAlertPhone(
  settings?: { adminPhone?: string | null; adminPhone2?: string | null } | null
): string {
  return (
    settings?.adminPhone2?.trim() ||
    settings?.adminPhone?.trim() ||
    '+62895325586281'
  )
}

export function __resetWhatsAppStateForTesting() {
  waLastDispatchAt = 0
  waRecentMessageCache.clear()
  waSendQueueTail = Promise.resolve()
}

function pruneExpiredWaCache(now: number) {
  for (const [key, sentAt] of waRecentMessageCache.entries()) {
    if (now - sentAt >= WA_DEDUP_WINDOW_MS) {
      waRecentMessageCache.delete(key)
    }
  }
}

async function computeWaDedupKey(target: string, message: string): Promise<string> {
  try {
    const { createHash } = await import('node:crypto')
    return createHash('sha256').update(`${target}|${message}`).digest('hex')
  } catch {
    return `${target}|${message}`
  }
}

function enqueueWaTask<T>(task: () => Promise<T>): Promise<T> {
  const scheduled = waSendQueueTail.then(async () => {
    if (waLastDispatchAt > 0) {
      const waitMs = Math.max(0, WA_MIN_SPACING_MS - (Date.now() - waLastDispatchAt))
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs))
      }
    }
    return task()
  })
  waSendQueueTail = scheduled.then(
    () => undefined,
    () => undefined
  )
  return scheduled
}

/**
 * Token gateway WA dibaca dari DB (dikelola via menu Admin) dengan fallback env.
 * Lazy import agar modul ini tidak memaksa koneksi DB saat unit test.
 */
async function resolveFonnteToken(): Promise<string | null> {
  try {
    const repo = await import('@/db/orderRepository')
    const settings = await repo.getFonnteSettings()
    if (settings.token) return settings.token
  } catch {
    // DB tidak tersedia (mis. di luar konteks request) — lanjut ke fallback env
  }
  return process.env.FONNTE_TOKEN || process.env.FONNTE_API_TOKEN || null
}

export async function sendWhatsAppNotification(target: string, message: string) {
  const token = await resolveFonnteToken()

  if (!token) {
    console.warn('FONNTE_TOKEN / FONNTE_API_TOKEN tidak ditemukan di environment variables.')
    return { success: false, error: 'API Token tidak dikonfigurasi.' }
  }

  const cleanTarget = normalizePhoneTo62(target)
  if (!cleanTarget) {
    return { success: false, error: 'Nomor tujuan tidak valid.' }
  }

  const dedupKey = await computeWaDedupKey(cleanTarget, message)
  pruneExpiredWaCache(Date.now())
  if (waRecentMessageCache.has(dedupKey)) {
    console.log(`Fonnte WA deduplicated within 60s window (${cleanTarget})`)
    return { success: true, deduplicated: true }
  }

  try {
    return await enqueueWaTask(async () => {
      const now = Date.now()
      pruneExpiredWaCache(now)
      if (waRecentMessageCache.has(dedupKey)) {
        return { success: true, deduplicated: true }
      }

      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), WA_FETCH_TIMEOUT_MS)
      let response: Response
      let data: any
      try {
        response = await fetch('https://api.fonnte.com/send', {
          method: 'POST',
          headers: {
            Authorization: token,
          },
          body: new URLSearchParams({
            target: cleanTarget,
            message: message,
            countryCode: '62',
            delay: '2-5',
            typing: 'true',
            duration: '2',
          }),
          signal: controller.signal,
        })
        data = await response.json()
      } finally {
        clearTimeout(timeoutId)
        waLastDispatchAt = Date.now()
      }
      console.log(`Fonnte API Response (${cleanTarget}):`, data)

      if (response.ok && data?.status) {
        waRecentMessageCache.set(dedupKey, Date.now())
      }

      return { success: Boolean(data?.status), data }
    })
  } catch (error: any) {
    console.error(`Fonnte API Error Detail (${cleanTarget}):`, error)
    const isTimeout = error?.name === 'AbortError'
    return {
      success: false,
      error: isTimeout
        ? 'Timeout menghubungi server Fonnte.'
        : 'Gagal menghubungi server Fonnte.',
    }
  }
}

/**
 * Kirim log informasi ke admin HANYA jika toggle `is_admin_wa_log_enabled` aktif.
 * Dipakai untuk log progres non-kritis (checkout/accepted/shipped/dll) yang sudah
 * tersedia di panel admin — menghemat kuota Fonnte secara default (toggle OFF).
 * Pesan kritis (verifikasi QRIS, refund, penugasan kurir) TIDAK melewati helper ini.
 */
export async function sendAdminLogNotification(
  target: string,
  message: string,
  isEnabled: boolean
) {
  if (!isEnabled) {
    return { success: true, skipped: true as const }
  }
  return sendWhatsAppNotification(target, message)
}
