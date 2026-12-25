'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { getOrderPaymentStatus } from '@/app/actions/order'
import {
  isSoundAlertEnabled,
  playOrderAlertChime,
  vibrateAlert,
} from '@/lib/orderAlertSound'

interface TrackOrderLiveWatcherProps {
  orderNumber: string
  initialStatus: string
  initialPaymentStatus?: string
}

export default function TrackOrderLiveWatcher({
  orderNumber,
  initialStatus,
  initialPaymentStatus,
}: TrackOrderLiveWatcherProps) {
  const router = useRouter()
  const statusRef = useRef(initialStatus)
  const paymentRef = useRef(initialPaymentStatus || '')

  useEffect(() => {
    statusRef.current = initialStatus
    paymentRef.current = initialPaymentStatus || ''
  }, [initialStatus, initialPaymentStatus])

  useEffect(() => {
    if (['completed', 'cancelled'].includes(initialStatus)) return
    let active = true

    const poll = async () => {
      if (!active || document.hidden) return
      const res = await getOrderPaymentStatus(orderNumber)
      if (!active || !res.success || !res.data) return
      const nextStatus = String(res.data.status || '')
      const nextPayment = String(res.data.paymentStatus || '')
      if (nextStatus !== statusRef.current || nextPayment !== paymentRef.current) {
        statusRef.current = nextStatus
        paymentRef.current = nextPayment
        if (isSoundAlertEnabled('buyer')) {
          playOrderAlertChime('update')
          vibrateAlert([120, 80, 120])
        }
        router.refresh()
      }
    }

    const timer = setInterval(poll, 20000)
    const onVisible = () => {
      if (!document.hidden) poll()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [orderNumber, initialStatus, router])

  return null
}
