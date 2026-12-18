'use client'

import React, { createContext, useContext, useState, useEffect, useRef } from 'react'
import { Product } from '@/types'

import { MAX_ITEM_NOTE_LENGTH } from '@/lib/orderItemNote'

export interface CartItem {
  _id: string
  name: string
  price: number
  image: string
  quantity: number
  vendorName: string
  note?: string
}

interface CartContextType {
  items: CartItem[]
  addItem: (product: Product) => void
  removeItem: (id: string) => void
  updateQuantity: (id: string, delta: number) => void
  updateItemNote: (id: string, note: string) => void
  clearCart: () => void
  totalItems: number
  totalPrice: number
  shippingFee: number
  grandTotal: number
}

const CartContext = createContext<CartContextType | undefined>(undefined)

/**
 * Membersihkan payload localStorage lama (mis. `"null"`, objek rusak, atau
 * field `image` berbentuk objek Sanity legacy) agar tidak melempar TypeError.
 */
export function sanitizeStoredCart(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return []
  const cleaned: CartItem[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    const id = typeof rec._id === 'string' ? rec._id.trim() : ''
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    const price = Number(rec.price)
    const quantity = Number(rec.quantity)
    if (!id || !name || !Number.isFinite(price) || price < 0 || !Number.isFinite(quantity) || quantity <= 0) {
      continue
    }
    const cleanNote =
      typeof rec.note === 'string'
        ? rec.note.replace(/[\r\n]+/g, ' ').slice(0, MAX_ITEM_NOTE_LENGTH)
        : undefined
    cleaned.push({
      _id: id,
      name,
      price,
      image: typeof rec.image === 'string' ? rec.image : '',
      quantity: Math.floor(quantity),
      vendorName: typeof rec.vendorName === 'string' && rec.vendorName.trim() ? rec.vendorName.trim() : 'UMKM Pondokrejo',
      ...(cleanNote ? { note: cleanNote } : {}),
    })
  }
  return cleaned
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([])
  const [isInitialized, setIsInitialized] = useState(false)
  const [configuredShippingFee, setConfiguredShippingFee] = useState(6000)
  const shippingFee = items.length > 0 ? configuredShippingFee : 0

  // Load from localStorage & sync dynamic shippingFee from appSettings on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('pondokrejo-cart')
        if (saved) {
          setItems(sanitizeStoredCart(JSON.parse(saved)))
        }
      } catch (e) {
        console.error('Failed to parse cart', e)
        try {
          localStorage.removeItem('pondokrejo-cart')
        } catch {
          // Abaikan bila storage terkunci
        }
      } finally {
        setIsInitialized(true)
      }

      import('@/app/actions/order')
        .then(({ getPublicPaymentSettings }) => getPublicPaymentSettings())
        .then((res) => {
          if (res?.success && typeof res.data?.defaultShippingFee === 'number') {
            setConfiguredShippingFee(res.data.defaultShippingFee)
          }
        })
        .catch(() => {})
    }
  }, [])

  // Save to localStorage only after initialization
  useEffect(() => {
    if (isInitialized && typeof window !== 'undefined') {
      try {
        localStorage.setItem('pondokrejo-cart', JSON.stringify(items))
      } catch (e) {
        console.error('Failed to save cart to localStorage', e)
      }
    }
  }, [items, isInitialized])

  const addItem = (product: Product) => {
    setItems((prev) => {
      const existing = prev.find((i) => i._id === product._id)
      if (existing) {
        return prev.map((i) =>
          i._id === product._id ? { ...i, quantity: i.quantity + 1 } : i
        )
      }
      return [
        ...prev,
        {
          _id: product._id,
          name: product.name,
          price: product.price,
          image: product.image,
          quantity: 1,
          vendorName: product.vendor?.name || 'UMKM Pondokrejo',
        },
      ]
    })
  }

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((i) => i._id !== id))
  }

  const updateQuantity = (id: string, delta: number) => {
    setItems((prev) =>
      prev
        .map((i) =>
          i._id === id ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i
        )
        .filter((i) => i.quantity > 0)
    )
  }

  const updateItemNote = (id: string, note: string) => {
    const cleanInput = note.replace(/[\r\n]+/g, ' ').slice(0, MAX_ITEM_NOTE_LENGTH)
    setItems((prev) =>
      prev.map((i) => (i._id === id ? { ...i, note: cleanInput } : i))
    )
  }

  const clearCart = () => setItems([])

  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0)
  const totalPrice = items.reduce((sum, i) => sum + i.price * i.quantity, 0)
  const grandTotal = totalPrice + shippingFee

  return (
    <CartContext.Provider
      value={{
        items,
        addItem,
        removeItem,
        updateQuantity,
        updateItemNote,
        clearCart,
        totalItems,
        totalPrice,
        shippingFee,
        grandTotal,
      }}
    >
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const context = useContext(CartContext)
  if (context === undefined) {
    throw new Error('useCart must be used within a CartProvider')
  }
  return context
}
