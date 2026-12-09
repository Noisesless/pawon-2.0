'use client'

import { useEffect, useState } from 'react'
import { useCart } from '@/context/CartContext'
import Image from 'next/image'
import Link from 'next/link'
import { urlFor } from '@/sanity/lib/image'
import { Trash2, Plus, Minus, ShoppingBag, AlertTriangle } from 'lucide-react'
import { getPublicPaymentSettings } from '@/app/actions/order'
import ItemNoteInput from '@/components/Cart/ItemNoteInput'

export default function CartPage() {
  const { items, totalPrice, shippingFee, grandTotal, updateQuantity, updateItemNote, removeItem } = useCart()
  const [closedReason, setClosedReason] = useState<string | null>(null)

  useEffect(() => {
    getPublicPaymentSettings().then((res) => {
      if (res.success && res.data?.operatingStatus && !res.data.operatingStatus.isOpen) {
        setClosedReason(
          res.data.operatingStatus.reason || 'PAWON sedang tutup sementara.'
        )
      }
    })
  }, [])

  if (items.length === 0) {
    return (
      <div className="container mx-auto px-4 py-20 text-center">
        <div className="bg-white rounded-3xl p-12 shadow-sm inline-block">
          <ShoppingBag className="w-16 h-16 text-gray-300 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-800 mb-2">Keranjang Belanja Kosong</h1>
          <p className="text-gray-500 mb-8">Wah, keranjangmu masih kosong nih. Yuk cari produk UMKM terbaik!</p>
          <Link href="/" className="bg-green-600 text-white font-bold py-3 px-8 rounded-full hover:bg-green-700 transition-colors">
            Mulai Belanja
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-12">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-end gap-3 mb-12">
          <h1 className="text-4xl md:text-5xl font-black text-slate-900 tracking-tighter">Keranjang Saya</h1>
          <div className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm font-black mb-2">
            {items.length} Barang
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          {/* Items List */}
          <div className="lg:col-span-8 space-y-6">
            {items.map((item) => (
              <div key={item._id} className="bg-white p-6 rounded-[2rem] flex flex-col sm:flex-row items-center gap-6 shadow-sm border border-slate-100 hover:shadow-xl hover:shadow-slate-200/50 transition-all group">
                <div className="relative w-32 h-32 rounded-2xl overflow-hidden flex-shrink-0 border border-slate-50 group-hover:scale-105 transition-transform">
                  {item.image && (
                    <Image
                      src={urlFor(item.image).width(300).height(300).url()}
                      alt={item.name}
                      fill
                      className="object-cover"
                    />
                  )}
                </div>
                
                <div className="flex-grow text-center sm:text-left">
                  <div className="text-[10px] text-green-600 font-black uppercase tracking-widest mb-1">{item.vendorName}</div>
                  <h3 className="text-xl font-black text-slate-800 mb-2 leading-tight">{item.name}</h3>
                  <div className="text-2xl font-black text-slate-900">Rp{item.price.toLocaleString('id-ID')}</div>
                  <ItemNoteInput
                    itemName={item.name}
                    value={item.note}
                    onChange={(val) => updateItemNote(item._id, val)}
                  />
                </div>

                <div className="flex flex-row sm:flex-col items-center gap-4 border-t sm:border-t-0 sm:border-l border-slate-100 pt-4 sm:pt-0 sm:pl-6 w-full sm:w-auto justify-between sm:justify-center">
                  <div className="flex items-center bg-slate-50 rounded-2xl p-1 border border-slate-100 shadow-inner">
                    <button 
                      onClick={() => updateQuantity(item._id, -1)}
                      className="p-3 hover:bg-white hover:text-green-600 rounded-xl transition-all shadow-sm group/btn"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="px-5 font-black text-slate-700">{item.quantity}</span>
                    <button 
                      onClick={() => updateQuantity(item._id, 1)}
                      className="p-3 hover:bg-white hover:text-green-600 rounded-xl transition-all shadow-sm"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  <button 
                    onClick={() => removeItem(item._id)}
                    className="bg-red-50 text-red-500 hover:bg-red-500 hover:text-white transition-all p-4 rounded-2xl group/del shadow-sm border border-red-100"
                  >
                    <Trash2 className="w-5 h-5 group-hover/del:rotate-12 transition-transform" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Summary */}
          <div className="lg:col-span-4">
            <div className="bg-slate-900 p-8 rounded-[2.5rem] text-white shadow-2xl shadow-slate-300 sticky top-32 overflow-hidden">
              <h2 className="text-2xl font-black mb-8 tracking-tight">Ringkasan</h2>
              
              <div className="space-y-4 mb-8">
                <div className="flex justify-between text-slate-400 font-bold uppercase tracking-widest text-xs">
                  <span>Subtotal Barang</span>
                  <span className="text-white">Rp{totalPrice.toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between text-slate-400 font-bold uppercase tracking-widest text-xs">
                  <span>Ongkos Kirim Kalurahan</span>
                  <span className="text-white">Rp{shippingFee.toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between items-end border-t border-white/10 pt-6">
                  <span className="text-slate-400 font-bold">TOTAL BAYAR</span>
                  <span className="text-3xl font-black text-green-400 tracking-tighter">
                    Rp{grandTotal.toLocaleString('id-ID')}
                  </span>
                </div>
              </div>

              {closedReason ? (
                <div className="p-4 rounded-2xl bg-red-500/20 border border-red-400/40 text-red-100 text-xs font-bold flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                  <span>{closedReason}</span>
                </div>
              ) : (
                <Link href="/checkout" className="block w-full bg-green-600 text-white text-center font-black py-5 rounded-2xl hover:bg-green-500 transition-all shadow-xl shadow-green-600/20 hover:scale-[1.02] active:scale-95">
                  Checkout Pesanan
                </Link>
              )}
              
              <p className="text-center text-slate-500 text-[10px] mt-6 font-bold uppercase tracking-[0.2em]">
                Kurir Kalurahan Pondokrejo
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
