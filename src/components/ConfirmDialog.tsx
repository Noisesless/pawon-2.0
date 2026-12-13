'use client'

import { useEffect, useId, useRef } from 'react'

interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Konfirmasi di dalam aplikasi.
 *
 * `confirm()` bawaan browser tidak selalu bisa disentuh pada WebView/PWA:
 * dialog muncul tetapi tombolnya tidak menanggapi sentuhan, dan aksi
 * berhenti tanpa pesan apa pun. Elemen `<dialog>` asli memakai Top Layer
 * sehingga bebas dari masalah z-index dan tetap bisa diklik.
 */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Ya',
  cancelLabel = 'Batal',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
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
      onCancel={onCancel}
      className="w-[min(92vw,26rem)] rounded-3xl border border-[var(--vibe-border)] bg-[var(--vibe-surface)] p-5 text-[var(--vibe-text-main)] backdrop:bg-black/55"
    >
      <h2 id={titleId} className="text-base font-black">
        {title}
      </h2>
      <p className="mt-1.5 text-sm leading-snug text-[var(--vibe-text-sub)]">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2.5 rounded-xl border border-[var(--vibe-border)] text-xs font-black text-[var(--vibe-text-sub)] active:scale-95 transition-transform"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="px-4 py-2.5 rounded-xl bg-[var(--vibe-accent-1)] text-white text-xs font-black active:scale-95 transition-transform"
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}