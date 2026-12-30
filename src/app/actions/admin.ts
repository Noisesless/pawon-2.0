'use server'

import { updateOrderStatus } from './order'
import { DEFAULT_PAWON_STATIC_QRIS, parseQRIS, validateCRC16 } from '@/lib/qrisEngine'
import { runOrderSopEvaluation } from '@/lib/orderSopEngine'
import {
  resolveFinanceConfig,
  computeCourierLedgerSummary,
  assignOrderSettlementPeriodKey,
  wibDateHourToIso,
  isOrderEligibleForCashLedger,
} from '@/lib/courierFinanceEngine'
import { syncDailyCourierSettlements } from '@/lib/courierSettlementSync'
import {
  sendWhatsAppNotification,
  sendAdminLogNotification,
  resolveAdminAlertPhone,
  buildBuyerStatusMessage,
  buildCourierOfferMessage,
  buildCourierNextStepMessage,
  buildAdminProgressLogMessage,
  WaItemSummary,
} from '@/lib/whatsapp'
import { notifyVendorsGrouped } from '@/lib/orderNotifications'
import { computeOrderEtaInfo } from '@/lib/orderEta'
import { resolveRefundDue } from '@/lib/partialCancel'
import { resolveLocationPoint, resolveDusunName } from '@/lib/shippingCalculator'
import { sanitizeSlug } from '@/lib/slug'
import {
  createOrderActionToken,
  createPortalSessionToken,
  verifyPortalSessionToken,
  normalizePhoneTo62,
} from '@/lib/actionToken'
import { cookies } from 'next/headers'
import { recalculateTargetRating } from './reviews'

const ADMIN_SESSION_COOKIE = 'pawon_admin_session'

/** SECURITY FIX [AUD-001]: guard sesi untuk seluruh server action admin (SP-034/SP-024). */
async function requireAdminSession() {
  const cookieStore = await cookies()
  const token = cookieStore.get(ADMIN_SESSION_COOKIE)?.value
  if (!verifyPortalSessionToken(token, 'admin', 'admin-root')) {
    throw new Error('Sesi admin tidak valid. Silakan login ulang.')
  }
}

async function issueAdminSession(): Promise<{ success: true; sessionToken: string }> {
  const sessionToken = createPortalSessionToken('admin', 'admin-root')
  const cookieStore = await cookies()
  cookieStore.set(ADMIN_SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 14 * 24 * 60 * 60,
  })
  return { success: true, sessionToken }
}

function canonicalId(id: string): string {
  return id.replace(/^drafts\./, '')
}

function cleanStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : val == null ? '' : String(val).trim()
}

function toSlug(input: string, withSuffix = false): string {
  return sanitizeSlug(cleanStr(input), withSuffix)
}

/**
 * Verifikasi PIN Login Dasbor Admin (/admin) terhadap MySQL app_settings
 */
export async function verifyAdminPin(
  pinInput: string
): Promise<{ success: true; sessionToken: string } | { success: false; error: string }> {
  try {
    const { getAppSettings } = await import('@/db/queries')
    const settings = await getAppSettings()
    const activePin = settings.adminPin?.trim() || '12341'
    if (pinInput.trim() === activePin) {
      const session = await issueAdminSession()
      const { logActivity } = await import('@/lib/activityLogger')
      await logActivity({
        actorRole: 'admin',
        actorId: 'admin-root',
        actorName: 'Admin Kalurahan',
        action: 'admin.login',
        entityType: 'app_settings',
        summary: 'Login Panel Admin berhasil',
        status: 'success',
      })
      return session
    }
    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'admin',
      action: 'admin.login_failed',
      entityType: 'app_settings',
      summary: 'Percobaan login Panel Admin gagal (PIN salah)',
      status: 'failed',
    })
    return { success: false, error: 'PIN Admin tidak sesuai.' }
  } catch {
    if (pinInput.trim() === '12341') {
      return await issueAdminSession()
    }
    return { success: false, error: 'Gagal memverifikasi PIN.' }
  }
}

export async function verifyAdminSession(sessionToken: string) {
  return { valid: verifyPortalSessionToken(sessionToken, 'admin', 'admin-root') }
}

/**
 * Gateway WhatsApp (Fonnte): token dikelola dari menu Admin.
 * Token dikembalikan dalam bentuk tersamar (hanya 4 karakter terakhir).
 */
export async function fetchFonnteSettingsAction() {
  await requireAdminSession()
  try {
    const repo = await import('@/db/orderRepository')
    const settings = await repo.getFonnteSettings()
    return {
      success: true,
      data: {
        hasToken: Boolean(settings.token),
        tokenMasked: settings.token
          ? `${'*'.repeat(Math.max(0, settings.token.length - 4))}${settings.token.slice(-4)}`
          : '',
      },
    }
  } catch (error: any) {
    return { success: false, error: error?.message || 'Gagal memuat pengaturan gateway WhatsApp.' }
  }
}

export async function saveFonnteSettingsAction(params: { token?: string }) {
  await requireAdminSession()
  try {
    const repo = await import('@/db/orderRepository')
    await repo.updateFonnteSettings({
      // undefined = tidak diubah; string kosong = hapus/null
      token: params.token !== undefined ? params.token.trim() : undefined,
    })
    return { success: true }
  } catch (error: any) {
    return { success: false, error: error?.message || 'Gagal menyimpan pengaturan gateway WhatsApp.' }
  }
}

/**
 * Pesanan yang dibutuhkan Tab Keuangan. Dipisah dari data dashboard supaya
 * riwayat pesanan yang panjang tidak ikut dikirim setiap kali halaman dimuat.
 */
export async function fetchFinanceOrdersAction(report?: {
  type: 'daily' | 'monthly' | 'yearly'
  code: string
}) {
  await requireAdminSession()
  try {
    const repo = await import('@/db/adminRepository')
    const data = await repo.fetchAdminFinanceOrders(report)
    return { success: true, data }
  } catch (error: any) {
    console.error('fetchFinanceOrdersAction failed:', error)
    return {
      success: false,
      error: error?.message || 'Gagal memuat data keuangan.',
    }
  }
}

/**
 * Memuat seluruh data 6 Tab Pusat Kendali Admin sekaligus (Zero-Cache, Published SSOT)
 */
export async function fetchAdminDashboardData() {
  await requireAdminSession()
  try {
    const repo = await import('@/db/adminRepository')
    const { getAppSettings } = await import('@/db/queries')

    const [
      needsActionCount,
      vendors,
      couriers,
      customers,
      products,
      services,
      categories,
      banners,
      articles,
      incubator,
      courierSettlements,
      rawAppSettings,
    ] = await Promise.all([
      repo.countAdminOrdersNeedingAction(),
      repo.fetchAdminVendors(),
      repo.fetchAdminCouriers(),
      repo.fetchAdminCustomers(),
      repo.fetchAdminProducts(),
      repo.fetchAdminServices(),
      repo.fetchAdminCategories(),
      repo.fetchAdminBanners(),
      repo.fetchAdminArticles(),
      repo.fetchAdminIncubator(),
      repo.fetchAdminSettlements(),
      getAppSettings(),
    ])

    const appSettings = {
      _id: 'appSettings',
      siteName: rawAppSettings.siteName || 'PAWON PONDOKREJO',
      adminPhone: rawAppSettings.adminPhone || '+62895325586281',
      adminPhone2: rawAppSettings.adminPhone2 || '',
      adminPin: rawAppSettings.adminPin || '12341',
      defaultShippingFee: rawAppSettings.defaultShippingFee,
      courierCommissionAmount: rawAppSettings.courierCommissionAmount,
      kalurahanFeeAmount: rawAppSettings.kalurahanFeeAmount,
      kalurahanItemFee: rawAppSettings.kalurahanItemFee,
      defaultCourierFloatCash: rawAppSettings.defaultCourierFloatCash,
      dailySettlementCutoffHour: rawAppSettings.dailySettlementCutoffHour,
      maxSettlementDelayHours: rawAppSettings.maxSettlementDelayHours,
      financeLedgerStartedAt: rawAppSettings.financeLedgerStartedAt,
      isMaintenance: rawAppSettings.isMaintenance,
      isOperatingHoursEnabled: rawAppSettings.isOperatingHoursEnabled,
      operatingOpenHour: rawAppSettings.operatingOpenHour,
      operatingCloseHour: rawAppSettings.operatingCloseHour,
      operatingClosedMessage: rawAppSettings.operatingClosedMessage || '',
      isDistanceShippingEnabled: rawAppSettings.isDistanceShippingEnabled,
      shippingBaseKm: rawAppSettings.shippingBaseKm,
      shippingExtraFeePerKm: rawAppSettings.shippingExtraFeePerKm,
      shippingMaxFee: rawAppSettings.shippingMaxFee,
      shippingRoadFactor: rawAppSettings.shippingRoadFactor,
      isQrisEnabled: rawAppSettings.isQrisEnabled,
      qrisMerchantName: rawAppSettings.qrisMerchantName || 'PAWON PONDOKREJO',
      qrisNmid: rawAppSettings.qrisNmid || 'ID1026654710957',
      qrisStaticPayload: rawAppSettings.qrisStaticPayload || DEFAULT_PAWON_STATIC_QRIS,
      isSopAutoEnabled: rawAppSettings.isSopAutoEnabled,
      isAdminWaLogEnabled: rawAppSettings.isAdminWaLogEnabled,
      sopPendingCancelHours: rawAppSettings.sopPendingCancelHours,
      sopStuckWarningHours: rawAppSettings.sopStuckWarningHours,
      sopDeliveredCompleteHours: rawAppSettings.sopDeliveredCompleteHours,
      sopProcessingCancelHours: rawAppSettings.sopProcessingCancelHours,
      sopCourierTimeoutMinutes: rawAppSettings.sopCourierTimeoutMinutes,
      sopQrisTimeoutMinutes: rawAppSettings.sopQrisTimeoutMinutes,
      estimatedPrepMinutes: rawAppSettings.estimatedPrepMinutes,
      estimatedDeliveryMinutes: rawAppSettings.estimatedDeliveryMinutes,
      sopLastRunAt: rawAppSettings.sopLastRunAt,
    }

    return {
      success: true,
      data: {
        needsActionCount: needsActionCount || 0,
        vendors: vendors || [],
        couriers: couriers || [],
        customers: customers || [],
        products: products || [],
        services: services || [],
        categories: categories || [],
        banners: banners || [],
        articles: articles || [],
        incubatorServices: incubator?.services || [],
        incubatorSettings: incubator?.settings || null,
        courierSettlements: courierSettlements || [],
        appSettings,
      },
    }
  } catch (error: any) {
    console.error('fetchAdminDashboardData failed:', error)
    return {
      success: false,
      error: error?.message || 'Gagal memuat data Pusat Kendali Admin.',
    }
  }
}

/** Riwayat setoran lunas dibaca per halaman agar tidak menumpuk tanpa batas. */
export async function fetchSettledHistoryPageAction(page = 1, pageSize = 25) {
  await requireAdminSession()
  try {
    const repo = await import('@/db/adminRepository')
    const data = await repo.fetchAdminSettledHistoryPage(page, pageSize)
    return { success: true, data }
  } catch (error: any) {
    console.error('fetchSettledHistoryPageAction failed:', error)
    return {
      success: false,
      error: error?.message || 'Gagal memuat riwayat setoran.',
    }
  }
}

/** Ulasan dibaca per halaman; jumlah total dipakai untuk label tab. */
export async function fetchReviewsPageAction(page = 1, pageSize = 25) {
  await requireAdminSession()
  try {
    const repo = await import('@/db/adminRepository')
    const data = await repo.fetchAdminReviewsPage(page, pageSize)
    return { success: true, data }
  } catch (error: any) {
    console.error('fetchReviewsPageAction failed:', error)
    return {
      success: false,
      error: error?.message || 'Gagal memuat ulasan.',
    }
  }
}

/**
 * Satu halaman daftar pesanan. Saringan dikirim ke SQL, jadi jumlah baris yang
 * dikirim ke browser terbatas sementara angka ringkasan tetap utuh.
 */
export async function fetchOrdersPageAction(query: {
  page?: number
  pageSize?: number
  statusFilter?: string
  periodFilter?: 'all' | 'today' | 'week' | 'month'
  selectedMonth?: string
  search?: string
  hideTestOrders?: boolean
  sopStuckWarningHours?: number
}) {
  await requireAdminSession()
  try {
    const repo = await import('@/db/adminRepository')
    const data = await repo.fetchAdminOrdersPage(query)
    return { success: true, data }
  } catch (error: any) {
    console.error('fetchOrdersPageAction failed:', error)
    return { success: false, error: error?.message || 'Gagal memuat daftar pesanan.' }
  }
}

/** Angka kartu KPI dihitung di SQL, bukan dari seluruh riwayat pesanan. */
export async function fetchOrderSummaryAction(sop: {
  sopStuckWarningHours?: number
  sopPendingCancelHours?: number
  sopDeliveredCompleteHours?: number
  sopProcessingCancelHours?: number
  sopQrisTimeoutMinutes?: number
}) {
  await requireAdminSession()
  try {
    const repo = await import('@/db/adminRepository')
    const data = await repo.fetchAdminOrderSummary(sop)
    return { success: true, data }
  } catch (error: any) {
    console.error('fetchOrderSummaryAction failed:', error)
    return { success: false, error: error?.message || 'Gagal memuat ringkasan pesanan.' }
  }
}

import { optimizeUploadedImage } from '@/lib/imageOptimizer'

/**
 * Upload file gambar ke public/uploads (dikonversi otomatis ke WebP terkompres)
 */
export async function uploadAdminImage(formData: FormData) {
  await requireAdminSession()
  try {
    const file = formData.get('file') as File
    const optimized = await optimizeUploadedImage(file, 'gambar', 1200)
    if (!optimized.ok) return { success: false, error: optimized.error }

    const fs = await import('node:fs')
    const path = await import('node:path')
    const uploadDir = path.join(process.cwd(), 'public', 'uploads')
    fs.mkdirSync(uploadDir, { recursive: true })
    fs.writeFileSync(path.join(uploadDir, optimized.fileName), optimized.buffer)

    const url = `/uploads/${optimized.fileName}`
    return {
      success: true,
      assetId: url,
      url,
    }
  } catch (error: any) {
    console.error('uploadAdminImage error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal mengunggah gambar.',
    }
  }
}

/**
 * Hapus dokumen berdasarkan kind + id numerik.
 * Jika masih ada referensi dan `force !== true`, kembalikan `requiresForce: true`.
 * Jika `force === true`, lepaskan referensi sambil menyimpan snapshot nama agar histori transaksi tetap utuh.
 */
export async function adminDeleteDocument(
  docId: string,
  kind: string,
  options?: { force?: boolean }
): Promise<{
  success: boolean
  error?: string
  requiresForce?: boolean
  refCount?: number
  detachedOrders?: boolean
}> {
  await requireAdminSession()
  try {
    const id = Number(canonicalId(docId))
    if (!Number.isFinite(id)) {
      return { success: false, error: 'ID dokumen tidak valid.' }
    }
    const repo = await import('@/db/adminRepository')
    const result = await repo.deleteAdminDocument(kind, id, Boolean(options?.force))
    if (!result.success && result.requiresForce) {
      return {
        success: false,
        requiresForce: true,
        refCount: result.refCount,
        error: `Tidak bisa dihapus langsung karena masih terhubung ke ${result.refCount} data lain (produk, jasa, atau riwayat transaksi).`,
      }
    }
    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'admin',
      actorId: 'admin-root',
      actorName: 'Admin Kalurahan',
      action: 'admin.delete',
      entityType: kind,
      entityId: id,
      summary: `Hapus data ${kind} #${id}${options?.force ? ' (Force)' : ''}`,
      status: result.success ? 'success' : 'failed',
    })
    return result
  } catch (error: any) {
    console.error('adminDeleteDocument error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal menghapus dokumen.',
    }
  }
}

/**
 * Simpan Konfigurasi Global & Dynamic QRIS (Singleton Zero-Draft)
 */
export async function saveAppSettings(data: {
  siteName: string
  adminPhone: string
  adminPhone2?: string
  adminPin: string
  defaultShippingFee: number
  courierCommissionAmount?: number
  kalurahanFeeAmount?: number
  kalurahanItemFee?: number
  defaultCourierFloatCash?: number
  dailySettlementCutoffHour?: number
  maxSettlementDelayHours?: number
  isMaintenance: boolean
  isOperatingHoursEnabled?: boolean
  operatingOpenHour?: number
  operatingCloseHour?: number
  operatingClosedMessage?: string
  isDistanceShippingEnabled?: boolean
  shippingBaseKm?: number
  shippingExtraFeePerKm?: number
  shippingMaxFee?: number
  shippingRoadFactor?: number
  isQrisEnabled: boolean
  qrisMerchantName: string
  qrisNmid: string
  qrisStaticPayload: string
  isSopAutoEnabled?: boolean
  isAdminWaLogEnabled?: boolean
  sopPendingCancelHours?: number
  sopStuckWarningHours?: number
  sopDeliveredCompleteHours?: number
  sopProcessingCancelHours?: number
  sopCourierTimeoutMinutes?: number
  sopQrisTimeoutMinutes?: number
  estimatedPrepMinutes?: number
  estimatedDeliveryMinutes?: number
}) {
  try {
    await requireAdminSession()
    const cleanPayload = data.qrisStaticPayload.trim() || DEFAULT_PAWON_STATIC_QRIS
    if (!validateCRC16(cleanPayload)) {
      return {
        success: false,
        error:
          'String Payload QRIS Statis tidak lolos validasi Checksum CRC-16 EMVCo. Pastikan string utuh diawali 000201 dan diakhiri 4 digit CRC.',
      }
    }

    const parsed = parseQRIS(cleanPayload)

    const rawPhoneInput = (data.adminPhone || '+62895325586281').trim()
    const hasPlus = rawPhoneInput.startsWith('+')
    const normalizedPhone = normalizePhoneTo62(rawPhoneInput)
    const finalAdminPhone = normalizedPhone
      ? (hasPlus ? `+${normalizedPhone}` : normalizedPhone)
      : '+62895325586281'

    const rawPhone2Input = (data.adminPhone2 || '').trim()
    const hasPlus2 = rawPhone2Input.startsWith('+')
    const normalizedPhone2 = normalizePhoneTo62(rawPhone2Input)
    if (rawPhone2Input && normalizedPhone2.length < 8) {
      return {
        success: false,
        error: 'Nomor WhatsApp Admin 2 tidak valid (minimal 8 digit).',
      }
    }
    if (normalizedPhone2 && normalizedPhone && normalizedPhone2 === normalizedPhone) {
      return {
        success: false,
        error:
          'Nomor WhatsApp Admin 2 tidak boleh sama dengan Nomor Admin Pusat agar notifikasi WhatsApp tetap berbunyi.',
      }
    }
    const finalAdminPhone2 = normalizedPhone2
      ? (hasPlus2 ? `+${normalizedPhone2}` : normalizedPhone2)
      : null

    const shippingFeeVal = Math.max(0, Number(data.defaultShippingFee ?? 6000))
    const commissionVal = Math.max(
      0,
      Number(data.courierCommissionAmount ?? 4000)
    )
    const kalurahanVal = Math.max(
      0,
      Number(
        data.kalurahanFeeAmount ?? Math.max(0, shippingFeeVal - commissionVal)
      )
    )
    const kalurahanItemVal = Math.max(0, Number(data.kalurahanItemFee ?? 0))

    const docToSave: Record<string, unknown> = {
      siteName: data.siteName.trim() || 'PAWON PONDOKREJO',
      adminPhone: finalAdminPhone,
      adminPhone2: finalAdminPhone2,
      adminPin: data.adminPin.trim() || '12341',
      defaultShippingFee: shippingFeeVal,
      courierCommissionAmount: commissionVal,
      kalurahanFeeAmount: kalurahanVal,
      kalurahanItemFee: kalurahanItemVal,
      defaultCourierFloatCash: Math.max(
        0,
        Number(data.defaultCourierFloatCash ?? 100000)
      ),
      dailySettlementCutoffHour: Math.min(
        23,
        Math.max(0, Number(data.dailySettlementCutoffHour ?? 16))
      ),
      maxSettlementDelayHours: Math.max(
        1,
        Number(data.maxSettlementDelayHours ?? 48)
      ),
      isMaintenance: Boolean(data.isMaintenance),
      isOperatingHoursEnabled: Boolean(data.isOperatingHoursEnabled),
      operatingOpenHour: Math.min(23, Math.max(0, Number(data.operatingOpenHour ?? 7))),
      operatingCloseHour: Math.min(23, Math.max(0, Number(data.operatingCloseHour ?? 16))),
      operatingClosedMessage: (data.operatingClosedMessage || '').trim(),
      isDistanceShippingEnabled: Boolean(data.isDistanceShippingEnabled),
      shippingBaseKm: Math.max(0.1, Number(data.shippingBaseKm ?? 1.5)),
      shippingExtraFeePerKm: Math.max(0, Number(data.shippingExtraFeePerKm ?? 2000)),
      shippingMaxFee: Math.max(shippingFeeVal, Number(data.shippingMaxFee ?? 15000)),
      shippingRoadFactor: Math.min(3.0, Math.max(1.0, Number(data.shippingRoadFactor ?? 1.3))),
      isQrisEnabled: Boolean(data.isQrisEnabled),
      qrisMerchantName:
        data.qrisMerchantName.trim().slice(0, 25) ||
        parsed.summary?.merchantName ||
        'PAWON PONDOKREJO',
      qrisNmid:
        data.qrisNmid.trim() || parsed.summary?.nmid || 'ID1026654710957',
      qrisStaticPayload: cleanPayload,
      isSopAutoEnabled: data.isSopAutoEnabled !== false,
      isAdminWaLogEnabled: data.isAdminWaLogEnabled === true,
      sopPendingCancelHours: Math.max(1, Number(data.sopPendingCancelHours) || 24),
      sopStuckWarningHours: Math.max(1, Number(data.sopStuckWarningHours) || 4),
      sopDeliveredCompleteHours: Math.max(
        1,
        Number(data.sopDeliveredCompleteHours) || 2
      ),
      sopProcessingCancelHours: Math.max(
        1,
        Number(data.sopProcessingCancelHours) || 48
      ),
      sopCourierTimeoutMinutes: Math.max(
        1,
        Number(data.sopCourierTimeoutMinutes) || 5
      ),
      sopQrisTimeoutMinutes: Math.max(
        1,
        Number(data.sopQrisTimeoutMinutes) || 20
      ),
      estimatedPrepMinutes: Math.max(
        1,
        Number(data.estimatedPrepMinutes) || 15
      ),
      estimatedDeliveryMinutes: Math.max(
        1,
        Number(data.estimatedDeliveryMinutes) || 20
      ),
    }

    const { updateAppSettingsRow } = await import('@/db/adminRepository')
    await updateAppSettingsRow(docToSave)

    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'admin',
      actorId: 'admin-root',
      actorName: 'Admin Kalurahan',
      action: 'admin.settings.save',
      entityType: 'app_settings',
      entityId: '1',
      summary: 'Simpan pengaturan PAWON & QRIS',
      metadata: {
        isMaintenance: docToSave.isMaintenance,
        isQrisEnabled: docToSave.isQrisEnabled,
        sopDeliveredCompleteHours: docToSave.sopDeliveredCompleteHours,
        shippingMaxFee: docToSave.shippingMaxFee,
      },
    })

    return { success: true, data: docToSave }
  } catch (error: any) {
    console.error('saveAppSettings error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal menyimpan pengaturan aplikasi.',
    }
  }
}

/**
 * Penunjukan langsung / penggantian kurir oleh Admin kapan saja & siapa saja
 * tanpa menunggu konfirmasi kurir giliran terdekat (melindungi _rev & mengirim WA resmi).
 */
export async function adminDirectAssignCourier(params: {
  orderId: string
  orderNumber: string
  courierId: string
  courierNotes?: string
}) {
  try {
    await requireAdminSession()
    const cleanId = canonicalId(params.orderId)
    const cleanCourierId = canonicalId(params.courierId)
    if (!cleanCourierId) {
      return { success: false, error: 'Pilih kurir yang ingin ditugaskan.' }
    }

    const repo = await import('@/db/adminRepository')
    const { getAppSettings } = await import('@/db/queries')
    const [order, courierDoc, settings] = await Promise.all([
      repo.fetchAdminOrderForAction(cleanId),
      repo.fetchCourierForAdmin(Number(cleanCourierId)),
      getAppSettings(),
    ])

    if (!order) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }
    if (order.orderCategory === 'service') {
      return { success: false, error: 'Pesanan jasa tidak memakai penugasan kurir.' }
    }
    if (!['pending', 'processing', 'accepted', 'shipped'].includes(order.status)) {
      return {
        success: false,
        error: 'Pesanan sudah dalam tahap pengantaran akhir / selesai dan tidak bisa dialihkan.',
      }
    }
    if (!courierDoc || !normalizePhoneTo62(courierDoc.phone || '')) {
      return { success: false, error: 'Data atau nomor WA kurir pilihan tidak valid.' }
    }

    const nowIso = new Date().toISOString()
    const baseUrl =
      (process.env.NEXT_PUBLIC_BASE_URL || '').trim() || 'https://pawon.pondokrejo.id'
    const adminPhone = settings?.adminPhone || '+62895325586281'
    const wasPending = order.status === 'pending'
    const nextStatus = order.status === 'shipped' ? 'shipped' : 'accepted'

    const estimatedPrepMinutes = Math.max(
      1,
      Number(settings?.estimatedPrepMinutes) || 15
    )
    const estimatedDeliveryMinutes = Math.max(
      1,
      Number(settings?.estimatedDeliveryMinutes) || 20
    )

    const patchFields: Record<string, any> = {
      courierId: Number(cleanCourierId),
      courierOfferedAt: null,
      status: nextStatus,
      acceptedAt: order.acceptedAt || nowIso,
      processingAt: order.processingAt || nowIso,
      estimatedPrepMinutes,
      estimatedDeliveryMinutes,
    }
    if (order.paymentMethod === 'qris' && order.paymentStatus !== 'paid') {
      patchFields.paymentStatus = 'paid'
    }
    if (params.courierNotes !== undefined) {
      patchFields.courierNotes = cleanStr(params.courierNotes)
    }

    const { patchOrder } = await import('@/db/orderRepository')
    const patchRes = await patchOrder(cleanId, patchFields, order.statusGuard)
    if (!patchRes.ok) {
      if (patchRes.conflict) {
        return {
          success: false,
          error: 'Pesanan baru saja diperbarui kurir atau sistem. Muat ulang data lalu coba lagi.',
        }
      }
      return { success: false, error: 'Gagal menugaskan kurir: pesanan tidak ditemukan.' }
    }

    repo.markCourierAssigned(Number(cleanCourierId)).catch(() => {})

    const cleanItems: WaItemSummary[] = (order.items || []).map((i: any) => ({
      name: i.product?.name || 'Produk',
      quantity: i.quantity || 1,
      price: i.price || 0,
      note: i.note,
      vendorName: i.product?.vendor?.name,
      vendorAddress: i.product?.vendor?.address,
      vendorPhone: i.product?.vendor?.phone,
      vendorLat: i.product?.vendor?.latitude ?? null,
      vendorLng: i.product?.vendor?.longitude ?? null,
    }))
    const sellerSubtotal =
      Number(order.productSubtotal) ||
      (order.items || []).reduce(
        (sum: number, it: any) =>
          sum + Number(it.sellerPrice ?? it.price ?? 0) * (Number(it.quantity) || 0),
        0
      )

    // 1. Kirim link Ambil & Antar langsung ke Kurir pilihan Admin
    await sendWhatsAppNotification(
      courierDoc.phone,
      buildCourierNextStepMessage({
        baseUrl,
        orderNumber: order.orderNumber,
        courierId: cleanCourierId,
        courierName: courierDoc.name || 'Kurir PAWON',
        stage: nextStatus === 'shipped' ? 'shipped' : 'accepted',
        customerName: order.customerName || 'Warga',
        deliveryAddress: order.deliveryAddress || '-',
        paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
        totalAmount: order.totalAmount || 0,
        sellerSubtotal,
        items: cleanItems,
        destination:
          typeof order.destinationLat === 'number' && typeof order.destinationLng === 'number'
            ? { lat: order.destinationLat, lng: order.destinationLng }
            : null,
      })
    )

    // 2. Kabari kurir lama bila sebelumnya sedang memegang penawaran / giliran
    const oldCourierId = order.courierId || ''
    if (oldCourierId && oldCourierId !== cleanCourierId && order.courierPhone) {
      await sendWhatsAppNotification(
        order.courierPhone,
        `*PAWON PONDOKREJO - PENGALIHAN PENUGASAN*\n--------------------------------\nTugas pesanan ${order.orderNumber} telah dialihkan langsung oleh Admin ke kurir lain (${courierDoc.name || 'Kurir PAWON'}). Anda tidak perlu menindaklanjuti tautan penawaran sebelumnya.`
      )
    }

    const vehicleLabel = [courierDoc.vehicleInfo, courierDoc.plateNumber]
      .filter(Boolean)
      .join(' - ')
    const courierDisplayLabel = vehicleLabel
      ? `${courierDoc.name} (${vehicleLabel})`
      : courierDoc.name || 'Kurir PAWON'

    // 3. Kabari Penjual
    const enrichedForSeller = (order.items || []).map((i: any) => ({
      name: i.product?.name || 'Produk',
      quantity: i.quantity || 1,
      price: Number(i.sellerPrice ?? i.price ?? 0),
      note: i.note,
      vendorId: i.product?.vendor?._id,
      vendorName: i.product?.vendor?.name,
      vendorPhone: i.product?.vendor?.phone,
    }))
    if (wasPending) {
      await notifyVendorsGrouped(
        baseUrl,
        order.orderNumber,
        order.customerName || 'Warga',
        courierDoc.name || 'Kurir PAWON',
        enrichedForSeller,
        resolveAdminAlertPhone(settings),
        true
      )
    } else {
      const sellerPhones = Array.from(
        new Set(
          enrichedForSeller
            .map((i: any) => normalizePhoneTo62(i.vendorPhone || ''))
            .filter(Boolean)
        )
      ) as string[]
      for (const sPhone of sellerPhones) {
        await sendWhatsAppNotification(
          sPhone,
          `*PAWON PONDOKREJO - INFO KURIR*\n--------------------------------\nNo. Pesanan : ${order.orderNumber}\nKurir       : ${courierDisplayLabel}\nNo. WA Kurir: ${courierDoc.phone || '-'}\n\nAdmin menetapkan kurir di atas untuk mengambil pesanan atas nama ${order.customerName || 'Warga'}.\nPantau detail: ${baseUrl}/lapak`
        )
      }
    }

    // 4. Kabari Pembeli identitas kurir resmi yang bertugas
    if (order.customerPhone) {
      const courierWaInfo = courierDoc.phone
        ? ` (WA: ${normalizePhoneTo62(courierDoc.phone)})`
        : ''
      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber: order.orderNumber,
          customerName: order.customerName || 'Warga',
          headline: wasPending ? 'PESANAN DIPROSES & KURIR DITUGASKAN' : 'KURIR MENJEMPUT PESANAN',
          body: `Kurir ${courierDisplayLabel}${courierWaInfo} telah ditugaskan oleh Admin dan sedang menuju penjual untuk mengambil pesanan Anda.`,
          items: cleanItems,
        })
      )
    }

    return { success: true }
  } catch (error: any) {
    console.error('adminDirectAssignCourier error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal menugaskan kurir secara langsung.',
    }
  }
}

/**
 * Konfirmasi Pesanan (Lunas QRIS / COD) & Tugaskan Kurir langsung dari Dasbor Admin
 */
export async function adminConfirmAndAssignOrder(params: {
  orderId: string
  orderNumber: string
  actionMode: 'paid' | 'processing_cod'
  courierId?: string
  courierNotes?: string
  directAssign?: boolean
}) {
  try {
    await requireAdminSession()
    if (params.courierId && params.directAssign) {
      return await adminDirectAssignCourier({
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        courierId: params.courierId,
        courierNotes: params.courierNotes,
      })
    }

    const cleanId = canonicalId(params.orderId)
    if (params.courierNotes !== undefined) {
      const { patchOrder } = await import('@/db/orderRepository')
      await patchOrder(cleanId, { courierNotes: params.courierNotes })
    }

    const adminToken = createOrderActionToken(
      params.orderNumber,
      'admin',
      params.actionMode,
      params.courierId || undefined
    )
    const res = await updateOrderStatus(
      params.orderNumber,
      params.actionMode,
      'Dikonfirmasi via Pusat Kendali Admin',
      params.courierId || undefined,
      undefined,
      { role: 'admin', token: adminToken }
    )
    return res
  } catch (error: any) {
    console.error('adminConfirmAndAssignOrder error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal mengonfirmasi pesanan.',
    }
  }
}

/**
 * Update langsung status / pembayaran / kurir / catatan pesanan dari Dasbor Admin
 */
export async function adminUpdateOrderDirect(params: {
  orderId: string
  orderNumber: string
  status: string
  paymentStatus: 'unpaid' | 'paid' | 'refund_pending' | 'refunded'
  courierId?: string
  courierNotes?: string
}) {
  try {
    await requireAdminSession()
    const cleanId = canonicalId(params.orderId)
    const nowIso = new Date().toISOString()
    const updates: any = {
      status: params.status,
      paymentStatus: params.paymentStatus,
      courierNotes: cleanStr(params.courierNotes),
    }
    if (params.paymentStatus === 'refund_pending') {
      updates.refundRequestedAt = nowIso
    } else if (params.paymentStatus === 'refunded') {
      updates.refundedAt = nowIso
    }
    if (params.courierId) {
      updates.courierId = Number(canonicalId(params.courierId))
      updates.courierOfferedAt = null
    }
    if (
      ['accepted', 'shipped', 'delivering', 'delivered', 'completed', 'cancelled'].includes(
        params.status
      )
    ) {
      updates.courierOfferedAt = null
    }
    if (
      ['pending', 'processing', 'accepted', 'shipped', 'delivering', 'delivered', 'completed'].includes(
        params.status
      )
    ) {
      updates.cancellationReason = null
      if (params.status !== 'completed') {
        updates.autoResolutionReason = null
      }
    }

    const { patchOrder } = await import('@/db/orderRepository')
    const patchRes = await patchOrder(cleanId, updates)
    if (!patchRes.ok) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }
    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'admin',
      actorName: 'Admin Kalurahan',
      action: 'order.admin_update',
      entityType: 'order',
      entityId: params.orderNumber,
      summary: `Admin mengubah status ${params.orderNumber} ke ${params.status} (${params.paymentStatus})`,
      metadata: { status: params.status, paymentStatus: params.paymentStatus, courierId: params.courierId || null },
    })
    return { success: true }
  } catch (error: any) {
    console.error('adminUpdateOrderDirect error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal memperbarui data pesanan.',
    }
  }
}

/**
 * Memulihkan pesanan QRIS yang terlanjur dibatalkan otomatis saat mutasi dana masuk ditemukan terlambat.
 * - mode "proceed": ubah ke paid + processing dan teruskan ke penjual & kurir.
 * - mode "refund": ubah paymentStatus ke refund_pending agar masuk alur pengembalian dana Admin.
 */
export async function adminRecoverCancelledQrisOrder(params: {
  orderId: string
  orderNumber: string
  mode: 'proceed' | 'refund'
  courierId?: string
  note?: string
}) {
  try {
    await requireAdminSession()
    const cleanId = canonicalId(params.orderId)
    const repo = await import('@/db/adminRepository')
    const { getAppSettings } = await import('@/db/queries')
    const [order, settings] = await Promise.all([
      repo.fetchAdminOrderForAction(cleanId),
      getAppSettings(),
    ])

    if (!order) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }
    if (order.paymentMethod !== 'qris' || order.status !== 'cancelled') {
      return {
        success: false,
        error: 'Hanya pesanan QRIS yang berstatus dibatalkan yang dapat dipulihkan.',
      }
    }

    const baseUrl =
      (process.env.NEXT_PUBLIC_BASE_URL || '').trim() || 'https://pawon.pondokrejo.id'
    const adminPhone = settings.adminPhone || '+62895325586281'
    const nowIso = new Date().toISOString()
    const { patchOrder } = await import('@/db/orderRepository')

    if (params.mode === 'refund') {
      if (order.paymentStatus === 'refunded') {
        return { success: false, error: 'Pesanan ini sudah berstatus direfund.' }
      }
      const refundNote =
        cleanStr(params.note) ||
        'Dana QRIS terkonfirmasi masuk setelah pesanan batal otomatis (perlu refund).'

      const refundRes = await patchOrder(
        cleanId,
        {
          paymentStatus: 'refund_pending',
          refundRequestedAt: nowIso,
          refundNote,
          courierOfferedAt: null,
        },
        order.statusGuard
      )
      if (!refundRes.ok) {
        return {
          success: false,
          error: refundRes.conflict
            ? 'Pesanan baru saja berubah. Muat ulang data lalu coba lagi.'
            : 'Pesanan tidak ditemukan.',
        }
      }

      if (order.customerPhone) {
        await sendWhatsAppNotification(
          order.customerPhone,
          buildBuyerStatusMessage({
            baseUrl,
            orderNumber: order.orderNumber,
            customerName: order.customerName || 'Warga',
            headline: 'DANA QRIS DITEMUKAN - PROSES REFUND',
            body: `Dana QRIS sebesar Rp${Math.round(resolveRefundDue(order)).toLocaleString('id-ID')} sudah tercatat oleh Admin setelah batas waktu pesanan berakhir. Dana Anda masuk antrean refund dan akan segera dikembalikan oleh Admin PAWON Pondokrejo.`,
          })
        )
      }

      return {
        success: true,
        message: 'Pembayaran QRIS dicatat dan masuk daftar Perlu Refund Admin.',
      }
    }

    // mode === 'proceed'
    if (order.orderCategory !== 'service' && (!order.items || order.items.length === 0)) {
      return {
        success: false,
        error:
          'Seluruh item pada pesanan ini sudah dibatalkan oleh penjual sehingga tidak dapat dipulihkan. Gunakan mode Refund.',
      }
    }
    const vendorOrigins = (order.items || [])
      .map((i: any) => i.product?.vendor)
      .filter(Boolean)
    const { pickNextRoundRobinCourierSql } = await import('@/db/orderRepository')
    const rr = await pickNextRoundRobinCourierSql(
      [],
      params.courierId ? canonicalId(params.courierId) : undefined,
      { vendorPoints: vendorOrigins }
    )
    const estimatedPrepMinutes = Math.max(
      1,
      Number(order.estimatedPrepMinutes || settings.estimatedPrepMinutes) || 15
    )
    const estimatedDeliveryMinutes = Math.max(
      1,
      Number(order.estimatedDeliveryMinutes || settings.estimatedDeliveryMinutes) || 20
    )

    const patchFields: Record<string, any> = {
      status: 'processing',
      paymentStatus: 'paid',
      processingAt: nowIso,
      estimatedPrepMinutes,
      estimatedDeliveryMinutes,
      autoResolutionReason: '',
      cancellationReason: '',
      refundNote: cleanStr(params.note) || 'Dipulihkan Admin karena dana QRIS masuk.',
      rejectedCourierIds: [],
      courierOfferedAt: rr.courier ? nowIso : null,
    }
    if (rr.courier) {
      patchFields.courierId = Number(rr.courier._id)
    } else {
      patchFields.courierId = null
    }

    const recoverRes = await patchOrder(cleanId, patchFields, order.statusGuard)
    if (!recoverRes.ok) {
      return {
        success: false,
        error: recoverRes.conflict
          ? 'Pesanan baru saja berubah. Muat ulang data lalu coba lagi.'
          : 'Pesanan tidak ditemukan.',
      }
    }

    const cleanItems: WaItemSummary[] = (order.items || []).map((i: any) => ({
      name: i.product?.name || 'Produk',
      quantity: i.quantity || 1,
      price: i.price || 0,
      note: i.note,
      vendorName: i.product?.vendor?.name,
      vendorAddress: i.product?.vendor?.address,
      vendorPhone: i.product?.vendor?.phone,
      vendorLat: i.product?.vendor?.latitude ?? null,
      vendorLng: i.product?.vendor?.longitude ?? null,
    }))
    const enrichedForSeller = (order.items || []).map((i: any) => ({
      name: i.product?.name || 'Produk',
      quantity: i.quantity || 1,
      price: Number(i.sellerPrice ?? i.price ?? 0),
      note: i.note,
      vendorId: i.product?.vendor?._id,
      vendorName: i.product?.vendor?.name,
      vendorPhone: i.product?.vendor?.phone,
    }))
    const sellerSubtotal =
      Number(order.productSubtotal) ||
      (order.items || []).reduce(
        (sum: number, it: any) =>
          sum + Number(it.sellerPrice ?? it.price ?? 0) * (Number(it.quantity) || 0),
        0
      )

    const prepEta = computeOrderEtaInfo({
      orderCategory: 'product',
      status: 'processing',
      processingAt: nowIso,
      estimatedPrepMinutes,
      estimatedDeliveryMinutes,
    })

    const queuedCourierName = rr.courier?.name || null
    const courierNotice = queuedCourierName
      ? `kurir giliran (${queuedCourierName}) sedang menunggu konfirmasi tugas`
      : 'sistem sedang mencarikan kurir pengantar'

    if (order.customerPhone) {
      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber: order.orderNumber,
          customerName: order.customerName || 'Warga',
          headline: 'PEMBAYARAN QRIS DIPULIHKAN & DIPROSES',
          body: `Pembayaran QRIS Anda sudah dikonfirmasi masuk oleh Admin. Barang sedang disiapkan penjual dan ${courierNotice}.${prepEta ? ` ${prepEta.summaryText}.` : ''}`,
          items: cleanItems,
        })
      )
    }

    const adminAlertPhone = resolveAdminAlertPhone(settings)
    const sellerNames = await notifyVendorsGrouped(
      baseUrl,
      order.orderNumber,
      order.customerName || 'Warga',
      queuedCourierName,
      enrichedForSeller,
      adminAlertPhone,
      false
    )

    if (rr.courier?.phone) {
      await sendWhatsAppNotification(
        rr.courier.phone,
        buildCourierOfferMessage({
          baseUrl,
          orderNumber: order.orderNumber,
          courierId: rr.courier._id,
          courierName: rr.courier.name,
          customerName: order.customerName || 'Warga',
          deliveryAddress: order.deliveryAddress || '-',
          paymentMethod: 'qris',
          totalAmount: order.totalAmount || 0,
          sellerSubtotal,
          items: cleanItems,
          destination:
            typeof order.destinationLat === 'number' && typeof order.destinationLng === 'number'
              ? { lat: order.destinationLat, lng: order.destinationLng }
              : null,
        })
      )
    }

    if (!rr.courier) {
      await Promise.allSettled([
        import('@/lib/webPush').then((m) =>
          m.sendAdminWebPush({
            title: 'Perlu Tugas Kurir Manual',
            body: `${order.orderNumber} dipulihkan namun belum ada kurir aktif.`,
            url: '/admin',
            tag: `admin-no-courier-${order.orderNumber}`,
          })
        ),
        sendWhatsAppNotification(
          adminAlertPhone,
          buildAdminProgressLogMessage({
            orderNumber: order.orderNumber,
            customerName: order.customerName || 'Warga',
            stageLabel: 'PERLU TUGAS KURIR MANUAL',
            detail: `Pesanan QRIS dipulihkan admin (Penjual: ${sellerNames.join(', ') || '-'}), namun belum ada kurir aktif tersedia.`,
          })
        ),
      ])
    } else {
      await sendAdminLogNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber: order.orderNumber,
          customerName: order.customerName || 'Warga',
          stageLabel: 'Pesanan QRIS Dipulihkan Admin',
          detail: `Penjual: ${sellerNames.join(', ') || '-'}. Kurir giliran: ${queuedCourierName}.`,
        }),
        settings.isAdminWaLogEnabled === true
      )
    }

    return {
      success: true,
      message: 'Pesanan QRIS dipulihkan ke tahap proses dan diteruskan ke penjual & kurir.',
    }
  } catch (error: any) {
    console.error('adminRecoverCancelledQrisOrder error:', error)
    const msg = String(error?.message || '')
    if (error?.statusCode === 409 || /revision/i.test(msg)) {
      return {
        success: false,
        error: 'Pesanan baru saja berubah. Muat ulang data lalu coba lagi.',
      }
    }
    return {
      success: false,
      error: error?.message || 'Gagal memulihkan pesanan QRIS.',
    }
  }
}

/**
 * Menandai pesanan QRIS yang dibatalkan sudah selesai dikembalikan dananya (Refund) ke pembeli.
 */
export async function adminMarkOrderRefunded(params: {
  orderId: string
  orderNumber: string
  refundNote?: string
}) {
  try {
    await requireAdminSession()
    const cleanId = canonicalId(params.orderId)
    const repo = await import('@/db/adminRepository')
    const order = await repo.fetchAdminOrderForAction(cleanId)

    if (!order) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }
    if (order.paymentMethod !== 'qris') {
      return { success: false, error: 'Hanya pesanan QRIS yang memiliki alur refund dana.' }
    }
    if (order.paymentStatus === 'refunded') {
      return { success: false, error: 'Refund pesanan ini sudah ditandai selesai sebelumnya.' }
    }
    if (
      order.status !== 'cancelled' &&
      order.paymentStatus !== 'refund_pending' &&
      !(Number(order.refundAmount || 0) > 0)
    ) {
      return {
        success: false,
        error:
          'Hanya pesanan yang sudah dibatalkan, berstatus Perlu Refund, atau memiliki refund sebagian yang dapat ditandai selesai refund.',
      }
    }

    const nowIso = new Date().toISOString()
    const refundNote =
      cleanStr(params.refundNote) || 'Dana QRIS telah dikembalikan ke pembeli oleh Admin.'

    const { patchOrder } = await import('@/db/orderRepository')
    const patchRes = await patchOrder(
      cleanId,
      {
        paymentStatus: 'refunded',
        refundedAt: nowIso,
        refundNote,
      },
      order.statusGuard
    )
    if (!patchRes.ok) {
      return {
        success: false,
        error: patchRes.conflict
          ? 'Status refund baru saja diperbarui proses lain. Muat ulang halaman.'
          : 'Pesanan tidak ditemukan.',
      }
    }

    const baseUrl =
      (process.env.NEXT_PUBLIC_BASE_URL || '').trim() || 'https://pawon.pondokrejo.id'
    if (order.customerPhone) {
      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber: order.orderNumber,
          customerName: order.customerName || 'Warga',
          headline: 'REFUND QRIS SELESAI',
          body: `Pengembalian dana QRIS untuk pesanan ${order.orderNumber} sebesar Rp${Math.round(resolveRefundDue(order)).toLocaleString('id-ID')} telah diproses Admin PAWON Pondokrejo (${refundNote}).`,
        })
      )
    }

    return { success: true }
  } catch (error: any) {
    console.error('adminMarkOrderRefunded error:', error)
    const msg = String(error?.message || '')
    if (error?.statusCode === 409 || /revision/i.test(msg)) {
      return {
        success: false,
        error: 'Status refund baru saja diperbarui proses lain. Muat ulang halaman.',
      }
    }
    return {
      success: false,
      error: error?.message || 'Gagal menandai refund selesai.',
    }
  }
}

/**
 * Preview & Eksekusi SOP Transaksi Kedaluwarsa dari Dasbor Admin
 */
export async function previewOrderSopAction() {
  await requireAdminSession()
  try {
    const res = await runOrderSopEvaluation({ dryRun: true, force: true })
    return { success: true, data: res }
  } catch (error: any) {
    return {
      success: false,
      error: error?.message || 'Gagal menganalisa transaksi SOP.',
    }
  }
}

export async function executeOrderSopAction(sendWaForRecent = true) {
  await requireAdminSession()
  try {
    const res = await runOrderSopEvaluation({
      dryRun: false,
      force: true,
      sendWaForRecent,
    })
    return { success: true, data: res }
  } catch (error: any) {
    return {
      success: false,
      error: error?.message || 'Gagal menjalankan SOP otomatis.',
    }
  }
}

/**
 * Konfirmasi cepat atau selesaikan pesanan (termasuk pesanan jasa) via updateOrderStatus
 */
export async function adminQuickOrderTransition(
  orderNumber: string,
  newStatus: string,
  note: string
) {
  await requireAdminSession()
  const adminToken = createOrderActionToken(orderNumber, 'admin', newStatus)
  return await updateOrderStatus(orderNumber, newStatus, note, undefined, undefined, {
    role: 'admin',
    token: adminToken,
  })
}

/**
 * Menjalankan sinkronisasi tutup buku harian jam 16.00 WIB dan batas 2x24 jam secara manual dari Admin
 */
export async function syncCourierSettlementsAction() {
  await requireAdminSession()
  try {
    const res = await syncDailyCourierSettlements({ dryRun: false })
    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'admin',
      actorId: 'admin-root',
      actorName: 'Admin Kalurahan',
      action: 'courier.settlement.sync',
      entityType: 'settlement',
      summary: `Sinkronisasi kas kurir: baru=${res.createdCount}, blokir=${res.blockedCount}`,
    })
    return { success: true, data: res }
  } catch (error: any) {
    return {
      success: false,
      error: error?.message || 'Gagal menyinkronkan laporan kas kurir.',
    }
  }
}

/**
 * Mengonfirmasi penyelesaian setoran/refill kas kurir oleh Admin Kalurahan dan membuka blokir antrean jika ada
 */
export async function confirmCourierSettlementAction(params: {
  settlementId?: string
  courierId: string
  periodKey?: string
  mode: 'continue_float' | 'full_return'
  notes?: string
}) {
  try {
    await requireAdminSession()
    const cleanCourierId = canonicalId(params.courierId)
    const courierIdNum = Number(cleanCourierId)
    const nowIso = new Date().toISOString()

    const repo = await import('@/db/adminRepository')
    const { getAppSettings } = await import('@/db/queries')
    const { fetchUnsettledCompletedOrders, attachSettlementToOrders } = await import(
      '@/db/orderRepository'
    )

    const [rawSettings, courier] = await Promise.all([
      getAppSettings(),
      repo.fetchCourierForAdmin(courierIdNum),
    ])

    if (!courier) {
      return { success: false, error: 'Data kurir tidak ditemukan.' }
    }

    const finConfig = resolveFinanceConfig(rawSettings)
    const openingFloat =
      typeof courier.customFloatCash === 'number'
        ? Math.max(0, courier.customFloatCash)
        : finConfig.defaultCourierFloatCash

    let settledAmount = 0
    let usedPeriodKey = params.periodKey || assignOrderSettlementPeriodKey(nowIso, finConfig.dailySettlementCutoffHour)

    if (params.settlementId) {
      const existing = await repo.fetchSettlementForAdmin(Number(params.settlementId))
      if (!existing) {
        return { success: false, error: 'Laporan kas periode tersebut tidak ditemukan.' }
      }
      if (existing.status === 'settled') {
        return { success: false, error: 'Laporan kas ini sudah diselesaikan sebelumnya.' }
      }
      usedPeriodKey = existing.periodKey || usedPeriodKey
      settledAmount =
        params.mode === 'continue_float'
          ? Number(existing.netContinueNextDay || 0)
          : Number(existing.netFullClose || 0)

      await repo.updateAdminSettlement(Number(params.settlementId), {
        status: 'settled',
        settlementMode: params.mode,
        settledAt: new Date(),
        settledAmount: String(settledAmount),
        notes: params.notes?.trim() || '',
      })
    } else {
      // Penyelesaian langsung untuk transaksi hari berjalan sebelum tutup buku 16.00 WIB
      const openOrders = await fetchUnsettledCompletedOrders()
      const matchedOrders = (openOrders || []).filter((ord: any) => {
        if (ord.courierId !== cleanCourierId) return false
        if (!isOrderEligibleForCashLedger(ord, finConfig.financeLedgerStartedAt)) return false
        if (!params.periodKey) return true
        const pKey = assignOrderSettlementPeriodKey(
          ord.completedAt || ord._updatedAt || ord._createdAt,
          finConfig.dailySettlementCutoffHour
        )
        return pKey === params.periodKey
      })

      const summary = computeCourierLedgerSummary(matchedOrders, openingFloat, finConfig)
      settledAmount =
        params.mode === 'continue_float'
          ? summary.netContinueNextDay
          : summary.netFullClose

      const cutoffAt = wibDateHourToIso(usedPeriodKey, finConfig.dailySettlementCutoffHour)
      const dueAt = new Date(
        new Date(cutoffAt).getTime() + finConfig.maxSettlementDelayHours * 3600000
      ).toISOString()

      const settlementId = await repo.insertAdminSettlement({
        periodKey: usedPeriodKey,
        courierId: courierIdNum,
        courierName: courier.name || 'Kurir PAWON',
        courierPhone: courier.phone || '',
        cutoffAt: new Date(cutoffAt),
        dueAt: new Date(dueAt),
        openingFloatCash: summary.openingFloatCash,
        orderCount: summary.orderCount,
        orderNumbers: summary.orderNumbers,
        codOrderTotal: summary.codOrderTotal,
        qrisOrderTotal: summary.qrisOrderTotal,
        sellerCashPaid: summary.sellerCashPaid,
        courierCommissionTotal: summary.courierCommissionTotal,
        kalurahanFeeTotal: summary.kalurahanFeeTotal,
        endingCashInHand: summary.endingCashInHand,
        kurirOutOfPocket: summary.kurirOutOfPocket,
        netContinueNextDay: summary.netContinueNextDay,
        netFullClose: summary.netFullClose,
        settlementMode: params.mode,
        notes: params.notes?.trim() || '',
      })

      await attachSettlementToOrders(
        settlementId,
        matchedOrders.map((o: any) => o._id)
      )
    }

    // Periksa apakah masih ada tunggakan blocked_overdue lain sebelum membuka blokir kurir
    const remainingOverdue = await repo.countBlockedOverdueSettlements(courierIdNum)

    const courierPatch: Parameters<typeof repo.updateCourierSettlementState>[1] = {
      lastSettledAt: new Date(),
    }
    if ((remainingOverdue || 0) === 0) {
      courierPatch.isSettlementBlocked = false
      courierPatch.settlementBlockedReason = ''
    }
    await repo.updateCourierSettlementState(courierIdNum, courierPatch)

    if (courier.phone) {
      const modeText =
        params.mode === 'continue_float'
          ? `Lanjut Kas Awal Rp${openingFloat.toLocaleString('id-ID')}`
          : 'Tutup Kas Penuh'
      const flowText =
        settledAmount >= 0
          ? `Setoran diterima Admin: Rp${Math.round(settledAmount).toLocaleString('id-ID')}`
          : `Refill / ganti talangan ke Kurir: Rp${Math.abs(Math.round(settledAmount)).toLocaleString('id-ID')}`
      await sendWhatsAppNotification(
        courier.phone,
        `*PAWON PONDOKREJO - KONFIRMASI REKAP KAS SELESAI*\n--------------------------------\nKurir   : ${courier.name}\nPeriode : ${usedPeriodKey}\nStatus  : Lunas (${modeText})\n${flowText}\n\nTerima kasih, giliran pengantaran Anda aktif kembali.`
      ).catch(() => {})
    }

    return { success: true, settledAmount }
  } catch (error: any) {
    console.error('confirmCourierSettlementAction error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal mengonfirmasi setoran kas kurir.',
    }
  }
}

/**
 * Reset buku kas kurir: menghapus rekap setoran, membuka blokir seluruh kurir, dan menetapkan waktu mulai buku baru
 */
export async function resetCourierFinanceLedgerAction() {
  await requireAdminSession()
  try {
    const repo = await import('@/db/adminRepository')
    await repo.resetCourierFinanceLedger()
    return { success: true, startedAt: new Date().toISOString() }
  } catch (error: any) {
    console.error('resetCourierFinanceLedgerAction error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal mereset buku kas kurir.',
    }
  }
}

/**
 * Simpan / Buat Penjual (UMKM)
 */
export async function saveVendor(data: {
  _id?: string
  name: string
  phone: string
  pin: string
  address: string
  dusun?: string | null
  description: string
  businessType: 'product' | 'service'
  isOpen: boolean
  closingMessage?: string
  isVerified: boolean
  latitude?: number | string | null
  longitude?: number | string | null
  logoAssetId?: string
}) {
  try {
    await requireAdminSession()
    const cleanName = cleanStr(data.name)
    const cleanPhone = cleanStr(data.phone)
    if (!cleanName || !cleanPhone) {
      return { success: false, error: 'Nama UMKM dan Nomor WhatsApp wajib diisi.' }
    }

    const latNum =
      data.latitude !== undefined && data.latitude !== null && cleanStr(data.latitude) !== ''
        ? Number(data.latitude)
        : null
    const lngNum =
      data.longitude !== undefined && data.longitude !== null && cleanStr(data.longitude) !== ''
        ? Number(data.longitude)
        : null

    const coordsValid =
      latNum !== null && Number.isFinite(latNum) && lngNum !== null && Number.isFinite(lngNum)

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertVendor({
      _id: data._id ? canonicalId(data._id) : null,
      name: cleanName,
      slug: toSlug(cleanName),
      phone: cleanPhone,
      pin: cleanStr(data.pin) || '123456',
      address: cleanStr(data.address),
      dusun: cleanStr(data.dusun) || resolveDusunName({ address: data.address }) || null,
      description: cleanStr(data.description),
      businessType: data.businessType || 'product',
      isOpen: Boolean(data.isOpen),
      closingMessage: cleanStr(data.closingMessage),
      isVerified: Boolean(data.isVerified),
      latitude: coordsValid ? latNum : null,
      longitude: coordsValid ? lngNum : null,
      logo: data.logoAssetId || undefined,
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveVendor error:', error)
    return { success: false, error: error?.message || 'Gagal menyimpan data UMKM.' }
  }
}

/**
 * Simpan titik koordinat peta lokasi UMKM secara langsung dari tab Peta UMKM
 */
export async function updateVendorLocationAction(params: {
  vendorId: string
  latitude: number
  longitude: number
}) {
  try {
    await requireAdminSession()
    const cleanId = canonicalId(params.vendorId)
    const lat = Number(params.latitude)
    const lng = Number(params.longitude)
    if (
      !cleanId ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return { success: false, error: 'Koordinat lokasi tidak valid.' }
    }

    const repo = await import('@/db/adminRepository')
    await repo.updateVendorLocation(
      Number(cleanId),
      Number(lat.toFixed(6)),
      Number(lng.toFixed(6))
    )
    return { success: true }
  } catch (error: any) {
    console.error('updateVendorLocationAction error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal menyimpan titik lokasi UMKM.',
    }
  }
}

/**
 * Simpan / Buat Kurir Kalurahan (Sinkronisasi isActive + status sekaligus)
 */
export async function saveCourier(data: {
  _id?: string
  name: string | null
  phone: string | null
  address?: string | null
  dusun?: string | null
  latitude?: number | string | null
  longitude?: number | string | null
  pin?: string | null
  isActive: boolean
  statusMessage?: string | null
  vehicleInfo?: string | null
  plateNumber?: string | null
  photoAssetId?: string
}) {
  try {
    await requireAdminSession()
    const cleanName = cleanStr(data.name)
    const cleanPhone = cleanStr(data.phone)
    if (!cleanName || !cleanPhone) {
      return { success: false, error: 'Nama Kurir dan Nomor WhatsApp wajib diisi.' }
    }

    const hasLatField = data.latitude !== undefined
    const hasLngField = data.longitude !== undefined
    const latNum =
      hasLatField && data.latitude !== null && cleanStr(data.latitude) !== ''
        ? Number(data.latitude)
        : null
    const lngNum =
      hasLngField && data.longitude !== null && cleanStr(data.longitude) !== ''
        ? Number(data.longitude)
        : null

    let latFinal: number | null = null
    let lngFinal: number | null = null
    let shouldUnsetCoords = false
    if (latNum !== null && Number.isFinite(latNum) && lngNum !== null && Number.isFinite(lngNum)) {
      latFinal = latNum
      lngFinal = lngNum
    } else if (hasLatField || hasLngField) {
      const dusunFallback = resolveLocationPoint({
        dusun: cleanStr(data.dusun),
        address: cleanStr(data.address),
      })
      if (dusunFallback) {
        latFinal = dusunFallback.lat
        lngFinal = dusunFallback.lng
      } else {
        shouldUnsetCoords = true
      }
    }

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertCourier({
      _id: data._id ? canonicalId(data._id) : null,
      name: cleanName,
      phone: cleanPhone,
      pin: cleanStr(data.pin) || '123456',
      isActive: Boolean(data.isActive),
      statusMessage: cleanStr(data.statusMessage),
      ...(data.address !== undefined ? { address: cleanStr(data.address) } : {}),
      ...(data.dusun !== undefined ? { dusun: cleanStr(data.dusun) } : {}),
      ...(shouldUnsetCoords ? { latitude: null, longitude: null } : {}),
      ...(latFinal !== null && lngFinal !== null
        ? { latitude: latFinal, longitude: lngFinal }
        : {}),
      ...(data.vehicleInfo !== undefined ? { vehicleInfo: cleanStr(data.vehicleInfo) } : {}),
      ...(data.plateNumber !== undefined
        ? { plateNumber: cleanStr(data.plateNumber).toUpperCase() }
        : {}),
      ...(data.photoAssetId ? { photo: data.photoAssetId } : {}),
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveCourier error:', error)
    return { success: false, error: error?.message || 'Gagal menyimpan data kurir.' }
  }
}

/**
 * Simpan / Buat Data Warga (Pembeli)
 */
export async function saveCustomer(data: {
  _id?: string
  name: string
  phone: string
  address: string
  pin: string
  isVerified: boolean
}) {
  try {
    await requireAdminSession()
    const cleanName = cleanStr(data.name)
    const cleanPhone = cleanStr(data.phone)
    if (!cleanName || !cleanPhone) {
      return { success: false, error: 'Nama dan Nomor WhatsApp warga wajib diisi.' }
    }

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertCustomer({
      _id: data._id ? canonicalId(data._id) : null,
      name: cleanName,
      phone: cleanPhone,
      address: cleanStr(data.address),
      pin: cleanStr(data.pin) || '123456',
      isVerified: Boolean(data.isVerified),
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveCustomer error:', error)
    return { success: false, error: error?.message || 'Gagal menyimpan data warga.' }
  }
}

/**
 * Simpan / Buat Produk Barang UMKM
 */
export async function saveProduct(data: {
  _id?: string
  name: string
  vendorId: string
  categoryIds: string[]
  price: number
  stock: number
  description: string
  isBestSeller: boolean
  isPromo: boolean
  promoDiscount?: number
  imageAssetId?: string
}) {
  try {
    await requireAdminSession()
    if (!data.name.trim() || !data.vendorId) {
      return { success: false, error: 'Nama Produk dan Penjual (UMKM) wajib dipilih.' }
    }

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertProduct({
      _id: data._id ? canonicalId(data._id) : null,
      name: data.name.trim(),
      slug: data._id ? toSlug(data.name) : toSlug(data.name, true),
      vendorId: Number(canonicalId(data.vendorId)),
      categoryIds: (data.categoryIds || []).map((cid) => Number(canonicalId(cid))).filter(
        (n) => Number.isFinite(n)
      ),
      price: Math.max(0, Number(data.price) || 0),
      stock: Math.max(0, Number(data.stock) || 0),
      description: data.description?.trim() || '',
      isBestSeller: Boolean(data.isBestSeller),
      isPromo: Boolean(data.isPromo),
      promoDiscount: data.isPromo
        ? Math.min(99, Math.max(1, Number(data.promoDiscount) || 10))
        : null,
      image: data.imageAssetId || undefined,
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveProduct error:', error)
    return { success: false, error: error?.message || 'Gagal menyimpan produk.' }
  }
}

/**
 * Simpan / Buat Jasa & Layanan Warga
 */
export async function saveService(data: {
  _id?: string
  name: string
  vendorId: string
  categoryIds: string[]
  price: number
  priceType: 'fixed' | 'starting_from' | 'hourly' | 'negotiable'
  description: string
  isBestSeller: boolean
  isPromo: boolean
  promoDiscount?: number
  imageAssetId?: string
}) {
  try {
    await requireAdminSession()
    if (!data.name.trim() || !data.vendorId) {
      return { success: false, error: 'Nama Jasa dan Penyedia Jasa wajib dipilih.' }
    }

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertService({
      _id: data._id ? canonicalId(data._id) : null,
      name: data.name.trim(),
      slug: data._id ? toSlug(data.name) : toSlug(data.name, true),
      vendorId: Number(canonicalId(data.vendorId)),
      categoryIds: (data.categoryIds || []).map((cid) => Number(canonicalId(cid))).filter(
        (n) => Number.isFinite(n)
      ),
      price: Math.max(0, Number(data.price) || 0),
      priceType: data.priceType || 'starting_from',
      description: data.description?.trim() || '',
      isBestSeller: Boolean(data.isBestSeller),
      isPromo: Boolean(data.isPromo),
      promoDiscount: data.isPromo
        ? Math.min(99, Math.max(1, Number(data.promoDiscount) || 10))
        : null,
      image: data.imageAssetId || undefined,
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveService error:', error)
    return { success: false, error: error?.message || 'Gagal menyimpan layanan jasa.' }
  }
}

/**
 * Simpan / Buat Kategori Produk & Jasa
 */
export async function saveCategory(data: {
  _id?: string
  name: string
  description?: string
  targetType?: 'product' | 'service' | 'all'
  imageAssetId?: string
}) {
  try {
    await requireAdminSession()
    const cleanName = cleanStr(data.name)
    if (!cleanName) {
      return { success: false, error: 'Nama Kategori wajib diisi.' }
    }

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertCategory({
      _id: data._id ? canonicalId(data._id) : null,
      name: cleanName,
      slug: toSlug(cleanName),
      description: cleanStr(data.description),
      targetType: data.targetType || 'product',
      image: data.imageAssetId || undefined,
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveCategory error:', error)
    return { success: false, error: error?.message || 'Gagal menyimpan kategori.' }
  }
}

/**
 * Simpan / Buat Banner Promosi Beranda
 */
export async function saveBanner(data: {
  _id?: string
  title: string
  link?: string
  isActive: boolean
  desktopAssetId?: string
  mobileAssetId?: string
}) {
  try {
    await requireAdminSession()
    if (!data.title.trim()) {
      return { success: false, error: 'Judul Banner wajib diisi.' }
    }

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertBanner({
      _id: data._id ? canonicalId(data._id) : null,
      title: data.title.trim(),
      link: data.link?.trim() || '/products',
      isActive: Boolean(data.isActive),
      imageDesktop: data.desktopAssetId || undefined,
      imageMobile: data.mobileAssetId || undefined,
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveBanner error:', error)
    return { success: false, error: error?.message || 'Gagal menyimpan banner.' }
  }
}

/**
 * Simpan / Buat Info & Pengumuman Kalurahan (Konversi Teks Paragraf ke PortableText Blocks)
 */
export async function saveArticle(data: {
  _id?: string
  title: string
  category: 'pelatihan' | 'pengumuman' | 'panduan'
  publishedAt?: string
  excerpt: string
  bodyText: string
  imageAssetId?: string
}) {
  try {
    await requireAdminSession()
    if (!data.title.trim()) {
      return { success: false, error: 'Judul Info wajib diisi.' }
    }

    const paragraphs = (data.bodyText || '')
      .split(/\n\s*\n|\n/)
      .map((p) => p.trim())
      .filter(Boolean)

    const blocks = (paragraphs.length > 0 ? paragraphs : [data.excerpt || data.title]).map(
      (paragraph) => ({
        _type: 'block',
        _key: Math.random().toString(36).substring(2, 9),
        style: 'normal',
        markDefs: [],
        children: [
          {
            _type: 'span',
            _key: Math.random().toString(36).substring(2, 9),
            text: paragraph,
            marks: [],
          },
        ],
      })
    )

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertArticle({
      _id: data._id ? canonicalId(data._id) : null,
      title: data.title.trim(),
      slug: data._id ? toSlug(data.title) : toSlug(data.title, true),
      category: data.category || 'pengumuman',
      publishedAt: data.publishedAt ? new Date(data.publishedAt) : new Date(),
      excerpt: data.excerpt?.trim() || '',
      content: blocks,
      image: data.imageAssetId || undefined,
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveArticle error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal menyimpan artikel info.',
    }
  }
}

/**
 * Simpan / Buat Layanan Inkubator UMKM & Pengaturan Hero Inkubator
 */
export async function saveIncubatorService(data: {
  _id?: string
  title: string
  description: string
  iconName: string
  order: number
}) {
  try {
    await requireAdminSession()
    if (!data.title.trim()) {
      return { success: false, error: 'Nama Layanan Inkubator wajib diisi.' }
    }

    const repo = await import('@/db/adminRepository')
    const newId = await repo.upsertIncubatorService({
      _id: data._id ? canonicalId(data._id) : null,
      title: data.title.trim(),
      slug: toSlug(data.title),
      description: data.description.trim(),
      iconName: data.iconName.trim() || 'Rocket',
      sortOrder: Number(data.order) || 0,
    })
    return { success: true, _id: newId }
  } catch (error: any) {
    console.error('saveIncubatorService error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal menyimpan layanan inkubator.',
    }
  }
}

export async function saveIncubatorSettings(data: {
  heroTitle?: string
  heroAssetId?: string
}) {
  try {
    await requireAdminSession()
    const repo = await import('@/db/adminRepository')
    await repo.upsertIncubatorSettings({
      heroTitle: data.heroTitle?.trim() || '',
      heroImage: data.heroAssetId || undefined,
    })
    return { success: true }
  } catch (error: any) {
    console.error('saveIncubatorSettings error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal menyimpan pengaturan halaman inkubator.',
    }
  }
}

/**
 * Saklar cepat 1-klik "Tutup Serentak PAWON" (Maintenance / Out of Service) dari Header Admin.
 */
export async function adminToggleOutOfService(isClosed: boolean, reason?: string) {
  await requireAdminSession()
  try {
    const { getAppSettings } = await import('@/db/queries')
    const current = await getAppSettings()
    const updates: Record<string, unknown> = {
      isMaintenance: Boolean(isClosed),
    }
    let effectiveMessage = current.operatingClosedMessage || ''
    if (typeof reason === 'string' && reason.trim()) {
      updates.operatingClosedMessage = reason.trim()
      effectiveMessage = reason.trim()
    } else if (isClosed && !current.operatingClosedMessage?.trim()) {
      updates.operatingClosedMessage =
        'PAWON sedang tutup sementara. Pesanan baru akan dibuka kembali nanti.'
      effectiveMessage = updates.operatingClosedMessage as string
    }
    const repo = await import('@/db/adminRepository')
    await repo.updateAppSettingsRow(updates)
    return {
      success: true,
      isMaintenance: Boolean(isClosed),
      operatingClosedMessage: effectiveMessage,
    }
  } catch (error: any) {
    console.error('adminToggleOutOfService error:', error)
    return { success: false, error: error?.message || 'Gagal mengubah status buka/tutup PAWON.' }
  }
}

/**
 * Hapus ulasan warga oleh Admin & hitung ulang rating rata-rata toko/kurir.
 */
export async function adminDeleteReview(reviewId: string) {
  await requireAdminSession()
  try {
    const id = Number(canonicalId(reviewId))
    if (!Number.isFinite(id)) {
      return { success: false, error: 'ID ulasan tidak valid.' }
    }
    const repo = await import('@/db/adminRepository')
    const rev = await repo.fetchReviewForAdmin(id)
    if (!rev) return { success: true }
    await repo.deleteReviewById(id)

    if (rev.targetType === 'vendor' && rev.vendorId != null) {
      await recalculateTargetRating('vendor', String(rev.vendorId))
    } else if (rev.targetType === 'courier' && rev.courierId != null) {
      await recalculateTargetRating('courier', String(rev.courierId))
    }
    return { success: true }
  } catch (error: any) {
    console.error('adminDeleteReview error:', error)
    return { success: false, error: error?.message || 'Gagal menghapus ulasan.' }
  }
}

export async function fetchActivityLogsAction(params?: {
  page?: number
  pageSize?: number
  search?: string
}) {
  await requireAdminSession()
  try {
    const { fetchRecentActivityLogs } = await import('@/lib/activityLogger')
    const data = await fetchRecentActivityLogs(params)
    return { success: true, data }
  } catch (error: any) {
    console.error('fetchActivityLogsAction error:', error)
    return { success: false, error: error?.message || 'Gagal memuat log aktivitas.', data: [] }
  }
}
