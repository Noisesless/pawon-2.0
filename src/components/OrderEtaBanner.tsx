import { Clock } from 'lucide-react'
import { computeOrderEtaInfo } from '@/lib/orderEta'

export default function OrderEtaBanner({
  order,
  compact = false,
}: {
  order: any
  compact?: boolean
}) {
  const eta = computeOrderEtaInfo(order)
  if (!eta) return null

  return (
    <div
      className={
        compact
          ? 'mb-6 p-4 rounded-2xl bg-blue-50 border border-blue-200 flex items-start gap-3'
          : 'mb-8 p-5 rounded-3xl bg-blue-50 border border-blue-200 flex items-start gap-3.5'
      }
    >
      <div className="p-2.5 rounded-xl bg-blue-100 text-blue-700 shrink-0">
        <Clock className="w-5 h-5" />
      </div>
      <div>
        <p className="text-xs font-black uppercase tracking-wider text-blue-900">
          {eta.title}
        </p>
        <p className="text-sm font-bold text-blue-800 mt-0.5">{eta.summaryText}</p>
      </div>
    </div>
  )
}
