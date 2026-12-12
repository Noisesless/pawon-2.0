// Logika klasifikasi SLA SOP — murni (tanpa DB/network) agar aman dipakai
// komponen client (AdminOrdersTab) dan test tanpa menarik layer SQL.

export interface SopConfig {
  isSopAutoEnabled: boolean
  sopPendingCancelHours: number
  sopStuckWarningHours: number
  sopDeliveredCompleteHours: number
  sopProcessingCancelHours: number
  sopCourierTimeoutMinutes: number
  sopQrisTimeoutMinutes?: number
  sopLastRunAt?: string | null
  adminPhone?: string
}

export interface SopCandidate {
  _id: string
  orderNumber: string
  customerName: string
  customerPhone?: string
  customerId?: string
  paymentMethod?: string
  paymentStatus?: string
  totalAmount?: number
  status: string
  ageHours: number
  isLegacySilent: boolean
  action: 'auto_cancel_pending' | 'auto_complete_delivered' | 'auto_cancel_stuck'
  reason: string
}

export interface SopEvaluationResult {
  skipped?: boolean
  skipReason?: string
  dryRun: boolean
  evaluatedAt: string
  config: SopConfig
  candidates: SopCandidate[]
  courierSkippedCount?: number
  courierReassignedCount?: number
  counts: {
    cancelPending: number
    completeDelivered: number
    cancelStuck: number
    totalAffected: number
    waSent: number
  }
}

export const DEFAULT_SOP: SopConfig = {
  isSopAutoEnabled: true,
  sopPendingCancelHours: 24,
  sopStuckWarningHours: 4,
  sopDeliveredCompleteHours: 24,
  sopProcessingCancelHours: 48,
  sopCourierTimeoutMinutes: 5,
  sopQrisTimeoutMinutes: 20,
}

export function getHumanActionSummary(candidate: SopCandidate): string {
  if (candidate.action === 'auto_cancel_pending') {
    return `Batal otomatis (belum dikonfirmasi melebihi ${candidate.ageHours} jam)`
  }
  if (candidate.action === 'auto_complete_delivered') {
    return `Selesai otomatis (barang sudah diserahkan > ${candidate.ageHours} jam)`
  }
  return `Tutup otomatis (proses melewati batas waktu ${candidate.ageHours} jam)`
}

export function classifyOrderForSop(
  order: any,
  config: SopConfig,
  nowMs: number = Date.now()
): SopCandidate | null {
  const createdMs = new Date(order._createdAt).getTime()
  const updatedMs = new Date(order._updatedAt || order._createdAt).getTime()
  if (Number.isNaN(createdMs)) return null

  const ageSinceCreatedHours = (nowMs - createdMs) / 3600000
  const ageSinceUpdatedHours = (nowMs - updatedMs) / 3600000
  const isLegacySilent = ageSinceCreatedHours > 168

  if (order.status === 'pending') {
    if (order.paymentMethod === 'qris' && order.paymentStatus !== 'paid') {
      const qrisTimeoutMinutes = Math.max(
        1,
        Number(config.sopQrisTimeoutMinutes) || DEFAULT_SOP.sopQrisTimeoutMinutes || 20
      )
      const ageMinutes = (nowMs - createdMs) / 60000
      if (ageMinutes >= qrisTimeoutMinutes) {
        return {
          _id: order._id,
          orderNumber: order.orderNumber,
          customerName: order.customerName || 'Warga',
          customerPhone: order.customerPhone,
          customerId: order.customerId,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          totalAmount: Number(order.totalAmount) || 0,
          status: order.status,
          ageHours: Math.max(1, Math.round(ageMinutes / 60)),
          isLegacySilent,
          action: 'auto_cancel_pending',
          reason: `Batal otomatis: Pembayaran QRIS tidak diselesaikan melewati batas ${qrisTimeoutMinutes} menit`,
        }
      }
      return null
    }

    if (ageSinceCreatedHours >= config.sopPendingCancelHours) {
      const labelMethod = order.paymentMethod === 'qris' ? 'QRIS' : 'COD'
      return {
        _id: order._id,
        orderNumber: order.orderNumber,
        customerName: order.customerName || 'Warga',
        customerPhone: order.customerPhone,
        customerId: order.customerId,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        totalAmount: Number(order.totalAmount) || 0,
        status: order.status,
        ageHours: Math.round(ageSinceCreatedHours),
        isLegacySilent,
        action: 'auto_cancel_pending',
        reason: `Batal otomatis: Pesanan ${labelMethod} belum dikonfirmasi melebihi ${config.sopPendingCancelHours} jam`,
      }
    }
    return null
  }

  if (order.status === 'delivered') {
    if (ageSinceUpdatedHours >= config.sopDeliveredCompleteHours) {
      return {
        _id: order._id,
        orderNumber: order.orderNumber,
        customerName: order.customerName || 'Warga',
        customerPhone: order.customerPhone,
        customerId: order.customerId,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        totalAmount: Number(order.totalAmount) || 0,
        status: order.status,
        ageHours: Math.round(ageSinceUpdatedHours),
        isLegacySilent,
        action: 'auto_complete_delivered',
        reason: `Selesai otomatis: Pesanan sudah diserahkan lebih dari ${config.sopDeliveredCompleteHours} jam`,
      }
    }
    return null
  }

  if (['accepted', 'processing', 'shipped', 'delivering'].includes(order.status)) {
    if (ageSinceUpdatedHours >= config.sopProcessingCancelHours) {
      return {
        _id: order._id,
        orderNumber: order.orderNumber,
        customerName: order.customerName || 'Warga',
        customerPhone: order.customerPhone,
        customerId: order.customerId,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        totalAmount: Number(order.totalAmount) || 0,
        status: order.status,
        ageHours: Math.round(ageSinceUpdatedHours),
        isLegacySilent,
        action: 'auto_cancel_stuck',
        reason: `Tutup otomatis: Pesanan tidak dilanjutkan melebihi ${config.sopProcessingCancelHours} jam`,
      }
    }
  }

  return null
}