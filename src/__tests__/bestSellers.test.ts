import { describe, it, expect } from 'vitest'
import { computeDynamicBestSellers } from '@/lib/bestSellers'
import { Product } from '@/types'

const makeProd = (id: string, name: string, isOpen = true, isBestSeller = false): Product => ({
  _id: id,
  name,
  slug: id,
  price: 20000,
  stock: 10,
  image: {} as any,
  isBestSeller,
  vendor: {
    _id: `v-${id}`,
    name: `Toko ${id}`,
    slug: `toko-${id}`,
    phone: '081234',
    isOpen,
  },
})

describe('computeDynamicBestSellers', () => {
  it('ranks products dynamically by order frequency & quantity, excluding closed shops', () => {
    const products = [
      makeProd('p1', 'Ayam Goreng', true, false),
      makeProd('p2', 'Ayam Bakar', true, false),
      makeProd('p3', 'Warung Tutup', false, true),
      makeProd('p4', 'Manual Best', true, true),
    ]

    const orders = [
      { items: [{ productId: 'p2', quantity: 2 }, { productId: 'p3', quantity: 5 }] },
      { items: [{ productId: 'p2', quantity: 1 }] },
      { items: [{ productId: 'p1', quantity: 3 }] },
    ]

    const result = computeDynamicBestSellers(products, orders, 8)
    expect(result.map((p) => p._id)).toEqual(['p2', 'p1', 'p4'])
  })
})
