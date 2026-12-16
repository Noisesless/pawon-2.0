import Link from 'next/link'
import Image from 'next/image'
import { Flame } from 'lucide-react'
import { Product } from '@/types'
import { urlFor } from '@/lib/img'
import { formatDisplayTitle } from '@/lib/formatDisplay'

interface Props {
  products: Product[]
  title?: string
}

export default function RelatedProductsMarquee({
  products,
  title = 'Produk Sejenis & Terlaris',
}: Props) {
  if (!products || products.length === 0) return null

  const shouldLoop = products.length >= 3
  const trackItems = shouldLoop ? [...products, ...products] : products

  return (
    <section
      aria-label={title}
      className="mt-10 sm:mt-14 pt-6 sm:pt-8 border-t border-slate-100"
    >
      <div className="flex items-center justify-between gap-2 mb-4 px-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <Flame className="w-4 h-4 fill-current" />
          </span>
          <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">
            {title}
          </h2>
        </div>
        <Link
          href="/products"
          className="text-xs font-bold text-red-600 hover:underline shrink-0"
        >
          Semua &rarr;
        </Link>
      </div>

      <div className="overflow-hidden hover-pause-marquee">
        <div
          className={
            shouldLoop
              ? 'flex w-max gap-3 sm:gap-4 animate-pawon-marquee'
              : 'flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-1'
          }
        >
          {trackItems.map((item, idx) => {
            const name = formatDisplayTitle(item.name)
            const vendorName = formatDisplayTitle(item.vendor?.name || 'UMKM Pondokrejo')
            return (
              <Link
                key={`${item._id}-${idx}`}
                href={`/product/${item.slug}`}
                aria-hidden={shouldLoop && idx >= products.length ? true : undefined}
                tabIndex={shouldLoop && idx >= products.length ? -1 : undefined}
                className="w-[132px] sm:w-[156px] shrink-0 bg-white rounded-2xl border border-slate-100 overflow-hidden hover:border-red-200 transition-colors flex flex-col group"
              >
                <div className="relative aspect-square w-full bg-slate-100 overflow-hidden">
                  {item.image && (
                    <Image
                      src={urlFor(item.image).width(320).height(320).url()}
                      alt={name}
                      fill
                      sizes="180px"
                      className="object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  )}
                  {item.isBestSeller && (
                    <span className="absolute top-2 right-2 bg-amber-500 text-white text-[9px] font-black px-2 py-0.5 rounded-full inline-flex items-center gap-0.5">
                      <Flame className="w-2.5 h-2.5 fill-current" />
                      LARIS
                    </span>
                  )}
                </div>
                <div className="p-2.5 sm:p-3 flex flex-col gap-1 flex-1 justify-between">
                  <p className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug group-hover:text-red-600 transition-colors">
                    {name}
                  </p>
                  <div>
                    <p className="text-xs sm:text-sm font-black text-red-600">
                      Rp{Number(item.price || 0).toLocaleString('id-ID')}
                    </p>
                    <p className="text-[10px] font-semibold text-slate-400 truncate">
                      {vendorName}
                    </p>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      </div>
    </section>
  )
}
