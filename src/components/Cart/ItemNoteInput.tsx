'use client'

import { MAX_ITEM_NOTE_LENGTH } from '@/lib/orderItemNote'

interface ItemNoteInputProps {
  itemName: string
  value?: string
  onChange: (value: string) => void
  compact?: boolean
}

export default function ItemNoteInput({
  itemName,
  value,
  onChange,
  compact = false,
}: ItemNoteInputProps) {
  return (
    <div className={compact ? 'mt-1.5' : 'mt-3'}>
      <input
        type="text"
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        maxLength={MAX_ITEM_NOTE_LENGTH}
        aria-label={`Catatan untuk ${itemName}`}
        placeholder="Catatan penjual (mis. paha atas, pedas)"
        className={`w-full rounded-xl border border-slate-200 bg-slate-50/80 text-slate-800 placeholder:text-slate-400 focus:border-green-500 focus:bg-white focus:outline-none transition-colors ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs sm:text-sm'
        }`}
      />
    </div>
  )
}
