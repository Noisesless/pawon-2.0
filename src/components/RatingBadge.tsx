import { Star } from 'lucide-react'

export default function RatingBadge({
  avg,
  count,
  compact = false,
}: {
  avg?: number
  count?: number
  compact?: boolean
}) {
  const numCount = Number(count || 0)
  const numAvg = Number(avg || 0)
  if (numCount <= 0 || numAvg <= 0) return null

  return (
    <span
      className={
        compact
          ? 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[10px] font-black'
          : 'inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-black'
      }
    >
      <Star className={compact ? 'w-3 h-3 fill-amber-400 text-amber-400' : 'w-3.5 h-3.5 fill-amber-400 text-amber-400'} />
      <span>{numAvg.toFixed(1)}</span>
      <span className="opacity-70">({numCount})</span>
    </span>
  )
}
