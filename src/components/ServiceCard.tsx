'use client'

import Link from 'next/link'
import Image from 'next/image'
import { urlFor } from '@/lib/img'
import { BadgeCheck, MessageCircle, Star } from 'lucide-react'
import { useCart } from '@/context/CartContext'
import { Service } from '@/types'
import { formatDisplayTitle } from '@/lib/formatDisplay'

interface ServiceCardProps {
  service: Service
}

const priceTypeLabels: Record<string, string> = {
  fixed: 'Harga Pas',
  starting_from: 'Mulai Dari',
  hourly: 'Per Jam',
  negotiable: 'Nego',
};

export default function ServiceCard({ service }: ServiceCardProps) {
  const { addItem } = useCart()

  const displayVendorName = formatDisplayTitle(service.vendor?.name)
  const displayServiceName = formatDisplayTitle(service.name)
  const displayCategoryName = service.categories?.[0]?.name
    ? formatDisplayTitle(service.categories[0].name)
    : ''

  const originalPrice = service.isPromo && service.promoDiscount 
    ? Math.round(service.price / (1 - service.promoDiscount / 100))
    : null;

  return (
    <div className="bg-white rounded-3xl overflow-hidden shadow-sm hover:shadow-2xl hover:shadow-green-900/10 transition-all duration-500 group border border-slate-100 flex flex-col h-full relative">
      {/* Promo Badge */}
      {service.isPromo && service.promoDiscount && (
        <div className="absolute top-4 left-4 z-20 bg-red-500 text-white text-[10px] font-black px-3 py-1.5 rounded-full shadow-lg animate-pulse">
          {service.promoDiscount}% OFF
        </div>
      )}

      {/* Popular Badge */}
      {service.isBestSeller && (
        <div className="absolute top-4 right-4 z-20 bg-amber-500 text-white text-[10px] font-black px-3 py-1.5 rounded-full shadow-lg flex items-center gap-1">
          <Star className="w-3 h-3 fill-current" /> TERPOPULER
        </div>
      )}

      <Link href={`/service/${service.slug}`} className="block relative aspect-[4/3] overflow-hidden">
        {service.image && (
          <Image
            src={urlFor(service.image).width(600).height(450).url()}
            alt={service.name}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover group-hover:scale-110 transition-transform duration-700"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-900/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
      </Link>
      
      <div className="p-3 sm:p-6 flex flex-col flex-grow">
        <div className="flex flex-wrap gap-1 sm:gap-2 items-center mb-1.5 sm:mb-3">
          <div className="flex items-center gap-1 text-[11px] text-red-700 font-bold bg-red-50 px-2 py-0.5 rounded-md line-clamp-1">
            {service.vendor?.isVerified && <BadgeCheck className="w-3 h-3 text-blue-500 flex-shrink-0" />}
            {displayVendorName || 'Penyedia Jasa'}
          </div>
          {displayCategoryName && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-md text-slate-500 font-semibold border border-slate-100">
              {displayCategoryName}
            </span>
          )}
        </div>
        
        <Link href={`/service/${service.slug}`} className="flex-grow block mt-0.5">
          <h3 className="text-xs sm:text-lg font-bold text-slate-800 mb-1 group-hover:text-red-700 transition-colors line-clamp-2 leading-snug">
            {displayServiceName}
          </h3>
        </Link>
        
        <div className="flex items-center justify-between mt-3 sm:mt-6 pt-2 sm:pt-4 border-t border-slate-50">
          <div className="flex flex-col">
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
              {priceTypeLabels[service.priceType] || 'Harga'}
            </span>
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2">
              <span className="text-xs sm:text-xl font-black text-slate-900">
                Rp{Number(service.price || 0).toLocaleString('id-ID')}
              </span>
              {originalPrice && (
                <span className="text-[10px] sm:text-xs text-slate-400 line-through font-bold">
                  Rp{originalPrice.toLocaleString('id-ID')}
                </span>
              )}
            </div>
          </div>
          
          <div className="flex gap-2">
            <Link 
              href={`/service/${service.slug}`}
              className="bg-red-600 hover:bg-red-700 text-white p-2 sm:p-4 rounded-lg sm:rounded-2xl transition-all active:scale-90 shadow-lg shadow-red-600/30 group/btn"
            >
              <MessageCircle className="w-3.5 h-3.5 sm:w-5 sm:h-5 group-hover/btn:scale-110 transition-transform" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
