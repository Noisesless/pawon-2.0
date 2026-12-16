'use client'

import { useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { urlFor } from '@/lib/img'
import { ShoppingCart, BadgeCheck, CheckCircle2, Flame } from 'lucide-react'
import RatingBadge from '@/components/RatingBadge'
import { useCart } from '@/context/CartContext'
import { Product } from '@/types'
import { formatDisplayTitle } from '@/lib/formatDisplay'

interface ProductCardProps {
  product: Product
  forceBestSellerBadge?: boolean
}

export default function ProductCard({ product, forceBestSellerBadge = false }: ProductCardProps) {
  const { addItem } = useCart()
  const [added, setAdded] = useState(false)
  const isShopClosed = product.vendor?.isOpen === false
  const isOutOfStock = (product.stock ?? 0) <= 0
  const isUnavailable = isShopClosed || isOutOfStock

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (isUnavailable) return
    addItem(product)
    setAdded(true)
    setTimeout(() => setAdded(false), 2000)
  }

  const originalPrice = product.isPromo && product.promoDiscount 
    ? Math.round(product.price / (1 - product.promoDiscount / 100))
    : null;
  const displayVendorName = formatDisplayTitle(product.vendor?.name)
  const displayProductName = formatDisplayTitle(product.name)
  const displayCategoryName = product.categories?.[0]?.name
    ? formatDisplayTitle(product.categories[0].name)
    : ''

  return (
    <div className="bg-white rounded-3xl overflow-hidden shadow-sm hover:shadow-2xl hover:shadow-green-900/10 transition-all duration-500 group border border-slate-100 flex flex-col h-full relative">
      {/* Promo Badge */}
      {product.isPromo && product.promoDiscount && (
        <div className="absolute top-4 left-4 z-20 bg-red-500 text-white text-[10px] font-black px-3 py-1.5 rounded-full shadow-lg animate-pulse">
          {product.promoDiscount}% OFF
        </div>
      )}

      {/* Best Seller Badge */}
      {(product.isBestSeller || forceBestSellerBadge) && (
        <div className="absolute top-4 right-4 z-20 bg-amber-500 text-white text-[10px] font-black px-3 py-1.5 rounded-full shadow-lg flex items-center gap-1">
          <Flame className="w-3.5 h-3.5 fill-current" /> TERLARIS
        </div>
      )}

      {isShopClosed && (
        <div className="absolute bottom-3 left-3 z-20 bg-red-600 text-white text-[10px] font-black px-2.5 py-1 rounded-full shadow-md">
          TOKO TUTUP
        </div>
      )}

      {!isShopClosed && isOutOfStock && (
        <div className="absolute bottom-3 left-3 z-20 bg-slate-800 text-white text-[10px] font-black px-2.5 py-1 rounded-full shadow-md">
          STOK HABIS
        </div>
      )}

      <Link href={`/product/${product.slug}`} className="block relative aspect-square overflow-hidden">
        {product.image && (
          <Image
            src={urlFor(product.image).width(600).height(600).url()}
            alt={product.name}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
            className="object-cover group-hover:scale-110 transition-transform duration-700"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-900/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
      </Link>
      
      <div className="p-3 sm:p-6 flex flex-col flex-grow">
        <div className="flex flex-wrap gap-1 sm:gap-2 items-center mb-1.5 sm:mb-3">
          <div className="flex items-center gap-1 text-[11px] text-red-700 font-bold bg-red-50 px-2 py-0.5 rounded-md line-clamp-1">
            {product.vendor?.isVerified && <BadgeCheck className="w-3 h-3 text-blue-500 flex-shrink-0" />}
            {displayVendorName || 'UMKM Pondokrejo'}
          </div>
          <RatingBadge compact avg={product.vendor?.ratingAvg} count={product.vendor?.ratingCount} />
          {displayCategoryName && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-md text-slate-500 font-semibold border border-slate-100">
              {displayCategoryName}
            </span>
          )}
        </div>
        
        <Link href={`/product/${product.slug}`} className="flex-grow block mt-0.5">
          <h3 className="text-xs sm:text-lg font-bold text-slate-800 mb-1 group-hover:text-red-700 transition-colors line-clamp-2 leading-snug">
            {displayProductName}
          </h3>
        </Link>
        
        <div className="flex items-center justify-between mt-3 sm:mt-6 pt-2 sm:pt-4 border-t border-slate-50">
          <div className="flex flex-col">
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Harga</span>
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2">
              <span className="text-xs sm:text-xl font-black text-slate-900">
                Rp{Number(product.price || 0).toLocaleString('id-ID')}
              </span>
              {originalPrice && (
                <span className="text-[10px] sm:text-xs text-slate-400 line-through font-bold">
                  Rp{originalPrice.toLocaleString('id-ID')}
                </span>
              )}
            </div>
          </div>
          <button 
            onClick={handleAdd}
            disabled={isUnavailable}
            title={isShopClosed ? 'Toko sedang tutup' : isOutOfStock ? 'Stok produk habis' : 'Tambah ke Keranjang'}
            className={`p-2 sm:p-4 rounded-lg sm:rounded-2xl transition-all active:scale-90 shadow-lg group/btn ${
              isUnavailable
                ? 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                : added 
                  ? 'bg-amber-500 text-white shadow-amber-500/30' 
                  : 'bg-red-600 hover:bg-red-700 text-white shadow-red-600/30'
            }`}
          >
            {added ? (
              <CheckCircle2 className="w-3.5 h-3.5 sm:w-5 sm:h-5 animate-in zoom-in duration-300" />
            ) : (
              <ShoppingCart className="w-3.5 h-3.5 sm:w-5 sm:h-5 group-hover/btn:scale-110 transition-transform" />
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
