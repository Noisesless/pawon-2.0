'use server'

import { createClient } from 'next-sanity'
import { headers } from 'next/headers'
import { OrderFormData } from '@/types'
import { CartItem } from '@/context/CartContext'
import {
  formatOrderMessage,
  sendWhatsAppNotification,
  buildAdminCodLogMessage,
  buildAdminQrisVerifyMessage,
  buildAdminProgressLogMessage,
  buildAdminRefundAlertMessage,
  buildCourierOfferMessage,
  buildCourierNextStepMessage,
  buildBuyerStatusMessage,
  getStatusLabelId,
  WaItemSummary,
} from '@/sanity/lib/whatsapp'
import { notifyVendorsGrouped } from '@/lib/orderNotifications'
import { APP_SETTINGS_QUERY } from '@/sanity/lib/queries'
import { DEFAULT_PAWON_STATIC_QRIS, parseQRIS, validateCRC16 } from '@/lib/qrisEngine'
import { verifyOrderActionToken, normalizePhoneTo62, createPortalSessionToken } from '@/lib/actionToken'
import {
  pickNextRoundRobinCourier,
  LOCKING_COURIER_ORDERS_QUERY,
  findCourierBlockingOrder,
} from '@/lib/courierAssigner'
import { evaluateProductOrderTransition } from '@/lib/orderStatus'
import {
  resolveFinanceConfig,
  computeOrderFinanceSnapshot,
} from '@/lib/courierFinanceEngine'
import { getStoreOperatingStatus } from '@/lib/operatingHours'
import { computePartialCancel } from '@/lib/orderPartialCancel'
import {
  calculateDistanceShipping,
  calculateDusunShipping,
  resolveShippingMode,
  resolvePadukuhan,
  GeoPoint,
} from '@/lib/shippingCalculator'
import { validateCustomerDetails } from '@/lib/formatDisplay'
import { computeOrderEtaInfo } from '@/lib/orderEta'
import { sanitizeItemNote, formatWaItemNoteSuffix } from '@/lib/orderItemNote'

const writeClient = createClient({
  projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
  apiVersion: '2026-02-01',
  useCdn: false,
  token: process.env.SANITY_API_WRITE_TOKEN,
})

/**
 * Mengambil base URL aktif (mendukung fallback IP LAN saat testing di mode pengembangan lokal).
 */
async function resolveRuntimeBaseUrl(): Promise<string> {
  const configured = (process.env.NEXT_PUBLIC_BASE_URL || '').trim()
  if (process.env.NODE_ENV !== 'production') {
    try {
      const h = await headers()
      const host = h.get('x-forwarded-host') || h.get('host') || ''
      const proto = h.get('x-forwarded-proto') || 'http'
      if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
        return `${proto}://${host}`
      }
    } catch {
      // Di luar HTTP request context (misal saat unit test Vitest)
    }
  }
  return configured || 'https://pawon.pondokrejo.id'
}

export async function getPublicPaymentSettings() {
  try {
    const settings = await writeClient.fetch(APP_SETTINGS_QUERY, {}, { cache: 'no-store' })
    const rawPayload = settings?.qrisStaticPayload?.trim()
    const hasValidCustomPayload = Boolean(rawPayload && validateCRC16(rawPayload))
    const activeStaticPayload = hasValidCustomPayload ? rawPayload : DEFAULT_PAWON_STATIC_QRIS
    const parsed = parseQRIS(activeStaticPayload)

    const opStatus = getStoreOperatingStatus(settings)
    const isUsingOfficial =
      activeStaticPayload === DEFAULT_PAWON_STATIC_QRIS || hasValidCustomPayload

    return {
      success: true,
      data: {
        isQrisEnabled: settings?.isQrisEnabled !== false,
        qrisMerchantName:
          settings?.qrisMerchantName?.trim() ||
          parsed.summary?.merchantName ||
          'PAWON PONDOKREJO',
        qrisNmid:
          settings?.qrisNmid?.trim() ||
          parsed.summary?.nmid ||
          'ID1026654710957',
        qrisStaticPayload: activeStaticPayload,
        isUsingDemoPayload: !isUsingOfficial,
        defaultShippingFee: settings?.defaultShippingFee ?? 6000,
        operatingStatus: opStatus,
        isDistanceShippingEnabled: Boolean(settings?.isDistanceShippingEnabled),
        shippingMode: resolveShippingMode(settings),
        shippingBaseKm: settings?.shippingBaseKm ?? 2,
        shippingExtraFeePerKm: settings?.shippingExtraFeePerKm ?? 2000,
        shippingMaxFee: settings?.shippingMaxFee ?? 15000,
        qrisTimeoutMinutes: Math.max(1, Number(settings?.sopQrisTimeoutMinutes) || 20),
      },
    }
  } catch (err) {
    console.warn('Fallback to default QRIS settings:', err)
    return {
      success: true,
      data: {
        isQrisEnabled: true,
        qrisMerchantName: 'PAWON PONDOKREJO',
        qrisNmid: 'ID1026654710957',
        qrisStaticPayload: DEFAULT_PAWON_STATIC_QRIS,
        isUsingDemoPayload: false,
        defaultShippingFee: 6000,
        operatingStatus: { isOpen: true, reason: null, openHour: 7, closeHour: 16 },
        isDistanceShippingEnabled: false,
        shippingMode: 'dusun' as const,
        shippingBaseKm: 2,
        shippingExtraFeePerKm: 2000,
        shippingMaxFee: 15000,
        qrisTimeoutMinutes: 20,
      },
    }
  }
}

export async function estimateOrderShipping(
  productIds: string[],
  destinationPoint?: GeoPoint | null,
  buyerDusun?: string | null,
  buyerAddress?: string | null
) {
  try {
    const settings = await writeClient.fetch(APP_SETTINGS_QUERY, {}, { cache: 'no-store' })
    const mode = resolveShippingMode(settings)
    const cleanIds = productIds.map((id) => id.replace(/^drafts\./, ''))
    const vendors =
      (await writeClient.fetch<Array<{ lat?: number; lng?: number; dusun?: string; address?: string }>>(
        `*[_type == "product" && _id in $ids]{
          "lat": vendor->latitude,
          "lng": vendor->longitude,
          "dusun": vendor->dusun,
          "address": vendor->address
        }`,
        { ids: cleanIds },
        { cache: 'no-store' }
      )) || []

    if (mode === 'dusun') {
      const vendorDusuns = vendors.map((v) =>
        resolvePadukuhan({
          dusun: v.dusun,
          address: v.address,
          location: typeof v.lat === 'number' && typeof v.lng === 'number' ? { lat: v.lat, lng: v.lng } : null,
        })
      )
      const resolvedBuyer = resolvePadukuhan({
        dusun: buyerDusun,
        address: buyerAddress,
        location: destinationPoint,
      })
      const calc = calculateDusunShipping({
        vendorDusuns,
        buyerDusun: resolvedBuyer,
        config: settings,
      })
      return {
        success: true,
        data: {
          shippingFee: calc.shippingFee,
          courierCommissionAmount: calc.courierCommissionAmount,
          kalurahanFeeAmount: calc.kalurahanFeeAmount,
          distanceKm: null,
          isDistanceBased: false,
          shippingMode: 'dusun' as const,
          crossDusunCount: calc.crossDusunCount,
          buyerPadukuhan: calc.buyerPadukuhan,
        },
      }
    }

    const vendorPoints = vendors
      .filter((v) => typeof v.lat === 'number' && typeof v.lng === 'number')
      .map((v) => ({ lat: v.lat as number, lng: v.lng as number }))

    const calc = calculateDistanceShipping({
      vendorPoints,
      destinationPoint,
      config: mode === 'flat' ? { ...settings, isDistanceShippingEnabled: false } : settings,
    })

    return { success: true, data: { ...calc, shippingMode: mode } }
  } catch {
    return {
      success: true,
      data: {
        ...calculateDistanceShipping({ vendorPoints: [], destinationPoint: null, config: null }),
        shippingMode: 'flat' as const,
      },
    }
  }
}

export async function createOrder(
  formData: OrderFormData,
  items: CartItem[],
  totalAmount: number,
  shippingFee: number,
  customerId?: string,
  destinationCoords?: GeoPoint | null
) {
  try {
    const customerCheck = validateCustomerDetails(formData)
    if (!customerCheck.valid) {
      return { success: false, error: customerCheck.error }
    }
    formData = {
      ...formData,
      name: customerCheck.data.name,
      phone: customerCheck.data.phone,
      address: customerCheck.data.address,
    }

    const settings = await writeClient.fetch(APP_SETTINGS_QUERY, {}, { cache: 'no-store' })
    const adminPhone = settings?.adminPhone || '+62895325586281'

    const opStatus = getStoreOperatingStatus(settings)
    if (!opStatus.isOpen) {
      return {
        success: false,
        error: opStatus.reason || 'PAWON sedang tutup sementara.',
      }
    }

    const productIds = items.map((i) => i._id)
    const productsWithVendorStatus =
      (await writeClient.fetch(
        `*[_type == "product" && _id in $productIds]{
          _id,
          name,
          stock,
          "vendor": vendor->{_id, name, phone, address, dusun, isOpen, closingMessage, latitude, longitude}
        }`,
        { productIds },
        { cache: 'no-store' }
      )) || []

    const productMetaById = new Map<string, any>()
    for (const p of productsWithVendorStatus) {
      productMetaById.set(String(p._id).replace(/^drafts\./, ''), p)
      if (p.vendor?.isOpen === false) {
        return {
          success: false,
          error: `Gagal membuat pesanan. Toko "${p.vendor.name}" (${p.name}) sedang tutup: ${p.vendor.closingMessage || 'Maaf, kami sedang tidak menerima pesanan.'}`,
        }
      }
    }

    const publishDraft = async (id: string) => {
      if (id.startsWith('drafts.') && typeof writeClient.createOrReplace === 'function') {
        const draft = await writeClient.fetch(`*[_id == $id][0]`, { id })
        if (draft) {
          const publishedId = id.replace('drafts.', '')
          const publishedDoc = { ...draft, _id: publishedId }
          await writeClient.createOrReplace(publishedDoc)
          await writeClient.delete(id)
          return publishedId
        }
      }
      return id.replace('drafts.', '')
    }

    const orderNumber = `ORD-${Math.random().toString(36).substr(2, 9).toUpperCase()}`
    const resolvedItems = await Promise.all(
      items.map(async (item) => {
        const cleanNote = sanitizeItemNote(item.note)
        return {
          _key: Math.random().toString(36).substr(2, 9),
          product: {
            _type: 'reference',
            _ref: await publishDraft(item._id),
          },
          quantity: item.quantity,
          price: item.price,
          ...(cleanNote ? { note: cleanNote } : {}),
        }
      })
    )

    const isQris = formData.paymentMethod === 'qris'
    const nowIso = new Date().toISOString()
    const estimatedPrepMinutes = Math.max(1, Number(settings?.estimatedPrepMinutes) || 15)
    const estimatedDeliveryMinutes = Math.max(1, Number(settings?.estimatedDeliveryMinutes) || 20)

    const vendorOriginEntities = productsWithVendorStatus
      .map((p: any) => p.vendor)
      .filter(Boolean)

    // Untuk COD: langsung cari kurir giliran terdekat & adil tanpa campur tangan Admin
    const roundRobinResult = !isQris
      ? await pickNextRoundRobinCourier(writeClient, [], undefined, {
          vendorPoints: vendorOriginEntities,
        })
      : { courier: null, totalActiveCount: 0, remainingCount: 0 }

    const vendorPoints = productsWithVendorStatus
      .filter(
        (p: any) =>
          typeof p.vendor?.latitude === 'number' &&
          typeof p.vendor?.longitude === 'number'
      )
      .map((p: any) => ({
        lat: p.vendor.latitude as number,
        lng: p.vendor.longitude as number,
      }))

    const shippingMode = resolveShippingMode(settings)
    const resolvedBuyerDusun = resolvePadukuhan({
      dusun: (formData as any).dusun,
      address: formData.address,
      location: destinationCoords,
    })

    const distCalc =
      shippingMode === 'dusun'
        ? (() => {
            const vendorDusuns = productsWithVendorStatus.map((p: any) =>
              resolvePadukuhan({
                dusun: p.vendor?.dusun,
                address: p.vendor?.address,
                location:
                  typeof p.vendor?.latitude === 'number' && typeof p.vendor?.longitude === 'number'
                    ? { lat: p.vendor.latitude, lng: p.vendor.longitude }
                    : null,
              })
            )
            const dCalc = calculateDusunShipping({
              vendorDusuns,
              buyerDusun: resolvedBuyerDusun,
              config: settings,
            })
            return {
              shippingFee: dCalc.shippingFee,
              courierCommissionAmount: dCalc.courierCommissionAmount,
              kalurahanFeeAmount: dCalc.kalurahanFeeAmount,
              distanceKm: null as number | null,
              isDistanceBased: true,
            }
          })()
        : calculateDistanceShipping({
            vendorPoints,
            destinationPoint: destinationCoords,
            config: shippingMode === 'flat' ? { ...settings, isDistanceShippingEnabled: false } : settings,
          })

    const effectiveShippingFee = distCalc.isDistanceBased ? distCalc.shippingFee : shippingFee
    const computedProductSubtotal = resolvedItems.reduce(
      (sum, it) => sum + Number(it.price || 0) * Number(it.quantity || 0),
      0
    )
    const effectiveTotalAmount = distCalc.isDistanceBased
      ? computedProductSubtotal + effectiveShippingFee
      : totalAmount

    const finConfig = resolveFinanceConfig(settings)
    const finSnap = computeOrderFinanceSnapshot(
      {
        orderCategory: 'product',
        totalAmount: effectiveTotalAmount,
        shippingFee: effectiveShippingFee,
        courierCommissionAmount: distCalc.isDistanceBased
          ? distCalc.courierCommissionAmount
          : undefined,
        kalurahanFeeAmount: distCalc.isDistanceBased
          ? distCalc.kalurahanFeeAmount
          : undefined,
        items: resolvedItems.map((it) => ({ price: it.price, quantity: it.quantity })),
      },
      finConfig
    )

    const doc: any = {
      _type: 'order',
      orderCategory: 'product',
      orderNumber,
      customerName: formData.name,
      customerPhone: formData.phone,
      deliveryAddress: formData.address,
      ...(resolvedBuyerDusun ? { dusun: resolvedBuyerDusun } : {}),
      totalAmount: effectiveTotalAmount,
      shippingFee: effectiveShippingFee,
      productSubtotal: finSnap.productSubtotal,
      courierCommissionAmount: finSnap.courierCommissionAmount,
      kalurahanFeeAmount: finSnap.kalurahanFeeAmount,
      exceededFloatCash: finSnap.exceededFloatCash,
      paymentMethod: isQris ? 'qris' : 'cod',
      paymentStatus: 'unpaid',
      status: isQris ? 'pending' : 'processing',
      shippingDistanceKm: typeof distCalc.distanceKm === 'number' ? distCalc.distanceKm : null,
      isDistanceBasedShipping: shippingMode !== 'dusun' && Boolean(distCalc.isDistanceBased),
      shippingMode,
      ...(destinationCoords &&
      typeof destinationCoords.lat === 'number' &&
      typeof destinationCoords.lng === 'number'
        ? {
            destinationCoords: {
              _type: 'geopoint',
              lat: destinationCoords.lat,
              lng: destinationCoords.lng,
            },
          }
        : {}),
      estimatedPrepMinutes,
      estimatedDeliveryMinutes,
      ...(!isQris ? { processingAt: nowIso } : {}),
      items: resolvedItems,
      rejectedCourierIds: [],
    }

    if (!isQris && roundRobinResult.courier) {
      doc.courier = {
        _type: 'reference',
        _ref: roundRobinResult.courier._id,
      }
      doc.courierOfferedAt = nowIso
    }

    if (customerId) {
      doc.customer = {
        _type: 'reference',
        _ref: await publishDraft(customerId),
      }
    }

    const result = await writeClient.create(doc)

    if (result._id) {
      const baseUrl = await resolveRuntimeBaseUrl()
      const baseOrderMessage = formatOrderMessage(
        orderNumber,
        formData.name,
        formData.phone,
        formData.address,
        items.map((i) => ({ name: i.name, quantity: i.quantity, price: i.price, note: sanitizeItemNote(i.note) })),
        computedProductSubtotal,
        effectiveShippingFee,
        effectiveTotalAmount,
        isQris ? 'qris' : 'cod'
      )

      const enrichedItems = items.map((i) => {
        const cleanProdId = i._id.replace(/^drafts\./, '')
        const meta = productMetaById.get(cleanProdId)
        return {
          name: i.name,
          quantity: i.quantity,
          price: i.price,
          note: sanitizeItemNote(i.note),
          vendorId: meta?.vendor?._id,
          vendorName: meta?.vendor?.name || i.vendorName,
          vendorPhone: meta?.vendor?.phone,
          vendorAddress: meta?.vendor?.address,
          vendorLat: meta?.vendor?.latitude ?? null,
          vendorLng: meta?.vendor?.longitude ?? null,
        }
      })

      if (isQris) {
        // QRIS: Admin menerima 1 tautan verifikasi dana masuk (Penjual & Kurir menunggu lunas)
        const adminQrisMsg = buildAdminQrisVerifyMessage({
          baseUrl,
          orderNumber,
          baseMessage: baseOrderMessage,
          totalAmount: effectiveTotalAmount,
        })
        await sendWhatsAppNotification(adminPhone, adminQrisMsg)

        const buyerQrisMsg = buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: formData.name,
          headline: 'MENUNGGU VERIFIKASI PEMBAYARAN QRIS',
          body: `Terima kasih telah berbelanja di PAWON Pondokrejo. Pesanan QRIS Anda sebesar Rp${effectiveTotalAmount.toLocaleString('id-ID')} sedang diperiksa oleh Admin. Setelah pembayaran terverifikasi, pesanan otomatis diteruskan ke penjual dan kurir.`,
          items: items.map((i) => ({ name: i.name, quantity: i.quantity, note: sanitizeItemNote(i.note) })),
        })
        await sendWhatsAppNotification(formData.phone, buyerQrisMsg)
      } else {
        // COD: Otomatis penuh -> notif ke Penjual, Kurir giliran, Pembeli, dan WA Admin hanya Log
        // Identitas kurir giliran langsung diinfokan dengan keterangan menunggu konfirmasi
        const queuedCourierName = roundRobinResult.courier?.name || null
        const sellerNames = await notifyVendorsGrouped(
          baseUrl,
          orderNumber,
          formData.name,
          queuedCourierName,
          enrichedItems,
          adminPhone,
          false
        )

        const prepEta = computeOrderEtaInfo({
          orderCategory: 'product',
          status: 'processing',
          processingAt: nowIso,
          estimatedPrepMinutes,
          estimatedDeliveryMinutes,
        })
        const courierStatusText = queuedCourierName
          ? `kurir giliran (${queuedCourierName}) sedang menunggu konfirmasi tugas`
          : 'sistem sedang mencarikan kurir pengantar'
        const buyerCodMsg = buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: formData.name,
          headline: 'PESANAN COD DITERIMA',
          body: `Terima kasih telah berbelanja di PAWON Pondokrejo. Pesanan COD Anda sebesar Rp${effectiveTotalAmount.toLocaleString('id-ID')} sudah diteruskan ke penjual dan ${courierStatusText}.${prepEta ? ` ${prepEta.summaryText}.` : ''}`,
          items: items.map((i) => ({ name: i.name, quantity: i.quantity, note: sanitizeItemNote(i.note) })),
        })
        await sendWhatsAppNotification(formData.phone, buyerCodMsg)

        if (roundRobinResult.courier) {
          const courierMsg = buildCourierOfferMessage({
            baseUrl,
            orderNumber,
            courierId: roundRobinResult.courier._id,
            courierName: roundRobinResult.courier.name,
            customerName: formData.name,
            deliveryAddress: formData.address,
            paymentMethod: 'cod',
            totalAmount: effectiveTotalAmount,
            sellerSubtotal: finSnap.productSubtotal,
            items: enrichedItems,
          })
          await sendWhatsAppNotification(roundRobinResult.courier.phone, courierMsg)
        }

        const adminLogMsg = buildAdminCodLogMessage({
          baseMessage: baseOrderMessage,
          courierName: roundRobinResult.courier?.name || null,
          sellerNames,
        })
        await sendWhatsAppNotification(adminPhone, adminLogMsg)
      }
    }

    const buyerPhoneSubject = normalizePhoneTo62(formData.phone) || formData.phone.trim()
    const buyerSessionToken = buyerPhoneSubject
      ? createPortalSessionToken('buyer', buyerPhoneSubject)
      : undefined

    return { success: true, orderId: result._id, orderNumber, buyerSessionToken }
  } catch (error: any) {
    console.error('Order creation failed:', error)
    const detailMsg = error?.details?.description || error?.message || ''
    if (detailMsg.includes('Insufficient permissions') || !process.env.SANITY_API_WRITE_TOKEN) {
      return {
        success: false,
        error: 'Gagal membuat pesanan: izin penyimpanan data belum dikonfigurasi.',
      }
    }
    return { success: false, error: 'Gagal membuat pesanan: ' + (detailMsg || 'Terjadi kesalahan sistem.') }
  }
}

export async function updateOrderStatus(
  orderNumber: string,
  newStatus: string,
  note?: string,
  courierId?: string,
  courierPhoneParam?: string,
  actionGuard?: { role: string; token?: string | null }
) {
  try {
    const [order, settings] = await Promise.all([
      writeClient.fetch(
        `*[_type == "order" && orderNumber == $orderNumber][0]{
          _id, _rev, orderNumber, orderCategory, customerName, customerPhone, deliveryAddress,
          totalAmount, shippingFee, paymentMethod, paymentStatus, status,
          productSubtotal, courierCommissionAmount, kalurahanFeeAmount, exceededFloatCash,
          courierOfferedAt, rejectedCourierIds,
          "customerId": customer._ref,
          courier->{_id, phone, name, customFloatCash, vehicleInfo, plateNumber},
          items[]{
            quantity,
            price,
            note,
            product->{
              _id,
              name,
              stock,
              vendor->{_id, phone, name, address, latitude, longitude}
            }
          }
        }`,
        { orderNumber },
        { cache: 'no-store' }
      ),
      writeClient.fetch(APP_SETTINGS_QUERY, {}, { cache: 'no-store' }),
    ])

    const adminPhone = settings?.adminPhone || '+62895325586281'
    if (!order) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }

    // Validasi token pengaman bila dipanggil dari tautan WA (/order/[orderNumber]/action)
    if (actionGuard) {
      const valid = verifyOrderActionToken(
        actionGuard.token,
        orderNumber,
        actionGuard.role,
        newStatus,
        courierId
      )
      if (!valid) {
        return {
          success: false,
          error: 'Tautan aksi tidak valid atau sudah tidak berlaku.',
        }
      }
    }

    // Cegah perubahan status pesanan yang sudah selesai/dibatalkan atau langkah mundur (anti-stale WA link)
    const atomicPatch = (id: string, rev?: string | null) => {
      let patchBuilder: any = writeClient.patch(id)
      if (rev && typeof patchBuilder.ifRevisionId === 'function') {
        patchBuilder = patchBuilder.ifRevisionId(rev)
      }
      return patchBuilder
    }

    const actionRole =
      actionGuard?.role === 'admin' ||
      actionGuard?.role === 'seller' ||
      actionGuard?.role === 'courier' ||
      actionGuard?.role === 'buyer'
        ? actionGuard.role
        : undefined

    const transition =
      newStatus === 'paid' || newStatus === 'processing_cod' || newStatus === 'reject'
        ? {
            allowed: order.status !== 'completed' && order.status !== 'cancelled',
            effectiveStatus: newStatus,
            reason: `Pesanan ini sudah berstatus "${getStatusLabelId(order.status)}" dan tidak dapat diubah lagi.`,
          }
        : evaluateProductOrderTransition({
            currentStatus: order.status,
            nextStatus: newStatus,
            role: actionRole,
            courierOfferedAt: order.courierOfferedAt,
          })

    if (!transition.allowed && newStatus !== 'admin_override') {
      return {
        success: false,
        error:
          transition.reason ||
          `Pesanan ini sudah berstatus "${getStatusLabelId(order.status)}" dan tidak dapat diubah lagi.`,
      }
    }

    const baseUrl = await resolveRuntimeBaseUrl()
    const cleanItems: WaItemSummary[] = (order.items || []).map((i: any) => ({
      name: i.product?.name || 'Produk',
      quantity: i.quantity || 1,
      price: i.price || 0,
      note: sanitizeItemNote(i.note),
      vendorName: i.product?.vendor?.name,
      vendorAddress: i.product?.vendor?.address,
      vendorPhone: i.product?.vendor?.phone,
      vendorLat: i.product?.vendor?.latitude ?? null,
      vendorLng: i.product?.vendor?.longitude ?? null,
    }))
    const orderSellerSubtotal =
      Number(order.productSubtotal) ||
      cleanItems.reduce(
        (sum, it) => sum + (Number(it.price) || 0) * (Number(it.quantity) || 0),
        0
      )
    const itemsText = cleanItems
      .map((i) => `- ${i.name} (x${i.quantity})${formatWaItemNoteSuffix(i.note)}`)
      .join('\n')

    const courierVehicleLabel = [order.courier?.vehicleInfo, order.courier?.plateNumber]
      .filter(Boolean)
      .join(' - ')
    const formatCourierLabel = (name: string) =>
      courierVehicleLabel ? `${name} (${courierVehicleLabel})` : name

    const enrichedForSeller = (order.items || []).map((i: any) => ({
      name: i.product?.name || 'Produk',
      quantity: i.quantity || 1,
      price: i.price || 0,
      note: sanitizeItemNote(i.note),
      vendorId: i.product?.vendor?._id,
      vendorName: i.product?.vendor?.name,
      vendorPhone: i.product?.vendor?.phone,
    }))

    const vendorOriginEntities = (order.items || [])
      .map((i: any) => i.product?.vendor)
      .filter(Boolean)

    // 1. Konfirmasi Pembayaran QRIS Masuk (atau konfirmasi manual COD via Admin) -> memicu Round-Robin
    if (newStatus === 'paid' || newStatus === 'processing_cod') {
      if (newStatus === 'paid' && order.paymentStatus === 'paid') {
        return { success: false, error: 'Pembayaran QRIS pesanan ini sudah dikonfirmasi sebelumnya.' }
      }
      if (newStatus === 'processing_cod' && order.status !== 'pending') {
        return { success: false, error: 'Pesanan COD ini sudah diproses sebelumnya.' }
      }

      const excludedIds: string[] = Array.isArray(order.rejectedCourierIds)
        ? order.rejectedCourierIds
        : []
      const rr = await pickNextRoundRobinCourier(writeClient, excludedIds, courierId, {
        vendorPoints: vendorOriginEntities,
      })
      const nowIso = new Date().toISOString()
      const estimatedPrepMinutes = Math.max(1, Number(settings?.estimatedPrepMinutes) || 15)
      const estimatedDeliveryMinutes = Math.max(1, Number(settings?.estimatedDeliveryMinutes) || 20)

      const patchFields: Record<string, any> = {
        status: 'processing',
        processingAt: nowIso,
        estimatedPrepMinutes,
        estimatedDeliveryMinutes,
      }
      if (newStatus === 'paid') {
        patchFields.paymentStatus = 'paid'
      }
      if (rr.courier) {
        patchFields.courier = { _type: 'reference', _ref: rr.courier._id }
        patchFields.courierOfferedAt = nowIso
      }
      await atomicPatch(order._id, order._rev).set(patchFields).commit()

      const prepEta = computeOrderEtaInfo({
        orderCategory: order.orderCategory,
        status: 'processing',
        processingAt: nowIso,
        estimatedPrepMinutes,
        estimatedDeliveryMinutes,
      })

      const queuedCourierName = rr.courier?.name || null
      const courierStatusNotice = queuedCourierName
        ? `kurir giliran (${queuedCourierName}) sedang menunggu konfirmasi tugas`
        : 'sistem sedang mencarikan kurir pengantar'

      // Notif Pembeli (mencantumkan kurir giliran dengan keterangan status konfirmasi)
      const buyerMsg = buildBuyerStatusMessage({
        baseUrl,
        orderNumber,
        customerName: order.customerName,
        headline:
          newStatus === 'paid'
            ? 'PEMBAYARAN QRIS DIKONFIRMASI'
            : 'PESANAN COD DIPROSES',
        body: `${newStatus === 'paid' ? 'Pembayaran QRIS Anda sudah diterima.' : 'Pesanan COD Anda sudah dikonfirmasi.'} Barang sedang disiapkan penjual dan ${courierStatusNotice}.${prepEta ? ` ${prepEta.summaryText}.` : ''}`,
        items: cleanItems,
      })
      await sendWhatsAppNotification(order.customerPhone, buyerMsg)

      // Notif Penjual per Toko
      const sellerNames = await notifyVendorsGrouped(
        baseUrl,
        orderNumber,
        order.customerName,
        queuedCourierName,
        enrichedForSeller,
        adminPhone,
        false
      )

      // Notif Kurir Giliran
      if (rr.courier) {
        const courierOffer = buildCourierOfferMessage({
          baseUrl,
          orderNumber,
          courierId: rr.courier._id,
          courierName: rr.courier.name,
          customerName: order.customerName,
          deliveryAddress: order.deliveryAddress,
          paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
          totalAmount: order.totalAmount || 0,
          sellerSubtotal: orderSellerSubtotal,
          items: cleanItems,
        })
        await sendWhatsAppNotification(rr.courier.phone, courierOffer)
      }

      // Log WA ke Admin (tanpa link)
      const adminLog = buildAdminProgressLogMessage({
        orderNumber,
        customerName: order.customerName,
        stageLabel:
          newStatus === 'paid'
            ? 'Pembayaran QRIS Terverifikasi & Diteruskan Otomatis'
            : 'Pesanan COD Diteruskan Otomatis',
        detail: `Penjual: ${sellerNames.join(', ') || '-'}. Kurir giliran: ${rr.courier?.name || 'Belum ada kurir aktif'}.`,
        itemsSummary: itemsText,
      })
      await sendWhatsAppNotification(adminPhone, adminLog)

      return { success: true }
    }

    // 2. Kurir Menolak Order -> Catat penolakan & lempar otomatis ke kurir giliran berikutnya
    if (newStatus === 'reject') {
      if (!['pending', 'processing', 'shipped', 'accepted'].includes(order.status)) {
        return {
          success: false,
          error: 'Pesanan sudah dalam tahap pengantaran dan tidak bisa ditolak.',
        }
      }

      const activeCourierId = order.courier?._id
      const rejectingId = courierId || activeCourierId
      if (activeCourierId && courierId && courierId !== activeCourierId) {
        return {
          success: false,
          error: 'Penawaran tugas ini sudah dialihkan ke kurir lain.',
        }
      }

      const prevRejected: string[] = Array.isArray(order.rejectedCourierIds)
        ? order.rejectedCourierIds
        : []
      const nextRejected = rejectingId
        ? Array.from(new Set([...prevRejected, rejectingId]))
        : prevRejected

      const rrNext = await pickNextRoundRobinCourier(writeClient, nextRejected, undefined, {
        vendorPoints: vendorOriginEntities,
      })
      const prevCourierName = order.courier?.name || 'Kurir sebelumnya'

      if (rrNext.courier) {
        const nowIso = new Date().toISOString()
        await atomicPatch(order._id, order._rev)
          .set({
            status: order.status === 'shipped' ? 'shipped' : 'processing',
            courier: { _type: 'reference', _ref: rrNext.courier._id },
            courierOfferedAt: nowIso,
            rejectedCourierIds: nextRejected,
          })
          .commit()

        const nextOfferMsg = buildCourierOfferMessage({
          baseUrl,
          orderNumber,
          courierId: rrNext.courier._id,
          courierName: rrNext.courier.name,
          customerName: order.customerName,
          deliveryAddress: order.deliveryAddress,
          paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
          totalAmount: order.totalAmount || 0,
          sellerSubtotal: orderSellerSubtotal,
          items: cleanItems,
          notice: `Dialihkan dari ${prevCourierName} kepada Anda sesuai giliran berikutnya.`,
        })
        await sendWhatsAppNotification(rrNext.courier.phone, nextOfferMsg)

        const adminLog = buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'Pengalihan Kurir Otomatis',
          detail: `${prevCourierName} menolak tugas. Giliran dialihkan ke ${rrNext.courier.name}.`,
        })
        await sendWhatsAppNotification(adminPhone, adminLog)

        return {
          success: true,
          message: `Tugas berhasil dialihkan ke kurir berikutnya (${rrNext.courier.name}).`,
        }
      }

      // Semua kurir aktif menolak dalam 1 putaran
      await atomicPatch(order._id, order._rev)
        .set({
          courierOfferedAt: null,
          rejectedCourierIds: nextRejected,
        })
        .unset(['courier'])
        .commit()

      const isPaidQrisReject =
        order.paymentMethod === 'qris' && order.paymentStatus === 'paid'
      const adminAlert = buildAdminProgressLogMessage({
        orderNumber,
        customerName: order.customerName,
        stageLabel: isPaidQrisReject
          ? 'Butuh Penugasan Kurir / Cek Refund QRIS'
          : 'Butuh Penugasan Kurir Manual',
        detail: isPaidQrisReject
          ? `${prevCourierName} menolak tugas dan seluruh kurir aktif sudah mendapat penawaran. Pesanan ini SUDAH LUNAS QRIS (Rp${Math.round(order.totalAmount || 0).toLocaleString('id-ID')}) - tugaskan kurir manual atau batalkan untuk proses refund.`
          : `${prevCourierName} menolak tugas dan seluruh kurir aktif sudah mendapat penawaran. Silakan atur kurir melalui Pusat Kendali Admin.`,
        itemsSummary: itemsText,
      })
      await sendWhatsAppNotification(adminPhone, adminAlert)

      return {
        success: true,
        message: 'Penolakan dicatat dan Admin telah diberi laporan untuk penugasan manual.',
      }
    }

    // Validasi kepemilikan kurir bila aksi dilakukan lewat tautan WA kurir
    if (actionGuard?.role === 'courier' && courierId) {
      const rejectedList: string[] = Array.isArray(order.rejectedCourierIds)
        ? order.rejectedCourierIds
        : []
      if (
        !order.courier?._id ||
        order.courier._id !== courierId ||
        rejectedList.includes(courierId)
      ) {
        return {
          success: false,
          error: 'Penawaran tugas ini sudah kedaluwarsa atau dialihkan ke kurir lain.',
        }
      }
    }

    // 3. Kurir Menerima Order (Menuju Penjual)
    if (newStatus === 'accepted') {
      const activeCourierId = order.courier?._id || courierId || ''
      if (activeCourierId) {
        const lockingOrders: any[] =
          (await writeClient
            .fetch(LOCKING_COURIER_ORDERS_QUERY, {}, { cache: 'no-store' })
            .catch(() => [])) || []
        const blockingOrder = findCourierBlockingOrder(
          Array.isArray(lockingOrders) ? lockingOrders : [],
          activeCourierId,
          order._id
        )
        if (blockingOrder) {
          return {
            success: false,
            error: `Anda masih memegang pesanan aktif ${blockingOrder.orderNumber}. Klik "Barang Diserahkan" di Portal Kurir (${baseUrl}/kurir) terlebih dahulu sebelum menerima order baru.`,
          }
        }
      }

      const acceptedAt = new Date().toISOString()
      const acceptedNextStatus =
        transition.effectiveStatus === 'shipped' ? 'shipped' : 'accepted'
      await atomicPatch(order._id, order._rev)
        .set({ status: acceptedNextStatus, acceptedAt, courierOfferedAt: null })
        .commit()

      const activeCourierName = order.courier?.name || 'Kurir PAWON'
      const activeCourierLabel = formatCourierLabel(activeCourierName)

      // Kabari Kurir dengan langkah lanjutan (Ambil / Antar + Lokasi Penjemputan Toko + Tagihan)
      if (order.courier?.phone) {
        const nextCourierMsg = buildCourierNextStepMessage({
          baseUrl,
          orderNumber,
          courierId: activeCourierId,
          courierName: activeCourierName,
          stage: acceptedNextStatus === 'shipped' ? 'shipped' : 'accepted',
          customerName: order.customerName,
          deliveryAddress: order.deliveryAddress,
          paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
          totalAmount: order.totalAmount || 0,
          sellerSubtotal: orderSellerSubtotal,
          items: cleanItems,
        })
        await sendWhatsAppNotification(order.courier.phone, nextCourierMsg)
      }

      // Kabari Penjual agar bersiap diserahkan ke kurir beserta identitas kendaraan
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
          `*PAWON PONDOKREJO - INFO KURIR*\n--------------------------------\nNo. Pesanan : ${orderNumber}\nKurir       : ${activeCourierLabel}\nNo. WA Kurir: ${order.courier?.phone || '-'}\n\nKurir telah menerima tugas dan sedang menuju lapak Anda untuk mengambil pesanan atas nama ${order.customerName}.\nPantau foto & detail kurir: ${baseUrl}/lapak`
        )
      }

      // Kabari Pembeli nama + kendaraan + plat + WA kurir yang sudah resmi menyanggupi pengantaran
      const courierPhoneDisplay = order.courier?.phone
        ? ` (WA: ${normalizePhoneTo62(order.courier.phone)})`
        : ''
      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: order.customerName,
          headline: 'KURIR MENJEMPUT PESANAN',
          body: `Kurir ${activeCourierLabel}${courierPhoneDisplay} telah menerima tugas pengantaran dan sedang menuju penjual untuk mengambil pesanan Anda. Cek foto, kendaraan, & profil kurir di tautan Lacak Pesanan.`,
          items: cleanItems,
        })
      )

      await sendWhatsAppNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'Kurir Menerima Tugas',
          detail: `${activeCourierName} menerima tugas dan sedang menjemput pesanan ke penjual.`,
        })
      )

      return { success: true }
    }

    // 4. Penjual Menyerahkan / Kurir Sudah Mengambil Barang
    if (newStatus === 'shipped') {
      const triggeredBySeller =
        actionGuard?.role === 'seller' ||
        (order.status === 'processing' && actionGuard?.role !== 'courier')
      const shippedUpdates: Record<string, any> = { status: 'shipped' }
      // Pertahankan courierOfferedAt bila Penjual yang klik siap tapi Kurir belum Terima Order
      if (!triggeredBySeller) {
        shippedUpdates.courierOfferedAt = null
      }

      await atomicPatch(order._id, order._rev).set(shippedUpdates).commit()

      const activeCourierName = order.courier?.name || 'Kurir PAWON'
      const activeCourierLabel = formatCourierLabel(activeCourierName)
      const activeCourierId = order.courier?._id || courierId || ''

      if (order.courier?.phone) {
        if (triggeredBySeller && order.courierOfferedAt) {
          // Kurir belum sempat Terima Order saat Penjual sudah siap -> ingatkan dengan Terima/Tolak tetap aktif
          const offerReminder = buildCourierOfferMessage({
            baseUrl,
            orderNumber,
            courierId: activeCourierId,
            courierName: activeCourierName,
            customerName: order.customerName,
            deliveryAddress: order.deliveryAddress,
            paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
            totalAmount: order.totalAmount || 0,
            sellerSubtotal: orderSellerSubtotal,
            items: cleanItems,
            notice: 'Barang sudah disiapkan penjual dan siap diambil sekarang.',
          })
          await sendWhatsAppNotification(order.courier.phone, offerReminder)
        } else {
          const nextCourierMsg = buildCourierNextStepMessage({
            baseUrl,
            orderNumber,
            courierId: activeCourierId,
            courierName: activeCourierName,
            stage: 'shipped',
            customerName: order.customerName,
            deliveryAddress: order.deliveryAddress,
            paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
            totalAmount: order.totalAmount || 0,
            sellerSubtotal: orderSellerSubtotal,
            items: cleanItems,
          })
          await sendWhatsAppNotification(order.courier.phone, nextCourierMsg)
        }
      }

      const stillWaitingCourier = triggeredBySeller && Boolean(order.courierOfferedAt)

      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: order.customerName,
          headline: 'PESANAN SIAP DIANTAR',
          body: stillWaitingCourier
            ? 'Barang pesanan Anda sudah disiapkan penjual dan sedang menunggu konfirmasi kurir pengantar.'
            : `Barang pesanan Anda sudah siap dan diserahkan ke kurir (${activeCourierLabel}) untuk segera dikirim ke alamat Anda.`,
          items: cleanItems,
        })
      )

      await sendWhatsAppNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: stillWaitingCourier
            ? 'Barang Siap - Menunggu Konfirmasi Kurir'
            : 'Barang Diserahkan ke Kurir',
          detail: stillWaitingCourier
            ? `Penjual sudah menyiapkan barang. Penawaran masih menunggu konfirmasi ${activeCourierName}.`
            : `${note || 'Barang telah disiapkan penjual dan berada di tangan kurir.'}`,
        })
      )

      return { success: true }
    }

    // 5. Kurir Mulai Mengantar / Penyedia Jasa Mulai Mengerjakan
    if (newStatus === 'delivering') {
      const deliveringAt = new Date().toISOString()
      await atomicPatch(order._id, order._rev)
        .set({ status: 'delivering', deliveringAt, courierOfferedAt: null })
        .commit()

      if (order.orderCategory === 'service') {
        const svcName =
          order.serviceItem?.name || order.serviceNameSnapshot || 'Layanan Jasa'
        const vendorName =
          order.serviceItem?.vendorName || order.vendorNameSnapshot || 'Mitra Jasa PAWON'
        await sendWhatsAppNotification(
          order.customerPhone,
          buildBuyerStatusMessage({
            baseUrl,
            orderNumber,
            customerName: order.customerName,
            headline: 'PENYEDIA JASA SANGGUP & MEMPROSES',
            body: `${vendorName} telah menyanggupi pesanan jasa ${svcName} Anda dan sedang memproses/menuju lokasi sesuai jadwal.`,
            items: cleanItems,
          })
        )
        await sendWhatsAppNotification(
          adminPhone,
          buildAdminProgressLogMessage({
            orderNumber,
            customerName: order.customerName,
            stageLabel: 'Jasa Disanggupi / Dikerjakan',
            detail: `${vendorName} menyanggupi layanan ${svcName}.`,
          })
        )
        return { success: true }
      }

      const activeCourierName = order.courier?.name || 'Kurir PAWON'
      const activeCourierLabel = formatCourierLabel(activeCourierName)
      const activeCourierId = order.courier?._id || courierId || ''
      const courierPhoneDisplay = order.courier?.phone
        ? ` (WA: ${normalizePhoneTo62(order.courier.phone)})`
        : ''
      const deliveryEta = computeOrderEtaInfo({
        orderCategory: order.orderCategory,
        status: 'delivering',
        deliveringAt,
        estimatedPrepMinutes: settings?.estimatedPrepMinutes,
        estimatedDeliveryMinutes: settings?.estimatedDeliveryMinutes,
      })
      const paymentNotice =
        order.paymentMethod === 'qris'
          ? `Pembayaran pesanan ini SUDAH LUNAS VIA QRIS (Rp${order.totalAmount.toLocaleString('id-ID')}). Anda tidak perlu membayar tunai ke kurir.`
          : `Harap siapkan uang tunai sebesar Rp${order.totalAmount.toLocaleString('id-ID')} untuk pembayaran COD.`

      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: order.customerName,
          headline: 'KURIR MENUJU ALAMAT ANDA',
          body: `Pesanan Anda sedang dalam perjalanan menuju alamat Anda bersama ${activeCourierLabel}${courierPhoneDisplay}.${deliveryEta ? ` ${deliveryEta.summaryText}.` : ''} ${paymentNotice}`,
          items: cleanItems,
        })
      )

      if (order.courier?.phone) {
        await sendWhatsAppNotification(
          order.courier.phone,
          buildCourierNextStepMessage({
            baseUrl,
            orderNumber,
            courierId: activeCourierId,
            courierName: activeCourierName,
            stage: 'delivering',
            customerName: order.customerName,
            deliveryAddress: order.deliveryAddress,
            paymentMethod: order.paymentMethod === 'qris' ? 'qris' : 'cod',
            totalAmount: order.totalAmount || 0,
          })
        )
      }

      await sendWhatsAppNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'Sedang Diantar Kurir',
          detail: `${activeCourierName} sedang dalam perjalanan menuju alamat pembeli.`,
          itemsSummary: itemsText,
        })
      )

      return { success: true }
    }

    // 6. Barang Diserahkan / Pekerjaan Jasa Selesai Dikerjakan -> Tunggu Konfirmasi Pembeli
    if (newStatus === 'delivered') {
      await atomicPatch(order._id, order._rev)
        .set({ status: 'delivered', deliveredAt: new Date().toISOString(), courierOfferedAt: null })
        .commit()

      if (order.orderCategory === 'service') {
        const svcName =
          order.serviceItem?.name || order.serviceNameSnapshot || 'Layanan Jasa'
        const vendorName =
          order.serviceItem?.vendorName || order.vendorNameSnapshot || 'Mitra Jasa PAWON'
        await sendWhatsAppNotification(
          order.customerPhone,
          buildBuyerStatusMessage({
            baseUrl,
            orderNumber,
            customerName: order.customerName,
            headline: 'PEKERJAAN JASA SELESAI',
            body: `${vendorName} melaporkan bahwa layanan ${svcName} telah selesai dikerjakan. Silakan konfirmasi selesai pada tautan di bawah.`,
            items: cleanItems,
            includeCompletionLinks: true,
          })
        )
        await sendWhatsAppNotification(
          adminPhone,
          buildAdminProgressLogMessage({
            orderNumber,
            customerName: order.customerName,
            stageLabel: 'Jasa Selesai - Menunggu Konfirmasi Pembeli',
            detail: `${vendorName} melaporkan pekerjaan ${svcName} selesai. Menunggu pembeli menekan konfirmasi selesai.`,
          })
        )
        return { success: true }
      }

      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: order.customerName,
          headline: 'PESANAN TELAH DISERAHKAN',
          body: 'Kurir kami melaporkan bahwa pesanan Anda sudah diserahkan di alamat tujuan.',
          items: cleanItems,
          includeCompletionLinks: true,
        })
      )

      await sendWhatsAppNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'Barang Tiba - Menunggu Konfirmasi Pembeli',
          detail: `${order.courier?.name || 'Kurir'} melaporkan barang sudah diterima warga. Menunggu pembeli menekan konfirmasi selesai.`,
          itemsSummary: itemsText,
        })
      )

      return { success: true }
    }

    // 7. Selesai (completed), Dibatalkan (cancelled), atau Kendala (problem)
    const isPaidQrisRefund =
      newStatus === 'cancelled' &&
      order.paymentMethod === 'qris' &&
      order.paymentStatus === 'paid'
    const patchUpdates: Record<string, any> = {
      status: newStatus,
      courierOfferedAt: null,
    }
    if (newStatus === 'cancelled') {
      if (note) patchUpdates.cancellationReason = note
      if (isPaidQrisRefund) {
        patchUpdates.paymentStatus = 'refund_pending'
        patchUpdates.refundRequestedAt = new Date().toISOString()
      }
    }
    if (newStatus === 'completed') {
      if (order.paymentMethod !== 'qris') {
        patchUpdates.paymentStatus = 'paid'
      }
      patchUpdates.completedAt = new Date().toISOString()
      const finConfig = resolveFinanceConfig(settings)
      const courierFloat =
        typeof order.courier?.customFloatCash === 'number'
          ? order.courier.customFloatCash
          : finConfig.defaultCourierFloatCash
      const finSnap = computeOrderFinanceSnapshot(order, finConfig, courierFloat)
      patchUpdates.productSubtotal = finSnap.productSubtotal
      patchUpdates.courierCommissionAmount = finSnap.courierCommissionAmount
      patchUpdates.kalurahanFeeAmount = finSnap.kalurahanFeeAmount
      patchUpdates.exceededFloatCash = finSnap.exceededFloatCash
    }
    await atomicPatch(order._id, order._rev).set(patchUpdates).commit()

    if (newStatus === 'completed') {
      // Tambah rekor transaksi berhasil warga
      if (order.customerId) {
        await writeClient
          .patch(order.customerId.replace(/^drafts\./, ''))
          .setIfMissing({ successfulOrders: 0 })
          .inc({ successfulOrders: 1 })
          .commit()
          .catch(() => {})
      }

      // Kurangi stok produk saat pesanan baru selesai (guard: order.status sebelumnya bukan completed)
      if (order.status !== 'completed') {
        for (const item of order.items || []) {
          const prodId = item?.product?._id
          const qty = Number(item?.quantity) || 0
          const currentStock = Number(item?.product?.stock)
          if (prodId && qty > 0 && !Number.isNaN(currentStock)) {
            const nextStock = Math.max(0, currentStock - qty)
            await writeClient
              .patch(String(prodId).replace(/^drafts\./, ''))
              .set({ stock: nextStock })
              .commit()
              .catch(() => {})
          }
        }
      }

      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: order.customerName,
          headline: 'PESANAN SELESAI',
          body: 'Terima kasih, pesanan Anda telah selesai. Semoga bermanfaat bagi keluarga dan turut menggerakkan ekonomi warga Pondokrejo.',
        })
      )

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
          `*PAWON PONDOKREJO - PESANAN SELESAI*\n--------------------------------\nNo. Pesanan : ${orderNumber}\nPemesan     : ${order.customerName}\n\nPesanan telah diterima pembeli dengan baik dan transaksi dinyatakan selesai.`
        )
      }
    } else if (newStatus === 'cancelled') {
      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: order.customerName,
          headline: 'PESANAN DIBATALKAN',
          body: isPaidQrisRefund
            ? `Mohon maaf, pesanan QRIS Anda dibatalkan${note ? ` (${note})` : ''}. Dana pembayaran QRIS sebesar Rp${Math.round(order.totalAmount || 0).toLocaleString('id-ID')} masuk antrean refund dan akan segera dikembalikan oleh Admin PAWON Pondokrejo.`
            : `Mohon maaf, pesanan Anda dibatalkan${note ? ` (${note})` : ''}. Anda dapat memilih produk serupa di etalase PAWON.`,
        })
      )
      if (order.courier?.phone) {
        await sendWhatsAppNotification(
          order.courier.phone,
          `*PAWON PONDOKREJO - PESANAN DIBATALKAN*\n--------------------------------\nNo. Pesanan : ${orderNumber}\n\nPesanan atas nama ${order.customerName} dibatalkan dan pengantaran tidak perlu dilanjutkan.`
        )
      }
      if (isPaidQrisRefund) {
        await sendWhatsAppNotification(
          adminPhone,
          buildAdminRefundAlertMessage({
            baseUrl,
            orderNumber,
            customerName: order.customerName,
            totalAmount: order.totalAmount || 0,
            reason: note || 'Pesanan QRIS dibatalkan setelah pembayaran diterima.',
          })
        )
      }
    }

    await sendWhatsAppNotification(
      adminPhone,
      buildAdminProgressLogMessage({
        orderNumber,
        customerName: order.customerName,
        stageLabel: getStatusLabelId(newStatus),
        detail: note || `Status pesanan diperbarui menjadi ${getStatusLabelId(newStatus)}.`,
        itemsSummary: itemsText,
      })
    )

    return { success: true }
  } catch (error: any) {
    console.error('Update status failed:', error)
    const msg = String(error?.message || '')
    if (error?.statusCode === 409 || /revision/i.test(msg)) {
      return {
        success: false,
        error: 'Status pesanan baru saja diperbarui proses lain. Muat ulang halaman dan coba lagi.',
      }
    }
    return { success: false, error: 'Gagal memperbarui status pesanan.' }
  }
}

export async function getOrderPaymentStatus(orderNumber: string) {
  try {
    const order = await writeClient.fetch<{ status?: string; paymentStatus?: string } | null>(
      `*[_type == "order" && orderNumber == $orderNumber][0]{ status, paymentStatus }`,
      { orderNumber },
      { cache: 'no-store' }
    )
    if (!order) return { success: false }
    return { success: true, data: order }
  } catch {
    return { success: false }
  }
}

export interface PickupLocationGroup {
  vendorName: string
  vendorAddress: string
  vendorPhone: string
  lat: number | null
  lng: number | null
  items: Array<{ name: string; quantity: number; note?: string }>
}

export async function getOrderPickupDetails(orderNumber: string) {
  try {
    const ord = await writeClient.fetch<any>(
      `*[_type == "order" && orderNumber == $orderNumber][0]{
        orderNumber,
        customerName,
        customerPhone,
        deliveryAddress,
        paymentMethod,
        totalAmount,
        productSubtotal,
        shippingDistanceKm,
        items[]{
          quantity,
          price,
          note,
          product->{
            name,
            vendor->{ name, address, phone, latitude, longitude }
          }
        }
      }`,
      { orderNumber },
      { cache: 'no-store' }
    )
    if (!ord) return { success: false }

    const map = new Map<string, PickupLocationGroup>()
    for (const it of ord.items || []) {
      const vName = it.product?.vendor?.name || 'Lapak UMKM'
      if (!map.has(vName)) {
        map.set(vName, {
          vendorName: vName,
          vendorAddress: it.product?.vendor?.address || 'Hubungi penjual untuk titik persis',
          vendorPhone: it.product?.vendor?.phone || '',
          lat: typeof it.product?.vendor?.latitude === 'number' ? it.product.vendor.latitude : null,
          lng: typeof it.product?.vendor?.longitude === 'number' ? it.product.vendor.longitude : null,
          items: [],
        })
      }
      map.get(vName)!.items.push({
        name: it.product?.name || 'Produk',
        quantity: it.quantity || 1,
        ...(sanitizeItemNote(it.note) ? { note: sanitizeItemNote(it.note) } : {}),
      })
    }

    const fallbackSubtotal = (ord.items || []).reduce(
      (sum: number, it: any) =>
        sum + (Number(it.price) || 0) * (Number(it.quantity) || 1),
      0
    )

    return {
      success: true,
      data: {
        orderNumber: ord.orderNumber,
        customerName: ord.customerName,
        customerPhone: ord.customerPhone,
        deliveryAddress: ord.deliveryAddress,
        paymentMethod: ord.paymentMethod,
        totalAmount: ord.totalAmount,
        sellerSubtotal: Number(ord.productSubtotal) || fallbackSubtotal,
        shippingDistanceKm:
          typeof ord.shippingDistanceKm === 'number' ? ord.shippingDistanceKm : null,
        pickups: Array.from(map.values()),
      },
    }
  } catch {
    return { success: false }
  }
}

export async function cancelVendorItemsInOrder(params: {
  orderId: string
  vendorId: string
  cancelledBy: 'vendor' | 'admin'
  reason?: string
}) {
  try {
    const cleanOrderId = params.orderId.replace(/^drafts\./, '')
    const cleanVendorId = params.vendorId.replace(/^drafts\./, '')
    const reason = (params.reason || 'Dibatalkan oleh toko').trim()

    const [order, settings] = await Promise.all([
      writeClient.fetch<any>(
        `*[_type == "order" && _id == $id][0]{
          _id,
          _rev,
          orderNumber,
          status,
          shippingFee,
          dusun,
          deliveryAddress,
          items[]{
            ...,
            "vendorId": product->vendor->_id,
            "vendorDusun": product->vendor->dusun,
            "vendorAddress": product->vendor->address
          }
        }`,
        { id: cleanOrderId },
        { cache: 'no-store' }
      ),
      writeClient.fetch(APP_SETTINGS_QUERY, {}, { cache: 'no-store' }),
    ])

    if (!order) return { success: false, error: 'Pesanan tidak ditemukan.' }
    if (['completed', 'cancelled'].includes(order.status)) {
      return { success: false, error: 'Pesanan sudah selesai atau dibatalkan.' }
    }

    const mappedItems = (order.items || []).map((it: any) => ({
      ...it,
      vendorId: it.vendorId ? String(it.vendorId).replace(/^drafts\./, '') : null,
      vendorDusun: resolvePadukuhan({ dusun: it.vendorDusun, address: it.vendorAddress }),
    }))

    const res = computePartialCancel({
      items: mappedItems,
      targetVendorId: cleanVendorId,
      buyerDusun: resolvePadukuhan({ dusun: order.dusun, address: order.deliveryAddress }),
      oldShippingFee: Number(order.shippingFee || 0),
      shippingMode: resolveShippingMode(settings),
      config: settings,
      cancelledBy: params.cancelledBy,
      reason,
    })

    if (res.cancelledCount === 0) {
      return { success: false, error: 'Tidak ada item aktif dari toko ini pada pesanan tersebut.' }
    }

    const cleanItems = res.nextItems.map((it) => {
      const { vendorId: _v, vendorDusun: _vd, vendorAddress: _va, ...rest } = it
      return rest
    })

    const patch = writeClient.patch(order._id).ifRevisionId(order._rev)
    if (res.allCancelled) {
      patch.set({
        items: cleanItems,
        status: 'cancelled',
        cancellationReason: reason,
      })
    } else {
      patch.set({
        items: cleanItems,
        productSubtotal: res.newProductSubtotal,
        shippingFee: res.newShippingFee,
        totalAmount: res.newTotalAmount,
        courierCommissionAmount: res.newCourierCommissionAmount,
        kalurahanFeeAmount: res.newKalurahanFeeAmount,
      })
    }

    await patch.commit()
    return {
      success: true,
      allCancelled: res.allCancelled,
      newTotalAmount: res.newTotalAmount,
      newShippingFee: res.newShippingFee,
    }
  } catch (err: any) {
    console.error('cancelVendorItemsInOrder error:', err)
    return { success: false, error: err?.message || 'Gagal membatalkan item toko.' }
  }
}
