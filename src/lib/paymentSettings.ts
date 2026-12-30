import { getAppSettings } from '@/db/queries'
import { DEFAULT_PAWON_STATIC_QRIS, parseQRIS, validateCRC16 } from '@/lib/qrisEngine'
import { getStoreOperatingStatus } from '@/lib/operatingHours'
import { resolveAdminAlertPhone } from '@/lib/whatsapp'

export interface PublicPaymentSettings {
  isQrisEnabled: boolean
  qrisMerchantName: string
  qrisNmid: string
  qrisStaticPayload: string
  isUsingDemoPayload: boolean
  defaultShippingFee: number
  operatingStatus: ReturnType<typeof getStoreOperatingStatus>
  isDistanceShippingEnabled: boolean
  shippingBaseKm: number
  shippingExtraFeePerKm: number
  shippingMaxFee: number
  qrisTimeoutMinutes: number
  qrisAdminPhone: string
  supportAdminPhone: string
}

/**
 * Pengaturan pembayaran publik (QRIS) berbasis MySQL — pengganti baca Sanity.
 */
export async function getPublicPaymentSettings(): Promise<{ success: boolean; data: PublicPaymentSettings }> {
  try {
    const settings = await getAppSettings()
    const rawPayload = settings.qrisStaticPayload?.trim()
    const hasValidCustomPayload = Boolean(rawPayload && validateCRC16(rawPayload))
    const activeStaticPayload = rawPayload && hasValidCustomPayload ? rawPayload : DEFAULT_PAWON_STATIC_QRIS
    const parsed = parseQRIS(activeStaticPayload)

    const opStatus = getStoreOperatingStatus({
      isMaintenance: settings.isMaintenance,
      isOperatingHoursEnabled: settings.isOperatingHoursEnabled,
      operatingOpenHour: settings.operatingOpenHour,
      operatingCloseHour: settings.operatingCloseHour,
      operatingClosedMessage: settings.operatingClosedMessage ?? undefined,
    })
    const isUsingOfficial =
      activeStaticPayload === DEFAULT_PAWON_STATIC_QRIS || hasValidCustomPayload

    return {
      success: true,
      data: {
        isQrisEnabled: settings.isQrisEnabled,
        qrisMerchantName:
          settings.qrisMerchantName?.trim() ||
          parsed.summary?.merchantName ||
          'PAWON PONDOKREJO',
        qrisNmid: settings.qrisNmid?.trim() || parsed.summary?.nmid || 'ID1026654710957',
        qrisStaticPayload: activeStaticPayload,
        isUsingDemoPayload: !isUsingOfficial,
        defaultShippingFee: settings.defaultShippingFee,
        operatingStatus: opStatus,
        isDistanceShippingEnabled: settings.isDistanceShippingEnabled,
        shippingBaseKm: settings.shippingBaseKm,
        shippingExtraFeePerKm: settings.shippingExtraFeePerKm,
        shippingMaxFee: settings.shippingMaxFee,
        qrisTimeoutMinutes: Math.max(1, Number(settings.sopQrisTimeoutMinutes) || 20),
        qrisAdminPhone: resolveAdminAlertPhone(settings),
        supportAdminPhone: (settings.adminPhone || settings.adminPhone2 || '+62895325586281').trim(),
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
        shippingBaseKm: 2,
        shippingExtraFeePerKm: 2000,
        shippingMaxFee: 15000,
        qrisTimeoutMinutes: 20,
        qrisAdminPhone: '+62895325586281',
        supportAdminPhone: '+62895325586281',
      },
    }
  }
}