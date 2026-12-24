'use client'

import React, { useEffect, useId, useRef } from 'react'
import { AlertTriangle, Store, Truck, X, ArrowRight } from 'lucide-react'
import type { IncompletePartnerItem, IncompletePartnersResult } from '@/lib/incompletePartners'

interface AdminIncompletePartnersModalProps {
  open: boolean
  data: IncompletePartnersResult
  onClose: () => void
  onSelectPartner: (item: IncompletePartnerItem) => void
  onOpenPartnersTab: (subTab: 'couriers' | 'vendors') => void
}

function PartnerSection({
  title,
  icon,
  items,
  onSelectPartner,
}: {
  title: string
  icon: React.ReactNode
  items: IncompletePartnerItem[]
  onSelectPartner: (item: IncompletePartnerItem) => void
}) {
  if (items.length === 0) return null

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wide text-[var(--vibe-text-sub)]">
        {icon}
        <span>
          {title} ({items.length})
        </span>
      </div>
      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={`${item.role}-${item.id}`}
            className="p-3 rounded-2xl bg-[var(--vibe-surface-sub)] border border-[var(--vibe-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="min-w-0">
              <p className="text-sm font-black text-[var(--vibe-text-main)] truncate">
                {item.name}
              </p>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {item.missing.map((field) => (
                  <span
                    key={field}
                    className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[11px] font-bold"
                  >
                    {field} kosong
                  </span>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectPartner(item)}
              className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-[var(--vibe-surface)] border border-[var(--vibe-border)] text-xs font-black text-[var(--vibe-text-main)] inline-flex items-center justify-center gap-1.5 shrink-0 min-h-[38px] hover:border-[var(--vibe-accent-1)] transition-colors"
            >
              <span>Lengkapi</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function AdminIncompletePartnersModal({
  open,
  data,
  onClose,
  onSelectPartner,
  onOpenPartnersTab,
}: AdminIncompletePartnersModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={onClose}
      className="w-[min(94vw,38rem)] max-h-[86dvh] m-auto p-0 rounded-3xl border border-[var(--vibe-border)] bg-[var(--vibe-surface)] text-[var(--vibe-text-main)] backdrop:bg-slate-900/60 overflow-hidden"
    >
      <div className="flex flex-col max-h-[86dvh]">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[var(--vibe-border)] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-base sm:text-lg font-black leading-tight">
                Data Mitra Belum Lengkap
              </h2>
              <p className="text-xs text-[var(--vibe-text-sub)] mt-1 leading-relaxed">
                {data.couriers.length} kurir dan {data.vendors.length} toko perlu dilengkapi padukuhan,
                alamat, atau titik GPS agar antrean dan ongkir jarak akurat.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup peringatan"
            className="w-9 h-9 rounded-xl bg-[var(--vibe-surface-sub)] text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body (scrollable on mobile & desktop) */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-5 flex-1 min-h-0">
          <PartnerSection
            title="Kurir"
            icon={<Truck className="w-3.5 h-3.5 text-amber-700" />}
            items={data.couriers}
            onSelectPartner={onSelectPartner}
          />
          <PartnerSection
            title="Toko / UMKM"
            icon={<Store className="w-3.5 h-3.5 text-amber-700" />}
            items={data.vendors}
            onSelectPartner={onSelectPartner}
          />
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-[var(--vibe-border)] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 shrink-0 bg-[var(--vibe-surface)]">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-[var(--vibe-border)] text-xs font-black text-[var(--vibe-text-sub)] hover:text-[var(--vibe-text-main)] min-h-[40px]"
          >
            Nanti Saja
          </button>
          <button
            type="button"
            onClick={() => onOpenPartnersTab(data.couriers.length > 0 ? 'couriers' : 'vendors')}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black hover:opacity-95 min-h-[40px]"
          >
            Buka {data.couriers.length > 0 ? 'Daftar Kurir' : 'Daftar Toko'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
