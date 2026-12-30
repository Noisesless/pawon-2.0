'use server'

import { headers } from 'next/headers'
import { eq, inArray } from 'drizzle-orm'
import { OrderFormData } from '@/types'
import { CartItem } from '@/context/CartContext'
import {
  formatOrderMessage,
  sendWhatsAppNotification,
  sendAdminLogNotification,
  resolveAdminAlertPhone,
  buildAdminCodLogMessage,
  buildAdminQrisVerifyMessage,
  buildAdminProgressLogMessage,
  buildAdminRefundAlertMessage,
  buildCourierOfferMessage,
  buildCourierNextStepMessage,
  buildBuyerStatusMessage,
  getStatusLabelId,
  WaItemSummary,
} from '@/lib/whatsapp'
import {
  notifyVendorsGrouped,
  notifyCourierOrderReadyAfterPartialCancel,
} from '@/lib/orderNotifications'
import { getAppSettings } from '@/db/queries'
import { db } from '@/db'
import { products, vendors as vendorsTable } from '@/db/schema'
import { DEFAULT_PAWON_STATIC_QRIS, parseQRIS, validateCRC16 } from '@/lib/qrisEngine'
import { verifyOrderActionToken, normalizePhoneTo62, createPortalSessionToken } from '@/lib/actionToken'
import { findCourierBlockingOrder } from '@/lib/courierAssigner'
import {
  fetchProductOrderMeta,
  pickNextRoundRobinCourierSql,
  createProductOrderTx,
  ProductOrderMeta,
  fetchLifecycleOrder,
  patchOrder,
  finalizeCompletedOrderTx,
  fetchOrderPaymentStatus,
  claimQrisPaymentTx,
  fetchOrderForPickup,
  fetchLockingCourierOrders,
  markOrderItemsPickedUpTx,
  markVendorItemsReadyTx,
  cancelVendorItemsTx,
  getOrderVendorReadiness,
} from '@/db/orderRepository'
import { evaluateProductOrderTransition } from '@/lib/orderStatus'
import {
  resolveFinanceConfig,
  computeOrderFinanceSnapshot,
  toStorefrontProductPrice,
} from '@/lib/courierFinanceEngine'
import { getStoreOperatingStatus } from '@/lib/operatingHours'
import {
  calculateDistanceShipping,
  calculateDusunShipping,
  detectOutsidePondokrejoAddress,
  resolveDusunName,
  GeoPoint,
  DistanceShippingResult,
} from '@/lib/shippingCalculator'
import { computeOrderEtaInfo } from '@/lib/orderEta'
import { sanitizeItemNote, formatWaItemNoteSuffix } from '@/lib/orderItemNote'

/**
 * Mengambil base URL aktif (mendukung fallback IP LAN saat testing di mode pengembangan lokal).
 */
export async function resolveRuntimeBaseUrl(): Promise<string> {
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
    const settings = await getAppSettings()
    const rawPayload = settings?.qrisStaticPayload?.trim() || ''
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
        shippingBaseKm: settings?.shippingBaseKm ?? 1.5,
        shippingExtraFeePerKm: settings?.shippingExtraFeePerKm ?? 1500,
        shippingMaxFee: settings?.shippingMaxFee ?? 20000,
        qrisTimeoutMinutes: Math.max(1, Number(settings?.sopQrisTimeoutMinutes) || 20),
        qrisAdminPhone: resolveAdminAlertPhone(settings),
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
        shippingBaseKm: 1.5,
        shippingExtraFeePerKm: 1500,
        shippingMaxFee: 20000,
        qrisTimeoutMinutes: 20,
        qrisAdminPhone: '+62895325586281',
      },
    }
  }
}

export async function estimateOrderShipping(
  productIds: string[],
  destinationPoint?: GeoPoint | null
) {
  try {
    const settings = await getAppSettings()
    const cleanIds = productIds.map((id) => id.replace(/^drafts\./, ''))
    const numericIds = cleanIds.map((id) => Number(id)).filter((n) => Number.isFinite(n))
    const vendorRows =
      numericIds.length === 0
        ? []
        : await db
            .select({
              lat: vendorsTable.latitude,
              lng: vendorsTable.longitude,
              dusun: vendorsTable.dusun,
              address: vendorsTable.address,
            })
            .from(products)
            .innerJoin(vendorsTable, eq(products.vendorId, vendorsTable.id))
            .where(inArray(products.id, numericIds))
    const vendorPoints = vendorRows
      .map((v) => ({ lat: Number(v.lat), lng: Number(v.lng) }))
      .filter((v) => Number.isFinite(v.lat) && Number.isFinite(v.lng))

    const dusunNames = vendorRows
      .map((v) => resolveDusunName({ dusun: v.dusun, address: v.address }))
      .filter((d): d is string => Boolean(d))
    const dusunCalc = calculateDusunShipping(dusunNames, settings, {
      vendorPoints,
      destinationPoint,
      isDistanceShippingEnabled: Boolean(settings.isDistanceShippingEnabled),
    })
    if (dusunCalc.dusunCount > 0) {
      return {
        success: true,
        data: {
          shippingFee: dusunCalc.shippingFee,
          courierCommissionAmount: dusunCalc.courierCommissionAmount,
          kalurahanFeeAmount: dusunCalc.kalurahanFeeAmount,
          distanceKm: dusunCalc.spreadKm,
          isDistanceBased: true,
        },
      }
    }

    const calc = calculateDistanceShipping({
      vendorPoints,
      destinationPoint,
      config: settings,
    })

    return { success: true, data: calc }
  } catch {
    return {
      success: true,
      data: calculateDistanceShipping({ vendorPoints: [], destinationPoint: null, config: null }),
    }
  }
}

export async function createOrder(
  formData: OrderFormData,
  items: CartItem[],
  totalAmount: number,
  shippingFee: number,
  customerId?: string,
  destinationCoords?: GeoPoint | null,
  destinationDusun?: string | null,
  isExactGps?: boolean
) {
  try {
    const settings = await getAppSettings()
    const adminPhone = settings?.adminPhone || '+62895325586281'

    const opStatus = getStoreOperatingStatus(settings)
    if (!opStatus.isOpen) {
      return {
        success: false,
        error: opStatus.reason || 'PAWON sedang tutup sementara.',
      }
    }

    if (
      settings.isDistanceShippingEnabled &&
      isExactGps === false &&
      detectOutsidePondokrejoAddress(formData.address)
    ) {
      return {
        success: false,
        error:
          "Alamat Anda terdeteksi di luar Kalurahan Pondokrejo. Silakan pilih 'Luar Kalurahan Pondokrejo' dan tekan tombol Lokasi Saya (GPS) agar ongkos kirim & peta kurir akurat.",
      }
    }

    if (!Array.isArray(items) || items.length === 0) {
      return { success: false, error: 'Keranjang belanja masih kosong.' }
    }

    const sanitizedItems = items.map((it) => {
      const qtyNum = Number(it.quantity)
      return {
        ...it,
        cleanProdId: String(it._id || '').replace(/^drafts\./, ''),
        cleanQty: qtyNum,
      }
    })
    for (const it of sanitizedItems) {
      if (!it.cleanProdId || !Number.isInteger(it.cleanQty) || it.cleanQty < 1 || it.cleanQty > 999) {
        return {
          success: false,
          error: `Jumlah pesanan untuk "${it.name || 'produk'}" tidak valid.`,
        }
      }
    }

    const productIds = sanitizedItems.map((i) => i.cleanProdId)
    const productsWithVendorStatus = await fetchProductOrderMeta(productIds)

    const productMetaById = new Map<string, ProductOrderMeta>()
    for (const p of productsWithVendorStatus) {
      productMetaById.set(String(p.id), p)
    }

    for (const it of sanitizedItems) {
      if (!productMetaById.has(it.cleanProdId)) {
        return {
          success: false,
          error: `Produk "${it.name || 'pilihan Anda'}" sudah tidak tersedia. Silakan muat ulang keranjang.`,
        }
      }
    }

    const requestedQtyByProductId = new Map<string, number>()
    for (const it of sanitizedItems) {
      requestedQtyByProductId.set(
        it.cleanProdId,
        (requestedQtyByProductId.get(it.cleanProdId) || 0) + it.cleanQty
      )
    }

    for (const p of productsWithVendorStatus) {
      if (p.vendor.isOpen === false) {
        return {
          success: false,
          error: `Gagal membuat pesanan. Toko "${p.vendor.name}" (${p.name}) sedang tutup: ${p.vendor.closingMessage || 'Maaf, kami sedang tidak menerima pesanan.'}`,
        }
      }
      const availableStock = Number(p.stock ?? 0)
      const requestedQty = requestedQtyByProductId.get(String(p.id)) || 0
      if (availableStock <= 0) {
        return {
          success: false,
          error: `Maaf, stok "${p.name}" saat ini habis. Silakan hapus dari keranjang Anda.`,
        }
      }
      if (requestedQty > availableStock) {
        return {
          success: false,
          error: `Maaf, stok "${p.name}" tersisa ${availableStock}. Silakan sesuaikan jumlah di keranjang Anda.`,
        }
      }
    }

    const orderNumber = `ORD-${Math.random().toString(36).substr(2, 9).toUpperCase()}`
    const itemFee =
      typeof (settings as any)?.kalurahanItemFee === 'number'
        ? Math.max(0, Number((settings as any).kalurahanItemFee))
        : 0
    const resolvedItems = sanitizedItems.map((item) => {
      const cleanNote = sanitizeItemNote(item.note)
      const prodNum = Number(item.cleanProdId)
      const prodMeta = productMetaById.get(item.cleanProdId)!
      const sellerUnitPrice = Math.max(0, Number(prodMeta.price ?? 0))
      const buyerUnitPrice = toStorefrontProductPrice(sellerUnitPrice, itemFee)
      return {
        productId: Number.isFinite(prodNum) ? prodNum : null,
        quantity: item.cleanQty,
        price: buyerUnitPrice,
        sellerPrice: sellerUnitPrice,
        ...(cleanNote ? { note: cleanNote } : {}),
        productName: prodMeta.name || item.name,
        vendorName: prodMeta.vendor.name || item.vendorName,
        // Disimpan agar pembatalan sebagian per toko bisa dikelompokkan setelah produk dihapus
        vendorId: prodMeta.vendor.id,
      }
    })

    const isQris = formData.paymentMethod === 'qris'
    const nowIso = new Date().toISOString()
    const estimatedPrepMinutes = Math.max(1, Number(settings?.estimatedPrepMinutes) || 15)
    const estimatedDeliveryMinutes = Math.max(1, Number(settings?.estimatedDeliveryMinutes) || 20)

    const vendorOriginEntities = productsWithVendorStatus
      .map((p: any) => p.vendor)
      .filter(Boolean)

    // Untuk COD: langsung cari kurir giliran terdekat & adil tanpa campur tangan Admin
    const roundRobinResult = !isQris
      ? await pickNextRoundRobinCourierSql([], undefined, {
          vendorPoints: vendorOriginEntities,
        })
      : { courier: null, totalActiveCount: 0, remainingCount: 0 }

    const vendorPoints = productsWithVendorStatus
      .filter(
        (p) =>
          typeof p.vendor.latitude === 'number' &&
          typeof p.vendor.longitude === 'number'
      )
      .map((p) => ({
        lat: p.vendor.latitude as number,
        lng: p.vendor.longitude as number,
      }))

    // Ongkir multi-padukuhan: 6.000 x jumlah padukuhan unik + tambahan jarak
    const vendorDusunNames = productsWithVendorStatus
      .map((p: any) => resolveDusunName({ dusun: p.vendor?.dusun, address: p.vendor?.address }))
      .filter((d): d is string => Boolean(d))

    const dusunCalc = calculateDusunShipping(vendorDusunNames, settings, {
      vendorPoints,
      destinationPoint: destinationCoords,
      isDistanceShippingEnabled: Boolean(settings.isDistanceShippingEnabled),
    })
    const useDusunShipping = dusunCalc.dusunCount > 0

    const distCalc: DistanceShippingResult = useDusunShipping
      ? {
          shippingFee: dusunCalc.shippingFee,
          courierCommissionAmount: dusunCalc.courierCommissionAmount,
          kalurahanFeeAmount: dusunCalc.kalurahanFeeAmount,
          distanceKm: dusunCalc.spreadKm,
          isDistanceBased: true,
        }
      : calculateDistanceShipping({
          vendorPoints,
          destinationPoint: destinationCoords,
          config: settings,
        })

    const effectiveShippingFee = distCalc.isDistanceBased
      ? distCalc.shippingFee
      : Math.max(0, Number(settings?.defaultShippingFee ?? shippingFee ?? 6000))
    const computedProductSubtotal = resolvedItems.reduce(
      (sum, it) => sum + Number(it.price || 0) * Number(it.quantity || 0),
      0
    )
    const computedSellerSubtotal = resolvedItems.reduce(
      (sum, it) => sum + Number(it.sellerPrice ?? it.price ?? 0) * Number(it.quantity || 0),
      0
    )
    const itemKalurahanFee = Math.max(0, computedProductSubtotal - computedSellerSubtotal)
    const effectiveTotalAmount =
      computedProductSubtotal > 0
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
          ? distCalc.kalurahanFeeAmount + itemKalurahanFee
          : undefined,
        items: resolvedItems.map((it) => ({
          price: it.price,
          sellerPrice: it.sellerPrice,
          quantity: it.quantity,
        })),
      },
      finConfig
    )

    // Titik tengah dropdown dusun hanya untuk estimasi ongkir, jangan disimpan
    // atau dikirim ke WA kurir seolah-olah koordinat GPS asli rumah pembeli.
    const persistedCoords = isExactGps === false ? null : destinationCoords
    const cleanDestinationDusun =
      destinationDusun === 'LUAR_PONDOKREJO'
        ? 'Luar Kalurahan'
        : destinationDusun || resolveDusunName({ address: formData.address }) || null

    const created = await createProductOrderTx({
      orderNumber,
      orderCategory: 'product',
      customerName: formData.name,
      customerPhone: formData.phone,
      deliveryAddress: formData.address,
      totalAmount: effectiveTotalAmount,
      shippingFee: effectiveShippingFee,
      productSubtotal: finSnap.productSubtotal,
      courierCommissionAmount: finSnap.courierCommissionAmount,
      kalurahanFeeAmount: finSnap.kalurahanFeeAmount,
      exceededFloatCash: finSnap.exceededFloatCash,
      paymentMethod: isQris ? 'qris' : 'cod',
      status: isQris ? 'pending' : 'processing',
      customerId: customerId || undefined,
      courierId: !isQris && roundRobinResult.courier ? roundRobinResult.courier._id : undefined,
      courierOfferedAt: !isQris && roundRobinResult.courier ? new Date(nowIso) : undefined,
      processingAt: !isQris ? new Date(nowIso) : undefined,
      estimatedPrepMinutes,
      estimatedDeliveryMinutes,
      shippingDistanceKm: typeof distCalc.distanceKm === 'number' ? distCalc.distanceKm : undefined,
      isDistanceBasedShipping: Boolean(distCalc.isDistanceBased),
      destinationLat:
        persistedCoords && typeof persistedCoords.lat === 'number'
          ? persistedCoords.lat
          : undefined,
      destinationLng:
        persistedCoords && typeof persistedCoords.lng === 'number'
          ? persistedCoords.lng
          : undefined,
      destinationDusun: cleanDestinationDusun,
      items: resolvedItems,
    })
    const orderId = created.orderId

    if (orderId) {
      const baseUrl = await resolveRuntimeBaseUrl()
      const baseOrderMessage = formatOrderMessage(
        orderNumber,
        formData.name,
        formData.phone,
        formData.address,
        resolvedItems.map((i) => ({
          name: i.productName,
          quantity: i.quantity,
          price: i.price,
          note: i.note,
        })),
        computedProductSubtotal,
        effectiveShippingFee,
        effectiveTotalAmount,
        isQris ? 'qris' : 'cod',
        persistedCoords
      )

      const enrichedItems = items.map((i, idx) => {
        const cleanProdId = i._id.replace(/^drafts\./, '')
        const meta = productMetaById.get(cleanProdId)
        const resolved = resolvedItems[idx]
        return {
          name: i.name,
          quantity: i.quantity,
          // WA penjual menerima harga bersih penjual (sellerPrice)
          price: resolved?.sellerPrice ?? i.price,
          note: sanitizeItemNote(i.note),
          vendorId: meta?.vendor.id != null ? String(meta.vendor.id) : undefined,
          vendorName: meta?.vendor.name || i.vendorName,
          vendorPhone: meta?.vendor.phone,
          vendorAddress: meta?.vendor.address ?? undefined,
          vendorLat: meta?.vendor.latitude ?? null,
          vendorLng: meta?.vendor.longitude ?? null,
        }
      })

      const adminAlertPhone = resolveAdminAlertPhone(settings)

      if (isQris) {
        // QRIS: Admin menerima 1 tautan verifikasi dana masuk (Penjual & Kurir menunggu lunas)
        const adminQrisMsg = buildAdminQrisVerifyMessage({
          baseUrl,
          orderNumber,
          baseMessage: baseOrderMessage,
          totalAmount: effectiveTotalAmount,
        })
        await Promise.allSettled([
          import('@/lib/webPush').then((m) =>
            m.sendAdminWebPush({
              title: 'Verifikasi QRIS Baru',
              body: `${orderNumber} - Rp${effectiveTotalAmount.toLocaleString('id-ID')} (${formData.name})`,
              url: '/admin',
              tag: `admin-qris-${orderNumber}`,
            })
          ),
          sendWhatsAppNotification(adminAlertPhone, adminQrisMsg),
        ])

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
          adminAlertPhone,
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
            destination: persistedCoords,
          })
          await sendWhatsAppNotification(roundRobinResult.courier.phone, courierMsg)

          import('@/lib/webPush')
            .then((m) =>
              m.sendWebPushToTarget({
                role: 'courier',
                subjectId: roundRobinResult.courier!._id,
                payload: {
                  title: 'Tugas Pengantaran Baru',
                  body: `${orderNumber} untuk ${formData.name}. Segera terima tugas.`,
                  url: '/kurir',
                  tag: `courier-offer-${orderNumber}`,
                },
              })
            )
            .catch(() => {})

          const adminLogMsg = buildAdminCodLogMessage({
            baseMessage: baseOrderMessage,
            courierName: roundRobinResult.courier.name,
            sellerNames,
          })
          await sendAdminLogNotification(adminPhone, adminLogMsg, settings?.isAdminWaLogEnabled === true)
        } else {
          // Alert kritis: semua kurir sibuk/tidak aktif saat checkout — admin wajib tahu
          const itemsSummary = items
            .map((i) => `- ${i.name} x${i.quantity}`)
            .join('\n')
          const noCourierAlert = buildAdminProgressLogMessage({
            orderNumber,
            customerName: formData.name,
            stageLabel: 'PERLU TUGAS KURIR MANUAL',
            detail: `Pesanan COD Rp${effectiveTotalAmount.toLocaleString('id-ID')} (${formData.name}) belum ada kurir yang bisa menerima giliran otomatis. Tugaskan kurir via Dasbor Admin; sweep otomatis akan menugaskan kurir begitu tersedia.`,
            itemsSummary,
          })
          await Promise.allSettled([
            import('@/lib/webPush').then((m) =>
              m.sendAdminWebPush({
                title: 'Perlu Tugas Kurir Manual',
                body: `${orderNumber} (${formData.name}) belum ada kurir otomatis tersedia.`,
                url: '/admin',
                tag: `admin-no-courier-${orderNumber}`,
              })
            ),
            sendWhatsAppNotification(adminAlertPhone, noCourierAlert),
          ])
        }
      }
    }

    const buyerPhoneSubject = normalizePhoneTo62(formData.phone) || formData.phone.trim()
    const buyerSessionToken = buyerPhoneSubject
      ? createPortalSessionToken('buyer', buyerPhoneSubject)
      : undefined

    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'buyer',
      actorId: customerId || buyerPhoneSubject,
      actorName: formData.name,
      action: 'order.create',
      entityType: 'order',
      entityId: orderNumber,
      summary: `Order baru ${orderNumber} (${isQris ? 'QRIS' : 'COD'}) Rp${effectiveTotalAmount.toLocaleString('id-ID')}`,
      metadata: {
        paymentMethod: isQris ? 'qris' : 'cod',
        shippingFee: effectiveShippingFee,
        totalAmount: effectiveTotalAmount,
        dusun: cleanDestinationDusun,
      },
    })

    return {
      success: true,
      orderId,
      orderNumber,
      buyerSessionToken,
      totalAmount: effectiveTotalAmount,
      shippingFee: effectiveShippingFee,
    }
  } catch (error: any) {
    console.error('Order creation failed:', error)
    const detailMsg = error?.message || ''
    return { success: false, error: 'Gagal membuat pesanan: ' + (detailMsg || 'Terjadi kesalahan sistem.') }
  }
}

export async function updateOrderStatus(
  orderNumber: string,
  newStatus: string,
  note?: string,
  courierId?: string,
  courierPhoneParam?: string,
  actionGuard?: { role: string; token?: string | null; vendorId?: string | null }
) {
  try {
    const [order, settings] = await Promise.all([
      fetchLifecycleOrder(orderNumber),
      getAppSettings(),
    ])

    const adminPhone = settings?.adminPhone || '+62895325586281'
    if (!order) {
      return { success: false, error: 'Pesanan tidak ditemukan.' }
    }

    // Wajibkan token pengaman pada seluruh panggilan updateOrderStatus
    // agar endpoint Server Action tidak dapat dipanggil langsung tanpa otorisasi.
    if (!actionGuard || !actionGuard.token) {
      return {
        success: false,
        error: 'Akses ditolak. Gunakan tautan konfirmasi atau portal resmi PAWON.',
      }
    }
    const valid = verifyOrderActionToken(
      actionGuard.token,
      orderNumber,
      actionGuard.role,
      newStatus,
      courierId,
      actionGuard.vendorId || undefined
    )
    if (!valid) {
      return {
        success: false,
        error: 'Tautan aksi tidak valid atau sudah tidak berlaku.',
      }
    }

    // Cegah perubahan status pesanan yang sudah selesai/dibatalkan atau langkah mundur (anti-stale WA link).
    // Guard konkurensi: WHERE status = status saat dibaca (pengganti _rev CAS Sanity).
    const currentStatus = order.status
    const atomicPatch = async (updates: Record<string, any>) => {
      const res = await patchOrder(order._id, updates, currentStatus)
      if (!res.ok && res.conflict) {
        const err: any = new Error('Status pesanan baru saja diperbarui proses lain.')
        err.statusCode = 409
        throw err
      }
      return res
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
            orderCategory: order.orderCategory,
          })

    if (!transition.allowed && newStatus !== 'admin_override') {
      return {
        success: false,
        error:
          transition.reason ||
          `Pesanan ini sudah berstatus "${getStatusLabelId(order.status)}" dan tidak dapat diubah lagi.`,
      }
    }

    if (newStatus === 'problem' && currentStatus === 'problem') {
      return {
        success: true,
        message: 'Kendala pesanan ini sudah tercatat dan sedang ditangani Admin.',
      }
    }

    const baseUrl = await resolveRuntimeBaseUrl()

    // Penjual pada pesanan produk (tautan WA / Portal Lapak): wajib scope per toko
    // agar 1 toko tidak pernah membatalkan atau menaikkan status global order multi-toko.
    if (
      actionGuard?.role === 'seller' &&
      order.orderCategory !== 'service' &&
      (newStatus === 'cancelled' || newStatus === 'shipped')
    ) {
      const readiness = await getOrderVendorReadiness(orderNumber)
      const explicitVendorId = actionGuard.vendorId
        ? String(actionGuard.vendorId).replace(/^drafts\./, '')
        : ''

      if (!explicitVendorId && readiness?.isMultiVendor) {
        return {
          success: false,
          error:
            'Pesanan ini gabungan beberapa toko. Silakan kelola barang toko Anda melalui Portal Lapak (/lapak) atau hubungi Admin.',
        }
      }

      const targetVendorId =
        explicitVendorId ||
        (readiness && readiness.activeVendorIds.length === 1
          ? readiness.activeVendorIds[0]
          : '')

      if (newStatus === 'cancelled' && targetVendorId) {
        const cleanCancelReason = (note || '').trim() || 'Stok habis / berhalangan'
        const cancelRes = await cancelVendorItemsTx(
          orderNumber,
          targetVendorId,
          cleanCancelReason,
          'penjual'
        )
        if (!cancelRes.ok) {
          return { success: false, error: cancelRes.error || 'Gagal membatalkan item toko.' }
        }

        const rupiah = (v: number) => `Rp${Math.round(v || 0).toLocaleString('id-ID')}`
        const totalRefund = cancelRes.totalRefundAmount ?? cancelRes.refundAmount ?? 0
        const buyerBody = cancelRes.allCancelled
          ? `Mohon maaf, penjual membatalkan pesanan Anda (${cancelRes.reason}).${
              cancelRes.wasPaidQris
                ? ` Dana QRIS sebesar ${rupiah(totalRefund)} masuk antrean refund Admin PAWON Pondokrejo.`
                : ' Anda dapat memilih produk serupa di etalase PAWON.'
            }`
          : `Penjual membatalkan ${cancelRes.cancelledCount} item pada pesanan Anda (toko lain tetap diproses).\nAlasan: ${cancelRes.reason}\n\nRefund putaran ini ${rupiah(cancelRes.refundAmount!)}, total refund Anda ${rupiah(totalRefund)}${
              (cancelRes.shippingRefund ?? 0) > 0
                ? ` (termasuk selisih ongkir ${rupiah(cancelRes.shippingRefund!)})`
                : ''
            }.\nTotal pesanan baru: ${rupiah(cancelRes.newTotalAmount!)}${
              cancelRes.promotedToShipped
                ? '\n\nBarang tersisa dari toko lain sudah siap diambil kurir.'
                : ''
            }`

        await sendWhatsAppNotification(
          cancelRes.customerPhone || order.customerPhone,
          buildBuyerStatusMessage({
            baseUrl,
            orderNumber,
            customerName: cancelRes.customerName || order.customerName,
            headline: cancelRes.allCancelled
              ? 'PESANAN DIBATALKAN PENJUAL'
              : 'SEBAGIAN PESANAN DIBATALKAN PENJUAL',
            body: buyerBody,
          })
        )

        if (cancelRes.courierPhone) {
          if (cancelRes.allCancelled) {
            await sendWhatsAppNotification(
              cancelRes.courierPhone,
              `*PAWON PONDOKREJO - PESANAN DIBATALKAN*\n--------------------------------\nNo. Pesanan : ${orderNumber}\n\nPesanan atas nama ${cancelRes.customerName || order.customerName} dibatalkan penjual dan pengantaran tidak perlu dilanjutkan.`
            )
          } else if (cancelRes.promotedToShipped) {
            const freshOrder = await fetchLifecycleOrder(orderNumber)
            if (freshOrder) {
              await notifyCourierOrderReadyAfterPartialCancel({
                baseUrl,
                order: freshOrder,
                cancelledCount: cancelRes.cancelledCount ?? 0,
                reason: cleanCancelReason,
              })
            }
          } else {
            await sendWhatsAppNotification(
              cancelRes.courierPhone,
              `*PAWON PONDOKREJO - Penjual Membatalkan Sebagian Pesanan*\nPesanan ${orderNumber} berkurang ${cancelRes.cancelledCount} item atas permintaan penjual.\nSilakan sesuaikan jumlah barang saat jemput.`
            )
          }
        }

        if (cancelRes.wasPaidQris) {
          const qrisRefundPhone = resolveAdminAlertPhone(settings)
          await Promise.allSettled([
            import('@/lib/webPush').then((m) =>
              m.sendAdminWebPush({
                title: 'Perlu Refund QRIS',
                body: `${orderNumber} - Rp${Math.round(totalRefund).toLocaleString('id-ID')} (${cancelRes.customerName || order.customerName})`,
                url: '/admin',
                tag: `admin-refund-${orderNumber}`,
              })
            ),
            sendWhatsAppNotification(
              qrisRefundPhone,
              buildAdminRefundAlertMessage({
                baseUrl,
                orderNumber,
                customerName: cancelRes.customerName || order.customerName,
                totalAmount: totalRefund,
                reason: cleanCancelReason,
              })
            ),
          ])
        } else {
          await sendAdminLogNotification(
            adminPhone,
            buildAdminProgressLogMessage({
              orderNumber,
              customerName: cancelRes.customerName || order.customerName,
              stageLabel: cancelRes.allCancelled
                ? 'Pesanan Dibatalkan Penjual'
                : 'Pembatalan Sebagian Penjual',
              detail: `Vendor ID ${targetVendorId}: ${cancelRes.cancelledCount} item batal. Alasan: ${cleanCancelReason}. Total baru: ${rupiah(cancelRes.newTotalAmount ?? 0)}.`,
            }),
            settings?.isAdminWaLogEnabled === true
          )
        }

        const { logActivity } = await import('@/lib/activityLogger')
        await logActivity({
          actorRole: 'vendor',
          actorId: targetVendorId,
          actorName: `Vendor #${targetVendorId}`,
          action: cancelRes.allCancelled ? 'order.cancel' : 'order.vendor_cancel',
          entityType: 'order',
          entityId: orderNumber,
          summary: cancelRes.allCancelled
            ? `Penjual #${targetVendorId} membatalkan seluruh pesanan ${orderNumber}`
            : `Penjual #${targetVendorId} membatalkan ${cancelRes.cancelledCount} item pada ${orderNumber}`,
          metadata: {
            vendorId: targetVendorId,
            reason: cleanCancelReason,
            allCancelled: cancelRes.allCancelled,
            refundAmount: cancelRes.refundAmount,
            totalRefundAmount: totalRefund,
          },
        })

        return {
          success: true,
          message: cancelRes.allCancelled
            ? `Pesanan ${orderNumber} dibatalkan (seluruh item kosong).`
            : `Barang toko Anda (${cancelRes.cancelledCount} item) dibatalkan. Toko lain pada pesanan ${orderNumber} tetap diproses.`,
        }
      }

      if (newStatus === 'shipped' && targetVendorId) {
        const readyRes = await markVendorItemsReadyTx(orderNumber, targetVendorId)
        if (!readyRes.ok) {
          return { success: false, error: readyRes.error || 'Gagal menandai kesiapan barang.' }
        }
        if ((readyRes.markedCount ?? 0) === 0 && !readyRes.alreadyReady) {
          return {
            success: false,
            error: 'Tidak ada item aktif milik toko Anda yang dapat ditandai siap.',
          }
        }
        if ((readyRes.markedCount ?? 0) > 0) {
          const { logActivity } = await import('@/lib/activityLogger')
          await logActivity({
            actorRole: 'vendor',
            actorId: targetVendorId,
            actorName: `Vendor #${targetVendorId}`,
            action: 'order.vendor_ready',
            entityType: 'order',
            entityId: orderNumber,
            summary: `Penjual #${targetVendorId} menandai barang siap pada ${orderNumber}`,
            metadata: { vendorId: targetVendorId, markedCount: readyRes.markedCount },
          })
        }

        const afterReadiness = await getOrderVendorReadiness(orderNumber)
        if (afterReadiness && afterReadiness.isMultiVendor && !afterReadiness.allReady) {
          // Hemat kuota WA: jangan kirim kabar prematur ke pembeli/kurir sebelum semua toko siap
          return {
            success: true,
            message: `Barang toko Anda sudah ditandai siap (${afterReadiness.readyVendorIds.length}/${afterReadiness.activeVendorIds.length} toko siap). Pesanan menunggu toko lain selesai menyiapkan.`,
          }
        }
        // Cegah kirim WA ulang bila status pesanan sudah 'shipped' (klik ganda >60 detik)
        if (order.status === 'shipped') {
          return {
            success: true,
            message: 'Pesanan sudah berstatus siap diambil kurir sebelumnya.',
          }
        }
      }
    }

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
      (order.items || []).reduce(
        (sum: number, it: any) =>
          sum + Number(it.sellerPrice ?? it.price ?? 0) * (Number(it.quantity) || 0),
        0
      )
    const orderDestination =
      typeof order.destinationLat === 'number' && typeof order.destinationLng === 'number'
        ? { lat: order.destinationLat, lng: order.destinationLng }
        : null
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
      price: Number(i.sellerPrice ?? i.price ?? 0),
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
      const rr = await pickNextRoundRobinCourierSql(excludedIds, courierId, {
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
        patchFields.courierId = rr.courier._id
        patchFields.courierOfferedAt = nowIso
      }
      await atomicPatch(patchFields)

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
      const adminAlertPhone = resolveAdminAlertPhone(settings)
      const sellerNames = await notifyVendorsGrouped(
        baseUrl,
        orderNumber,
        order.customerName,
        queuedCourierName,
        enrichedForSeller,
        adminAlertPhone,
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
          destination: orderDestination,
        })
        await sendWhatsAppNotification(rr.courier.phone, courierOffer)

        import('@/lib/webPush')
          .then((m) =>
            m.sendWebPushToTarget({
              role: 'courier',
              subjectId: rr.courier!._id,
              payload: {
                title: 'Tugas Pengantaran Baru',
                body: `${orderNumber} untuk ${order.customerName}. Segera terima tugas.`,
                url: '/kurir',
                tag: `courier-offer-${orderNumber}`,
              },
            })
          )
          .catch(() => {})
      }

      import('@/lib/webPush')
        .then((m) =>
          m.sendWebPushToTarget({
            role: 'buyer',
            subjectId: orderNumber,
            payload: {
              title: newStatus === 'paid' ? 'Pembayaran QRIS Dikonfirmasi' : 'Pesanan COD Diproses',
              body: `Pesanan ${orderNumber} sedang disiapkan penjual.`,
              url: `/track/${orderNumber}`,
              tag: `buyer-order-${orderNumber}`,
            },
          })
        )
        .catch(() => {})

      // Log WA ke Admin (tanpa link)
      if (rr.courier) {
        // Log info progres — digunting bila toggle admin WA log OFF
        const adminLog = buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel:
            newStatus === 'paid'
              ? 'Pembayaran QRIS Terverifikasi & Diteruskan Otomatis'
              : 'Pesanan COD Diteruskan Otomatis',
          detail: `Penjual: ${sellerNames.join(', ') || '-'}. Kurir giliran: ${rr.courier.name}.`,
          itemsSummary: itemsText,
        })
        await sendAdminLogNotification(adminPhone, adminLog, settings?.isAdminWaLogEnabled === true)
      } else {
        // Kritis: tidak ada kurir tersedia — selalu kirim (butuh aksi admin)
        const adminLog = buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'PERLU TUGAS KURIR MANUAL',
          detail: `Penjual: ${sellerNames.join(', ') || '-'}. Belum ada kurir aktif — sweep otomatis akan menugaskan begitu kurir tersedia; atau tugaskan manual via Dasbor Admin.`,
          itemsSummary: itemsText,
        })
        await Promise.allSettled([
          import('@/lib/webPush').then((m) =>
            m.sendAdminWebPush({
              title: 'Perlu Tugas Kurir Manual',
              body: `${orderNumber} (${order.customerName}) belum ada kurir aktif.`,
              url: '/admin',
              tag: `admin-no-courier-${orderNumber}`,
            })
          ),
          sendWhatsAppNotification(adminAlertPhone, adminLog),
        ])
      }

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

      const rrNext = await pickNextRoundRobinCourierSql(nextRejected, undefined, {
        vendorPoints: vendorOriginEntities,
      })
      const prevCourierName = order.courier?.name || 'Kurir sebelumnya'

      if (rrNext.courier) {
        const nowIso = new Date().toISOString()
        await atomicPatch({
          status: order.status === 'shipped' ? 'shipped' : 'processing',
          courierId: rrNext.courier._id,
          courierOfferedAt: nowIso,
          rejectedCourierIds: nextRejected,
        })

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
          destination: orderDestination,
        })
        await sendWhatsAppNotification(rrNext.courier.phone, nextOfferMsg)

        import('@/lib/webPush')
          .then((m) =>
            m.sendWebPushToTarget({
              role: 'courier',
              subjectId: rrNext.courier!._id,
              payload: {
                title: 'Tugas Pengantaran Dialihkan',
                body: `${orderNumber} untuk ${order.customerName}. Segera konfirmasi.`,
                url: '/kurir',
                tag: `courier-offer-${orderNumber}`,
              },
            })
          )
          .catch(() => {})

        const adminLog = buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'Pengalihan Kurir Otomatis',
          detail: `${prevCourierName} menolak tugas. Giliran dialihkan ke ${rrNext.courier.name}.`,
        })
        await sendAdminLogNotification(adminPhone, adminLog, settings?.isAdminWaLogEnabled === true)

        return {
          success: true,
          message: `Tugas berhasil dialihkan ke kurir berikutnya (${rrNext.courier.name}).`,
        }
      }

      // Semua kurir aktif menolak dalam 1 putaran
      await atomicPatch({
        courierOfferedAt: null,
        rejectedCourierIds: nextRejected,
        courierId: null,
      })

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
      const adminAlertPhone = resolveAdminAlertPhone(settings)
      await Promise.allSettled([
        import('@/lib/webPush').then((m) =>
          m.sendAdminWebPush({
            title: isPaidQrisReject
              ? 'Butuh Kurir / Cek Refund QRIS'
              : 'Butuh Penugasan Kurir Manual',
            body: `${orderNumber} (${order.customerName}) ditolak semua kurir aktif.`,
            url: '/admin',
            tag: `admin-reject-all-${orderNumber}`,
          })
        ),
        sendWhatsAppNotification(adminAlertPhone, adminAlert),
      ])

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
        const lockingOrders: any[] = await fetchLockingCourierOrders().catch(() => [])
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
      await atomicPatch({
        status: acceptedNextStatus,
        acceptedAt,
        courierOfferedAt: null,
      })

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
          destination: orderDestination,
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

      import('@/lib/webPush')
        .then((m) =>
          m.sendWebPushToTarget({
            role: 'buyer',
            subjectId: orderNumber,
            payload: {
              title: 'Kurir Menjemput Pesanan',
              body: `${activeCourierName} menuju penjual untuk ${orderNumber}.`,
              url: `/track/${orderNumber}`,
              tag: `buyer-order-${orderNumber}`,
            },
          })
        )
        .catch(() => {})

      await sendAdminLogNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'Kurir Menerima Tugas',
          detail: `${activeCourierName} menerima tugas dan sedang menjemput pesanan ke penjual.`,
        }),
        settings?.isAdminWaLogEnabled === true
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

      await atomicPatch(shippedUpdates)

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
            destination: orderDestination,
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
            destination: orderDestination,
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

      await sendAdminLogNotification(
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
        }),
        settings?.isAdminWaLogEnabled === true
      )

      return { success: true }
    }

    // 5. Kurir Mulai Mengantar ke Alamat Pembeli
    if (newStatus === 'delivering') {
      const deliveringAt = new Date().toISOString()
      await atomicPatch({ status: 'delivering', deliveringAt, courierOfferedAt: null })

      // Barang sudah di tangan kurir: pembatalan penjual ditutup sejak momen ini.
      await markOrderItemsPickedUpTx(orderNumber)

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

      import('@/lib/webPush')
        .then((m) =>
          m.sendWebPushToTarget({
            role: 'buyer',
            subjectId: orderNumber,
            payload: {
              title: 'Kurir Menuju Alamat Anda',
              body: `${activeCourierName} sedang mengantar pesanan ${orderNumber}.`,
              url: `/track/${orderNumber}`,
              tag: `buyer-order-${orderNumber}`,
            },
          })
        )
        .catch(() => {})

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
            destination: orderDestination,
          })
        )
      }

      await sendAdminLogNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'Sedang Diantar Kurir',
          detail: `${activeCourierName} sedang dalam perjalanan menuju alamat pembeli.`,
          itemsSummary: itemsText,
        }),
        settings?.isAdminWaLogEnabled === true
      )

      return { success: true }
    }

    // 6. Barang Sudah Diserahkan Kurir -> Tunggu Konfirmasi Pembeli
    if (newStatus === 'delivered') {
      await atomicPatch({
        status: 'delivered',
        deliveredAt: new Date().toISOString(),
        courierOfferedAt: null,
      })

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

      import('@/lib/webPush')
        .then((m) =>
          m.sendWebPushToTarget({
            role: 'buyer',
            subjectId: orderNumber,
            payload: {
              title: 'Pesanan Telah Diserahkan',
              body: `Pesanan ${orderNumber} sudah diserahkan kurir. Konfirmasi diterima di halaman lacak.`,
              url: `/track/${orderNumber}`,
              tag: `buyer-order-${orderNumber}`,
            },
          })
        )
        .catch(() => {})

      await sendAdminLogNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: 'Barang Tiba - Menunggu Konfirmasi Pembeli',
          detail: `${order.courier?.name || 'Kurir'} melaporkan barang sudah diterima warga. Menunggu pembeli menekan konfirmasi selesai.`,
          itemsSummary: itemsText,
        }),
        settings?.isAdminWaLogEnabled === true
      )

      return { success: true }
    }

    // 7. Selesai (completed), Dibatalkan (cancelled), atau Kendala (problem)
    const isPaidQrisRefund =
      newStatus === 'cancelled' &&
      order.paymentMethod === 'qris' &&
      order.paymentStatus === 'paid'
    const cumulativeRefundAmount = isPaidQrisRefund
      ? Math.round(((Number(order.refundAmount) || 0) + (Number(order.totalAmount) || 0)) * 100) /
        100
      : 0
    const patchUpdates: Record<string, any> = {
      status: newStatus,
      courierOfferedAt: null,
    }
    if (newStatus === 'cancelled') {
      if (note) patchUpdates.cancellationReason = note
      if (isPaidQrisRefund) {
        patchUpdates.paymentStatus = 'refund_pending'
        patchUpdates.refundRequestedAt = new Date().toISOString()
        patchUpdates.refundAmount = cumulativeRefundAmount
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
    if (newStatus === 'completed') {
      // Satu transaksi ACID: update order + successfulOrders + decrement stok
      const finRes = await finalizeCompletedOrderTx(
        order._id,
        patchUpdates,
        order.customerId,
        (order.items || []).map((i: any) => ({
          productId: Number(i?.product?._id) || null,
          quantity: Number(i?.quantity) || 0,
        })),
        currentStatus
      )
      if (!finRes.ok && finRes.conflict) {
        const err: any = new Error('Status pesanan baru saja diperbarui proses lain.')
        err.statusCode = 409
        throw err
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
      await atomicPatch(patchUpdates)
      await sendWhatsAppNotification(
        order.customerPhone,
        buildBuyerStatusMessage({
          baseUrl,
          orderNumber,
          customerName: order.customerName,
          headline: 'PESANAN DIBATALKAN',
          body: isPaidQrisRefund
            ? `Mohon maaf, pesanan QRIS Anda dibatalkan${note ? ` (${note})` : ''}. Dana pembayaran QRIS sebesar Rp${Math.round(cumulativeRefundAmount).toLocaleString('id-ID')} masuk antrean refund dan akan segera dikembalikan oleh Admin PAWON Pondokrejo.`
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
        const qrisRefundPhone = resolveAdminAlertPhone(settings)
        await Promise.allSettled([
          import('@/lib/webPush').then((m) =>
            m.sendAdminWebPush({
              title: 'Perlu Refund QRIS',
              body: `${orderNumber} - Rp${Math.round(cumulativeRefundAmount).toLocaleString('id-ID')} (${order.customerName})`,
              url: '/admin',
              tag: `admin-refund-${orderNumber}`,
            })
          ),
          sendWhatsAppNotification(
            qrisRefundPhone,
            buildAdminRefundAlertMessage({
              baseUrl,
              orderNumber,
              customerName: order.customerName,
              totalAmount: cumulativeRefundAmount,
              reason: note || 'Pesanan QRIS dibatalkan setelah pembayaran diterima.',
            })
          ),
        ])
      }
      const { logActivity } = await import('@/lib/activityLogger')
      await logActivity({
        actorRole:
          actionGuard?.role === 'vendor' || actionGuard?.role === 'seller'
            ? 'vendor'
            : actionGuard?.role === 'courier'
              ? 'courier'
              : actionGuard?.role === 'buyer'
                ? 'buyer'
                : 'admin',
        actorId: actionGuard?.vendorId || courierId || undefined,
        actorName: actionGuard?.role || 'system',
        action: 'order.cancel',
        entityType: 'order',
        entityId: orderNumber,
        summary: `Pesanan ${orderNumber} dibatalkan (${note || 'tanpa keterangan'})`,
        metadata: { role: actionGuard?.role || 'system', isPaidQrisRefund },
      })
    } else {
      await atomicPatch(patchUpdates)
    }

    if (newStatus === 'problem') {
      const adminAlertPhone = resolveAdminAlertPhone(settings)
      const reporterLabel =
        actionGuard?.role === 'courier'
          ? `Kurir (${order.courier?.name || 'Kurir'})`
          : actionGuard?.role === 'buyer'
            ? `Pembeli (${order.customerName})`
            : actionGuard?.role || 'Pengguna'
      const problemDetail = note
        ? `${reporterLabel} melaporkan kendala: ${note}`
        : `${reporterLabel} melaporkan kendala pada pesanan ini. Mohon segera tindak lanjuti.`

      await Promise.allSettled([
        import('@/lib/webPush').then((m) =>
          m.sendAdminWebPush({
            title: 'Kendala Pesanan Dilaporkan',
            body: `${orderNumber} - ${problemDetail}`,
            url: '/admin',
            tag: `admin-problem-${orderNumber}`,
          })
        ),
        sendWhatsAppNotification(
          adminAlertPhone,
          buildAdminProgressLogMessage({
            orderNumber,
            customerName: order.customerName,
            stageLabel: 'LAPORAN KENDALA PESANAN',
            detail: problemDetail,
            itemsSummary: itemsText,
          })
        ),
      ])
    } else {
      await sendAdminLogNotification(
        adminPhone,
        buildAdminProgressLogMessage({
          orderNumber,
          customerName: order.customerName,
          stageLabel: getStatusLabelId(newStatus),
          detail: note || `Status pesanan diperbarui menjadi ${getStatusLabelId(newStatus)}.`,
          itemsSummary: itemsText,
        }),
        settings?.isAdminWaLogEnabled === true
      )
    }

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
    const order = await fetchOrderPaymentStatus(orderNumber)
    if (!order) return { success: false }
    return { success: true, data: order }
  } catch {
    return { success: false }
  }
}

/**
 * Konfirmasi darurat pembeli ("Saya Sudah Transfer QRIS").
 * - Tidak memperpanjang batas auto-cancel 20 menit.
 * - Anti-spam: maks 3x, cooldown 5 menit.
 * - Mengirim WA prioritas ke Admin 2 (atau Admin Pusat jika Admin 2 kosong).
 */
export async function claimQrisPayment(orderNumber: string) {
  try {
    const cleanOrderNumber = (orderNumber || '').trim()
    if (!cleanOrderNumber) {
      return { success: false, error: 'Nomor pesanan tidak valid.' }
    }

    const res = await claimQrisPaymentTx(cleanOrderNumber)
    if (!res.ok) {
      return {
        success: false,
        error: res.error,
        retryAfterSeconds: res.retryAfterSeconds,
        maxReached: res.maxReached,
      }
    }

    const settings = await getAppSettings()
    const targetAdminPhone = resolveAdminAlertPhone(settings)
    const timeoutMinutes = Math.max(1, Number(settings?.sopQrisTimeoutMinutes) || 20)
    const remainingMinutes = res.order.createdAt
      ? Math.max(
          0,
          Math.ceil(
            (new Date(res.order.createdAt).getTime() + timeoutMinutes * 60000 - Date.now()) / 60000
          )
        )
      : timeoutMinutes

    const baseUrl = await resolveRuntimeBaseUrl()
    const urgentMsg = buildAdminQrisVerifyMessage({
      baseUrl,
      orderNumber: res.order.orderNumber,
      baseMessage: [
        `*PENGINGAT DARURAT QRIS (${res.order.qrisClaimCount}/3)*`,
        `Pembeli *${res.order.customerName}* menekan tombol *Saya Sudah Transfer QRIS*.`,
        `No. Order: *${res.order.orderNumber}*`,
        `Nominal: *Rp${Number(res.order.totalAmount).toLocaleString('id-ID')}*`,
        `Sisa waktu sebelum batal otomatis (${timeoutMinutes} mnt): *${remainingMinutes} menit*`,
      ].join('\n'),
      totalAmount: res.order.totalAmount,
    })

    await Promise.allSettled([
      import('@/lib/webPush').then((m) =>
        m.sendAdminWebPush({
          title: `Klaim Transfer QRIS (${res.order.qrisClaimCount}/3)`,
          body: `${res.order.orderNumber} - Rp${Number(res.order.totalAmount).toLocaleString('id-ID')} (${res.order.customerName})`,
          url: '/admin',
          tag: `admin-qris-claim-${res.order.orderNumber}`,
        })
      ),
      sendWhatsAppNotification(targetAdminPhone, urgentMsg),
    ])

    const { logActivity } = await import('@/lib/activityLogger')
    await logActivity({
      actorRole: 'buyer',
      actorName: res.order.customerName,
      action: 'order.qris_claim',
      entityType: 'order',
      entityId: res.order.orderNumber,
      summary: `Pembeli klaim sudah transfer QRIS (${res.order.qrisClaimCount}/3)`,
      metadata: {
        qrisClaimCount: res.order.qrisClaimCount,
        targetAdminPhone,
        remainingMinutes,
      },
    })

    return {
      success: true,
      data: {
        qrisClaimedAt: res.order.qrisClaimedAt,
        qrisClaimCount: res.order.qrisClaimCount,
        adminPhone: targetAdminPhone,
      },
    }
  } catch (err) {
    console.error('claimQrisPayment error:', err)
    return { success: false, error: 'Gagal mengirim konfirmasi ke Admin. Gunakan tombol Chat WA Admin.' }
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
    const ord = await fetchOrderForPickup(orderNumber)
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
        sum + Number(it.sellerPrice ?? it.price ?? 0) * (Number(it.quantity) || 1),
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
        shippingDistanceKm: ord.shippingDistanceKm,
        pickups: Array.from(map.values()),
      },
    }
  } catch {
    return { success: false }
  }
}
