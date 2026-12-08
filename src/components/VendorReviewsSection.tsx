import { Star } from 'lucide-react'

interface PublicReview {
  _id: string
  reviewerName: string
  rating: number
  comment?: string
  _createdAt: string
}

export default function VendorReviewsSection({
  reviews,
  ratingAvg,
  ratingCount,
}: {
  reviews: PublicReview[]
  ratingAvg?: number
  ratingCount?: number
}) {
  if (!reviews || reviews.length === 0) return null

  return (
    <section className="mt-12">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="text-2xl font-black text-slate-900 tracking-tight">
            Ulasan Pembeli ({ratingCount || reviews.length})
          </h2>
          {Number(ratingAvg) > 0 && (
            <p className="text-sm font-bold text-amber-700 inline-flex items-center gap-1.5 mt-1">
              <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
              <span>Rata-rata {Number(ratingAvg).toFixed(1)} dari 5.0</span>
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {reviews.map((rev) => (
          <div
            key={rev._id}
            className="bg-white p-5 rounded-3xl border border-slate-100 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-black text-slate-900">{rev.reviewerName}</p>
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-xs font-black">
                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                <span>{rev.rating}/5</span>
              </div>
            </div>
            {rev.comment && (
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-medium">
                &ldquo;{rev.comment}&rdquo;
              </p>
            )}
            <p className="text-[11px] font-bold text-slate-400">
              {new Date(rev._createdAt).toLocaleDateString('id-ID', {
                dateStyle: 'medium',
              })}
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}
