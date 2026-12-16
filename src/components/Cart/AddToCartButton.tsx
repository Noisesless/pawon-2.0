'use client'

import { useState } from 'react'
import { ShoppingCart, Store, CheckCircle2 } from 'lucide-react'
import { useCart } from '@/context/CartContext'
import { Product } from '@/types'

export default function AddToCartButton({ product }: { product: Product }) {
  const { addItem } = useCart()
  const [added, setAdded] = useState(false)
  const isVendorClosed = product.vendor?.isOpen === false
  const isOutOfStock = (product.stock ?? 0) <= 0

  const handleAdd = () => {
    if (isVendorClosed || isOutOfStock) return
    addItem(product)
    setAdded(true)
    setTimeout(() => setAdded(false), 2000)
  }

  if (isVendorClosed) {
    return (
      <div className="space-y-3 w-full">
        <div className="bg-red-50 border border-red-100 p-4 rounded-2xl flex items-start gap-3">
          <Store className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
          <p className="text-xs font-bold text-red-700 leading-relaxed">
            {product.vendor?.closingMessage || 'Maaf, toko sedang tutup sementara dan tidak dapat menerima pesanan.'}
          </p>
        </div>
        <button 
          disabled
          className="flex items-center justify-center gap-3 bg-slate-200 text-slate-400 font-black py-4 px-8 rounded-3xl w-full cursor-not-allowed"
        >
          <ShoppingCart className="w-6 h-6" />
          <span>Toko Sedang Tutup</span>
        </button>
      </div>
    )
  }

  if (isOutOfStock) {
    return (
      <button
        disabled
        className="flex items-center justify-center gap-3 bg-slate-200 text-slate-400 font-black py-4 px-8 rounded-3xl w-full cursor-not-allowed"
      >
        <ShoppingCart className="w-6 h-6" />
        <span>Stok Habis</span>
      </button>
    )
  }

  return (
    <button 
      onClick={handleAdd}
      className={`flex items-center justify-center gap-3 font-black py-4 px-8 rounded-3xl transition-all active:scale-95 shadow-xl w-full group ${
        added 
          ? 'bg-amber-500 text-white shadow-amber-500/30' 
          : 'bg-red-600 hover:bg-red-700 text-white shadow-red-600/30'
      }`}
    >
      {added ? (
        <>
          <CheckCircle2 className="w-6 h-6 animate-in zoom-in duration-300" />
          <span>Berhasil Ditambahkan!</span>
        </>
      ) : (
        <>
          <ShoppingCart className="w-6 h-6 group-hover:-translate-y-1 transition-transform" />
          <span>Tambah ke Keranjang</span>
        </>
      )}
    </button>
  )
}
