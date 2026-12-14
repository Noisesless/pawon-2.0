'use client'

import { useState } from 'react'
import { Smartphone, X } from 'lucide-react'

/**
 * Panduan pemasangan aplikasi, tersedia kapan saja dari footer.
 *
 * Toast pemasangan bisa ditutup pengguna, sehingga perlu jalur tetap untuk
 * melihat langkah pemasangan. Di iOS satu-satunya cara adalah manual
 * (Bagikan → Tambah ke Layar Utama) karena Safari tidak punya API instal.
 */
export default function InstallGuideDialog() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-red-600 transition-colors"
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        Cara Pasang Aplikasi
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cara memasang aplikasi PAWON"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4 print:hidden"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-black text-slate-900">Cara Pasang Aplikasi</h2>
              <button
                type="button"
                aria-label="Tutup panduan"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="mt-4 space-y-3 text-sm text-slate-600 leading-snug list-decimal list-inside">
              <li>
                <strong className="text-slate-900">iPhone / iPad:</strong> tap ikon Bagikan, lalu
                pilih <strong>Tambah ke Layar Utama</strong>.
              </li>
              <li>
                <strong className="text-slate-900">Android:</strong> buka menu browser, pilih
                <strong> Instal Aplikasi</strong> atau <strong>Tambah ke Layar Utama</strong>.
              </li>
              <li>
                <strong className="text-slate-900">Android (APK):</strong> unduh file APK di bawah
                lalu pasang Manual.
              </li>
            </ol>

            <p className="mt-4 text-xs text-slate-500">
              Aplikasi terbuka seperti aplikasi native, tanpa perlu memasang dari store.
            </p>

            <a
              href="/pawon.apk"
              download
              className="mt-5 flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-black text-white hover:bg-red-600 transition-colors"
            >
              Unduh APK Android
            </a>
          </div>
        </div>
      )}
    </>
  )
}