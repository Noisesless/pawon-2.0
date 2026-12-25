import crypto from 'crypto'

/**
 * Normalisasi nomor telepon ke format internasional 628...
 */
export function normalizePhoneTo62(phone: string): string {
  const clean = (phone || '').replace(/\D/g, '')
  if (!clean) return ''
  if (clean.startsWith('0')) return '62' + clean.slice(1)
  if (clean.startsWith('8')) return '62' + clean
  return clean
}

/**
 * Menghasilkan varian format nomor HP (08..., 628..., +628...) agar login portal tahan perbedaan format penyimpanan.
 */
export function getPhoneLookupVariants(phone: string): string[] {
  const raw = (phone || '').trim()
  const as62 = normalizePhoneTo62(raw)
  if (!as62) return raw ? [raw] : []
  const as08 = as62.startsWith('62') ? '0' + as62.slice(2) : as62
  const asPlus62 = '+' + as62
  return Array.from(new Set([raw, as62, as08, asPlus62].filter(Boolean)))
}

/** Fallback khusus development; di produksi secret wajib disetel eksplisit. */
const DEV_FALLBACK_SIGNING_SECRET = 'pawon-action-guard'

function getSigningSecret(): string {
  const secret = process.env.CRON_SECRET
  if (secret) return secret

  // Jangan pernah diam-diam memakai tebak-tebakan di produksi: tautan aksi WA
  // dan sesi portal HMAC bisa dipalsukan siapa saja yang tahu konstantanya.
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'CRON_SECRET belum disetel — token aksi order & sesi portal tidak aman.'
    )
  }

  console.warn(
    '[PAWON] CRON_SECRET tidak disetel; memakai fallback khusus development.'
  )
  return DEV_FALLBACK_SIGNING_SECRET
}

/**
 * Membuat token HMAC ringkas untuk mengamankan tautan aksi pada pesan WhatsApp.
 */
export function createOrderActionToken(
  orderNumber: string,
  role: string,
  status: string,
  courierId?: string,
  vendorId?: string
): string {
  const base = `${orderNumber}|${role}|${status}|${courierId || ''}`
  const payload = vendorId ? `${base}|${vendorId}` : base
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 16)
}

/**
 * Memverifikasi keaslian token tautan aksi WhatsApp (constant-time comparison).
 */
export function verifyOrderActionToken(
  token: string | undefined | null,
  orderNumber: string,
  role: string,
  status: string,
  courierId?: string,
  vendorId?: string
): boolean {
  if (!token) return false
  const expected = createOrderActionToken(orderNumber, role, status, courierId, vendorId)
  if (token.length !== expected.length) return false
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))
  } catch {
    return false
  }
}

/**
 * Membangun URL tautan aksi WhatsApp lengkap beserta token verifikasi.
 */
export function buildOrderActionUrl(
  baseUrl: string,
  params: {
    orderNumber: string
    role: string
    status: string
    label: string
    courierId?: string
    vendorId?: string
  }
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const search = new URLSearchParams({
    role: params.role,
    status: params.status,
    label: params.label,
  })
  if (params.courierId) {
    search.set('courierId', params.courierId)
  }
  if (params.vendorId) {
    search.set('vendorId', params.vendorId)
  }
  const token = createOrderActionToken(
    params.orderNumber,
    params.role,
    params.status,
    params.courierId,
    params.vendorId
  )
  search.set('k', token)
  return `${cleanBase}/order/${params.orderNumber}/action?${search.toString()}`
}

export type PortalSessionRole = 'vendor' | 'courier' | 'admin' | 'buyer'

function signPortalPayload(role: PortalSessionRole, subjectId: string, expMs: number): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(`portal|${role}|${subjectId}|${expMs}`)
    .digest('hex')
    .slice(0, 24)
}

/**
 * Membuat token sesi portal bertanda tangan HMAC dengan masa berlaku default 14 hari.
 */
export function createPortalSessionToken(
  role: PortalSessionRole,
  subjectId: string,
  ttlDays = 14
): string {
  const expMs = Date.now() + ttlDays * 24 * 60 * 60 * 1000
  const sig = signPortalPayload(role, subjectId, expMs)
  return `${expMs}.${sig}`
}

/**
 * Memverifikasi token sesi portal yang tersimpan di client.
 */
export function verifyPortalSessionToken(
  token: string | undefined | null,
  role: PortalSessionRole,
  subjectId: string
): boolean {
  if (!token || !subjectId) return false
  const parts = token.split('.')
  if (parts.length !== 2) return false
  const expMs = Number(parts[0])
  if (!Number.isFinite(expMs) || Date.now() > expMs) return false
  const expected = signPortalPayload(role, subjectId, expMs)
  if (parts[1].length !== expected.length) return false
  try {
    return crypto.timingSafeEqual(Buffer.from(parts[1]), Buffer.from(expected))
  } catch {
    return false
  }
}
