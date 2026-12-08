'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Star, Loader2, CheckCircle2, MessageSquarePlus } from 'lucide-react'
import { submitOrderReviews } from '@/app/actions/reviews'

interface VendorTarget {
  vendorId: string
  vendorName: string
}

interface OrderReviewFormProps {
  orderNumber: string
  vendors: VendorTarget[]
  courier?: {
    _id: string
    name: string
  } | null
  hasSubmittedReview?: boolean
  compact?: boolean
}

function StarPicker({
  value,
  onChange,
}: {
  value: number
  onChange: (val: number) => void
}) {
  return (
    <div className="flex items-center gap-1.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onChange(star)}
          aria-label={`Beri ${star} bintang`}
          className="p-1 rounded-lg hover:bg-amber-50 transition-colors"
        >
          <Star
            className={`w-6 h-6 ${
              star <= value
                ? 'text-amber-400 fill-amber-400'
                : 'text-slate-300'
            }`}
          />
        </button>
      ))}
    </div>
  )
}

export default function OrderReviewForm({
  orderNumber,
  vendors,
  courier,
  hasSubmittedReview = false,
  compact = false,
}: OrderReviewFormProps) {
  const router = useRouter()
  const [submitted, setSubmitted] = useState(hasSubmittedReview)
  const [submitting, setSubmitting] = useState(false)
  const [vendorState, setVendorState] = useState<
    Record<string, { rating: number; comment: string }>
  >(() =>
    Object.fromEntries(
      vendors.map((v) => [v.vendorId, { rating: 5, comment: '' }])
    )
  )
  const [courierRating, setCourierRating] = useState(5)
  const [courierComment, setCourierComment] = useState('')

  if (vendors.length === 0 && !courier) return null

  if (submitted) {
    return (
      <div className="mt-6 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-amber-900">
        <CheckCircle2 className="w-5 h-5 text-amber-600 shrink-0" />
        <p className="text-xs font-bold">
          Terima kasih, ulasan &amp; bintang Anda untuk pesanan ini sudah tersimpan.
        </p>
      </div>
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    const res = await submitOrderReviews({
      orderNumber,
      vendorReviews: vendors.map((v) => ({
        vendorId: v.vendorId,
        rating: vendorState[v.vendorId]?.rating || 5,
        comment: vendorState[v.vendorId]?.comment || '',
      })),
      courierRating: courier?._id ? courierRating : null,
      courierComment: courier?._id ? courierComment : '',
    })
    setSubmitting(false)
    if (res.success) {
      setSubmitted(true)
      router.refresh()
    } else {
      alert(res.error || 'Gagal mengirim ulasan.')
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={
        compact
          ? 'mt-6 p-5 rounded-[2rem] bg-slate-50 border border-slate-200 space-y-5'
          : 'mt-8 p-6 rounded-3xl bg-slate-50 border border-slate-200 space-y-5'
      }
    >
      <div className="flex items-center gap-2">
        <MessageSquarePlus className="w-5 h-5 text-amber-500 shrink-0" />
        <div>
          <h3 className="text-sm font-black text-slate-900">
            Beri Bintang &amp; Ulasan Pengalaman Anda
          </h3>
          <p className="text-xs text-slate-500 font-medium">
            Masukan Anda membantu meningkatkan layanan UMKM &amp; kurir Kalurahan.
          </p>
        </div>
      </div>

      {vendors.map((v) => (
        <div
          key={v.vendorId}
          className="bg-white p-4 rounded-2xl border border-slate-100 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-green-700">
                Toko / Penjual
              </p>
              <p className="text-sm font-black text-slate-900">{v.vendorName}</p>
            </div>
            <StarPicker
              value={vendorState[v.vendorId]?.rating || 5}
              onChange={(val) =>
                setVendorState((prev) => ({
                  ...prev,
                  [v.vendorId]: { ...(prev[v.vendorId] || { comment: '' }), rating: val },
                }))
              }
            />
          </div>
          <textarea
            rows={2}
            placeholder={`Tulis ulasan singkat untuk ${v.vendorName} (opsional)...`}
            value={vendorState[v.vendorId]?.comment || ''}
            onChange={(e) =>
              setVendorState((prev) => ({
                ...prev,
                [v.vendorId]: { ...(prev[v.vendorId] || { rating: 5 }), comment: e.target.value },
              }))
            }
            className="w-full p-3 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-green-600"
          />
        </div>
      ))}

      {courier?._id && (
        <div className="bg-white p-4 rounded-2xl border border-slate-100 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-blue-700">
                Kurir Pengantar
              </p>
              <p className="text-sm font-black text-slate-900">{courier.name}</p>
            </div>
            <StarPicker value={courierRating} onChange={setCourierRating} />
          </div>
          <textarea
            rows={2}
            placeholder={`Tulis ulasan singkat untuk kurir ${courier.name} (opsional)...`}
            value={courierComment}
            onChange={(e) => setCourierComment(e.target.value)}
            className="w-full p-3 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-blue-600"
          />
        </div>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full py-3.5 px-5 bg-slate-900 hover:bg-green-700 text-white text-xs font-black uppercase tracking-wider rounded-2xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
      >
        {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Star className="w-4 h-4 fill-current" />}
        <span>{submitting ? 'Menyimpan Ulasan...' : 'Kirim Bintang & Ulasan'}</span>
      </button>
    </form>
  )
}
