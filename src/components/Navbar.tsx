'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { ShoppingCart, User, Store, Truck } from 'lucide-react'
import { useCart } from '@/context/CartContext'

export default function Navbar() {
  const { totalItems } = useCart()
  const pathname = usePathname()

  if (pathname?.startsWith('/admin')) {
    return null
  }

  return (
    <nav className="border-b bg-white/80 backdrop-blur-md sticky top-0 z-50 print:hidden">
      <div className="container mx-auto px-4 h-20 flex items-center justify-between gap-4">
        {/* Logo */}
        <Link href="/" className="flex items-center group min-w-fit">
          <img
            src="/logo-pawon.webp"
            alt="Logo PAWON — Pasar Warga Pondokrejo"
            className="h-10 sm:h-11 w-auto object-contain group-hover:scale-105 transition-transform"
          />
        </Link>

        {/* Desktop Nav */}
        <div className="hidden md:flex items-center gap-8 text-sm font-bold text-slate-500 uppercase tracking-widest">
          <Link href="/products" className="hover:text-red-600 transition-colors">Produk</Link>
          <Link href="/services" className="hover:text-red-600 transition-colors">Jasa</Link>
          <Link href="/categories" className="hover:text-red-600 transition-colors">Kategori</Link>
          <Link href="/vendors" className="hover:text-red-600 transition-colors">Toko</Link>
          <Link href="/info" className="hover:text-red-600 transition-colors">Info</Link>
        </div>

        {/* Icons & Quick Portals */}
        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/lapak"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 hover:bg-red-50 text-slate-700 hover:text-red-700 rounded-xl transition-colors text-xs font-bold border border-slate-100"
          >
            <Store className="w-4 h-4" />
            <span>Penjual</span>
          </Link>
          <Link
            href="/kurir"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 hover:bg-blue-50 text-slate-700 hover:text-blue-700 rounded-xl transition-colors text-xs font-bold border border-slate-100"
          >
            <Truck className="w-4 h-4" />
            <span>Kurir</span>
          </Link>
          <Link href="/cart" className="relative p-3 hover:bg-red-50 rounded-2xl transition-colors group">
            <ShoppingCart className="w-6 h-6 text-slate-700 group-hover:text-red-600" />
            {totalItems > 0 && (
              <span className="absolute top-2 right-2 bg-amber-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full ring-2 ring-white animate-bounce">
                {totalItems}
              </span>
            )}
          </Link>
          <Link href="/track" className="p-3 hover:bg-slate-100 rounded-2xl transition-colors flex items-center gap-2 border border-slate-100">
            <User className="w-5 h-5 text-slate-700" />
            <span className="hidden lg:inline text-xs font-bold text-slate-700">LOGIN</span>
          </Link>
        </div>
      </div>
    </nav>
  )
}
