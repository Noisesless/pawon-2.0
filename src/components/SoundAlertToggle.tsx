'use client'

import React, { useEffect, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import {
  type AlertScope,
  isSoundAlertEnabled,
  playOrderAlertChime,
  setSoundAlertEnabled,
  unlockAlertAudio,
} from '@/lib/orderAlertSound'

interface SoundAlertToggleProps {
  scope: AlertScope
  compact?: boolean
  onToggle?: (enabled: boolean) => void
}

export default function SoundAlertToggle({
  scope,
  compact = false,
  onToggle,
}: SoundAlertToggleProps) {
  const [enabled, setEnabled] = useState(false)

  useEffect(() => {
    setEnabled(isSoundAlertEnabled(scope))
  }, [scope])

  const handleClick = async () => {
    const next = !enabled
    setEnabled(next)
    setSoundAlertEnabled(scope, next)
    if (next) {
      await unlockAlertAudio()
      playOrderAlertChime('update')
    }
    onToggle?.(next)
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      title={enabled ? 'Matikan suara notifikasi' : 'Aktifkan suara notifikasi saat halaman terbuka'}
      aria-pressed={enabled}
      className={`min-h-[36px] px-2.5 sm:px-3 py-2 rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 border transition-colors shrink-0 ${
        enabled
          ? 'bg-green-50 text-green-700 border-green-200 hover:bg-green-100'
          : 'bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] border-[var(--vibe-border)] hover:text-[var(--vibe-text-main)]'
      }`}
    >
      {enabled ? (
        <Volume2 className="w-4 h-4 shrink-0" />
      ) : (
        <VolumeX className="w-4 h-4 shrink-0" />
      )}
      <span className={compact ? 'hidden sm:inline' : ''}>
        {enabled ? 'Suara Aktif' : 'Suara'}
      </span>
    </button>
  )
}
