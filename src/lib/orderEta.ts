export interface OrderEtaInfo {
  stage: 'preparing' | 'delivering'
  title: string
  minutes: number
  estimatedFinishWib: string
  summaryText: string
}

export function formatWibTime(isoOrDate: string | Date | number): string {
  const d = new Date(isoOrDate)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d)
}

export function computeOrderEtaInfo(order: {
  orderCategory?: string
  status?: string
  paymentMethod?: string
  paymentStatus?: string
  processingAt?: string | null
  acceptedAt?: string | null
  deliveringAt?: string | null
  _createdAt?: string
  estimatedPrepMinutes?: number | null
  estimatedDeliveryMinutes?: number | null
}): OrderEtaInfo | null {
  if (!order || order.orderCategory === 'service') return null
  if (order.paymentMethod === 'qris' && order.paymentStatus !== 'paid') return null

  const prepMinutes = Math.max(1, Number(order.estimatedPrepMinutes) || 15)
  const deliveryMinutes = Math.max(1, Number(order.estimatedDeliveryMinutes) || 20)

  if (order.status === 'processing' || order.status === 'accepted') {
    const startIso = order.processingAt || order.acceptedAt || order._createdAt
    const startMs = startIso ? new Date(startIso).getTime() : Date.now()
    const baseMs = Number.isNaN(startMs) ? Date.now() : startMs
    const finishTime = formatWibTime(baseMs + prepMinutes * 60000)
    return {
      stage: 'preparing',
      title: 'Barang Sedang Disiapkan Penjual',
      minutes: prepMinutes,
      estimatedFinishWib: finishTime,
      summaryText: finishTime
        ? `Estimasi siap dalam ~${prepMinutes} menit (sekitar pukul ${finishTime} WIB)`
        : `Estimasi disiapkan sekitar ~${prepMinutes} menit`,
    }
  }

  if (order.status === 'shipped' || order.status === 'delivering') {
    const startIso = order.deliveringAt || order.acceptedAt || order._createdAt
    const startMs = startIso ? new Date(startIso).getTime() : Date.now()
    const baseMs = Number.isNaN(startMs) ? Date.now() : startMs
    const finishTime = formatWibTime(baseMs + deliveryMinutes * 60000)
    return {
      stage: 'delivering',
      title: 'Barang Sedang Dikirim Kurir',
      minutes: deliveryMinutes,
      estimatedFinishWib: finishTime,
      summaryText: finishTime
        ? `Estimasi tiba dalam ~${deliveryMinutes} menit (sekitar pukul ${finishTime} WIB)`
        : `Estimasi pengiriman sekitar ~${deliveryMinutes} menit`,
    }
  }

  return null
}
