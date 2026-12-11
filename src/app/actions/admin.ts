'use server'

import { createClient } from 'next-sanity'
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
  buildBuyerStatusMessage,
  buildCourierOfferMessage,
  buildCourierNextStepMessage,
  buildAdminProgressLogMessage,
  WaItemSummary,
} from '@/sanity/lib/whatsapp'
import { APP_SETTINGS_QUERY } from '@/sanity/lib/queries'
import { pickNextRoundRobinCourier } from '@/lib/courierAssigner'
import { notifyVendorsGrouped } from '@/lib/orderNotifications'
import { computeOrderEtaInfo } from '@/lib/orderEta'
import { resolveLocationPoint } from '@/lib/shippingCalculator'
import { sanitizeSlug } from '@/lib/slug'
import {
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

const writeClient = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
  apiVersion: '2026-02-01',
  useCdn: false,
  token: process.env.SANITY_API_WRITE_TOKEN,
})

function canonicalId(id: string): string {
  return id.replace(/^drafts\./, '')
}

async function purgeDraft(id: string) {
  const clean = canonicalId(id)
  try {
    await writeClient.delete(`drafts.${clean}`)
  } catch {
    // Ignore if no draft exists
  }
}

function cleanStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : val == null ? '' : String(val).trim()
}

function toSlug(input: string, withSuffix = false): string {
  return sanitizeSlug(cleanStr(input), withSuffix)
}

/**
 * Verifikasi PIN Login Dasbor Admin (/admin) terhadap Sanity appSettings
 */
export async function verifyAdminPin(
  pinInput: string
): Promise<{ success: true; sessionToken: string } | { success: false; error: string }> {
  try {
    const settings = await writeClient.fetch(
      `*[_type == "appSettings"] | order(_updatedAt desc)[0]{adminPin}`,
      {},
      { cache: 'no-store' }
    )
    const activePin = settings?.adminPin?.trim() || '12341'
    if (pinInput.trim() === activePin) {
      return await issueAdminSession()
    }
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
 * Kompatibilitas mundur untuk fetchAllOrders
 */
export async function fetchAllOrders() {
  await requireAdminSession()
  try {
    const query = `*[_type == "order" && !(_id in path("drafts.**"))] | order(_createdAt desc) {
      _id,
      orderNumber,
      orderCategory,
      _createdAt,
      _updatedAt,
      customerName,
      customerPhone,
      deliveryAddress,
      totalAmount,
      shippingFee,
      shippingDistanceKm,
      isDistanceBasedShipping,
      paymentMethod,
      paymentStatus,
      status,
      courierOfferedAt,
      courierNotes,
      autoResolutionReason,
      cancellationReason,
      refundRequestedAt,
      refundedAt,
      refundNote,
      completedAt,
      productSubtotal,
      courierCommissionAmount,
      kalurahanFeeAmount,
      exceededFloatCash,
      settlementId,
      serviceDate,
      "serviceItem": coalesce(
        serviceItem->{
          _id,
          name,
          price,
          "vendorName": vendor->name,
          "vendorPhone": vendor->phone
        },
        select(defined(serviceNameSnapshot) => {
          "_id": null,
          "name": serviceNameSnapshot,
          "price": productSubtotal,
          "vendorName": vendorNameSnapshot,
          "vendorPhone": null
        })
      ),
      items[]{
        _key,
        quantity,
        price,
        note,
        "product": coalesce(
          product->{
            _id,
            name,
            "vendorName": vendor->name,
            "vendorPhone": vendor->phone
          },
          select(defined(productNameSnapshot) => {
            "_id": null,
            "name": productNameSnapshot,
            "vendorName": vendorNameSnapshot,
            "vendorPhone": null
          })
        )
      },
      "courier": coalesce(
        courier->{
          _id,
          name,
          phone
        },
        select(defined(courierNameSnapshot) => {
          "_id": null,
          "name": courierNameSnapshot,
          "phone": null
        })
      )
    }`
    const orders = await writeClient.fetch(query, {}, { cache: 'no-store' })
    return { success: true, data: orders }
  } catch (error) {
    console.error('Error fetching orders:', error)
    return { success: false, error: 'Gagal memuat daftar pesanan.' }
  }
}

/**
 * Memuat seluruh data 6 Tab Pusat Kendali Admin sekaligus (Zero-Cache, Published SSOT)
 */
export async function fetchAdminDashboardData() {
  await requireAdminSession()
  try {
    // Auto-heal orphan draft vendors created by legacy registerVendor
    try {
      const draftVendors = await writeClient.fetch(
        `*[_type == "vendor" && _id in path("drafts.**")]`,
        {},
        { cache: 'no-store' }
      )
      if (Array.isArray(draftVendors) && draftVendors.length > 0) {
        for (const dv of draftVendors) {
          const pubId = canonicalId(dv._id)
          await writeClient.createIfNotExists({ ...dv, _id: pubId })
          await writeClient.delete(dv._id).catch(() => {})
        }
      }
    } catch {
      // Ignore if mock/read-only
    }

    const [
      ordersRes,
      vendors,
      couriers,
      customers,
      products,
      services,
      categories,
      banners,
      articles,
      incubatorServices,
      incubatorSettings,
      rawAppSettings,
      courierSettlements,
      reviews,
    ] = await Promise.all([
      fetchAllOrders(),
      writeClient.fetch(
        `*[_type == "vendor" && !(_id in path("drafts.**"))] | order(_createdAt desc) {
          _id,
          name,
          "slug": slug.current,
          phone,
          pin,
          address,
          description,
          businessType,
          isOpen,
          closingMessage,
          isVerified,
          latitude,
          longitude,
          ratingAvg,
          ratingCount,
          "logoAssetId": logo.asset._ref,
          "logoUrl": logo.asset->url
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "courier" && !(_id in path("drafts.**"))] | order(_createdAt desc) {
          _id,
          name,
          phone,
          address,
          dusun,
          latitude,
          longitude,
          pin,
          isActive,
          status,
          statusMessage,
          customFloatCash,
          isSettlementBlocked,
          settlementBlockedReason,
          lastSettledAt,
          vehicleInfo,
          plateNumber,
          ratingAvg,
          ratingCount,
          "photoAssetId": photo.asset._ref,
          "photoUrl": photo.asset->url
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "customer" && !(_id in path("drafts.**"))] | order(_createdAt desc) {
          _id,
          name,
          phone,
          address,
          pin,
          isVerified,
          successfulOrders,
          failedOrders
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "product" && !(_id in path("drafts.**"))] | order(_createdAt desc) {
          _id,
          name,
          "slug": slug.current,
          price,
          stock,
          description,
          isBestSeller,
          isPromo,
          promoDiscount,
          "vendorId": vendor._ref,
          "vendorName": vendor->name,
          "categoryIds": categories[]._ref,
          "imageAssetId": image.asset._ref,
          "imageUrl": image.asset->url
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "service" && !(_id in path("drafts.**"))] | order(_createdAt desc) {
          _id,
          name,
          "slug": slug.current,
          price,
          priceType,
          description,
          isBestSeller,
          isPromo,
          promoDiscount,
          "vendorId": vendor._ref,
          "vendorName": vendor->name,
          "categoryIds": categories[]._ref,
          "imageAssetId": image.asset._ref,
          "imageUrl": image.asset->url
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "category" && !(_id in path("drafts.**"))] | order(name asc) {
          _id,
          name,
          "slug": slug.current,
          description,
          targetType,
          "imageAssetId": image.asset._ref,
          "imageUrl": image.asset->url
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "banner" && !(_id in path("drafts.**"))] | order(_createdAt desc) {
          _id,
          title,
          link,
          isActive,
          "desktopAssetId": imageDesktop.asset._ref,
          "desktopUrl": imageDesktop.asset->url,
          "mobileAssetId": imageMobile.asset._ref,
          "mobileUrl": imageMobile.asset->url
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "article" && !(_id in path("drafts.**"))] | order(publishedAt desc) {
          _id,
          title,
          "slug": slug.current,
          publishedAt,
          category,
          excerpt,
          content,
          "imageAssetId": image.asset._ref,
          "imageUrl": image.asset->url
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "incubatorService" && !(_id in path("drafts.**"))] | order(order asc) {
          _id,
          title,
          "slug": slug.current,
          description,
          iconName,
          order
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "incubatorSettings"] | order(_updatedAt desc)[0] {
          _id,
          heroTitle,
          "heroAssetId": heroImage.asset._ref,
          "heroImageUrl": heroImage.asset->url
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "appSettings"] | order(_updatedAt desc)[0] {
          _id,
          siteName,
          adminPhone,
          adminPin,
          defaultShippingFee,
          courierCommissionAmount,
          kalurahanFeeAmount,
          defaultCourierFloatCash,
          dailySettlementCutoffHour,
          maxSettlementDelayHours,
          financeLedgerStartedAt,
          isMaintenance,
          isOperatingHoursEnabled,
          operatingOpenHour,
          operatingCloseHour,
          operatingClosedMessage,
          isDistanceShippingEnabled,
          shippingBaseKm,
          shippingExtraFeePerKm,
          shippingMaxFee,
          isQrisEnabled,
          qrisMerchantName,
          qrisNmid,
          qrisStaticPayload,
          isSopAutoEnabled,
          sopPendingCancelHours,
          sopStuckWarningHours,
          sopDeliveredCompleteHours,
          sopProcessingCancelHours,
          sopCourierTimeoutMinutes,
          sopQrisTimeoutMinutes,
          estimatedPrepMinutes,
          estimatedDeliveryMinutes,
          sopLastRunAt
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "courierSettlement" && !(_id in path("drafts.**"))] | order(cutoffAt desc)[0..100] {
          _id,
          periodKey,
          "courierId": courier._ref,
          courierName,
          courierPhone,
          cutoffAt,
          dueAt,
          openingFloatCash,
          orderCount,
          orderNumbers,
          codOrderTotal,
          qrisOrderTotal,
          sellerCashPaid,
          courierCommissionTotal,
          kalurahanFeeTotal,
          endingCashInHand,
          kurirOutOfPocket,
          netContinueNextDay,
          netFullClose,
          settlementMode,
          status,
          settledAt,
          settledAmount,
          notes
        }`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "review" && !(_id in path("drafts.**"))] | order(_createdAt desc)[0..100] {
          _id,
          orderNumber,
          targetType,
          reviewerName,
          rating,
          comment,
          _createdAt,
          "vendorId": vendor._ref,
          "vendorName": vendor->name,
          "courierId": courier._ref,
          "courierName": courier->name
        }`,
        {},
        { cache: 'no-store' }
      ),
    ])

    const appSettings = {
      _id: rawAppSettings?._id || 'appSettings',
      siteName: rawAppSettings?.siteName || 'PAWON PONDOKREJO',
      adminPhone: rawAppSettings?.adminPhone || '+62895325586281',
      adminPin: rawAppSettings?.adminPin || '12341',
      defaultShippingFee: rawAppSettings?.defaultShippingFee ?? 6000,
      courierCommissionAmount: rawAppSettings?.courierCommissionAmount ?? 4000,
      kalurahanFeeAmount: rawAppSettings?.kalurahanFeeAmount ?? 2000,
      defaultCourierFloatCash: rawAppSettings?.defaultCourierFloatCash ?? 100000,
      dailySettlementCutoffHour: rawAppSettings?.dailySettlementCutoffHour ?? 16,
      maxSettlementDelayHours: rawAppSettings?.maxSettlementDelayHours ?? 48,
      financeLedgerStartedAt: rawAppSettings?.financeLedgerStartedAt || null,
      isMaintenance: Boolean(rawAppSettings?.isMaintenance),
      isOperatingHoursEnabled: Boolean(rawAppSettings?.isOperatingHoursEnabled),
      operatingOpenHour: Number(rawAppSettings?.operatingOpenHour ?? 7),
      operatingCloseHour: Number(rawAppSettings?.operatingCloseHour ?? 16),
      operatingClosedMessage: rawAppSettings?.operatingClosedMessage || '',
      isDistanceShippingEnabled: Boolean(rawAppSettings?.isDistanceShippingEnabled),
      shippingBaseKm: Number(rawAppSettings?.shippingBaseKm ?? 2),
      shippingExtraFeePerKm: Number(rawAppSettings?.shippingExtraFeePerKm ?? 2000),
      shippingMaxFee: Number(rawAppSettings?.shippingMaxFee ?? 15000),
      isQrisEnabled: rawAppSettings?.isQrisEnabled !== false,
      qrisMerchantName: rawAppSettings?.qrisMerchantName || 'PAWON PONDOKREJO',
      qrisNmid: rawAppSettings?.qrisNmid || 'ID1026654710957',
      qrisStaticPayload: rawAppSettings?.qrisStaticPayload || DEFAULT_PAWON_STATIC_QRIS,
      isSopAutoEnabled: rawAppSettings?.isSopAutoEnabled !== false,
      sopPendingCancelHours: Number(rawAppSettings?.sopPendingCancelHours) || 24,
      sopStuckWarningHours: Number(rawAppSettings?.sopStuckWarningHours) || 4,
      sopDeliveredCompleteHours:
        Number(rawAppSettings?.sopDeliveredCompleteHours) || 24,
      sopProcessingCancelHours:
        Number(rawAppSettings?.sopProcessingCancelHours) || 48,
      sopCourierTimeoutMinutes:
        Number(rawAppSettings?.sopCourierTimeoutMinutes) || 5,
      sopQrisTimeoutMinutes:
        Number(rawAppSettings?.sopQrisTimeoutMinutes) || 20,
      estimatedPrepMinutes:
        Number(rawAppSettings?.estimatedPrepMinutes) || 15,
      estimatedDeliveryMinutes:
        Number(rawAppSettings?.estimatedDeliveryMinutes) || 20,
      sopLastRunAt: rawAppSettings?.sopLastRunAt || null,
    }

    return {
      success: true,
      data: {
        orders: ordersRes.data || [],
        vendors: vendors || [],
        couriers: couriers || [],
        customers: customers || [],
        products: products || [],
        services: services || [],
        categories: categories || [],
        banners: banners || [],
        articles: articles || [],
        incubatorServices: incubatorServices || [],
        incubatorSettings: incubatorSettings || null,
        courierSettlements: courierSettlements || [],
        reviews: reviews || [],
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

/**
 * Upload file gambar ke Sanity Asset Storage
 */
export async function uploadAdminImage(formData: FormData) {
  await requireAdminSession()
  try {
    const file = formData.get('file') as File
    if (!file) return { success: false, error: 'File gambar tidak ditemukan.' }

    const asset = await writeClient.assets.upload('image', file, {
      filename: file.name,
    })

    return {
      success: true,
      assetId: asset._id,
      url: asset.url,
    }
  } catch (error: any) {
    console.error('uploadAdminImage error:', error)
    return {
      success: false,
      error: error?.message || 'Gagal mengunggah gambar ke Sanity.',
    }
  }
}

function isSanityReferenceError(err: unknown): boolean {
  const e = err as { statusCode?: number; message?: string; details?: { type?: string } } | null
  if (!e) return false
  if (e.statusCode === 409) return true
  const msg = String(e.message || '').toLowerCase()
  return (
    msg.includes('cannot be deleted') ||
    msg.includes('referencing') ||
    msg.includes('reference') ||
    e.details?.type === 'documentHasReferrersError'
  )
}

function isSanityNotFoundError(err: unknown): boolean {
  const e = err as { statusCode?: number; message?: string } | null
  if (!e) return false
  if (e.statusCode === 404) return true
  return String(e.message || '').toLowerCase().includes('not found')
}

async function deleteWithDraftSafe(id: string) {
  const clean = canonicalId(id)
  const targets = [clean, `drafts.${clean}`]
  for (const t of targets) {
    try {
      await writeClient.delete(t)
    } catch (err) {
      if (isSanityNotFoundError(err)) continue
      throw err
    }
  }
}

async function detachCatalogRefsFromOrders(
  catalogDocs: Array<{ _id: string; _type: string; name?: string; vendorName?: string }>
) {
  if (!catalogDocs.length) return
  const ids = catalogDocs.flatMap((d) => {
    const c = canonicalId(d._id)
    return [c, `drafts.${c}`]
  })
  const byId = new Map<string, { name?: string; vendorName?: string }>()
  for (const d of catalogDocs) {
    const c = canonicalId(d._id)
    byId.set(c, { name: d.name, vendorName: d.vendorName })
    byId.set(`drafts.${c}`, { name: d.name, vendorName: d.vendorName })
  }

  const orders = await writeClient.fetch<
    Array<{
      _id: string
      serviceItem?: { _ref?: string }
      items?: Array<{ _key: string; product?: { _ref?: string }; productNameSnapshot?: string; vendorNameSnapshot?: string }>
    }>
  >(
    `*[_type == "order" && references($ids)]{
      _id,
      serviceItem,
      items[]{ _key, product, productNameSnapshot, vendorNameSnapshot }
    }`,
    { ids }
  )

  for (const ord of orders) {
    const patch = writeClient.patch(ord._id)
    let changed = false

    if (ord.serviceItem?._ref && byId.has(ord.serviceItem._ref)) {
      const meta = byId.get(ord.serviceItem._ref)!
      patch.set({
        serviceNameSnapshot: `${meta.name || 'Jasa'} (Arsip)`,
        ...(meta.vendorName ? { vendorNameSnapshot: meta.vendorName } : {}),
      })
      patch.unset(['serviceItem'])
      changed = true
    }

    if (Array.isArray(ord.items) && ord.items.some((it) => it.product?._ref && byId.has(it.product._ref))) {
      const nextItems = ord.items.map((it) => {
        if (it.product?._ref && byId.has(it.product._ref)) {
          const meta = byId.get(it.product._ref)!
          const { product: _removed, ...rest } = it
          return {
            ...rest,
            productNameSnapshot: it.productNameSnapshot || `${meta.name || 'Produk'} (Arsip)`,
            ...(meta.vendorName && !it.vendorNameSnapshot ? { vendorNameSnapshot: meta.vendorName } : {}),
          }
        }
        return it
      })
      patch.set({ items: nextItems })
      changed = true
    }

    if (changed) {
      await patch.commit()
    }
  }
}

/**
 * Hapus dokumen beserta draft bayangannya (Zero-Draft Delete).
 * Jika terhalang referensi Sanity dan `force !== true`, kembalikan `requiresForce: true`.
 * Jika `force === true`, lepaskan referensi pada order/settlement sambil menyimpan snapshot nama agar histori transaksi tetap utuh.
 */
export async function adminDeleteDocument(docId: string, options?: { force?: boolean }) {
  await requireAdminSession()
  try {
    const clean = canonicalId(docId)
    if (!options?.force) {
      try {
        await deleteWithDraftSafe(clean)
        return { success: true }
      } catch (err) {
        if (isSanityReferenceError(err)) {
          const refCount = await writeClient.fetch<number>(
            `count(*[references($clean) || references($draft)])`,
            { clean, draft: `drafts.${clean}` }
          )
          return {
            success: false,
            requiresForce: true,
            refCount,
            error: `Tidak bisa dihapus langsung karena masih terhubung ke ${refCount} data lain (produk, jasa, atau riwayat transaksi).`,
          }
        }
        throw err
      }
    }

    // Mode Hapus Paksa (Pertahankan Histori Transaksi)
    const targetDoc = await writeClient.fetch<{
      _id: string
      _type: string
      name?: string
      title?: string
      vendorName?: string
    } | null>(
      `*[_id in [$clean, $draft]][0]{ _id, _type, name, title, "vendorName": vendor->name }`,
      { clean, draft: `drafts.${clean}` }
    )

    if (!targetDoc) {
      return { success: true }
    }

    const docIds = [clean, `drafts.${clean}`]

    if (targetDoc._type === 'vendor') {
      const catalogDocs = await writeClient.fetch<
        Array<{ _id: string; _type: string; name?: string; vendorName?: string }>
      >(
        `*[_type in ["product", "service"] && vendor._ref in $docIds]{ _id, _type, name, "vendorName": $vName }`,
        { docIds, vName: targetDoc.name || 'UMKM' }
      )
      await detachCatalogRefsFromOrders(catalogDocs)
      for (const item of catalogDocs) {
        await deleteWithDraftSafe(item._id)
      }
      await deleteWithDraftSafe(clean)
      return { success: true, detachedOrders: true }
    }

    if (targetDoc._type === 'product' || targetDoc._type === 'service') {
      await detachCatalogRefsFromOrders([targetDoc])
      await deleteWithDraftSafe(clean)
      return { success: true, detachedOrders: true }
    }

    if (targetDoc._type === 'courier') {
      const refOrders = await writeClient.fetch<Array<{ _id: string }>>(
        `*[_type == "order" && courier._ref in $docIds]{ _id }`,
        { docIds }
      )
      for (const ord of refOrders) {
        await writeClient
          .patch(ord._id)
          .set({ courierNameSnapshot: `${targetDoc.name || 'Kurir'} (Arsip)` })
          .unset(['courier'])
          .commit()
      }
      const refSettlements = await writeClient.fetch<Array<{ _id: string }>>(
        `*[_type == "courierSettlement" && courier._ref in $docIds]{ _id }`,
        { docIds }
      )
      for (const st of refSettlements) {
        await writeClient
          .patch(st._id)
          .set({ courierNameSnapshot: `${targetDoc.name || 'Kurir'} (Arsip)` })
          .unset(['courier'])
          .commit()
      }
      await deleteWithDraftSafe(clean)
      return { success: true, detachedOrders: true }
    }

    if (targetDoc._type === 'customer') {
      const refOrders = await writeClient.fetch<Array<{ _id: string }>>(
        `*[_type == "order" && customer._ref in $docIds]{ _id }`,
        { docIds }
      )
      for (const ord of refOrders) {
        await writeClient.patch(ord._id).unset(['customer']).commit()
      }
      await deleteWithDraftSafe(clean)
      return { success: true, detachedOrders: true }
    }

    if (targetDoc._type === 'category') {
      const refItems = await writeClient.fetch<Array<{ _id: string }>>(
        `*[_type in ["product", "service"] && references($docIds)]{ _id }`,
        { docIds }
      )
      for (const item of refItems) {
        await writeClient
          .patch(item._id)
          .unset([`categories[_ref=="${clean}"]`, `categories[_ref=="drafts.${clean}"]`])
          .commit()
      }
      await deleteWithDraftSafe(clean)
      return { success: true }
    }

    await deleteWithDraftSafe(clean)
    return { success: true }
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
  adminPin: string
  defaultShippingFee: number
  courierCommissionAmount?: number
  kalurahanFeeAmount?: number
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
  isQrisEnabled: boolean
  qrisMerchantName: string
  qrisNmid: string
  qrisStaticPayload: string
  isSopAutoEnabled?: boolean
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
    const rawExisting = await writeClient.fetch(
      `*[_type == "appSettings"]{_id, sopLastRunAt, financeLedgerStartedAt}`,
      {},
      { cache: 'no-store' }
    )
    const existingDocs = Array.isArray(rawExisting)
      ? rawExisting
      : rawExisting
        ? [rawExisting]
        : []
    const primaryId =
      existingDocs
        .map((d: any) => canonicalId(d._id))
        .find((id: string) => id === 'appSettings') ||
      (existingDocs[0]?._id ? canonicalId(existingDocs[0]._id) : 'appSettings')

    const rawPhoneInput = (data.adminPhone || '+62895325586281').trim()
    const hasPlus = rawPhoneInput.startsWith('+')
    let normalizedPhone = rawPhoneInput.replace(/\D/g, '')
    if (normalizedPhone.startsWith('0')) {
      normalizedPhone = '62' + normalizedPhone.slice(1)
    }
    const finalAdminPhone = normalizedPhone
      ? (hasPlus ? `+${normalizedPhone}` : normalizedPhone)
      : '+62895325586281'

    const shippingFeeVal = Math.max(0, Number(data.defaultShippingFee) ?? 6000)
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

    const docToSave: { _id: string; _type: string; [key: string]: any } = {
      _id: primaryId,
      _type: 'appSettings',
      siteName: data.siteName.trim() || 'PAWON PONDOKREJO',
      adminPhone: finalAdminPhone,
      adminPin: data.adminPin.trim() || '12341',
      defaultShippingFee: shippingFeeVal,
      courierCommissionAmount: commissionVal,
      kalurahanFeeAmount: kalurahanVal,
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
      shippingBaseKm: Math.max(0.5, Number(data.shippingBaseKm ?? 2)),
      shippingExtraFeePerKm: Math.max(0, Number(data.shippingExtraFeePerKm ?? 2000)),
      shippingMaxFee: Math.max(shippingFeeVal, Number(data.shippingMaxFee ?? 15000)),
      isQrisEnabled: Boolean(data.isQrisEnabled),
      qrisMerchantName:
        data.qrisMerchantName.trim().slice(0, 25) ||
        parsed.summary?.merchantName ||
        'PAWON PONDOKREJO',
      qrisNmid:
        data.qrisNmid.trim() || parsed.summary?.nmid || 'ID1026654710957',
      qrisStaticPayload: cleanPayload,
      isSopAutoEnabled: data.isSopAutoEnabled !== false,
      sopPendingCancelHours: Math.max(1, Number(data.sopPendingCancelHours) || 24),
      sopStuckWarningHours: Math.max(1, Number(data.sopStuckWarningHours) || 4),
      sopDeliveredCompleteHours: Math.max(
        1,
        Number(data.sopDeliveredCompleteHours) || 24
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

    const existingLastRun = existingDocs.find((d: any) => d.sopLastRunAt)?.sopLastRunAt
    if (existingLastRun) {
      docToSave.sopLastRunAt = existingLastRun
    }
    const existingLedgerStart = existingDocs.find((d: any) => d.financeLedgerStartedAt)?.financeLedgerStartedAt
    if (existingLedgerStart) {
      docToSave.financeLedgerStartedAt = existingLedgerStart
    }

    await writeClient.createOrReplace(docToSave)
    await purgeDraft(primaryId)

    // Bersihkan dokumen duplikat atau draft sisa di Sanity Studio agar SSOT
    if (existingDocs && existingDocs.length > 1) {
      for (const d of existingDocs) {
        if (d._id !== primaryId) {
          await writeClient.delete(d._id).catch(() => {})
        }
      }
    }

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

    const [order, courierDoc, settings] = await Promise.all([
      writeClient.fetch<any>(
        `*[_type == "order" && _id == $id][0]{
          _id, _rev, orderNumber, orderCategory, customerName, customerPhone, deliveryAddress,
          totalAmount, productSubtotal, paymentMethod, paymentStatus, status,
          processingAt, acceptedAt, courierOfferedAt,
          courier->{ _id, name, phone },
          items[]{
            quantity,
            price,
            note,
            product->{
              _id,
              name,
              vendor->{ _id, name, phone, address, latitude, longitude }
            }
          }
        }`,
        { id: cleanId },
        { cache: 'no-store' }
      ),
      writeClient.fetch<any>(
        `*[_type == "courier" && _id == $cid][0]{ _id, name, phone, vehicleInfo, plateNumber }`,
        { cid: cleanCourierId },
        { cache: 'no-store' }
      ),
      writeClient.fetch(APP_SETTINGS_QUERY, {}, { cache: 'no-store' }),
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
      courier: { _type: 'reference', _ref: cleanCourierId },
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

    let lockPatch: any = writeClient.patch(cleanId)
    if (order._rev && typeof lockPatch.ifRevisionId === 'function') {
      lockPatch = lockPatch.ifRevisionId(order._rev)
    }
    try {
      await lockPatch.set(patchFields).commit()
    } catch (patchErr: any) {
      const msg = String(patchErr?.message || '')
      if (msg.includes('revision') || msg.includes('conflict') || patchErr?.statusCode === 409) {
        return {
          success: false,
          error: 'Pesanan baru saja diperbarui kurir atau sistem. Muat ulang data lalu coba lagi.',
        }
      }
      throw patchErr
    }
    await purgeDraft(cleanId)

    await writeClient
      .patch(cleanCourierId)
      .set({ lastAssignedAt: nowIso })
      .commit()
      .catch(() => {})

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
      cleanItems.reduce(
        (sum, it) => sum + (Number(it.price) || 0) * (Number(it.quantity) || 0),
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
      })
    )

    // 2. Kabari kurir lama bila sebelumnya sedang memegang penawaran / giliran
    const oldCourierId = order.courier?._id ? canonicalId(order.courier._id) : ''
    if (oldCourierId && oldCourierId !== cleanCourierId && order.courier?.phone) {
      await sendWhatsAppNotification(
        order.courier.phone,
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
      price: i.price || 0,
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
        adminPhone,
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
      await writeClient
        .patch(cleanId)
        .set({ courierNotes: params.courierNotes })
        .commit()
    }
    await purgeDraft(cleanId)

    const res = await updateOrderStatus(
      params.orderNumber,
      params.actionMode,
      'Dikonfirmasi via Pusat Kendali Admin',
      params.courierId || undefined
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
      updates.courier = { _type: 'reference', _ref: canonicalId(params.courierId) }
      updates.courierOfferedAt = null
    }
    if (
      ['accepted', 'shipped', 'delivering', 'delivered', 'completed', 'cancelled'].includes(
        params.status
      )
    ) {
      updates.courierOfferedAt = null
    }

    await writeClient.patch(cleanId).set(updates).commit()
    await purgeDraft(cleanId)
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
    const [order, settings] = await Promise.all([
      writeClient.fetch<any>(
        `*[_type == "order" && _id == $id][0]{
          _id, _rev, orderNumber, customerName, customerPhone, deliveryAddress,
          paymentMethod, paymentStatus, status, totalAmount, productSubtotal,
          rejectedCourierIds, estimatedPrepMinutes, estimatedDeliveryMinutes,
          items[]{
            quantity,
            price,
            note,
            product->{
              _id,
              name,
              vendor->{ _id, name, phone, address, latitude, longitude }
            }
          }
        }`,
        { id: cleanId },
        { cache: 'no-store' }
      ),
      writeClient.fetch(APP_SETTINGS_QUERY, {}, { cache: 'no-store' }),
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
    const adminPhone = settings?.adminPhone || '+62895325586281'
    const nowIso = new Date().toISOString()

    const makeLockPatch = () => {
      let patch: any = writeClient.patch(cleanId)
      if (order._rev && typeof patch.ifRevisionId === 'function') {
        patch = patch.ifRevisionId(order._rev)
      }
      return patch
    }

    if (params.mode === 'refund') {
      if (order.paymentStatus === 'refunded') {
        return { success: false, error: 'Pesanan ini sudah berstatus direfund.' }
      }
      const refundNote =
        cleanStr(params.note) ||
        'Dana QRIS terkonfirmasi masuk setelah pesanan batal otomatis (perlu refund).'

      await makeLockPatch()
        .set({
          paymentStatus: 'refund_pending',
          refundRequestedAt: nowIso,
          refundNote,
          courierOfferedAt: null,
        })
        .commit()
      await purgeDraft(cleanId)

      if (order.customerPhone) {
        await sendWhatsAppNotification(
          order.customerPhone,
          buildBuyerStatusMessage({
            baseUrl,
            orderNumber: order.orderNumber,
            customerName: order.customerName || 'Warga',
            headline: 'DANA QRIS DITEMUKAN - PROSES REFUND',
            body: `Dana QRIS sebesar Rp${Math.round(order.totalAmount || 0).toLocaleString('id-ID')} sudah tercatat oleh Admin setelah batas waktu pesanan berakhir. Dana Anda masuk antrean refund dan akan segera dikembalikan oleh Admin PAWON Pondokrejo.`,
          })
        )
      }

      return {
        success: true,
        message: 'Pembayaran QRIS dicatat dan masuk daftar Perlu Refund Admin.',
      }
    }

    // mode === 'proceed'
    const vendorOrigins = (order.items || [])
      .map((i: any) => i.product?.vendor)
      .filter(Boolean)
    const rr = await pickNextRoundRobinCourier(
      writeClient,
      [],
      params.courierId ? canonicalId(params.courierId) : undefined,
      { vendorPoints: vendorOrigins }
    )
    const estimatedPrepMinutes = Math.max(
      1,
      Number(order.estimatedPrepMinutes || settings?.estimatedPrepMinutes) || 15
    )
    const estimatedDeliveryMinutes = Math.max(
      1,
      Number(order.estimatedDeliveryMinutes || settings?.estimatedDeliveryMinutes) || 20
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

    let recoverPatch = makeLockPatch().set(patchFields)
    if (rr.courier) {
      recoverPatch = makeLockPatch().set({
        ...patchFields,
        courier: { _type: 'reference', _ref: rr.courier._id },
      })
    } else {
      recoverPatch = recoverPatch.unset(['courier'])
    }
    await recoverPatch.commit()
    await purgeDraft(cleanId)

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
      price: i.price || 0,
      note: i.note,
      vendorId: i.product?.vendor?._id,
      vendorName: i.product?.vendor?.name,
      vendorPhone: i.product?.vendor?.phone,
    }))
    const sellerSubtotal =
      Number(order.productSubtotal) ||
      cleanItems.reduce(
        (sum, it) => sum + (Number(it.price) || 0) * (Number(it.quantity) || 0),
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

    const sellerNames = await notifyVendorsGrouped(
      baseUrl,
      order.orderNumber,
      order.customerName || 'Warga',
      queuedCourierName,
      enrichedForSeller,
      adminPhone,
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
        })
      )
    }

    await sendWhatsAppNotification(
      adminPhone,
      buildAdminProgressLogMessage({
        orderNumber: order.orderNumber,
        customerName: order.customerName || 'Warga',
        stageLabel: 'Pesanan QRIS Dipulihkan Admin',
        detail: `Penjual: ${sellerNames.join(', ') || '-'}. Kurir giliran: ${queuedCourierName || 'Belum ada kurir aktif'}.`,
      })
    )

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
    const order = await writeClient.fetch<any>(
      `*[_type == "order" && _id == $id][0]{
        _id, _rev, orderNumber, customerName, customerPhone, paymentMethod, paymentStatus, totalAmount
      }`,
      { id: cleanId },
      { cache: 'no-store' }
    )

    if (!order) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }
    if (order.paymentMethod !== 'qris') {
      return { success: false, error: 'Hanya pesanan QRIS yang memiliki alur refund dana.' }
    }
    if (order.paymentStatus === 'refunded') {
      return { success: false, error: 'Refund pesanan ini sudah ditandai selesai sebelumnya.' }
    }

    const nowIso = new Date().toISOString()
    const refundNote =
      cleanStr(params.refundNote) || 'Dana QRIS telah dikembalikan ke pembeli oleh Admin.'

    let patch: any = writeClient.patch(cleanId)
    if (order._rev && typeof patch.ifRevisionId === 'function') {
      patch = patch.ifRevisionId(order._rev)
    }
    await patch
      .set({
        paymentStatus: 'refunded',
        refundedAt: nowIso,
        refundNote,
      })
      .commit()
    await purgeDraft(cleanId)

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
          body: `Pengembalian dana QRIS untuk pesanan ${order.orderNumber} sebesar Rp${Math.round(order.totalAmount || 0).toLocaleString('id-ID')} telah diproses Admin PAWON Pondokrejo (${refundNote}).`,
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
  return await updateOrderStatus(orderNumber, newStatus, note)
}

/**
 * Menjalankan sinkronisasi tutup buku harian jam 16.00 WIB dan batas 2x24 jam secara manual dari Admin
 */
export async function syncCourierSettlementsAction() {
  await requireAdminSession()
  try {
    const res = await syncDailyCourierSettlements({ dryRun: false })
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
    const nowIso = new Date().toISOString()

    const [rawSettings, courier] = await Promise.all([
      writeClient.fetch(
        `*[_type == "appSettings"] | order(_updatedAt desc)[0]`,
        {},
        { cache: 'no-store' }
      ),
      writeClient.fetch(
        `*[_type == "courier" && _id == $id][0]{ _id, name, phone, customFloatCash }`,
        { id: cleanCourierId },
        { cache: 'no-store' }
      ),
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
      const existing = await writeClient.fetch(
        `*[_type == "courierSettlement" && _id == $sid][0]`,
        { sid: params.settlementId },
        { cache: 'no-store' }
      )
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

      await writeClient
        .patch(existing._id)
        .set({
          status: 'settled',
          settlementMode: params.mode,
          settledAt: nowIso,
          settledAmount,
          notes: params.notes?.trim() || '',
        })
        .commit()
    } else {
      // Penyelesaian langsung untuk transaksi hari berjalan sebelum tutup buku 16.00 WIB
      const openOrders = await writeClient.fetch(
        `*[_type == "order" && !(_id in path("drafts.**")) && courier._ref == $cid && status == "completed" && orderCategory != "service" && !defined(settlementId)]{
          _id, orderNumber, paymentMethod, totalAmount, shippingFee,
          productSubtotal, courierCommissionAmount, kalurahanFeeAmount, exceededFloatCash,
          completedAt, _updatedAt, _createdAt, items[]{ quantity, price }
        }`,
        { cid: cleanCourierId },
        { cache: 'no-store' }
      )

      const matchedOrders = (openOrders || []).filter((ord: any) => {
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

      const docId = `settlement-${cleanCourierId}-${usedPeriodKey}`
      const cutoffAt = wibDateHourToIso(usedPeriodKey, finConfig.dailySettlementCutoffHour)
      const dueAt = new Date(
        new Date(cutoffAt).getTime() + finConfig.maxSettlementDelayHours * 3600000
      ).toISOString()

      await writeClient.createOrReplace({
        _id: docId,
        _type: 'courierSettlement',
        periodKey: usedPeriodKey,
        courier: { _type: 'reference', _ref: cleanCourierId },
        courierName: courier.name || 'Kurir PAWON',
        courierPhone: courier.phone || '',
        cutoffAt,
        dueAt,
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
        status: 'settled',
        settledAt: nowIso,
        settledAmount,
        notes: params.notes?.trim() || '',
      })

      for (const ord of matchedOrders) {
        await writeClient
          .patch(canonicalId(ord._id))
          .set({ settlementId: docId })
          .commit()
          .catch(() => {})
      }
    }

    // Periksa apakah masih ada tunggakan blocked_overdue lain sebelum membuka blokir kurir
    const remainingOverdue = await writeClient.fetch(
      `count(*[_type == "courierSettlement" && !(_id in path("drafts.**")) && courier._ref == $cid && status == "blocked_overdue"])`,
      { cid: cleanCourierId },
      { cache: 'no-store' }
    )

    const courierPatch: Record<string, any> = { lastSettledAt: nowIso }
    if ((remainingOverdue || 0) === 0) {
      courierPatch.isSettlementBlocked = false
      courierPatch.settlementBlockedReason = ''
    }
    await writeClient.patch(cleanCourierId).set(courierPatch).commit()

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
    const nowIso = new Date().toISOString()
    const [settlements, couriers, settingsDocs] = await Promise.all([
      writeClient.fetch(`*[_type == "courierSettlement"]{_id}`, {}, { cache: 'no-store' }),
      writeClient.fetch(`*[_type == "courier" && !(_id in path("drafts.**"))]{_id}`, {}, { cache: 'no-store' }),
      writeClient.fetch(`*[_type == "appSettings"] | order(_updatedAt desc)[0]{_id}`, {}, { cache: 'no-store' }),
    ])

    for (const s of settlements || []) {
      await Promise.allSettled([
        writeClient.delete(s._id),
        writeClient.delete(`drafts.${s._id.replace(/^drafts\./, '')}`),
      ])
    }

    for (const c of couriers || []) {
      const cid = canonicalId(c._id)
      await writeClient
        .patch(cid)
        .set({
          isSettlementBlocked: false,
          settlementBlockedReason: '',
          lastSettledAt: null,
        })
        .commit()
        .catch(() => {})
    }

    const settingsId = settingsDocs?._id ? canonicalId(settingsDocs._id) : 'appSettings'
    await writeClient
      .patch(settingsId)
      .set({ financeLedgerStartedAt: nowIso })
      .commit()

    return { success: true, startedAt: nowIso }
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

    const payload: any = {
      _type: 'vendor',
      name: cleanName,
      slug: { _type: 'slug', current: toSlug(cleanName) },
      phone: cleanPhone,
      pin: cleanStr(data.pin) || '123456',
      address: cleanStr(data.address),
      description: cleanStr(data.description),
      businessType: data.businessType || 'product',
      isOpen: Boolean(data.isOpen),
      closingMessage: cleanStr(data.closingMessage),
      isVerified: Boolean(data.isVerified),
    }

    if (latNum !== null && Number.isFinite(latNum) && lngNum !== null && Number.isFinite(lngNum)) {
      payload.latitude = latNum
      payload.longitude = lngNum
    }

    if (data.logoAssetId) {
      payload.logo = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.logoAssetId },
      }
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      const patch = writeClient.patch(cleanId).set(payload)
      if (latNum === null || lngNum === null) {
        await patch.unset(['latitude', 'longitude']).commit()
      } else {
        await patch.commit()
      }
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create(payload)
      return { success: true, _id: created._id }
    }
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

    await writeClient
      .patch(cleanId)
      .set({ latitude: Number(lat.toFixed(6)), longitude: Number(lng.toFixed(6)) })
      .commit()
    await purgeDraft(cleanId)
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

    const active = Boolean(data.isActive)
    const payload: { _type: string; [key: string]: any } = {
      _type: 'courier',
      name: cleanName,
      phone: cleanPhone,
      pin: cleanStr(data.pin) || '123456',
      isActive: active,
      status: active ? 'active' : 'inactive',
      statusMessage: cleanStr(data.statusMessage),
    }

    if (data.address !== undefined) {
      payload.address = cleanStr(data.address)
    }
    if (data.dusun !== undefined) {
      payload.dusun = cleanStr(data.dusun)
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

    let shouldUnsetCoords = false
    if (latNum !== null && Number.isFinite(latNum) && lngNum !== null && Number.isFinite(lngNum)) {
      payload.latitude = latNum
      payload.longitude = lngNum
    } else if (hasLatField || hasLngField) {
      const dusunFallback = resolveLocationPoint({
        dusun: cleanStr(data.dusun),
        address: cleanStr(data.address),
      })
      if (dusunFallback) {
        payload.latitude = dusunFallback.lat
        payload.longitude = dusunFallback.lng
      } else {
        shouldUnsetCoords = true
      }
    }

    if (data.vehicleInfo !== undefined) {
      payload.vehicleInfo = cleanStr(data.vehicleInfo)
    }
    if (data.plateNumber !== undefined) {
      payload.plateNumber = cleanStr(data.plateNumber).toUpperCase()
    }
    if (data.photoAssetId) {
      payload.photo = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.photoAssetId },
      }
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      const patch = writeClient.patch(cleanId).set(payload)
      if (shouldUnsetCoords) {
        await patch.unset(['latitude', 'longitude']).commit()
      } else {
        await patch.commit()
      }
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create(payload)
      return { success: true, _id: created._id }
    }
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

    const payload = {
      _type: 'customer',
      name: cleanName,
      phone: cleanPhone,
      address: cleanStr(data.address),
      pin: cleanStr(data.pin) || '123456',
      isVerified: Boolean(data.isVerified),
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      await writeClient.patch(cleanId).set(payload).commit()
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create({
        ...payload,
        successfulOrders: 0,
        failedOrders: 0,
      })
      return { success: true, _id: created._id }
    }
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

    const payload: any = {
      _type: 'product',
      name: data.name.trim(),
      slug: {
        _type: 'slug',
        current: data._id ? toSlug(data.name) : toSlug(data.name, true),
      },
      vendor: { _type: 'reference', _ref: canonicalId(data.vendorId) },
      categories: (data.categoryIds || []).map((cid) => ({
        _key: Math.random().toString(36).substring(2, 9),
        _type: 'reference',
        _ref: canonicalId(cid),
      })),
      price: Math.max(0, Number(data.price) || 0),
      stock: Math.max(0, Number(data.stock) || 0),
      description: data.description?.trim() || '',
      isBestSeller: Boolean(data.isBestSeller),
      isPromo: Boolean(data.isPromo),
      promoDiscount: data.isPromo
        ? Math.min(99, Math.max(1, Number(data.promoDiscount) || 10))
        : undefined,
    }

    if (data.imageAssetId) {
      payload.image = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.imageAssetId },
      }
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      await writeClient.patch(cleanId).set(payload).commit()
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create(payload)
      return { success: true, _id: created._id }
    }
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

    const payload: any = {
      _type: 'service',
      name: data.name.trim(),
      slug: {
        _type: 'slug',
        current: data._id ? toSlug(data.name) : toSlug(data.name, true),
      },
      vendor: { _type: 'reference', _ref: canonicalId(data.vendorId) },
      categories: (data.categoryIds || []).map((cid) => ({
        _key: Math.random().toString(36).substring(2, 9),
        _type: 'reference',
        _ref: canonicalId(cid),
      })),
      price: Math.max(0, Number(data.price) || 0),
      priceType: data.priceType || 'starting_from',
      description: data.description?.trim() || '',
      isBestSeller: Boolean(data.isBestSeller),
      isPromo: Boolean(data.isPromo),
      promoDiscount: data.isPromo
        ? Math.min(99, Math.max(1, Number(data.promoDiscount) || 10))
        : undefined,
    }

    if (data.imageAssetId) {
      payload.image = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.imageAssetId },
      }
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      await writeClient.patch(cleanId).set(payload).commit()
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create(payload)
      return { success: true, _id: created._id }
    }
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

    const payload: any = {
      _type: 'category',
      name: cleanName,
      slug: { _type: 'slug', current: toSlug(cleanName) },
      description: cleanStr(data.description),
      targetType: data.targetType || 'product',
    }

    if (data.imageAssetId) {
      payload.image = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.imageAssetId },
      }
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      await writeClient.patch(cleanId).set(payload).commit()
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create(payload)
      return { success: true, _id: created._id }
    }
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

    const payload: any = {
      _type: 'banner',
      title: data.title.trim(),
      link: data.link?.trim() || '/products',
      isActive: Boolean(data.isActive),
    }

    if (data.desktopAssetId) {
      payload.imageDesktop = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.desktopAssetId },
      }
    }
    if (data.mobileAssetId) {
      payload.imageMobile = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.mobileAssetId },
      }
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      await writeClient.patch(cleanId).set(payload).commit()
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create(payload)
      return { success: true, _id: created._id }
    }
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

    const payload: any = {
      _type: 'article',
      title: data.title.trim(),
      slug: {
        _type: 'slug',
        current: data._id ? toSlug(data.title) : toSlug(data.title, true),
      },
      category: data.category || 'pengumuman',
      publishedAt: data.publishedAt
        ? new Date(data.publishedAt).toISOString()
        : new Date().toISOString(),
      excerpt: data.excerpt?.trim() || '',
      content: blocks,
    }

    if (data.imageAssetId) {
      payload.image = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.imageAssetId },
      }
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      await writeClient.patch(cleanId).set(payload).commit()
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create(payload)
      return { success: true, _id: created._id }
    }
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

    const payload = {
      _type: 'incubatorService',
      title: data.title.trim(),
      slug: { _type: 'slug', current: toSlug(data.title) },
      description: data.description.trim(),
      iconName: data.iconName.trim() || 'Rocket',
      order: Number(data.order) || 0,
    }

    if (data._id) {
      const cleanId = canonicalId(data._id)
      await writeClient.patch(cleanId).set(payload).commit()
      await purgeDraft(cleanId)
      return { success: true, _id: cleanId }
    } else {
      const created = await writeClient.create(payload)
      return { success: true, _id: created._id }
    }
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
    const existing = await writeClient.fetch(
      `*[_type == "incubatorSettings"]{_id}`,
      {},
      { cache: 'no-store' }
    )
    const primaryId =
      existing
        ?.map((d: any) => canonicalId(d._id))
        .find((id: string) => id === 'incubatorSettings') ||
      (existing?.[0]?._id ? canonicalId(existing[0]._id) : 'incubatorSettings')

    const payload: any = {
      _id: primaryId,
      _type: 'incubatorSettings',
      heroTitle: data.heroTitle?.trim() || '',
    }

    if (data.heroAssetId) {
      payload.heroImage = {
        _type: 'image',
        asset: { _type: 'reference', _ref: data.heroAssetId },
      }
    }

    await writeClient.createOrReplace(payload)
    await purgeDraft(primaryId)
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
    const existing = await writeClient.fetch(
      `*[_type == "appSettings"] | order(_updatedAt desc)[0]`,
      {},
      { cache: 'no-store' }
    )
    const primaryId = existing?._id ? canonicalId(existing._id) : 'appSettings'
    const updates: Record<string, any> = {
      isMaintenance: Boolean(isClosed),
    }
    if (typeof reason === 'string' && reason.trim()) {
      updates.operatingClosedMessage = reason.trim()
    } else if (isClosed && !existing?.operatingClosedMessage?.trim()) {
      updates.operatingClosedMessage =
        'PAWON sedang tutup sementara. Pesanan baru akan dibuka kembali nanti.'
    }

    if (existing?._id) {
      await writeClient.patch(primaryId).set(updates).commit()
    } else {
      await writeClient.createOrReplace({
        _id: primaryId,
        _type: 'appSettings',
        siteName: 'PAWON PONDOKREJO',
        ...updates,
      })
    }
    await purgeDraft(primaryId)
    return { success: true, isMaintenance: Boolean(isClosed), operatingClosedMessage: updates.operatingClosedMessage || existing?.operatingClosedMessage || '' }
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
    const cleanId = canonicalId(reviewId)
    const rev = await writeClient.fetch<{
      _id: string
      targetType?: 'vendor' | 'courier'
      vendorId?: string
      courierId?: string
    } | null>(
      `*[_type == "review" && _id in [$clean, $draft]][0]{
        _id,
        targetType,
        "vendorId": vendor._ref,
        "courierId": courier._ref
      }`,
      { clean: cleanId, draft: `drafts.${cleanId}` },
      { cache: 'no-store' }
    )

    if (!rev) return { success: true }
    await deleteWithDraftSafe(cleanId)

    if (rev.targetType === 'vendor' && rev.vendorId) {
      await recalculateTargetRating('vendor', rev.vendorId)
    } else if (rev.targetType === 'courier' && rev.courierId) {
      await recalculateTargetRating('courier', rev.courierId)
    }
    return { success: true }
  } catch (error: any) {
    console.error('adminDeleteReview error:', error)
    return { success: false, error: error?.message || 'Gagal menghapus ulasan.' }
  }
}
